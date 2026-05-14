import asyncio
import base64
import hashlib
import json
from contextlib import asynccontextmanager
from datetime import datetime

import httpx
import redis.asyncio as redis
from cryptography.fernet import Fernet, InvalidToken
from fastapi import Depends, FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .config import settings
from .database import async_session, get_session, init_db
from .market import TICKERS, generate_candles, ticker_for_symbol, next_tick
from .models import AiProviderKey, Order, Trade
from .schemas import AiAnalysisRequest, AiAnalysisResponse, AiProviderKeyRead, AiProviderKeyUpsert, Candle, HealthResponse, OrderCreate, OrderRead, PortfolioSummary, Ticker, TradeRead

@asynccontextmanager
async def lifespan(_: FastAPI):
    await init_db()
    yield


app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
redis_client = redis.from_url(settings.redis_url, decode_responses=True)


STARTING_CASH = 100_000.00


AI_PROVIDERS = ("openai", "anthropic", "deepseek")


def require_admin(x_admin_token: str | None = Header(default=None)) -> None:
    if x_admin_token != settings.admin_token:
        raise HTTPException(status_code=401, detail="Admin token required.")


def encryption_key() -> bytes:
    digest = hashlib.sha256(settings.ai_key_encryption_secret.encode("utf-8")).digest()
    return base64.urlsafe_b64encode(digest)


def encrypt_api_key(api_key: str) -> str:
    return Fernet(encryption_key()).encrypt(api_key.encode("utf-8")).decode("utf-8")


def decrypt_api_key(value: str) -> str:
    try:
        return Fernet(encryption_key()).decrypt(value.encode("utf-8")).decode("utf-8")
    except (InvalidToken, ValueError):
        # Backward-compatible fallback for keys saved before encryption was introduced.
        return value


AI_MODELS = {
    "openai": "gpt-5-mini",
    "anthropic": "claude-3-5-haiku-latest",
    "deepseek": "deepseek-chat",
}


def extract_openai_text(payload: dict[str, object]) -> str:
    output_text = payload.get("output_text")
    if isinstance(output_text, str):
        return output_text

    output = payload.get("output")
    if isinstance(output, list):
        chunks: list[str] = []
        for item in output:
            if not isinstance(item, dict):
                continue
            content = item.get("content")
            if isinstance(content, list):
                for content_item in content:
                    if isinstance(content_item, dict) and isinstance(content_item.get("text"), str):
                        chunks.append(content_item["text"])
        if chunks:
            return "\n".join(chunks)

    return "OpenAI returned an empty response."


def extract_anthropic_text(payload: dict[str, object]) -> str:
    content = payload.get("content")
    if not isinstance(content, list):
        return "Anthropic returned an empty response."

    chunks = [item.get("text", "") for item in content if isinstance(item, dict) and item.get("type") == "text"]
    return "\n".join(chunk for chunk in chunks if chunk) or "Anthropic returned an empty response."


def extract_chat_completion_text(payload: dict[str, object]) -> str:
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices:
        return "Provider returned an empty response."

    first_choice = choices[0]
    if not isinstance(first_choice, dict):
        return "Provider returned an empty response."

    message = first_choice.get("message")
    if isinstance(message, dict) and isinstance(message.get("content"), str):
        return message["content"]

    return "Provider returned an empty response."


async def call_ai_provider(provider: str, api_key: str, prompt: str) -> AiAnalysisResponse:
    model = AI_MODELS[provider]
    timeout = httpx.Timeout(30.0)

    async with httpx.AsyncClient(timeout=timeout) as client:
        if provider == "openai":
            response = await client.post(
                "https://api.openai.com/v1/responses",
                headers={"Authorization": f"Bearer {api_key}"},
                json={"model": model, "input": prompt, "max_output_tokens": 700},
            )
            response.raise_for_status()
            return AiAnalysisResponse(provider="openai", model=model, output=extract_openai_text(response.json()), used_live_provider=True)

        if provider == "anthropic":
            response = await client.post(
                "https://api.anthropic.com/v1/messages",
                headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
                json={"model": model, "max_tokens": 700, "messages": [{"role": "user", "content": prompt}]},
            )
            response.raise_for_status()
            return AiAnalysisResponse(provider="anthropic", model=model, output=extract_anthropic_text(response.json()), used_live_provider=True)

        response = await client.post(
            "https://api.deepseek.com/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json={"model": model, "messages": [{"role": "user", "content": prompt}], "max_tokens": 700},
        )
        response.raise_for_status()
        return AiAnalysisResponse(provider="deepseek", model=model, output=extract_chat_completion_text(response.json()), used_live_provider=True)


def mask_api_key(api_key: str) -> str:
    if len(api_key) <= 8:
        return "••••"
    return f"{api_key[:4]}••••{api_key[-4:]}"


def ai_key_to_read(provider: str, key: AiProviderKey | None) -> AiProviderKeyRead:
    return AiProviderKeyRead(
        provider=provider,
        configured=key is not None,
        masked_key=mask_api_key(decrypt_api_key(key.api_key)) if key else None,
        updated_at=key.updated_at if key else None,
    )


def build_portfolio(trades: list[Trade]) -> PortfolioSummary:
    cash = STARTING_CASH
    lots: dict[str, dict[str, float]] = {}

    for trade in sorted(trades, key=lambda item: item.created_at):
        position = lots.setdefault(trade.symbol, {"quantity": 0.0, "cost": 0.0})
        signed_quantity = trade.quantity if trade.side == "buy" else -trade.quantity
        cash -= signed_quantity * trade.price

        if trade.side == "buy":
            position["cost"] += trade.quantity * trade.price
            position["quantity"] += trade.quantity
            continue

        average_entry = position["cost"] / position["quantity"] if position["quantity"] else trade.price
        closed_quantity = min(trade.quantity, position["quantity"])
        position["cost"] = max(0.0, position["cost"] - closed_quantity * average_entry)
        position["quantity"] -= trade.quantity

        if position["quantity"] <= 0:
            position["quantity"] = 0.0
            position["cost"] = 0.0

    positions = []
    total_market_value = 0.0
    total_unrealized_pnl = 0.0

    for symbol, position in lots.items():
        quantity = position["quantity"]
        if quantity <= 0:
            continue

        average_entry = position["cost"] / quantity
        current_price = float(ticker_for_symbol(symbol)["price"])
        market_value = quantity * current_price
        unrealized_pnl = (current_price - average_entry) * quantity
        unrealized_pnl_percent = (unrealized_pnl / position["cost"] * 100) if position["cost"] else 0.0
        total_market_value += market_value
        total_unrealized_pnl += unrealized_pnl
        positions.append(
            {
                "symbol": symbol,
                "quantity": round(quantity, 8),
                "average_entry": round(average_entry, 2),
                "current_price": round(current_price, 2),
                "market_value": round(market_value, 2),
                "unrealized_pnl": round(unrealized_pnl, 2),
                "unrealized_pnl_percent": round(unrealized_pnl_percent, 2),
            }
        )

    equity = cash + total_market_value
    day_pnl_percent = (total_unrealized_pnl / STARTING_CASH * 100) if STARTING_CASH else 0.0
    return PortfolioSummary(
        cash=round(cash, 2),
        equity=round(equity, 2),
        buying_power=round(cash * 2, 2),
        day_pnl=round(total_unrealized_pnl, 2),
        day_pnl_percent=round(day_pnl_percent, 2),
        positions=positions,
    )


def order_to_read(order: Order) -> OrderRead:
    return OrderRead(
        id=order.id,
        symbol=order.symbol,
        side=order.side,
        price=round(order.price, 2),
        quantity=round(order.quantity, 8),
        notional=round(order.notional, 2),
        order_type=order.order_type,
        limit_price=round(order.limit_price, 2) if order.limit_price is not None else None,
        status=order.status,
        message=order.message,
        created_at=order.created_at,
        filled_at=order.filled_at,
        trade_id=order.trade_id,
    )


def is_limit_order_marketable(side: str, market_price: float, limit_price: float) -> bool:
    return market_price <= limit_price if side == "buy" else market_price >= limit_price


def order_notional(order: OrderCreate, execution_price: float) -> float:
    reference_price = order.limit_price if order.order_type == "limit" and order.limit_price is not None else execution_price
    return reference_price * order.quantity


def open_quantity(portfolio: PortfolioSummary, symbol: str) -> float:
    position = next((item for item in portfolio.positions if item.symbol == symbol), None)
    return position.quantity if position else 0.0


async def publish_trade(trade: Trade) -> None:
    try:
        await redis_client.publish(
            "trades",
            json.dumps(
                {
                    "id": trade.id,
                    "symbol": trade.symbol,
                    "side": trade.side,
                    "price": trade.price,
                    "quantity": trade.quantity,
                }
            ),
        )
    except RedisError:
        # Redis accelerates realtime fan-out, but a saved order should still succeed if Redis is unavailable locally.
        return


async def cache_market_tick(payload: dict[str, object]) -> None:
    try:
        await redis_client.set(f"last_tick:{payload['symbol']}", json.dumps(payload), ex=60)
    except RedisError:
        return


async def fill_order(session: AsyncSession, order: Order, execution_price: float) -> Trade:
    trade = Trade(symbol=order.symbol, side=order.side, price=execution_price, quantity=order.quantity)
    session.add(trade)
    await session.flush()

    order.price = execution_price
    order.notional = execution_price * order.quantity
    order.status = "filled"
    order.message = "Limit order filled in simulator" if order.order_type == "limit" else "Order filled in simulator"
    order.trade_id = trade.id
    order.filled_at = datetime.utcnow()
    return trade


async def reject_order(order: Order, message: str) -> None:
    order.status = "rejected"
    order.message = message


async def process_pending_orders(symbol: str, market_price: float) -> None:
    async with async_session() as session:
        result = await session.execute(
            select(Order)
            .where(Order.symbol == symbol, Order.status == "pending", Order.order_type == "limit")
            .order_by(Order.created_at.asc())
        )
        pending_orders = list(result.scalars().all())
        if not pending_orders:
            return

        trade_result = await session.execute(select(Trade).order_by(Trade.created_at.asc()))
        existing_trades = list(trade_result.scalars().all())
        published_trades: list[Trade] = []

        for order in pending_orders:
            if order.limit_price is None or not is_limit_order_marketable(order.side, market_price, order.limit_price):
                continue

            portfolio = build_portfolio(existing_trades + published_trades)
            if order.side == "buy" and market_price * order.quantity > portfolio.buying_power:
                await reject_order(order, f"Buying power exceeded at fill. Required {market_price * order.quantity:.2f}, available {portfolio.buying_power:.2f}.")
                continue

            available_quantity = open_quantity(portfolio, order.symbol)
            if order.side == "sell" and order.quantity > available_quantity:
                await reject_order(order, f"Insufficient position at fill for {order.symbol}. Available {available_quantity:.8f}.")
                continue

            trade = await fill_order(session, order, market_price)
            published_trades.append(trade)

        if published_trades or any(order.status == "rejected" for order in pending_orders):
            await session.commit()
            for trade in published_trades:
                await session.refresh(trade)
                await publish_trade(trade)


@app.get("/api/admin/ai-keys", response_model=list[AiProviderKeyRead])
async def get_ai_provider_keys(_: None = Depends(require_admin), session: AsyncSession = Depends(get_session)) -> list[AiProviderKeyRead]:
    result = await session.execute(select(AiProviderKey))
    keys_by_provider = {key.provider: key for key in result.scalars().all()}
    return [ai_key_to_read(provider, keys_by_provider.get(provider)) for provider in AI_PROVIDERS]


@app.put("/api/admin/ai-keys/{provider}", response_model=AiProviderKeyRead)
async def upsert_ai_provider_key(
    provider: str,
    payload: AiProviderKeyUpsert,
    _: None = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
) -> AiProviderKeyRead:
    normalized_provider = provider.lower()
    if normalized_provider not in AI_PROVIDERS or payload.provider != normalized_provider:
        raise HTTPException(status_code=400, detail="Unsupported AI provider.")

    key = await session.get(AiProviderKey, normalized_provider)
    if key is None:
        key = AiProviderKey(provider=normalized_provider, api_key=encrypt_api_key(payload.api_key))
        session.add(key)
    else:
        key.api_key = encrypt_api_key(payload.api_key)

    await session.commit()
    await session.refresh(key)
    return ai_key_to_read(normalized_provider, key)


@app.delete("/api/admin/ai-keys/{provider}", response_model=AiProviderKeyRead)
async def delete_ai_provider_key(
    provider: str,
    _: None = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
) -> AiProviderKeyRead:
    normalized_provider = provider.lower()
    if normalized_provider not in AI_PROVIDERS:
        raise HTTPException(status_code=400, detail="Unsupported AI provider.")

    key = await session.get(AiProviderKey, normalized_provider)
    if key is not None:
        await session.delete(key)
        await session.commit()

    return AiProviderKeyRead(provider=normalized_provider, configured=False, masked_key=None, updated_at=None)


@app.post("/api/ai/analyze", response_model=AiAnalysisResponse)
async def analyze_with_ai(payload: AiAnalysisRequest, _: None = Depends(require_admin), session: AsyncSession = Depends(get_session)) -> AiAnalysisResponse:
    key = await session.get(AiProviderKey, payload.provider)
    if key is None:
        raise HTTPException(status_code=400, detail=f"No API key configured for {payload.provider}.")

    context = f"Symbol: {payload.symbol}\n" if payload.symbol else ""
    prompt = (
        "You are a trading risk assistant. Give concise, practical analysis. "
        "Do not provide financial guarantees. Include risks and invalidation levels when useful.\n\n"
        f"{context}User request: {payload.prompt}"
    )

    try:
        return await call_ai_provider(payload.provider, decrypt_api_key(key.api_key), prompt)
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=f"AI provider error: {exc.response.text[:300]}") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"AI provider request failed: {exc}") from exc


@app.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(status="ok", service=settings.app_name)


@app.get("/api/tickers", response_model=list[Ticker])
async def get_tickers() -> list[dict[str, object]]:
    return TICKERS


@app.get("/api/candles/{symbol}", response_model=list[Candle])
async def get_candles(symbol: str, limit: int = 120) -> list[dict[str, object]]:
    bounded_limit = max(20, min(limit, 500))
    return generate_candles(symbol, bounded_limit)


@app.get("/api/portfolio", response_model=PortfolioSummary)
async def get_portfolio(session: AsyncSession = Depends(get_session)) -> PortfolioSummary:
    result = await session.execute(select(Trade).order_by(Trade.created_at.asc()))
    return build_portfolio(list(result.scalars().all()))


@app.get("/api/orders", response_model=list[OrderRead])
async def get_orders(session: AsyncSession = Depends(get_session)) -> list[OrderRead]:
    result = await session.execute(select(Order).order_by(Order.created_at.desc()).limit(50))
    return [order_to_read(order) for order in result.scalars().all()]


@app.get("/api/trades", response_model=list[TradeRead])
async def get_trades(session: AsyncSession = Depends(get_session)) -> list[Trade]:
    result = await session.execute(select(Trade).order_by(Trade.created_at.desc()).limit(25))
    return list(result.scalars().all())


@app.post("/api/orders", response_model=OrderRead, status_code=201)
async def create_order(order: OrderCreate, session: AsyncSession = Depends(get_session)) -> OrderRead:
    result = await session.execute(select(Trade).order_by(Trade.created_at.asc()))
    existing_trades = list(result.scalars().all())
    portfolio = build_portfolio(existing_trades)
    notional = order_notional(order, order.price)
    status = "filled"
    message = "Order filled in simulator"

    if order.order_type == "limit" and order.limit_price is not None and not is_limit_order_marketable(order.side, order.price, order.limit_price):
        status = "pending"
        message = f"Limit order pending at {order.limit_price:.2f}."

    if order.side == "buy" and notional > portfolio.buying_power:
        status = "rejected"
        message = f"Buying power exceeded. Required {notional:.2f}, available {portfolio.buying_power:.2f}."

    available_quantity = open_quantity(portfolio, order.symbol)
    if order.side == "sell" and order.quantity > available_quantity:
        status = "rejected"
        message = f"Insufficient position for {order.symbol}. Available {available_quantity:.8f}."

    saved_order = Order(
        symbol=order.symbol,
        side=order.side,
        price=order.price,
        quantity=order.quantity,
        notional=notional,
        order_type=order.order_type,
        limit_price=order.limit_price,
        status=status,
        message=message,
    )
    session.add(saved_order)

    trade: Trade | None = None
    if status == "filled":
        trade = await fill_order(session, saved_order, order.price)

    await session.commit()
    await session.refresh(saved_order)

    if trade is not None:
        await session.refresh(trade)
        await publish_trade(trade)

    return order_to_read(saved_order)


@app.websocket("/ws/market/{symbol}")
async def market_stream(websocket: WebSocket, symbol: str) -> None:
    await websocket.accept()
    try:
        while True:
            payload = next_tick(symbol)
            await websocket.send_json(payload)
            await cache_market_tick(payload)
            await process_pending_orders(symbol, float(payload["price"]))
            await asyncio.sleep(1)
    except WebSocketDisconnect:
        return

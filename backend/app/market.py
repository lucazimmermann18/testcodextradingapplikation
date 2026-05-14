import math
import random
from datetime import UTC, datetime, timedelta

TICKERS = [
    {"symbol": "BTC/USD", "name": "Bitcoin", "price": 68942.12, "change": 892.10, "changePercent": 1.31, "volume": "18.2B"},
    {"symbol": "ETH/USD", "name": "Ethereum", "price": 3488.41, "change": -34.28, "changePercent": -0.97, "volume": "9.7B"},
    {"symbol": "SOL/USD", "name": "Solana", "price": 178.22, "change": 6.73, "changePercent": 3.92, "volume": "2.1B"},
    {"symbol": "NVDA", "name": "NVIDIA", "price": 921.55, "change": 11.42, "changePercent": 1.25, "volume": "48.4M"},
]


def ticker_for_symbol(symbol: str) -> dict[str, object]:
    decoded_symbol = symbol.replace("%2F", "/")
    return next((ticker for ticker in TICKERS if ticker["symbol"] == decoded_symbol), TICKERS[0])


def next_tick(symbol: str) -> dict[str, object]:
    ticker = ticker_for_symbol(symbol)
    base_price = float(ticker["price"])
    drift = random.uniform(-0.0018, 0.0018)
    price = round(base_price * (1 + drift), 2)
    return {
        "type": "tick",
        "symbol": ticker["symbol"],
        "price": price,
        "bid": round(price * 0.9998, 2),
        "ask": round(price * 1.0002, 2),
        "volume": random.randint(1, 250),
        "timestamp": datetime.now(UTC).isoformat(),
    }


def generate_candles(symbol: str, limit: int = 120) -> list[dict[str, object]]:
    ticker = ticker_for_symbol(symbol)
    base_price = float(ticker["price"])
    end_time = datetime.now(UTC).replace(second=0, microsecond=0)
    candles: list[dict[str, object]] = []

    for index in range(limit):
        phase = index / 6
        trend = (index - limit / 2) * base_price * 0.00003
        wave = math.sin(phase) * base_price * 0.006
        open_price = base_price + trend + wave
        close_price = open_price + math.cos(phase * 1.7) * base_price * 0.0025
        high_price = max(open_price, close_price) + abs(math.sin(phase * 2.1)) * base_price * 0.0018
        low_price = min(open_price, close_price) - abs(math.cos(phase * 2.3)) * base_price * 0.0018
        candle_time = end_time - timedelta(minutes=limit - index)

        candles.append(
            {
                "time": candle_time.isoformat(),
                "open": round(open_price, 2),
                "high": round(high_price, 2),
                "low": round(low_price, 2),
                "close": round(close_price, 2),
                "volume": int(50 + abs(math.sin(phase * 1.3)) * 250),
            }
        )

    return candles

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class HealthResponse(BaseModel):
    status: str
    service: str


class Ticker(BaseModel):
    symbol: str
    name: str
    price: float
    change: float
    change_percent: float = Field(alias="changePercent")
    volume: str


class Candle(BaseModel):
    time: datetime
    open: float
    high: float
    low: float
    close: float
    volume: int


class AiProviderKeyUpsert(BaseModel):
    provider: Literal["openai", "anthropic", "deepseek"]
    api_key: str = Field(min_length=8, max_length=512)


class AiProviderKeyRead(BaseModel):
    provider: Literal["openai", "anthropic", "deepseek"]
    configured: bool
    masked_key: str | None = None
    updated_at: datetime | None = None


class AiAnalysisRequest(BaseModel):
    provider: Literal["openai", "anthropic", "deepseek"]
    prompt: str = Field(min_length=8, max_length=4000)
    symbol: str | None = None


class AiAnalysisResponse(BaseModel):
    provider: Literal["openai", "anthropic", "deepseek"]
    model: str
    output: str
    used_live_provider: bool


class OrderCreate(BaseModel):
    symbol: str = Field(examples=["BTC/USD"])
    side: Literal["buy", "sell"]
    order_type: Literal["market", "limit"] = "market"
    price: float = Field(gt=0)
    quantity: float = Field(gt=0)
    limit_price: float | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def validate_limit_price(self) -> "OrderCreate":
        if self.order_type == "limit" and self.limit_price is None:
            raise ValueError("Limit orders require a limit_price.")
        if self.order_type == "market" and self.limit_price is not None:
            raise ValueError("Market orders must not include a limit_price.")
        return self


class PositionRead(BaseModel):
    symbol: str
    quantity: float
    average_entry: float
    current_price: float
    market_value: float
    unrealized_pnl: float
    unrealized_pnl_percent: float


class PortfolioSummary(BaseModel):
    cash: float
    equity: float
    buying_power: float
    day_pnl: float
    day_pnl_percent: float
    positions: list[PositionRead]


class OrderRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    symbol: str
    side: str
    price: float
    quantity: float
    notional: float
    order_type: Literal["market", "limit"] = "market"
    limit_price: float | None = None
    status: Literal["filled", "rejected", "pending"]
    message: str
    created_at: datetime
    filled_at: datetime | None = None
    trade_id: str | None = None


class TradeRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    symbol: str
    side: str
    price: float
    quantity: float
    created_at: datetime

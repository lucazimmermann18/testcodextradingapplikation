export type Candle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type Ticker = {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  volume: string;
};

export type OrderSide = "buy" | "sell";

export type OrderType = "market" | "limit";

export type OrderStatus = "filled" | "rejected" | "pending";

export type Trade = {
  id: string;
  symbol: string;
  side: OrderSide;
  price: number;
  quantity: number;
  timestamp: string;
  notional?: number;
  order_type?: OrderType;
  limit_price?: number | null;
  status?: OrderStatus;
  message?: string;
  trade_id?: string | null;
};


export type PortfolioPosition = {
  symbol: string;
  quantity: number;
  average_entry: number;
  current_price: number;
  market_value: number;
  unrealized_pnl: number;
  unrealized_pnl_percent: number;
};

export type PortfolioSummary = {
  cash: number;
  equity: number;
  buying_power: number;
  day_pnl: number;
  day_pnl_percent: number;
  positions: PortfolioPosition[];
};


export type AiProvider = "openai" | "anthropic" | "deepseek";

export type AiProviderKey = {
  provider: AiProvider;
  configured: boolean;
  masked_key: string | null;
  updated_at: string | null;
};


export type AiAnalysisRequest = {
  provider: AiProvider;
  prompt: string;
  symbol?: string;
};

export type AiAnalysisResponse = {
  provider: AiProvider;
  model: string;
  output: string;
  used_live_provider: boolean;
};

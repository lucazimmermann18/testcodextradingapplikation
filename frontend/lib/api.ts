import type { AiAnalysisRequest, AiAnalysisResponse, AiProvider, AiProviderKey, Candle, OrderSide, OrderStatus, OrderType, PortfolioSummary, Ticker, Trade } from "./types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type OrderPayload = {
  symbol: string;
  side: OrderSide;
  order_type: OrderType;
  price: number;
  quantity: number;
  limit_price?: number;
};

type BackendTrade = {
  id: string;
  symbol: string;
  side: OrderSide;
  price: number;
  quantity: number;
  notional?: number;
  order_type?: OrderType;
  limit_price?: number | null;
  status?: OrderStatus;
  message?: string;
  trade_id?: string | null;
  created_at: string;
};

const formatRelativeTime = (isoDate: string) => {
  const date = new Date(isoDate);
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));

  if (seconds < 5) {
    return "gerade eben";
  }

  if (seconds < 60) {
    return `vor ${seconds}s`;
  }

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `vor ${minutes}m`;
  }

  return date.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};

const mapTrade = (trade: BackendTrade): Trade => ({
  id: trade.id,
  symbol: trade.symbol,
  side: trade.side,
  price: trade.price,
  quantity: trade.quantity,
  timestamp: formatRelativeTime(trade.created_at),
  notional: trade.notional ?? trade.price * trade.quantity,
  order_type: trade.order_type,
  limit_price: trade.limit_price,
  status: trade.status,
  message: trade.message,
  trade_id: trade.trade_id,
});

async function request<T>(path: string, init?: RequestInit, adminToken?: string): Promise<T> {
  const trimmedAdminToken = adminToken?.trim();
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
      ...(trimmedAdminToken ? { "X-Admin-Token": trimmedAdminToken } : {}),
    },
  });

  if (!response.ok) {
    const errorPayload = await response.json().catch(() => null) as { detail?: string } | null;
    throw new Error(errorPayload?.detail ?? `API request failed: ${response.status} ${response.statusText}`);
  }

  return response.json() as Promise<T>;
}

export function getApiUrl() {
  return API_URL;
}

export async function fetchAiProviderKeys(adminToken: string): Promise<AiProviderKey[]> {
  return request<AiProviderKey[]>("/api/admin/ai-keys", undefined, adminToken);
}

export async function saveAiProviderKey(provider: AiProvider, apiKey: string, adminToken: string): Promise<AiProviderKey> {
  return request<AiProviderKey>(`/api/admin/ai-keys/${provider}`, {
    method: "PUT",
    body: JSON.stringify({ provider, api_key: apiKey }),
  }, adminToken);
}

export async function deleteAiProviderKey(provider: AiProvider, adminToken: string): Promise<AiProviderKey> {
  return request<AiProviderKey>(`/api/admin/ai-keys/${provider}`, {
    method: "DELETE",
  }, adminToken);
}

export async function runAiAnalysis(payload: AiAnalysisRequest, adminToken: string): Promise<AiAnalysisResponse> {
  return request<AiAnalysisResponse>("/api/ai/analyze", {
    method: "POST",
    body: JSON.stringify(payload),
  }, adminToken);
}

export async function fetchTickers(): Promise<Ticker[]> {
  return request<Ticker[]>("/api/tickers");
}

export async function fetchCandles(symbol: string, limit = 120): Promise<Candle[]> {
  return request<Candle[]>(`/api/candles/${encodeURIComponent(symbol)}?limit=${limit}`);
}

export async function fetchTrades(): Promise<Trade[]> {
  const trades = await request<BackendTrade[]>("/api/trades");
  return trades.map(mapTrade);
}

export async function fetchOrders(): Promise<Trade[]> {
  const orders = await request<BackendTrade[]>("/api/orders");
  return orders.map(mapTrade);
}

export async function fetchPortfolio(): Promise<PortfolioSummary> {
  return request<PortfolioSummary>("/api/portfolio");
}

export async function createOrder(payload: OrderPayload): Promise<Trade> {
  const trade = await request<BackendTrade>("/api/orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return mapTrade(trade);
}

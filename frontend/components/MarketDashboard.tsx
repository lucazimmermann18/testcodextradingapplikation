"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { createOrder, deleteAiProviderKey, fetchAiProviderKeys, fetchCandles, fetchOrders, fetchPortfolio, fetchTickers, fetchTrades, getApiUrl, runAiAnalysis, saveAiProviderKey } from "@/lib/api";
import { initialCandles, recentTrades, tickers as fallbackTickers } from "@/lib/market";
import type { AiAnalysisResponse, AiProvider, AiProviderKey, Candle, OrderSide, OrderType, PortfolioSummary, Ticker, Trade } from "@/lib/types";
import { TradingChart } from "./TradingChart";

const formatCurrency = (value: number) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);

const formatNumber = (value: number) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: 6 }).format(value);

const emptyPortfolio: PortfolioSummary = {
  cash: 100000,
  equity: 100000,
  buying_power: 200000,
  day_pnl: 0,
  day_pnl_percent: 0,
  positions: [],
};

const upsertLiveCandle = (currentCandles: Candle[], price: number, volume = 0, timestamp = new Date().toISOString()) => {
  const candleTime = new Date(timestamp);
  candleTime.setSeconds(0, 0);
  const time = candleTime.toISOString();
  const lastCandle = currentCandles.at(-1);

  if (lastCandle?.time === time) {
    return [
      ...currentCandles.slice(0, -1),
      {
        ...lastCandle,
        high: Math.max(lastCandle.high, price),
        low: Math.min(lastCandle.low, price),
        close: price,
        volume: lastCandle.volume + volume,
      },
    ];
  }

  return [
    ...currentCandles.slice(-119),
    {
      time,
      open: lastCandle?.close ?? price,
      high: Math.max(lastCandle?.close ?? price, price),
      low: Math.min(lastCandle?.close ?? price, price),
      close: price,
      volume,
    },
  ];
};

const markPortfolioPosition = (portfolio: PortfolioSummary, symbol: string, price: number): PortfolioSummary => {
  let marketValueDelta = 0;
  let pnlDelta = 0;

  const positions = portfolio.positions.map((position) => {
    if (position.symbol !== symbol) {
      return position;
    }

    const previousMarketValue = position.market_value;
    const previousPnl = position.unrealized_pnl;
    const market_value = position.quantity * price;
    const unrealized_pnl = (price - position.average_entry) * position.quantity;
    const cost = position.average_entry * position.quantity;
    marketValueDelta = market_value - previousMarketValue;
    pnlDelta = unrealized_pnl - previousPnl;

    return {
      ...position,
      current_price: price,
      market_value,
      unrealized_pnl,
      unrealized_pnl_percent: cost ? (unrealized_pnl / cost) * 100 : 0,
    };
  });

  if (marketValueDelta === 0 && pnlDelta === 0) {
    return portfolio;
  }

  return {
    ...portfolio,
    equity: portfolio.equity + marketValueDelta,
    day_pnl: portfolio.day_pnl + pnlDelta,
    day_pnl_percent: ((portfolio.day_pnl + pnlDelta) / 100000) * 100,
    positions,
  };
};

export function MarketDashboard() {
  const [marketTickers, setMarketTickers] = useState<Ticker[]>(fallbackTickers);
  const [candles, setCandles] = useState<Candle[]>(initialCandles);
  const [trades, setTrades] = useState<Trade[]>(recentTrades);
  const [orders, setOrders] = useState<Trade[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioSummary>(emptyPortfolio);
  const [selectedSymbol, setSelectedSymbol] = useState("BTC/USD");
  const [livePrice, setLivePrice] = useState(fallbackTickers[0].price);
  const [connectionState, setConnectionState] = useState("Verbinde ...");
  const [apiState, setApiState] = useState("Backend wird geladen ...");
  const [chartState, setChartState] = useState("Chart lädt ...");
  const [orderMessage, setOrderMessage] = useState("Order Engine bereit");
  const [aiKeys, setAiKeys] = useState<AiProviderKey[]>([]);
  const [adminToken, setAdminToken] = useState("");
  const [aiSettingsMessage, setAiSettingsMessage] = useState("Admin Token erforderlich");
  const [aiAnalysis, setAiAnalysis] = useState<AiAnalysisResponse | null>(null);
  const [aiAnalysisMessage, setAiAnalysisMessage] = useState("Bereit für Analyse");

  const selectedTicker = useMemo<Ticker>(
    () => marketTickers.find((ticker) => ticker.symbol === selectedSymbol) ?? marketTickers[0] ?? fallbackTickers[0],
    [marketTickers, selectedSymbol],
  );

  useEffect(() => {
    const savedToken = window.localStorage.getItem("trading-admin-token");
    if (savedToken) {
      setAdminToken(savedToken);
      setAiSettingsMessage("Admin Token lokal geladen");
    }
  }, []);

  const handleAdminTokenChange = (token: string) => {
    setAdminToken(token);
    const trimmedToken = token.trim();
    if (trimmedToken) {
      window.localStorage.setItem("trading-admin-token", trimmedToken);
      setAiSettingsMessage("Admin Token lokal gespeichert");
      return;
    }

    window.localStorage.removeItem("trading-admin-token");
    setAiKeys([]);
    setAiSettingsMessage("Admin Token erforderlich");
  };

  useEffect(() => {
    let isMounted = true;

    async function loadInitialData() {
      try {
        const [loadedTickers, loadedTrades, loadedOrders, loadedPortfolio] = await Promise.all([fetchTickers(), fetchTrades(), fetchOrders(), fetchPortfolio()]);
        if (!isMounted) {
          return;
        }

        setMarketTickers(loadedTickers);
        setTrades(loadedTrades.length > 0 ? loadedTrades : recentTrades);
        setOrders(loadedOrders);
        setPortfolio(loadedPortfolio);
        setApiState("Backend verbunden");
      } catch (error) {
        if (!isMounted) {
          return;
        }

        console.error(error);
        setApiState("Demo-Daten aktiv");
      }
    }

    loadInitialData();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function refreshTradingState() {
      try {
        const [loadedTrades, loadedOrders, loadedPortfolio] = await Promise.all([fetchTrades(), fetchOrders(), fetchPortfolio()]);
        if (!isMounted) {
          return;
        }

        setTrades(loadedTrades.length > 0 ? loadedTrades : recentTrades);
        setOrders(loadedOrders);
        setPortfolio(loadedPortfolio);
      } catch (error) {
        console.error(error);
      }
    }

    const intervalId = window.setInterval(refreshTradingState, 5000);
    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    setChartState("Chart lädt ...");

    async function loadCandles() {
      try {
        const loadedCandles = await fetchCandles(selectedSymbol);
        if (!isMounted) {
          return;
        }

        setCandles(loadedCandles.length > 0 ? loadedCandles : initialCandles);
        setChartState("Historie geladen");
      } catch (error) {
        if (!isMounted) {
          return;
        }

        console.error(error);
        setCandles(initialCandles);
        setChartState("Demo-Chart aktiv");
      }
    }

    loadCandles();

    return () => {
      isMounted = false;
    };
  }, [selectedSymbol]);

  useEffect(() => {
    const apiUrl = getApiUrl();
    const wsUrl = apiUrl.replace(/^http/, "ws") + `/ws/market/${encodeURIComponent(selectedSymbol)}`;
    const socket = new WebSocket(wsUrl);

    socket.addEventListener("open", () => setConnectionState("Live verbunden"));
    socket.addEventListener("message", (event) => {
      const payload = JSON.parse(event.data) as { price?: number; symbol?: string; timestamp?: string; volume?: number };
      if (typeof payload.price === "number") {
        const price = payload.price;
        setLivePrice(price);
        setMarketTickers((currentTickers) =>
          currentTickers.map((ticker) => (ticker.symbol === selectedSymbol ? { ...ticker, price } : ticker)),
        );
        setCandles((currentCandles) => upsertLiveCandle(currentCandles, price, payload.volume ?? 0, payload.timestamp));
        setPortfolio((currentPortfolio) => markPortfolioPosition(currentPortfolio, selectedSymbol, price));
        setChartState("Live aktualisiert");
      }
    });
    socket.addEventListener("close", () => setConnectionState("Demo-Modus"));
    socket.addEventListener("error", () => setConnectionState("Demo-Modus"));

    return () => socket.close();
  }, [selectedSymbol]);

  const refreshPortfolio = async () => {
    try {
      setPortfolio(await fetchPortfolio());
    } catch (error) {
      console.error(error);
    }
  };

  const handleLoadAiKeys = async () => {
    try {
      const loadedKeys = await fetchAiProviderKeys(adminToken.trim());
      setAiKeys(loadedKeys);
      setAiSettingsMessage("AI Settings geladen");
    } catch (error) {
      console.error(error);
      setAiSettingsMessage(error instanceof Error ? error.message : "AI Settings konnten nicht geladen werden");
    }
  };

  const handleRunAiAnalysis = async (provider: AiProvider, prompt: string) => {
    try {
      setAiAnalysisMessage("AI analysiert ...");
      const result = await runAiAnalysis({ provider, prompt, symbol: selectedSymbol }, adminToken.trim());
      setAiAnalysis(result);
      setAiAnalysisMessage(`${provider} Analyse abgeschlossen`);
    } catch (error) {
      console.error(error);
      setAiAnalysis(null);
      setAiAnalysisMessage(error instanceof Error ? error.message : "AI Analyse fehlgeschlagen");
    }
  };

  const handleSaveAiKey = async (provider: AiProvider, apiKey: string) => {
    try {
      const savedKey = await saveAiProviderKey(provider, apiKey, adminToken.trim());
      setAiKeys((currentKeys) => {
        const exists = currentKeys.some((key) => key.provider === provider);
        return exists ? currentKeys.map((key) => (key.provider === provider ? savedKey : key)) : [...currentKeys, savedKey];
      });
      setAiSettingsMessage(`${provider} API-Key gespeichert`);
    } catch (error) {
      console.error(error);
      setAiSettingsMessage(error instanceof Error ? error.message : "API-Key konnte nicht gespeichert werden");
    }
  };

  const handleDeleteAiKey = async (provider: AiProvider) => {
    try {
      const deletedKey = await deleteAiProviderKey(provider, adminToken.trim());
      setAiKeys((currentKeys) => {
        const exists = currentKeys.some((key) => key.provider === provider);
        return exists ? currentKeys.map((key) => (key.provider === provider ? deletedKey : key)) : [...currentKeys, deletedKey];
      });
      setAiSettingsMessage(`${provider} API-Key entfernt`);
    } catch (error) {
      console.error(error);
      setAiSettingsMessage(error instanceof Error ? error.message : "API-Key konnte nicht entfernt werden");
    }
  };

  const handleCreateOrder = async (side: OrderSide, quantity: number, orderType: OrderType, limitPrice?: number) => {
    const optimisticTrade: Trade = {
      id: crypto.randomUUID(),
      symbol: selectedSymbol,
      side,
      price: orderType === "limit" && limitPrice ? limitPrice : livePrice,
      quantity,
      timestamp: "wird gesendet ...",
      order_type: orderType,
      limit_price: limitPrice,
    };

    setTrades((currentTrades) => [optimisticTrade, ...currentTrades].slice(0, 25));

    try {
      const savedOrder = await createOrder({ symbol: selectedSymbol, side, order_type: orderType, price: livePrice, quantity, limit_price: limitPrice });
      setTrades((currentTrades) => {
        const withoutOptimisticTrade = currentTrades.filter((trade) => trade.id !== optimisticTrade.id);
        return savedOrder.status === "filled" ? [savedOrder, ...withoutOptimisticTrade].slice(0, 25) : withoutOptimisticTrade;
      });
      setOrders((currentOrders) => [savedOrder, ...currentOrders].slice(0, 50));
      setApiState(savedOrder.status === "filled" ? "Order gefüllt" : savedOrder.status === "pending" ? "Limit wartet" : "Order abgelehnt");
      setOrderMessage(savedOrder.message ?? "Order verarbeitet");
      if (savedOrder.status === "filled") {
        await refreshPortfolio();
      }
    } catch (error) {
      console.error(error);
      setTrades((currentTrades) => currentTrades.filter((trade) => trade.id !== optimisticTrade.id));
      setApiState("Order abgelehnt");
      setOrderMessage(error instanceof Error ? error.message : "Order konnte nicht gespeichert werden");
    }
  };

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top_left,rgba(22,199,132,0.14),transparent_34%),#030712] p-4 text-slate-100 md:p-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <header className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-white/[0.03] p-6 shadow-glow backdrop-blur md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-sm uppercase tracking-[0.35em] text-profit">Realtime Trading Desk</p>
            <h1 className="mt-3 text-3xl font-semibold md:text-5xl">Professionelles Market Dashboard</h1>
            <p className="mt-3 max-w-2xl text-slate-400">Next.js 15 Frontend, FastAPI Backend, WebSockets, PostgreSQL, Redis und TradingView Lightweight Charts.</p>
          </div>
          <div className="rounded-2xl border border-profit/30 bg-profit/10 px-5 py-4 text-right">
            <p className="text-sm text-slate-400">{connectionState} · {apiState}</p>
            <p className="text-3xl font-bold text-profit">{formatCurrency(livePrice)}</p>
          </div>
        </header>

        <section className="grid gap-4 md:grid-cols-4">
          {marketTickers.map((ticker) => (
            <button
              key={ticker.symbol}
              className={clsx(
                "rounded-2xl border p-4 text-left transition hover:border-profit/50 hover:bg-white/[0.06]",
                selectedSymbol === ticker.symbol ? "border-profit/60 bg-profit/10" : "border-white/10 bg-white/[0.03]",
              )}
              onClick={() => {
                setSelectedSymbol(ticker.symbol);
                setLivePrice(ticker.price);
              }}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold">{ticker.symbol}</span>
                <span className={ticker.change >= 0 ? "text-profit" : "text-loss"}>{ticker.changePercent.toFixed(2)}%</span>
              </div>
              <p className="mt-2 text-sm text-slate-400">{ticker.name}</p>
              <p className="mt-4 text-2xl font-bold">{formatCurrency(ticker.price)}</p>
              <p className="mt-1 text-xs text-slate-500">Volumen {ticker.volume}</p>
            </button>
          ))}
        </section>

        <section className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-6">
            <PortfolioPanel portfolio={portfolio} />
            <div className="rounded-3xl border border-white/10 bg-surface-900 p-4 shadow-2xl">
              <div className="mb-4 flex items-center justify-between px-2">
                <div>
                  <h2 className="text-xl font-semibold">{selectedTicker.symbol} Chart</h2>
                  <p className="text-sm text-slate-400">1-Minuten Candles · {chartState}</p>
                </div>
                <span className={selectedTicker.change >= 0 ? "text-profit" : "text-loss"}>{selectedTicker.change >= 0 ? "+" : ""}{selectedTicker.change.toFixed(2)}</span>
              </div>
              <TradingChart candles={candles} />
            </div>
          </div>

          <aside className="space-y-6">
            <AdminAiSettings keys={aiKeys} adminToken={adminToken} statusMessage={aiSettingsMessage} onAdminTokenChange={handleAdminTokenChange} onLoadKeys={handleLoadAiKeys} onSaveKey={handleSaveAiKey} onDeleteKey={handleDeleteAiKey} />
            <AiAnalysisPanel keys={aiKeys} hasAdminToken={adminToken.trim().length > 0} selectedSymbol={selectedSymbol} statusMessage={aiAnalysisMessage} analysis={aiAnalysis} onAnalyze={handleRunAiAnalysis} />
            <OrderTicket symbol={selectedSymbol} price={livePrice} statusMessage={orderMessage} onCreateOrder={handleCreateOrder} />
            <TradeTape trades={trades} />
            <OrderHistory orders={orders} />
          </aside>
        </section>
      </div>
    </main>
  );
}


const aiProviderLabels: Record<AiProvider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  deepseek: "DeepSeek",
};

function AdminAiSettings({
  keys,
  adminToken,
  statusMessage,
  onAdminTokenChange,
  onLoadKeys,
  onSaveKey,
  onDeleteKey,
}: {
  keys: AiProviderKey[];
  adminToken: string;
  statusMessage: string;
  onAdminTokenChange: (token: string) => void;
  onLoadKeys: () => Promise<void>;
  onSaveKey: (provider: AiProvider, apiKey: string) => Promise<void>;
  onDeleteKey: (provider: AiProvider) => Promise<void>;
}) {
  const providers: AiProvider[] = ["openai", "anthropic", "deepseek"];
  const [selectedProvider, setSelectedProvider] = useState<AiProvider>("openai");
  const [apiKey, setApiKey] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const selectedKey = keys.find((key) => key.provider === selectedProvider);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (apiKey.trim().length < 8) {
      return;
    }

    setIsSaving(true);
    await onSaveKey(selectedProvider, apiKey.trim());
    setApiKey("");
    setIsSaving(false);
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    await onDeleteKey(selectedProvider);
    setIsDeleting(false);
  };

  return (
    <form className="rounded-3xl border border-white/10 bg-white/[0.03] p-5" onSubmit={handleSubmit}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-slate-500">Admin</p>
          <h2 className="mt-1 text-xl font-semibold">AI Engine Keys</h2>
        </div>
        <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-400">{statusMessage}</span>
      </div>

      <label className="mt-5 block text-sm text-slate-400" htmlFor="admin-token">Admin Token</label>
      <div className="mt-2 flex gap-2">
        <input
          id="admin-token"
          type="password"
          value={adminToken}
          placeholder="change-me-admin-token"
          onChange={(event) => onAdminTokenChange(event.target.value)}
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-surface-950 px-4 py-3 text-slate-100 outline-none focus:border-profit"
        />
        <button type="button" disabled={!adminToken} onClick={onLoadKeys} className="rounded-xl border border-white/10 px-4 py-3 text-sm font-semibold text-slate-200 disabled:cursor-not-allowed disabled:opacity-50">Status</button>
      </div>

      <label className="mt-5 block text-sm text-slate-400" htmlFor="ai-provider">Provider</label>
      <select
        id="ai-provider"
        value={selectedProvider}
        onChange={(event) => setSelectedProvider(event.target.value as AiProvider)}
        className="mt-2 w-full rounded-xl border border-white/10 bg-surface-950 px-4 py-3 text-slate-100 outline-none focus:border-profit"
      >
        {providers.map((provider) => (
          <option key={provider} value={provider}>{aiProviderLabels[provider]}</option>
        ))}
      </select>

      <label className="mt-4 block text-sm text-slate-400" htmlFor="ai-key">API Key</label>
      <input
        id="ai-key"
        type="password"
        value={apiKey}
        placeholder={selectedKey?.masked_key ?? "sk-..."}
        onChange={(event) => setApiKey(event.target.value)}
        className="mt-2 w-full rounded-xl border border-white/10 bg-surface-950 px-4 py-3 text-slate-100 outline-none focus:border-profit"
      />

      <div className="mt-4 space-y-2 rounded-2xl bg-surface-950/70 p-3 text-sm text-slate-400">
        {providers.map((provider) => {
          const providerKey = keys.find((key) => key.provider === provider);
          return (
            <div key={provider} className="flex items-center justify-between gap-3">
              <span>{aiProviderLabels[provider]}</span>
              <span className={providerKey?.configured ? "text-profit" : "text-slate-500"}>
                {providerKey?.configured ? providerKey.masked_key : "nicht gesetzt"}
              </span>
            </div>
          );
        })}
      </div>

      <p className="mt-4 text-xs text-slate-500">Keys werden serverseitig verschlüsselt gespeichert und im Frontend nur maskiert angezeigt.</p>
      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        <button disabled={isSaving || !adminToken.trim() || apiKey.trim().length < 8} className="rounded-xl border border-profit/40 bg-profit/10 px-4 py-3 font-semibold text-profit disabled:cursor-not-allowed disabled:opacity-60">
          {isSaving ? "Key wird gespeichert ..." : `${aiProviderLabels[selectedProvider]} Key speichern`}
        </button>
        <button type="button" disabled={isDeleting || !adminToken.trim() || !selectedKey?.configured} onClick={handleDelete} className="rounded-xl border border-loss/40 bg-loss/10 px-4 py-3 font-semibold text-loss disabled:cursor-not-allowed disabled:opacity-60">
          {isDeleting ? "Key wird entfernt ..." : "Key entfernen"}
        </button>
      </div>
    </form>
  );
}


function AiAnalysisPanel({
  keys,
  hasAdminToken,
  selectedSymbol,
  statusMessage,
  analysis,
  onAnalyze,
}: {
  keys: AiProviderKey[];
  hasAdminToken: boolean;
  selectedSymbol: string;
  statusMessage: string;
  analysis: AiAnalysisResponse | null;
  onAnalyze: (provider: AiProvider, prompt: string) => Promise<void>;
}) {
  const configuredProviders = keys.filter((key) => key.configured).map((key) => key.provider);
  const providers: AiProvider[] = configuredProviders.length > 0 ? configuredProviders : ["openai", "anthropic", "deepseek"];
  const [provider, setProvider] = useState<AiProvider>(providers[0] ?? "openai");
  const [prompt, setPrompt] = useState(`Analysiere ${selectedSymbol}: Trend, Risiko, mögliche Setups und worauf ich achten sollte.`);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  useEffect(() => {
    if (!providers.includes(provider)) {
      setProvider(providers[0] ?? "openai");
    }
  }, [provider, providers]);

  useEffect(() => {
    setPrompt(`Analysiere ${selectedSymbol}: Trend, Risiko, mögliche Setups und worauf ich achten sollte.`);
  }, [selectedSymbol]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (prompt.trim().length < 8) {
      return;
    }

    setIsAnalyzing(true);
    await onAnalyze(provider, prompt.trim());
    setIsAnalyzing(false);
  };

  return (
    <form className="rounded-3xl border border-white/10 bg-white/[0.03] p-5" onSubmit={handleSubmit}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-profit">AI Copilot</p>
          <h2 className="mt-1 text-xl font-semibold">Trading Analyse</h2>
        </div>
        <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-400">{statusMessage}</span>
      </div>

      <label className="mt-5 block text-sm text-slate-400" htmlFor="analysis-provider">Provider</label>
      <select
        id="analysis-provider"
        value={provider}
        onChange={(event) => setProvider(event.target.value as AiProvider)}
        className="mt-2 w-full rounded-xl border border-white/10 bg-surface-950 px-4 py-3 text-slate-100 outline-none focus:border-profit"
      >
        {providers.map((item) => (
          <option key={item} value={item}>{aiProviderLabels[item]}</option>
        ))}
      </select>

      {!hasAdminToken && <p className="mt-3 text-xs text-loss">Bitte zuerst Admin Token im AI Engine Keys Panel eintragen.</p>}

      <label className="mt-4 block text-sm text-slate-400" htmlFor="analysis-prompt">Prompt</label>
      <textarea
        id="analysis-prompt"
        value={prompt}
        rows={4}
        onChange={(event) => setPrompt(event.target.value)}
        className="mt-2 w-full resize-none rounded-xl border border-white/10 bg-surface-950 px-4 py-3 text-slate-100 outline-none focus:border-profit"
      />

      <button disabled={isAnalyzing || !hasAdminToken || prompt.trim().length < 8} className="mt-5 w-full rounded-xl border border-profit/40 bg-profit/10 px-4 py-3 font-semibold text-profit disabled:cursor-not-allowed disabled:opacity-60">
        {isAnalyzing ? "Analyse läuft ..." : "AI Analyse starten"}
      </button>

      {analysis && (
        <div className="mt-5 rounded-2xl border border-white/10 bg-surface-950/70 p-4">
          <div className="flex items-center justify-between gap-3 text-xs uppercase tracking-wide text-slate-500">
            <span>{aiProviderLabels[analysis.provider]}</span>
            <span>{analysis.model}</span>
          </div>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-200">{analysis.output}</p>
        </div>
      )}
    </form>
  );
}

function PortfolioPanel({ portfolio }: { portfolio: PortfolioSummary }) {
  const pnlClassName = portfolio.day_pnl >= 0 ? "text-profit" : "text-loss";

  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="text-sm uppercase tracking-[0.25em] text-slate-500">Portfolio</p>
          <h2 className="mt-2 text-3xl font-semibold">{formatCurrency(portfolio.equity)}</h2>
          <p className={clsx("mt-1 text-sm font-medium", pnlClassName)}>
            {portfolio.day_pnl >= 0 ? "+" : ""}{formatCurrency(portfolio.day_pnl)} · {portfolio.day_pnl_percent.toFixed(2)}%
          </p>
        </div>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <Metric label="Cash" value={formatCurrency(portfolio.cash)} />
          <Metric label="Buying Power" value={formatCurrency(portfolio.buying_power)} />
        </div>
      </div>

      <div className="mt-5 overflow-hidden rounded-2xl border border-white/10">
        <div className="grid grid-cols-[1fr_1fr_1fr] bg-surface-950/80 px-4 py-3 text-xs uppercase tracking-wide text-slate-500 md:grid-cols-[1fr_1fr_1fr_1fr_1fr]">
          <span>Symbol</span>
          <span>Menge</span>
          <span className="hidden md:block">Ø Einstieg</span>
          <span className="hidden md:block">Marktwert</span>
          <span className="text-right">PnL</span>
        </div>
        {portfolio.positions.length === 0 ? (
          <p className="px-4 py-6 text-sm text-slate-400">Noch keine offenen Positionen. Speichere eine Buy-Order, um dein Portfolio aufzubauen.</p>
        ) : (
          portfolio.positions.map((position) => (
            <div key={position.symbol} className="grid grid-cols-[1fr_1fr_1fr] items-center border-t border-white/10 px-4 py-3 text-sm md:grid-cols-[1fr_1fr_1fr_1fr_1fr]">
              <span className="font-semibold">{position.symbol}</span>
              <span>{formatNumber(position.quantity)}</span>
              <span className="hidden md:block">{formatCurrency(position.average_entry)}</span>
              <span className="hidden md:block">{formatCurrency(position.market_value)}</span>
              <span className={clsx("text-right font-medium", position.unrealized_pnl >= 0 ? "text-profit" : "text-loss")}>
                {position.unrealized_pnl >= 0 ? "+" : ""}{formatCurrency(position.unrealized_pnl)}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface-950/70 px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 font-semibold text-slate-100">{value}</p>
    </div>
  );
}

type OrderTicketProps = {
  symbol: string;
  price: number;
  statusMessage: string;
  onCreateOrder: (side: OrderSide, quantity: number, orderType: OrderType, limitPrice?: number) => Promise<void>;
};

function OrderTicket({ symbol, price, statusMessage, onCreateOrder }: OrderTicketProps) {
  const [side, setSide] = useState<OrderSide>("buy");
  const [orderType, setOrderType] = useState<OrderType>("market");
  const [quantity, setQuantity] = useState("0.10");
  const [limitPrice, setLimitPrice] = useState(price.toFixed(2));
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (orderType === "market") {
      setLimitPrice(price.toFixed(2));
    }
  }, [orderType, price]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedQuantity = Number(quantity);
    const parsedLimitPrice = Number(limitPrice);

    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      return;
    }

    if (orderType === "limit" && (!Number.isFinite(parsedLimitPrice) || parsedLimitPrice <= 0)) {
      return;
    }

    setIsSubmitting(true);
    await onCreateOrder(side, parsedQuantity, orderType, orderType === "limit" ? parsedLimitPrice : undefined);
    setIsSubmitting(false);
  };

  return (
    <form className="rounded-3xl border border-white/10 bg-white/[0.03] p-5" onSubmit={handleSubmit}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Order Ticket</h2>
        <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-400">{statusMessage}</span>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button type="button" className={clsx("rounded-xl px-4 py-3 font-semibold", side === "buy" ? "bg-profit text-surface-950" : "bg-surface-950 text-profit")} onClick={() => setSide("buy")}>Buy</button>
        <button type="button" className={clsx("rounded-xl px-4 py-3 font-semibold", side === "sell" ? "bg-loss text-white" : "bg-surface-950 text-loss")} onClick={() => setSide("sell")}>Sell</button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <button type="button" className={clsx("rounded-xl px-4 py-3 font-semibold", orderType === "market" ? "bg-white text-surface-950" : "bg-surface-950 text-slate-300")} onClick={() => setOrderType("market")}>Market</button>
        <button type="button" className={clsx("rounded-xl px-4 py-3 font-semibold", orderType === "limit" ? "bg-white text-surface-950" : "bg-surface-950 text-slate-300")} onClick={() => setOrderType("limit")}>Limit</button>
      </div>
      <label className="mt-5 block text-sm text-slate-400" htmlFor="symbol">Symbol</label>
      <input id="symbol" value={symbol} readOnly className="mt-2 w-full rounded-xl border border-white/10 bg-surface-950 px-4 py-3 text-slate-100" />
      <label className="mt-4 block text-sm text-slate-400" htmlFor="quantity">Menge</label>
      <input
        id="quantity"
        inputMode="decimal"
        min="0.0001"
        step="0.0001"
        type="number"
        value={quantity}
        onChange={(event) => setQuantity(event.target.value)}
        className="mt-2 w-full rounded-xl border border-white/10 bg-surface-950 px-4 py-3 text-slate-100 outline-none focus:border-profit"
      />
      {orderType === "limit" && (
        <>
          <label className="mt-4 block text-sm text-slate-400" htmlFor="limit-price">Limit Preis</label>
          <input
            id="limit-price"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            type="number"
            value={limitPrice}
            onChange={(event) => setLimitPrice(event.target.value)}
            className="mt-2 w-full rounded-xl border border-white/10 bg-surface-950 px-4 py-3 text-slate-100 outline-none focus:border-profit"
          />
        </>
      )}
      <div className="mt-4 rounded-xl bg-surface-950/70 p-3 text-sm text-slate-400">
        Geschätzter Gegenwert: <span className="font-semibold text-slate-100">{formatCurrency((Number(quantity) || 0) * (orderType === "limit" ? Number(limitPrice) || price : price))}</span>
      </div>
      <button disabled={isSubmitting} className="mt-5 w-full rounded-xl border border-profit/40 bg-profit/10 px-4 py-3 font-semibold text-profit disabled:cursor-not-allowed disabled:opacity-60">
        {isSubmitting ? "Order wird gesendet ..." : "Order speichern"}
      </button>
    </form>
  );
}


function OrderHistory({ orders }: { orders: Trade[] }) {
  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
      <h2 className="text-xl font-semibold">Order History</h2>
      <div className="mt-4 space-y-3">
        {orders.length === 0 ? (
          <p className="rounded-2xl bg-surface-950/70 p-4 text-sm text-slate-400">Noch keine gespeicherten Orders. Filled, Pending und Rejected Orders erscheinen hier nach dem Submit.</p>
        ) : (
          orders.slice(0, 8).map((order) => (
            <div key={order.id} className="rounded-2xl bg-surface-950/70 p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium">{order.symbol}</p>
                  <p className="text-xs text-slate-500">{order.timestamp}</p>
                </div>
                <span className={clsx("rounded-full px-3 py-1 text-xs font-semibold", (order.status ?? "filled") === "filled" ? "bg-profit/10 text-profit" : (order.status ?? "filled") === "pending" ? "bg-amber-500/10 text-amber-300" : "bg-loss/10 text-loss")}>
                  {(order.status ?? "filled").toUpperCase()}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2 text-xs text-slate-400">
                <span>{order.side.toUpperCase()} {order.quantity}</span>
                <span>{(order.order_type ?? "market").toUpperCase()}</span>
                <span>{formatCurrency(order.limit_price ?? order.price)}</span>
                <span className="text-right">{formatCurrency(order.notional ?? order.price * order.quantity)}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function TradeTape({ trades }: { trades: Trade[] }) {
  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
      <h2 className="text-xl font-semibold">Live Trades</h2>
      <div className="mt-4 space-y-3">
        {trades.map((trade) => (
          <div key={trade.id} className="flex items-center justify-between rounded-2xl bg-surface-950/70 p-3">
            <div>
              <p className="font-medium">{trade.symbol}</p>
              <p className="text-xs text-slate-500">{trade.timestamp}</p>
            </div>
            <div className="text-right">
              <p className={trade.side === "buy" ? "text-profit" : "text-loss"}>{trade.side.toUpperCase()} {trade.quantity}</p>
              <p className="text-sm text-slate-400">{formatCurrency(trade.price)}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

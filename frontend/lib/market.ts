import type { Candle, Ticker, Trade } from "./types";

const startTime = Date.UTC(2026, 4, 14, 9, 30, 0) / 1000;

const wave = (index: number, amplitude: number) => Math.sin(index * 1.618) * amplitude;

export const initialCandles: Candle[] = Array.from({ length: 80 }, (_, index) => {
  const base = 67400 + Math.sin(index / 4) * 850 + index * 18;
  const open = base + Math.sin(index) * 160;
  const close = base + Math.cos(index / 2) * 190;
  return {
    time: new Date((startTime + index * 60) * 1000).toISOString(),
    open: Number(open.toFixed(2)),
    high: Number((Math.max(open, close) + 220 + Math.abs(wave(index, 80))).toFixed(2)),
    low: Number((Math.min(open, close) - 220 - Math.abs(wave(index + 11, 80))).toFixed(2)),
    close: Number(close.toFixed(2)),
    volume: Math.round(35 + Math.abs(wave(index + 5, 45))),
  };
});

export const tickers: Ticker[] = [
  { symbol: "BTC/USD", name: "Bitcoin", price: 68942.12, change: 892.1, changePercent: 1.31, volume: "18.2B" },
  { symbol: "ETH/USD", name: "Ethereum", price: 3488.41, change: -34.28, changePercent: -0.97, volume: "9.7B" },
  { symbol: "SOL/USD", name: "Solana", price: 178.22, change: 6.73, changePercent: 3.92, volume: "2.1B" },
  { symbol: "NVDA", name: "NVIDIA", price: 921.55, change: 11.42, changePercent: 1.25, volume: "48.4M" },
];

export const recentTrades: Trade[] = [
  { id: "T-1048", symbol: "BTC/USD", side: "buy", price: 68942.12, quantity: 0.42, timestamp: "gerade eben" },
  { id: "T-1047", symbol: "ETH/USD", side: "sell", price: 3488.41, quantity: 2.1, timestamp: "vor 21s" },
  { id: "T-1046", symbol: "SOL/USD", side: "buy", price: 178.22, quantity: 34, timestamp: "vor 44s" },
  { id: "T-1045", symbol: "NVDA", side: "buy", price: 921.55, quantity: 8, timestamp: "vor 1m" },
];

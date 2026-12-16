import {
  BlackRodCandle,
  BlackRodTimeframeInput,
  runBlackRodMultiTimeframeEngine,
} from "./engine";

export interface BacktestRequest {
  timeframes: BlackRodTimeframeInput[];
  dailyCandles?: BlackRodCandle[];
  weeklyCandles?: BlackRodCandle[];
  startingBalance?: number;
  riskPercent?: number;
  spread?: number;
}

export interface BacktestTrade {
  index: number;
  time: string;
  direction: "BULLISH" | "BEARISH";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  exit: number;
  outcome: "WIN" | "LOSS" | "OPEN";
  rMultiple: number;
}

export interface BacktestResult {
  trades: BacktestTrade[];
  summary: {
    candlesProcessed: number;
    tradesTaken: number;
    wins: number;
    losses: number;
    winRate: number;
    totalR: number;
    startingBalance: number;
    endingBalance: number;
  };
}

function assertCandles(candles: BlackRodCandle[], label: string): void {
  if (!Array.isArray(candles) || candles.length < 2) {
    throw new Error(`${label} must contain at least two candles.`);
  }
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    if (!c || !c.datetime || !Number.isFinite(Date.parse(c.datetime)) ||
      ![c.open, c.high, c.low, c.close].every(Number.isFinite) ||
      c.high < c.low || c.high < Math.max(c.open, c.close) ||
      c.low > Math.min(c.open, c.close)) {
      throw new Error(`Invalid OHLC candle in ${label} at index ${i}.`);
    }
    if (i > 0 && Date.parse(c.datetime) <= Date.parse(candles[i - 1].datetime)) {
      throw new Error(`${label} must be strictly chronological; duplicate or out-of-order timestamp at index ${i}.`);
    }
  }
}

/**
 * Chronological historical replay. Each engine evaluation receives only candles
 * available up to that evaluation point. The following candle is used to model
 * execution, preventing the signal candle's future data from being used.
 * A candle touching both stop and target is conservatively counted as a loss.
 */
export function runHistoricalBacktest(request: BacktestRequest): BacktestResult {
  if (!request || !Array.isArray(request.timeframes) || request.timeframes.length === 0) {
    throw new Error("At least one timeframe is required for backtesting.");
  }
  const primary = request.timeframes[0];
  if (!primary || !primary.timeframe) throw new Error("Primary timeframe is required.");
  assertCandles(primary.candles, `${primary.timeframe} candles`);

  const startingBalance = request.startingBalance ?? 10000;
  const riskPercent = request.riskPercent ?? 1;
  const spread = request.spread ?? 0;
  if (!Number.isFinite(startingBalance) || startingBalance <= 0) throw new Error("startingBalance must be positive.");
  if (!Number.isFinite(riskPercent) || riskPercent <= 0 || riskPercent > 100) throw new Error("riskPercent must be greater than 0 and at most 100.");
  if (!Number.isFinite(spread) || spread < 0) throw new Error("spread cannot be negative.");

  const candles = primary.candles;
  const trades: BacktestTrade[] = [];
  let balance = startingBalance;
  let index = 0;

  // Begin only when enough history exists for the engine's structural analysis.
  for (let end = 50; end < candles.length - 1; end += 1) {
    const visiblePrimary = candles.slice(0, end + 1);
    const visibleTimeframes = request.timeframes.map((tf, tfIndex) => ({
      timeframe: tf.timeframe,
      // Higher timeframe data is also truncated at its last timestamp no later
      // than the primary evaluation timestamp.
      candles: tfIndex === 0 ? visiblePrimary : tf.candles.filter(
        (c) => Date.parse(c.datetime) <= Date.parse(candles[end].datetime)
      ),
    })).filter((tf) => tf.candles.length >= 2);

    try {
      const result = runBlackRodMultiTimeframeEngine(
        candles[end].close,
        visibleTimeframes,
        (request.dailyCandles ?? []).filter((c) => Date.parse(c.datetime) <= Date.parse(candles[end].datetime)),
        (request.weeklyCandles ?? []).filter((c) => Date.parse(c.datetime) <= Date.parse(candles[end].datetime)),
      );
      const validation = result.finalValidation;
      if (!validation.valid || !["BULLISH", "BEARISH"].includes(validation.direction)) continue;
      const entry = validation.levels.entry;
      const stop = validation.levels.stopLoss;
      const target = validation.levels.takeProfit1;
      if (![entry, stop, target].every((v) => typeof v === "number" && Number.isFinite(v))) continue;
      const next = candles[end + 1];
      const bullish = validation.direction === "BULLISH";
      const risk = Math.abs((entry as number) - (stop as number));
      if (risk <= 0) continue;
      const adjustedEntry = (entry as number) + (bullish ? spread : -spread);
      const stopHit = bullish ? next.low <= (stop as number) : next.high >= (stop as number);
      const targetHit = bullish ? next.high >= (target as number) : next.low <= (target as number);
      let outcome: BacktestTrade["outcome"] = "OPEN";
      let exit = next.close;
      let rMultiple = 0;
      if (stopHit && targetHit) {
        outcome = "LOSS";
        exit = stop as number;
        rMultiple = -1;
      } else if (stopHit) {
        outcome = "LOSS";
        exit = stop as number;
        rMultiple = -1;
      } else if (targetHit) {
        outcome = "WIN";
        exit = target as number;
        rMultiple = Math.abs((target as number) - adjustedEntry) / risk;
      }
      if (outcome === "OPEN") continue;
      const riskAmount = balance * (riskPercent / 100);
      balance += riskAmount * rMultiple;
      trades.push({
        index: index++, time: next.datetime, direction: validation.direction as BacktestTrade["direction"],
        entry: adjustedEntry, stopLoss: stop as number, takeProfit: target as number,
        exit, outcome, rMultiple,
      });
      // One position at a time: skip the candle used to resolve this trade.
      end += 1;
    } catch {
      // Insufficient/invalid intermediate higher-timeframe history means no signal.
      continue;
    }
  }

  const wins = trades.filter((t) => t.outcome === "WIN").length;
  const losses = trades.filter((t) => t.outcome === "LOSS").length;
  const totalR = trades.reduce((sum, t) => sum + t.rMultiple, 0);
  return {
    trades,
    summary: {
      candlesProcessed: candles.length,
      tradesTaken: trades.length,
      wins,
      losses,
      winRate: trades.length ? (wins / trades.length) * 100 : 0,
      totalR,
      startingBalance,
      endingBalance: balance,
    },
  };
}

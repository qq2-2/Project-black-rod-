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

const MIN_HISTORY = 50;

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

function timestamp(candle: BlackRodCandle): number {
  return Date.parse(candle.datetime);
}

/**
 * Supports common timeframe formats:
 * 1m, 5m, 15m, 1h, 4h, 1d, 1w,
 * M15, H1, D1, W1.
 */
function timeframeDurationMs(timeframe: string): number {
  const value = timeframe.trim().toLowerCase();

  const aliases: Record<string, number> = {
    d: DAY_MS,
    daily: DAY_MS,
    day: DAY_MS,
    w: WEEK_MS,
    weekly: WEEK_MS,
    week: WEEK_MS,
  };

  if (aliases[value]) return aliases[value];

  const suffixMatch = value.match(
    /^(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks)$/
  );

  const prefixMatch = value.match(/^([mhdw])(\d+)$/);

  let amount: number;
  let unit: string;

  if (suffixMatch) {
    amount = Number(suffixMatch[1]);
    unit = suffixMatch[2];
  } else if (prefixMatch) {
    unit = prefixMatch[1];
    amount = Number(prefixMatch[2]);
  } else {
    throw new Error(
      `Unsupported timeframe "${timeframe}". Use formats such as 15m, 1h, 4h, 1d or 1w.`
    );
  }

  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`Invalid timeframe: ${timeframe}.`);
  }

  if (unit.startsWith("m")) return amount * 60 * 1000;
  if (unit.startsWith("h")) return amount * 60 * 60 * 1000;
  if (unit.startsWith("d")) return amount * DAY_MS;
  if (unit.startsWith("w")) return amount * WEEK_MS;

  throw new Error(`Unsupported timeframe: ${timeframe}.`);
}

function assertCandles(
  candles: BlackRodCandle[],
  label: string
): void {
  if (!Array.isArray(candles) || candles.length < 2) {
    throw new Error(
      `${label} must contain at least two candles.`
    );
  }

  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i];

    if (
      !candle ||
      typeof candle.datetime !== "string" ||
      !candle.datetime.trim() ||
      !Number.isFinite(timestamp(candle)) ||
      ![
        candle.open,
        candle.high,
        candle.low,
        candle.close,
      ].every(
        (value) =>
          typeof value === "number" &&
          Number.isFinite(value)
      )
    ) {
      throw new Error(
        `Invalid candle data in ${label} at index ${i}.`
      );
    }

    if (
      candle.high < candle.low ||
      candle.high < candle.open ||
      candle.high < candle.close ||
      candle.low > candle.open ||
      candle.low > candle.close
    ) {
      throw new Error(
        `Invalid OHLC candle in ${label} at index ${i}.`
      );
    }

    if (
      i > 0 &&
      timestamp(candle) <= timestamp(candles[i - 1])
    ) {
      throw new Error(
        `${label} must be strictly chronological; duplicate or out-of-order timestamp at index ${i}.`
      );
    }
  }
}

/**
 * Returns only candles whose closing time is at or before
 * the historical evaluation time.
 *
 * Candle datetime is assumed to represent its opening time.
 */
function getClosedCandles(
  candles: BlackRodCandle[],
  durationMs: number,
  evaluationTime: number
): BlackRodCandle[] {
  return candles.filter(
    (candle) =>
      timestamp(candle) + durationMs <= evaluationTime
  );
}

function validateRequest(request: BacktestRequest): void {
  if (
    !request ||
    !Array.isArray(request.timeframes) ||
    request.timeframes.length === 0
  ) {
    throw new Error(
      "At least one timeframe is required."
    );
  }

  request.timeframes.forEach((tf, index) => {
    if (
      !tf ||
      typeof tf.timeframe !== "string" ||
      !tf.timeframe.trim()
    ) {
      throw new Error(
        `Invalid timeframe definition at index ${index}.`
      );
    }

    timeframeDurationMs(tf.timeframe);

    assertCandles(
      tf.candles,
      `${tf.timeframe} candles`
    );
  });

  if (request.dailyCandles !== undefined) {
    assertCandles(
      request.dailyCandles,
      "Daily candles"
    );
  }

  if (request.weeklyCandles !== undefined) {
    assertCandles(
      request.weeklyCandles,
      "Weekly candles"
    );
  }

  const startingBalance = request.startingBalance ?? 10000;
  const riskPercent = request.riskPercent ?? 1;
  const spread = request.spread ?? 0;

  if (
    !Number.isFinite(startingBalance) ||
    startingBalance <= 0
  ) {
    throw new Error(
      "startingBalance must be positive."
    );
  }

  if (
    !Number.isFinite(riskPercent) ||
    riskPercent <= 0 ||
    riskPercent > 100
  ) {
    throw new Error(
      "riskPercent must be greater than 0 and at most 100."
    );
  }

  if (!Number.isFinite(spread) || spread < 0) {
    throw new Error(
      "spread must be a non-negative finite number."
    );
  }
}

/**
 * Spread is interpreted as the full bid-ask spread.
 * Input OHLC prices are assumed to represent midpoint prices.
 */
function getExecutablePrice(
  price: number,
  bullish: boolean,
  isEntry: boolean,
  halfSpread: number
): number {
  if (isEntry) {
    return bullish
      ? price + halfSpread
      : price - halfSpread;
  }

  return bullish
    ? price - halfSpread
    : price + halfSpread;
}

/**
 * Chronological historical replay.
 *
 * - Evaluates signals using completed primary candles.
 * - Uses only fully closed higher-timeframe candles.
 * - Uses only completed daily and weekly candles.
 * - Enters no earlier than the next primary candle.
 * - Models spread on entry and exit.
 * - Uses conservative handling when stop and target
 *   are both touched within one candle.
 * - Holds trades until exit or the end of available data.
 * - Reports unresolved positions as OPEN.
 *
 * This is a bar-based simulation, not tick-level execution.
 */
export function runHistoricalBacktest(
  request: BacktestRequest
): BacktestResult {
  validateRequest(request);

  const primary = request.timeframes[0];
  const candles = primary.candles;

  const primaryDuration = timeframeDurationMs(
    primary.timeframe
  );

  const startingBalance =
    request.startingBalance ?? 10000;

  const riskPercent =
    request.riskPercent ?? 1;

  const spread = request.spread ?? 0;
  const halfSpread = spread / 2;

  const dailyCandles = request.dailyCandles ?? [];
  const weeklyCandles = request.weeklyCandles ?? [];

  const trades: BacktestTrade[] = [];

  let balance = startingBalance;
  let tradeIndex = 0;

  for (
    let end = MIN_HISTORY;
    end < candles.length - 1;
    end += 1
  ) {
    const signalCandle = candles[end];

    // The next candle's opening timestamp marks the
    // earliest point at which the signal can be executed.
    const evaluationTime =
      timestamp(signalCandle) + primaryDuration;

    const visiblePrimary = candles.slice(0, end + 1);

    const visibleTimeframes: BlackRodTimeframeInput[] = [];

    for (let i = 0; i < request.timeframes.length; i += 1) {
      const tf = request.timeframes[i];

      if (i === 0) {
        visibleTimeframes.push({
          timeframe: tf.timeframe,
          candles: visiblePrimary,
        });
        continue;
      }

      const duration = timeframeDurationMs(tf.timeframe);

      const closedCandles = getClosedCandles(
        tf.candles,
        duration,
        evaluationTime
      );

      if (closedCandles.length >= 2) {
        visibleTimeframes.push({
          timeframe: tf.timeframe,
          candles: closedCandles,
        });
      }
    }

    const visibleDaily = getClosedCandles(
      dailyCandles,
      DAY_MS,
      evaluationTime
    );

    const visibleWeekly = getClosedCandles(
      weeklyCandles,
      WEEK_MS,
      evaluationTime
    );

    let result: ReturnType<typeof runBlackRodMultiTimeframeEngine>;

    try {
      result = runBlackRodMultiTimeframeEngine(
        signalCandle.close,
        visibleTimeframes,
        visibleDaily,
        visibleWeekly
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      throw new Error(
        `Backtest engine failed at ${signalCandle.datetime}: ${message}`
      );
    }

    const validation = result.finalValidation;

    if (
      !validation.valid ||
      !["BULLISH", "BEARISH"].includes(
        validation.direction
      )
    ) {
      continue;
    }

    const bullish =
      validation.direction === "BULLISH";

    const rawEntry = validation.levels.entry;
    const rawStop = validation.levels.stopLoss;
    const rawTarget = validation.levels.takeProfit1;

    if (
      ![rawEntry, rawStop, rawTarget].every(
        (value) =>
          typeof value === "number" &&
          Number.isFinite(value)
      )
    ) {
      continue;
    }

    const entry = getExecutablePrice(
      rawEntry as number,
      bullish,
      true,
      halfSpread
    );

    const stopLoss = getExecutablePrice(
      rawStop as number,
      bullish,
      false,
      halfSpread
    );

    const takeProfit = getExecutablePrice(
      rawTarget as number,
      bullish,
      false,
      halfSpread
    );

    // Reject incorrectly oriented trade levels.
    if (
      bullish
        ? !(stopLoss < entry && takeProfit > entry)
        : !(stopLoss > entry && takeProfit < entry)
    ) {
      continue;
    }

    const initialRisk = Math.abs(entry - stopLoss);

    if (!Number.isFinite(initialRisk) || initialRisk <= 0) {
      continue;
    }

    let outcome: BacktestTrade["outcome"] = "OPEN";
    let exit = getExecutablePrice(
      candles[end + 1].close,
      bullish,
      false,
      halfSpread
    );

    let exitTime = candles[end + 1].datetime;

    // Replay every subsequent candle until the position
    // closes or the historical dataset ends.
    let exitIndex = -1;

    for (
      let j = end + 1;
      j < candles.length;
      j += 1
    ) {
      const candle = candles[j];

      // Keep unresolved positions marked to the latest
      // available executable closing price.
      exit = getExecutablePrice(
        candle.close,
        bullish,
        false,
        halfSpread
      );
      exitTime = candle.datetime;

      const executableHigh = bullish
        ? candle.high - halfSpread
        : candle.high + halfSpread;

      const executableLow = bullish
        ? candle.low - halfSpread
        : candle.low + halfSpread;

      const stopHit = bullish
        ? executableLow <= stopLoss
        : executableHigh >= stopLoss;

      const targetHit = bullish
        ? executableHigh >= takeProfit
        : executableLow <= takeProfit;

      if (!stopHit && !targetHit) {
        continue;
      }

      // Conservative assumption: if both levels are
      // touched in the same candle, the stop is hit first.
      if (stopHit) {
        outcome = "LOSS";

        // Model adverse gaps through the stop.
        if (
          bullish
            ? candle.open - halfSpread <= stopLoss
            : candle.open + halfSpread >= stopLoss
        ) {
          exit = getExecutablePrice(
            candle.open,
            bullish,
            false,
            halfSpread
          );
        } else {
          exit = stopLoss;
        }
      } else {
        outcome = "WIN";
        exit = takeProfit;
      }

      exitTime = candle.datetime;
      exitIndex = j;
      break;
    }

    const directionMultiplier = bullish ? 1 : -1;

    const rMultiple =
      (directionMultiplier * (exit - entry)) /
      initialRisk;

    // Realized trades change the account balance.
    // Open positions remain unrealized.
    if (outcome !== "OPEN") {
      const riskAmount =
        balance * (riskPercent / 100);

      balance += riskAmount * rMultiple;
    }

    trades.push({
      index: tradeIndex++,
      time: exitTime,
      direction: validation.direction as
        BacktestTrade["direction"],
      entry,
      stopLoss,
      takeProfit,
      exit,
      outcome,
      rMultiple,
    });

    // No overlapping positions. Resume signal evaluation
    // only after the exit candle has completed.
    if (exitIndex >= 0) {
      end = exitIndex;
    } else {
      // Dataset ended with an unresolved position.
      // Do not open another position after this point.
      break;
    }
  }

  const wins = trades.filter(
    (trade) => trade.outcome === "WIN"
  ).length;

  const losses = trades.filter(
    (trade) => trade.outcome === "LOSS"
  ).length;

  const closedTrades = wins + losses;

  const totalR = trades
    .filter((trade) => trade.outcome !== "OPEN")
    .reduce(
      (sum, trade) => sum + trade.rMultiple,
      0
    );

  return {
    trades,
    summary: {
      candlesProcessed: candles.length,
      tradesTaken: trades.length,
      wins,
      losses,
      winRate: closedTrades
        ? (wins / closedTrades) * 100
        : 0,
      totalR,
      startingBalance,
      endingBalance: balance,
    },
  };
}

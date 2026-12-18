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
  pendingEntryExpiryCandles?: number;
}

export interface BacktestTrade {
  index: number;
  /** Signal candle time; use entryTime/exitTime for execution timestamps. */
  time: string;
  direction: "BULLISH" | "BEARISH";
  /** Executable entry price when filled; planned executable limit while waiting. */
  entry: number;
  stopLoss: number;
  takeProfit: number;
  /** Actual exit price; equals entry for an unfilled setup. */
  exit: number;
  outcome: "WIN" | "LOSS" | "OPEN" | "WAITING" | "EXPIRED" | "INVALIDATED";
  rMultiple: number;
  entryTime?: string;
  exitTime?: string;
  statusReason?: string;
}

export interface BacktestResult {
  trades: BacktestTrade[];
  summary: {
    candlesProcessed: number;
    /** Number of setups that actually entered a position, including OPEN positions. */
    tradesTaken: number;
    pendingEntries: number;
    expiredSetups: number;
    invalidatedSetups: number;
    wins: number;
    losses: number;
    winRate: number;
    totalR: number;
    startingBalance: number;
    endingBalance: number;
  };
}

const MIN_HISTORY = 50;
const DEFAULT_PENDING_ENTRY_EXPIRY_CANDLES = 20;
const MAX_PENDING_ENTRY_EXPIRY_CANDLES = 500;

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

function assertCandles(candles: BlackRodCandle[], label: string): void {
  if (!Array.isArray(candles) || candles.length < 2) {
    throw new Error(`${label} must contain at least two candles.`);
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
      throw new Error(`Invalid candle data in ${label} at index ${i}.`);
    }

    if (
      candle.high < candle.low ||
      candle.high < candle.open ||
      candle.high < candle.close ||
      candle.low > candle.open ||
      candle.low > candle.close
    ) {
      throw new Error(`Invalid OHLC candle in ${label} at index ${i}.`);
    }

    if (i > 0 && timestamp(candle) <= timestamp(candles[i - 1])) {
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
    (candle) => timestamp(candle) + durationMs <= evaluationTime
  );
}

function validateRequest(request: BacktestRequest): void {
  if (
    !request ||
    !Array.isArray(request.timeframes) ||
    request.timeframes.length === 0
  ) {
    throw new Error("At least one timeframe is required.");
  }

  request.timeframes.forEach((tf, index) => {
    if (!tf || typeof tf.timeframe !== "string" || !tf.timeframe.trim()) {
      throw new Error(`Invalid timeframe definition at index ${index}.`);
    }

    timeframeDurationMs(tf.timeframe);
    assertCandles(tf.candles, `${tf.timeframe} candles`);
  });

  if (request.dailyCandles !== undefined) {
    assertCandles(request.dailyCandles, "Daily candles");
  }

  if (request.weeklyCandles !== undefined) {
    assertCandles(request.weeklyCandles, "Weekly candles");
  }

  const startingBalance = request.startingBalance ?? 10000;
  const riskPercent = request.riskPercent ?? 1;
  const spread = request.spread ?? 0;
  const expiry = request.pendingEntryExpiryCandles ??
    DEFAULT_PENDING_ENTRY_EXPIRY_CANDLES;

  if (!Number.isFinite(startingBalance) || startingBalance <= 0) {
    throw new Error("startingBalance must be positive.");
  }

  if (
    !Number.isFinite(riskPercent) ||
    riskPercent <= 0 ||
    riskPercent > 100
  ) {
    throw new Error("riskPercent must be greater than 0 and at most 100.");
  }

  if (!Number.isFinite(spread) || spread < 0) {
    throw new Error("spread must be a non-negative finite number.");
  }

  if (
    !Number.isSafeInteger(expiry) ||
    expiry < 1 ||
    expiry > MAX_PENDING_ENTRY_EXPIRY_CANDLES
  ) {
    throw new Error(
      `pendingEntryExpiryCandles must be an integer from 1 to ${MAX_PENDING_ENTRY_EXPIRY_CANDLES}.`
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
    return bullish ? price + halfSpread : price - halfSpread;
  }

  return bullish ? price - halfSpread : price + halfSpread;
}

function buildVisibleTimeframes(
  request: BacktestRequest,
  primaryEnd: number,
  evaluationTime: number
): BlackRodTimeframeInput[] {
  const visible: BlackRodTimeframeInput[] = [];

  request.timeframes.forEach((tf, index) => {
    if (index === 0) {
      visible.push({
        timeframe: tf.timeframe,
        candles: tf.candles.slice(0, primaryEnd + 1),
      });
      return;
    }

    const duration = timeframeDurationMs(tf.timeframe);
    const closedCandles = getClosedCandles(
      tf.candles,
      duration,
      evaluationTime
    );

    if (closedCandles.length >= 2) {
      visible.push({
        timeframe: tf.timeframe,
        candles: closedCandles,
      });
    }
  });

  return visible;
}

function runEngineAt(
  request: BacktestRequest,
  primaryEnd: number,
  primaryDuration: number
): ReturnType<typeof runBlackRodMultiTimeframeEngine> {
  const primary = request.timeframes[0];
  const signalCandle = primary.candles[primaryEnd];
  const evaluationTime = timestamp(signalCandle) + primaryDuration;

  const visibleTimeframes = buildVisibleTimeframes(
    request,
    primaryEnd,
    evaluationTime
  );

  const visibleDaily = getClosedCandles(
    request.dailyCandles ?? [],
    DAY_MS,
    evaluationTime
  );

  const visibleWeekly = getClosedCandles(
    request.weeklyCandles ?? [],
    WEEK_MS,
    evaluationTime
  );

  return runBlackRodMultiTimeframeEngine(
    signalCandle.close,
    visibleTimeframes,
    visibleDaily,
    visibleWeekly
  );
}

interface TradeLevels {
  bullish: boolean;
  direction: "BULLISH" | "BEARISH";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  initialRisk: number;
}

function getTradeLevels(
  validation: ReturnType<typeof runBlackRodMultiTimeframeEngine>["finalValidation"],
  halfSpread: number
): TradeLevels | null {
  if (
    !validation.valid ||
    !["BULLISH", "BEARISH"].includes(validation.direction)
  ) {
    return null;
  }

  const bullish = validation.direction === "BULLISH";
  const rawEntry = validation.levels.entry;
  const rawStop = validation.levels.stopLoss;
  const rawTarget = validation.levels.takeProfit1;

  if (
    typeof rawEntry !== "number" ||
    !Number.isFinite(rawEntry) ||
    typeof rawStop !== "number" ||
    !Number.isFinite(rawStop) ||
    typeof rawTarget !== "number" ||
    !Number.isFinite(rawTarget)
  ) {
    return null;
  }

  const entry = getExecutablePrice(rawEntry, bullish, true, halfSpread);
  const stopLoss = getExecutablePrice(rawStop, bullish, false, halfSpread);
  const takeProfit = getExecutablePrice(rawTarget, bullish, false, halfSpread);

  if (
    bullish
      ? !(stopLoss < entry && takeProfit > entry)
      : !(stopLoss > entry && takeProfit < entry)
  ) {
    return null;
  }

  const initialRisk = Math.abs(entry - stopLoss);
  if (!Number.isFinite(initialRisk) || initialRisk <= 0) return null;

  return {
    bullish,
    direction: validation.direction as TradeLevels["direction"],
    entry,
    stopLoss,
    takeProfit,
    initialRisk,
  };
}

function entryTouched(candle: BlackRodCandle, levels: TradeLevels, halfSpread: number): boolean {
  const executableHigh = levels.bullish
    ? candle.high + halfSpread
    : candle.high - halfSpread;
  const executableLow = levels.bullish
    ? candle.low + halfSpread
    : candle.low - halfSpread;

  return levels.bullish
    ? executableLow <= levels.entry
    : executableHigh >= levels.entry;
}

function stopTouched(candle: BlackRodCandle, levels: TradeLevels, halfSpread: number): boolean {
  const executableHigh = levels.bullish
    ? candle.high - halfSpread
    : candle.high + halfSpread;
  const executableLow = levels.bullish
    ? candle.low - halfSpread
    : candle.low + halfSpread;

  return levels.bullish
    ? executableLow <= levels.stopLoss
    : executableHigh >= levels.stopLoss;
}

function stopGapAtOpen(
  candle: BlackRodCandle,
  levels: TradeLevels,
  halfSpread: number
): boolean {
  const executableOpen = getExecutablePrice(
    candle.open,
    levels.bullish,
    false,
    halfSpread
  );

  return levels.bullish
    ? executableOpen <= levels.stopLoss
    : executableOpen >= levels.stopLoss;
}

function targetGapAtOpen(
  candle: BlackRodCandle,
  levels: TradeLevels,
  halfSpread: number
): boolean {
  const executableOpen = getExecutablePrice(
    candle.open,
    levels.bullish,
    false,
    halfSpread
  );

  return levels.bullish
    ? executableOpen >= levels.takeProfit
    : executableOpen <= levels.takeProfit;
}

function targetTouched(
  candle: BlackRodCandle,
  levels: TradeLevels,
  halfSpread: number
): boolean {
  const executableHigh = levels.bullish
    ? candle.high - halfSpread
    : candle.high + halfSpread;
  const executableLow = levels.bullish
    ? candle.low - halfSpread
    : candle.low + halfSpread;

  return levels.bullish
    ? executableHigh >= levels.takeProfit
    : executableLow <= levels.takeProfit;
}

function getLimitFillPrice(
  candle: BlackRodCandle,
  levels: TradeLevels,
  halfSpread: number
): number {
  const executableOpen = getExecutablePrice(
    candle.open,
    levels.bullish,
    true,
    halfSpread
  );

  // A favourable opening gap fills at the available opening price,
  // not at a worse requested limit price.
  if (levels.bullish) {
    return executableOpen <= levels.entry ? executableOpen : levels.entry;
  }

  return executableOpen >= levels.entry ? executableOpen : levels.entry;
}

/**
 * Chronological historical replay with pending limit entries.
 *
 * - Evaluates signals using completed primary candles.
 * - Uses only fully closed higher-timeframe, daily and weekly candles.
 * - Places a pending limit entry after a valid signal.
 * - Fills only when subsequent executable price reaches the entry.
 * - Cancels a setup if price gaps beyond its stop before entry,
 *   or if a later completed engine evaluation confirms the opposite direction.
 * - Expires an unfilled setup after the configured candle count.
 * - Uses conservative stop-first handling when stop and target are both
 *   touched within one candle.
 * - Reports end-of-data pending setups as WAITING and open positions as OPEN.
 *
 * This is a bar-based simulation, not tick-level execution. If entry, stop
 * and target are all touched in one candle, exact intrabar ordering is
 * unknowable from OHLC data; the stop-first assumption is conservative.
 */
export function runHistoricalBacktest(request: BacktestRequest): BacktestResult {
  validateRequest(request);

  const primary = request.timeframes[0];
  const candles = primary.candles;
  const primaryDuration = timeframeDurationMs(primary.timeframe);
  const startingBalance = request.startingBalance ?? 10000;
  const riskPercent = request.riskPercent ?? 1;
  const halfSpread = (request.spread ?? 0) / 2;
  const expiryCandles = request.pendingEntryExpiryCandles ??
    DEFAULT_PENDING_ENTRY_EXPIRY_CANDLES;

  const trades: BacktestTrade[] = [];
  let balance = startingBalance;
  let tradeIndex = 0;

  for (let signalIndex = MIN_HISTORY; signalIndex < candles.length - 1; signalIndex += 1) {
    const signalCandle = candles[signalIndex];

    let engineResult: ReturnType<typeof runBlackRodMultiTimeframeEngine>;
    try {
      engineResult = runEngineAt(request, signalIndex, primaryDuration);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Backtest engine failed at ${signalCandle.datetime}: ${message}`
      );
    }

    const levels = getTradeLevels(engineResult.finalValidation, halfSpread);
    if (!levels) continue;

    const pendingLastIndex = Math.min(
      candles.length - 1,
      signalIndex + expiryCandles
    );

    let filledIndex = -1;
    let fillPrice = levels.entry;
    let setupOutcome: BacktestTrade["outcome"] | null = null;
    let setupReason: string | undefined;
    let setupEndIndex = pendingLastIndex;

    // Wait for the limit price. No fill is recorded just because a
    // signal exists; the executable market must actually reach the level.
    for (let pendingIndex = signalIndex + 1; pendingIndex <= pendingLastIndex; pendingIndex += 1) {
      const candle = candles[pendingIndex];

      // A gap through the protective stop before entry invalidates the setup.
      if (stopGapAtOpen(candle, levels, halfSpread)) {
        setupOutcome = "INVALIDATED";
        setupReason = "Price gapped beyond the stop-loss before the entry was filled.";
        setupEndIndex = pendingIndex;
        break;
      }

      // A gap beyond the target means price has already moved through the
      // intended objective without offering the planned limit entry.
      if (targetGapAtOpen(candle, levels, halfSpread)) {
        setupOutcome = "INVALIDATED";
        setupReason = "Price gapped beyond the take-profit before the entry was filled; the setup was missed.";
        setupEndIndex = pendingIndex;
        break;
      }

      if (entryTouched(candle, levels, halfSpread)) {
        filledIndex = pendingIndex;
        fillPrice = getLimitFillPrice(candle, levels, halfSpread);
        setupEndIndex = pendingIndex;
        break;
      }

      // Re-evaluate only after this candle has closed. A confirmed,
      // valid opposite-direction signal invalidates the pending setup.
      if (pendingIndex < candles.length - 1) {
        try {
          const updated = runEngineAt(request, pendingIndex, primaryDuration).finalValidation;
          if (
            updated.valid &&
            updated.direction !== "NEUTRAL" &&
            updated.direction !== levels.direction
          ) {
            setupOutcome = "INVALIDATED";
            setupReason = "A later completed engine evaluation confirmed the opposite direction.";
            setupEndIndex = pendingIndex;
            break;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          throw new Error(
            `Backtest pending-setup validation failed at ${candle.datetime}: ${message}`
          );
        }
      }
    }

    if (filledIndex < 0) {
      if (!setupOutcome) {
        if (pendingLastIndex < signalIndex + expiryCandles) {
          setupOutcome = "WAITING";
          setupReason = "Entry was not reached before the available historical data ended.";
        } else {
          setupOutcome = "EXPIRED";
          setupReason = `Entry was not reached within ${expiryCandles} candles.`;
        }
      }

      trades.push({
        index: tradeIndex++,
        time: signalCandle.datetime,
        direction: levels.direction,
        entry: levels.entry,
        stopLoss: levels.stopLoss,
        takeProfit: levels.takeProfit,
        exit: levels.entry,
        outcome: setupOutcome,
        rMultiple: 0,
        statusReason: setupReason,
      });

      // Do not create overlapping pending setups while this one is active.
      signalIndex = setupEndIndex;
      if (setupOutcome === "WAITING") break;
      continue;
    }

    const entryTime = candles[filledIndex].datetime;
    let outcome: BacktestTrade["outcome"] = "OPEN";
    let exit = getExecutablePrice(
      candles[filledIndex].close,
      levels.bullish,
      false,
      halfSpread
    );
    let exitTime = candles[filledIndex].datetime;
    let exitIndex = -1;

    // Manage the filled trade, including the entry candle. If stop and
    // target are both touched in one bar, conservatively assume stop first.
    for (let j = filledIndex; j < candles.length; j += 1) {
      const candle = candles[j];
      exit = getExecutablePrice(candle.close, levels.bullish, false, halfSpread);
      exitTime = candle.datetime;

      const stopHit = stopTouched(candle, levels, halfSpread);
      const targetHit = targetTouched(candle, levels, halfSpread);

      if (!stopHit && !targetHit) continue;

      if (stopHit) {
        outcome = "LOSS";
        if (j === filledIndex && stopGapAtOpen(candle, levels, halfSpread)) {
          exit = getExecutablePrice(candle.open, levels.bullish, false, halfSpread);
        } else {
          exit = levels.stopLoss;
        }
      } else {
        outcome = "WIN";
        exit = levels.takeProfit;
      }

      exitTime = candle.datetime;
      exitIndex = j;
      break;
    }

    const directionMultiplier = levels.bullish ? 1 : -1;
    const rMultiple =
      (directionMultiplier * (exit - fillPrice)) / levels.initialRisk;

    if (outcome !== "OPEN") {
      const riskAmount = balance * (riskPercent / 100);
      balance += riskAmount * rMultiple;
    }

    trades.push({
      index: tradeIndex++,
      time: signalCandle.datetime,
      direction: levels.direction,
      entry: fillPrice,
      stopLoss: levels.stopLoss,
      takeProfit: levels.takeProfit,
      exit,
      outcome,
      rMultiple,
      entryTime,
      exitTime,
      ...(outcome === "OPEN"
        ? { statusReason: "Entry filled; position remains open at the end of available data." }
        : {}),
    });

    // No overlapping positions. Resume only after the exit candle closes.
    if (exitIndex >= 0) {
      signalIndex = exitIndex;
    } else {
      break;
    }
  }

  const wins = trades.filter((trade) => trade.outcome === "WIN").length;
  const losses = trades.filter((trade) => trade.outcome === "LOSS").length;
  const closedTrades = wins + losses;
  const enteredTrades = trades.filter(
    (trade) =>
      trade.outcome === "WIN" ||
      trade.outcome === "LOSS" ||
      trade.outcome === "OPEN"
  ).length;

  const totalR = trades
    .filter((trade) => trade.outcome === "WIN" || trade.outcome === "LOSS")
    .reduce((sum, trade) => sum + trade.rMultiple, 0);

  return {
    trades,
    summary: {
      candlesProcessed: candles.length,
      tradesTaken: enteredTrades,
      pendingEntries: trades.filter((trade) => trade.outcome === "WAITING").length,
      expiredSetups: trades.filter((trade) => trade.outcome === "EXPIRED").length,
      invalidatedSetups: trades.filter((trade) => trade.outcome === "INVALIDATED").length,
      wins,
      losses,
      winRate: closedTrades ? (wins / closedTrades) * 100 : 0,
      totalR,
      startingBalance,
      endingBalance: balance,
    },
  };
}

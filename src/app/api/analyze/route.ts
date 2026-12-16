
import { NextResponse } from "next/server";
import {
  runBlackRodEngine,
  type BlackRodEngineResult,
} from "@/lib/black-rod/engine";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const GEMINI_MODEL = "gemini-4-hydrogen";
const QWEN_MODEL = "qwen/qwen3.8-27b:free";
const NEMOTRON_MODEL = "nvidia/nemotron-3-ultra-550b-a55b:free";
const MIN_RISK_REWARD = 3.5;
const TWELVE_DATA_CACHE_SECONDS = 60;
const ANALYSIS_DEDUPE_MS = 15_000;
const GEMINI_TIMEOUT_MS = 90_000;
const OPENROUTER_TIMEOUT_MS = 90_000;

let recentAnalysisCache:
  | {
      createdAt: number;
      value: Record<string, unknown>;
    }
  | null = null;

let analysisInFlight:
  | Promise<Record<string, unknown>>
  | null = null;

const FALLBACK_ANALYSIS = {
  verdict: "neutral",
  confidence: 0,
  headline: "AI analysis unavailable",
  reasoning:
    "The Gemini analysis service is currently unavailable. Please try again shortly.",
  keyLevels: [],
  tradePlan: {
    currentPrice: null,
    dailyContext: "Unavailable",
    fourHourContext: "Unavailable",
    oneHourBias: "NEUTRAL",
    fifteenMinuteStructure: "Unavailable",
    fiveMinuteStatus: "Unavailable",
    marketCondition: "Unclear",
    liquidityTarget: null,
    bestAction: "NO TRADE",
    entry: null,
    stopLoss: null,
    tp1: null,
    tp2: null,
    tp3: null,
    riskReward: null,
    confirmationRequired: "Wait for fresh market data and confirmation.",
    invalidation: "No valid setup.",
  },
  generatedAt: new Date().toISOString(),
};

const TIMEFRAMES = [
  { label: "1D", interval: "1day", outputsize: 500 },
  { label: "4H", interval: "4h", outputsize: 800 },
  { label: "1H", interval: "1h", outputsize: 950 },
  { label: "15M", interval: "15min", outputsize: 1200 },
  { label: "5M", interval: "5min", outputsize: 1550 },
] as const;

type Candle = {
  datetime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
};

type MarketDataSet = {
  timeframe: string;
  interval: string;
  count: number;
  candles: Candle[];
};

type KeyLevel = {
  label: string;
  price: number;
  type: "support" | "resistance";
};

type TradePlan = {
  currentPrice: number | null;
  dailyContext: string;
  fourHourContext: string;
  oneHourBias: string;
  fifteenMinuteStructure: string;
  fiveMinuteStatus: string;
  marketCondition: string;
  liquidityTarget: number | null;
  bestAction: string;
  entry: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  riskReward: number | null;
  confirmationRequired: string;
  invalidation: string;
};

function roundPrice(value: number | null, decimals = 2): number | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }

  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function average(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function getRecentCandles(
  candles: Candle[],
  count: number
): Candle[] {
  return candles.slice(Math.max(0, candles.length - count));
}

function findRecentSwingHigh(
  candles: Candle[],
  lookback = 2
): number | null {
  if (candles.length < lookback * 2 + 1) {
    return null;
  }

  for (
    let i = candles.length - lookback - 1;
    i >= lookback;
    i--
  ) {
    const candidate = candles[i].high;

    let isSwing = true;

    for (let j = 1; j <= lookback; j++) {
      if (
        candidate <= candles[i - j].high ||
        candidate <= candles[i + j].high
      ) {
        isSwing = false;
        break;
      }
    }

    if (isSwing) {
      return candidate;
    }
  }

  return null;
}

function findRecentSwingLow(
  candles: Candle[],
  lookback = 2
): number | null {
  if (candles.length < lookback * 2 + 1) {
    return null;
  }

  for (
    let i = candles.length - lookback - 1;
    i >= lookback;
    i--
  ) {
    const candidate = candles[i].low;

    let isSwing = true;

    for (let j = 1; j <= lookback; j++) {
      if (
        candidate >= candles[i - j].low ||
        candidate >= candles[i + j].low
      ) {
        isSwing = false;
        break;
      }
    }

    if (isSwing) {
      return candidate;
    }
  }

  return null;
}

function findFvgCandidates(
  candles: Candle[],
  maxResults = 12
) {
  const results: Array<{
    direction: "bullish" | "bearish";
    lower: number;
    upper: number;
    midpoint: number;
    formedAt: string;
    mitigated: boolean;
  }> = [];

  for (let i = 2; i < candles.length; i++) {
    const left = candles[i - 2];
    const middle = candles[i - 1];
    const right = candles[i];

    // Standard 3-candle imbalance candidates.
    if (right.low > left.high) {
      const lower = left.high;
      const upper = right.low;

      const laterCandles = candles.slice(i + 1);
      const mitigated = laterCandles.some(
        (candle) => candle.low <= lower
      );

      results.push({
        direction: "bullish",
        lower: roundPrice(lower) as number,
        upper: roundPrice(upper) as number,
        midpoint: roundPrice((lower + upper) / 2) as number,
        formedAt: middle.datetime,
        mitigated,
      });
    }

    if (right.high < left.low) {
      const lower = right.high;
      const upper = left.low;

      const laterCandles = candles.slice(i + 1);
      const mitigated = laterCandles.some(
        (candle) => candle.high >= upper
      );

      results.push({
        direction: "bearish",
        lower: roundPrice(lower) as number,
        upper: roundPrice(upper) as number,
        midpoint: roundPrice((lower + upper) / 2) as number,
        formedAt: middle.datetime,
        mitigated,
      });
    }
  }

  return results
    .slice(-maxResults)
    .reverse();
}

function findEqualLevels(
  candles: Candle[],
  tolerancePercent = 0.0006,
  maxResults = 8
) {
  const highs: number[] = [];
  const lows: number[] = [];

  for (let i = 2; i < candles.length - 2; i++) {
    const isHigh =
      candles[i].high >= candles[i - 1].high &&
      candles[i].high >= candles[i + 1].high &&
      candles[i].high >= candles[i - 2].high &&
      candles[i].high >= candles[i + 2].high;

    const isLow =
      candles[i].low <= candles[i - 1].low &&
      candles[i].low <= candles[i + 1].low &&
      candles[i].low <= candles[i - 2].low &&
      candles[i].low <= candles[i + 2].low;

    if (isHigh) {
      highs.push(candles[i].high);
    }

    if (isLow) {
      lows.push(candles[i].low);
    }
  }

  const cluster = (values: number[]) => {
    const groups: number[][] = [];

    for (const value of values.slice(-80)) {
      const existing = groups.find((group) => {
        const center =
          group.reduce((sum, item) => sum + item, 0) /
          group.length;

        return (
          Math.abs(value - center) /
            Math.max(Math.abs(center), 1) <=
          tolerancePercent
        );
      });

      if (existing) {
        existing.push(value);
      } else {
        groups.push([value]);
      }
    }

    return groups
      .filter((group) => group.length >= 2)
      .map((group) =>
        roundPrice(
          group.reduce((sum, value) => sum + value, 0) /
            group.length
        )
      )
      .filter((value): value is number => value !== null)
      .slice(-maxResults);
  };

  return {
    equalHighs: cluster(highs),
    equalLows: cluster(lows),
  };
}

function buildDerivedContext(
  marketData: MarketDataSet[]
) {
  const context = marketData.map((dataset) => {
    const candles = dataset.candles;
    const recent = getRecentCandles(candles, 100);
    const latest = candles[candles.length - 1] ?? null;

    const recentHighs = recent.map((candle) => candle.high);
    const recentLows = recent.map((candle) => candle.low);

    const recentHigh =
      recentHighs.length > 0
        ? Math.max(...recentHighs)
        : null;

    const recentLow =
      recentLows.length > 0
        ? Math.min(...recentLows)
        : null;

    const swingHigh = findRecentSwingHigh(recent);
    const swingLow = findRecentSwingLow(recent);
    const equalLevels = findEqualLevels(recent);
    const fvgCandidates = findFvgCandidates(
      candles,
      10
    );

    const ranges = recent.map(
      (candle) => candle.high - candle.low
    );

    const averageRange = average(ranges);

    return {
      timeframe: dataset.timeframe,
      count: dataset.count,
      latestCandle: latest
        ? {
            datetime: latest.datetime,
            open: roundPrice(latest.open),
            high: roundPrice(latest.high),
            low: roundPrice(latest.low),
            close: roundPrice(latest.close),
          }
        : null,
      recent100Range: {
        high: roundPrice(recentHigh),
        low: roundPrice(recentLow),
      },
      recentSwingCandidate: {
        high: roundPrice(swingHigh),
        low: roundPrice(swingLow),
      },
      equalHighCandidates: equalLevels.equalHighs,
      equalLowCandidates: equalLevels.equalLows,
      recentFvgCandidates: fvgCandidates,
      averageRecentCandleRange: roundPrice(
        averageRange
      ),
    };
  });

  const oneDay = marketData.find(
    (dataset) => dataset.timeframe === "1D"
  );
  const latestOneDay =
    oneDay?.candles[oneDay.candles.length - 1] ?? null;

  const fiveMinuteData = marketData.find(
    (dataset) => dataset.timeframe === "5M"
  );

  const latestFiveMinute =
    fiveMinuteData?.candles[
      fiveMinuteData.candles.length - 1
    ] ?? null;

  return {
    currentPrice: latestFiveMinute?.close ?? null,
    previousDay: latestOneDay
      ? {
          high: roundPrice(latestOneDay.high),
          low: roundPrice(latestOneDay.low),
          close: roundPrice(latestOneDay.close),
        }
      : null,
    timeframeContext: context,
  };
}

function buildMarketDataText(
  marketData: MarketDataSet[],
  derivedContext: ReturnType<typeof buildDerivedContext>
) {
  // Keep all requested candles, but use compact OHLC arrays instead of
  // repeating JSON property names (and omit volume, which is not used
  // by the analysis rules). This materially reduces Gemini input tokens
  // without removing market-price information.
  const timeframes = marketData.map(
    ({
      timeframe,
      interval,
      count,
      candles,
    }) => ({
      timeframe,
      interval,
      count,
      candleFormat:
        "[datetime, open, high, low, close]",
      candles: candles.map(
        (candle) => [
          candle.datetime,
          candle.open,
          candle.high,
          candle.low,
          candle.close,
        ]
      ),
    })
  );

  return JSON.stringify({
    symbol: "XAU/USD",
    timezone: "UTC",
    candleCounts: marketData.reduce(
      (acc, dataset) => {
        acc[dataset.timeframe] =
          dataset.count;
        return acc;
      },
      {} as Record<string, number>
    ),
    derivedContext,
    timeframes,
  });
}

function buildBlackRodEngine(
  marketData: MarketDataSet[]
): BlackRodEngineResult {
  const fiveMinute = marketData.find(
    (dataset) => dataset.timeframe === "5M"
  );
  const higherTimeframes = marketData
    .filter(
      (dataset) =>
        dataset.timeframe === "15M" ||
        dataset.timeframe === "1H" ||
        dataset.timeframe === "4H" ||
        dataset.timeframe === "1D"
    )
    .map((dataset) => ({
      timeframe: dataset.timeframe,
      candles: dataset.candles,
    }));

  if (!fiveMinute?.candles.length) {
    throw new Error(
      "BLACK_ROD_ENGINE: 5M candles are required."
    );
  }

  const currentPrice =
    fiveMinute.candles[
      fiveMinute.candles.length - 1
    ]?.close;

  if (
    typeof currentPrice !== "number" ||
    !Number.isFinite(currentPrice)
  ) {
    throw new Error(
      "BLACK_ROD_ENGINE: Current 5M price is unavailable."
    );
  }

  const dailyCandles =
    marketData.find(
      (dataset) => dataset.timeframe === "1D"
    )?.candles ?? [];

  return runBlackRodEngine({
    currentPrice,
    timeframe: "5M",
    candles: fiveMinute.candles,
    dailyCandles,
    higherTimeframes,
  });
}

function buildBlackRodContext(
  result: BlackRodEngineResult
) {
  return {
    engine: result.engine,
    version: result.version,
    generatedAt: result.generatedAt,
    timeframe: result.timeframe,
    currentPrice: result.currentPrice,
    finalValidation: result.finalValidation,
    primaryTimeframe: {
      timeframe: result.state.timeframe,
      candleCount: result.state.candleCount,
      swings: result.state.swings,
      structure: result.state.structure,
      liquidity: result.state.liquidity,
      displacement: result.state.displacement,
      fvg: result.state.fvg,
      orderBlocks: result.state.orderBlocks,
      premiumDiscount: result.state.premiumDiscount,
      confluence: result.state.confluence,
      validation: result.state.validation,
    },
    higherTimeframes: result.higherTimeframes.map(
      (state) => ({
        timeframe: state.timeframe,
        candleCount: state.candleCount,
        swings: state.swings,
        structure: state.structure,
        liquidity: state.liquidity,
        displacement: state.displacement,
        fvg: state.fvg,
        orderBlocks: state.orderBlocks,
        premiumDiscount: state.premiumDiscount,
        confluence: state.confluence,
        validation: state.validation,
      })
    ),
  };
}

const ANALYSIS_PROMPT = `
Act as a disciplined professional XAU/USD market analyst specializing in ICT (Inner Circle Trader), Smart Money Concepts (SMC), market structure, liquidity, displacement, Fair Value Gaps (FVG/iFVG), order blocks, breakers, premium/discount, and institutional price action.

You are analyzing REAL XAU/USD MARKET DATA supplied by Project Black Rod.

There are NO screenshots.
Do not ask for screenshots.
Do not assume you can see a chart image.
The supplied OHLC candles, timestamps, timeframe labels, and derived objective market-data context are the source of truth.

TIMEFRAME HIERARCHY:
1D = major context
4H = major structure/context
1H = DIRECTION
15M = SETUP
5M = EXECUTION

CORE RULES:
- Analyze ONLY the supplied data.
- Never invent a price, swing, liquidity pool, FVG, order block, breaker, BOS, CHoCH, MSS, displacement, support, resistance, or target.
- Derived context supplied by the application is objective/candidate information, not a guaranteed ICT conclusion. Verify it against the raw candles.
- If something cannot be established from the supplied data, say "INSUFFICIENT DATA TO CONFIRM."
- Do not force a trade.
- Do not chase price.
- Do not enter in the middle of a move.
- Do not assume an FVG will hold.
- Do not assume liquidity has been taken.
- Do not predict a reversal without confirmation.
- 5M must not override clear higher-timeframe structure without strong evidence of a genuine structural shift.
- A setup is NOT valid merely because an FVG or order block exists.
- A setup must have a logical invalidation and a minimum risk/reward of 1:3.5.
- If a valid 1:3.5 or better setup cannot be supported by the supplied data, choose WAIT or NO TRADE.

ENTRY LANGUAGE:
For an executable bullish entry, use "LONG BUY".
For an executable bearish entry, use "SHORT SELL".
Do not label an executable setup simply "LONG" or "SHORT".
"LONG SELL" and "SHORT BUY" are exit/position-management actions, not new entries. Do not use them as entry recommendations.

REQUIRED CONFIRMATION SEQUENCE:

LONG BUY:
liquidity target/area
→ sell-side liquidity sweep
→ bullish displacement
→ bullish 5M MSS/CHoCH
→ bullish FVG/iFVG or relevant OB
→ retracement
→ entry confirmation

SHORT SELL:
liquidity target/area
→ buy-side liquidity sweep
→ bearish displacement
→ bearish 5M MSS/CHoCH
→ bearish FVG/iFVG or relevant OB
→ retracement
→ entry confirmation

If the sequence has not occurred, do not fabricate the missing step. Say:
"NO VALID ENTRY YET — WAIT."

ANALYSIS TASKS:

1. 1D MAJOR CONTEXT
Analyze:
- major trend/structure
- major swing highs/lows
- previous highs/lows
- major liquidity
- premium/discount where supportable
- major FVGs/iFVGs
- major order blocks/breakers where supportable
- major support/resistance

2. 4H STRUCTURE
Analyze:
- external and internal structure
- swing highs/lows
- BOS/CHoCH candidates
- displacement
- liquidity above and below price
- important FVGs
- order blocks/breakers
- relationship to 1D context

3. 1H DIRECTION
This timeframe determines directional bias.
Analyze:
- HH/HL or LH/LL structure
- BOS/CHoCH/MSS
- displacement
- liquidity sweeps
- equal highs/lows
- FVG/iFVG
- OB/breaker
- internal/external liquidity
- relationship to 4H and 1D

Give:
1H BIAS = BULLISH / BEARISH / NEUTRAL

4. 15M SETUP
Determine whether 15M confirms or contradicts the 1H direction.
Analyze:
- liquidity sweep
- BOS/CHoCH/MSS
- displacement
- FVG/iFVG
- OB/breaker
- equal highs/lows
- inducement
- internal/external liquidity

5. 5M EXECUTION
Use 5M ONLY to determine whether an entry confirmation exists.
Explicitly identify which required confirmation steps have happened and which have NOT happened.

6. FVG ANALYSIS
For important FVGs:
- timeframe
- bullish/bearish
- approximate boundaries
- formation
- mitigation status
- relation to liquidity
- relation to market structure
Do not treat every FVG as a trade signal.

7. LIQUIDITY MAP
Identify visible liquidity above and below current price:
- BSL
- SSL
- equal highs/lows
- previous highs/lows
- major pools
Only use levels supportable from the data.

8. TRADE DECISION
Choose exactly one:
- LONG BUY
- SHORT SELL
- WAIT FOR LONG BUY CONFIRMATION
- WAIT FOR SHORT SELL CONFIRMATION
- NO TRADE

A trade action is allowed only when:
- higher-timeframe direction is sufficiently clear,
- the 15M setup supports it,
- the 5M execution sequence has sufficient confirmation,
- entry, stop and target are supported by actual prices,
- calculated risk/reward is at least 1:3.5.

If any of those fail:
WAIT or NO TRADE.

9. ENTRY PLAN
When confirmed, provide:
- exact/approximate entry price or entry zone
- exact confirmation trigger
- stop loss
- TP1
- TP2
- TP3
- risk/reward
- invalidation
- confidence /100

The entry must be actionable and tied to a specific price/action confirmation.
Do not provide vague entries such as "around support."

10. CONDITIONAL PLAN
If no confirmed entry exists:
- LONG BUY IF = exact price/action confirmation required
- SHORT SELL IF = exact price/action confirmation required
- WAIT IF = condition preventing entry

11. DATA QUALITY CHECK
State:
- all supplied timeframes
- candle count for each
- whether candles are chronological
- whether latest candle exists
- whether there is enough history for the requested structure analysis
- any limitations

12. FINAL TRADE PLAN

CURRENT PRICE:
[exact latest supplied price]

1D CONTEXT:
[ ]

4H CONTEXT:
[ ]

1H BIAS:
[ ]

15M STRUCTURE:
[ ]

5M STATUS:
[ ]

MARKET CONDITION:
[TRENDING / RANGING / RETRACEMENT / EXPANSION / MANIPULATION / UNCLEAR]

LIQUIDITY TARGET:
[ ]

BEST ACTION:
[LONG BUY / SHORT SELL / WAIT / NO TRADE]

ENTRY:
[ ]

STOP LOSS:
[ ]

TP1:
[ ]

TP2:
[ ]

TP3:
[ ]

R:R:
[ ]

CONFIRMATION REQUIRED:
[ ]

CONFIDENCE:
[__/10]

INVALIDATION:
[ ]

FINAL RULE:
If the calculated R:R is below 1:3.5, DO NOT recommend the setup.
If no valid 1:3.5+ setup exists, output WAIT or NO TRADE.

Finally answer exactly:
"IF I WERE SITTING IN FRONT OF THIS CHART RIGHT NOW, THE ONE THING I SHOULD WAIT FOR BEFORE ENTERING IS: ______"

Fill the blank with the specific price/action confirmation supported by the supplied data.
`;

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    verdict: {
      type: "STRING",
      enum: ["bullish", "bearish", "neutral"],
    },
    confidence: {
      type: "NUMBER",
    },
    headline: {
      type: "STRING",
    },
    reasoning: {
      type: "STRING",
    },
    keyLevels: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          label: { type: "STRING" },
          price: { type: "NUMBER" },
          type: {
            type: "STRING",
            enum: ["support", "resistance"],
          },
        },
        required: ["label", "price", "type"],
      },
    },
    tradePlan: {
      type: "OBJECT",
      properties: {
        currentPrice: { type: "NUMBER" },
        dailyContext: { type: "STRING" },
        fourHourContext: { type: "STRING" },
        oneHourBias: { type: "STRING" },
        fifteenMinuteStructure: { type: "STRING" },
        fiveMinuteStatus: { type: "STRING" },
        marketCondition: { type: "STRING" },
        liquidityTarget: { type: "NUMBER" },
        bestAction: { type: "STRING" },
        entry: { type: "NUMBER" },
        stopLoss: { type: "NUMBER" },
        tp1: { type: "NUMBER" },
        tp2: { type: "NUMBER" },
        tp3: { type: "NUMBER" },
        riskReward: { type: "NUMBER" },
        confirmationRequired: { type: "STRING" },
        invalidation: { type: "STRING" },
      },
      required: [
        "dailyContext",
        "fourHourContext",
        "oneHourBias",
        "fifteenMinuteStructure",
        "fiveMinuteStatus",
        "marketCondition",
        "bestAction",
        "confirmationRequired",
        "invalidation",
      ],
    },
    generatedAt: {
      type: "STRING",
    },
  },
  required: [
    "verdict",
    "confidence",
    "headline",
    "reasoning",
    "keyLevels",
    "tradePlan",
    "generatedAt",
  ],
};

function sanitizeKeyLevels(value: unknown): KeyLevel[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter(
      (level: any) =>
        level &&
        typeof level.label === "string" &&
        Number.isFinite(Number(level.price)) &&
        ["support", "resistance"].includes(level.type)
    )
    .map((level: any) => ({
      label: level.label,
      price: Number(level.price),
      type: level.type,
    }))
    .slice(0, 20);
}

function sanitizeTradePlan(value: any): TradePlan {
  const raw = value ?? {};

  const numberOrNull = (input: unknown) => {
    const number = Number(input);
    return Number.isFinite(number) ? number : null;
  };

  return {
    currentPrice: numberOrNull(raw.currentPrice),
    dailyContext:
      typeof raw.dailyContext === "string"
        ? raw.dailyContext
        : "Unavailable.",
    fourHourContext:
      typeof raw.fourHourContext === "string"
        ? raw.fourHourContext
        : "Unavailable.",
    oneHourBias:
      typeof raw.oneHourBias === "string"
        ? raw.oneHourBias
        : "NEUTRAL",
    fifteenMinuteStructure:
      typeof raw.fifteenMinuteStructure === "string"
        ? raw.fifteenMinuteStructure
        : "Unavailable.",
    fiveMinuteStatus:
      typeof raw.fiveMinuteStatus === "string"
        ? raw.fiveMinuteStatus
        : "Unavailable.",
    marketCondition:
      typeof raw.marketCondition === "string"
        ? raw.marketCondition
        : "Unclear",
    liquidityTarget: numberOrNull(raw.liquidityTarget),
    bestAction:
      typeof raw.bestAction === "string"
        ? raw.bestAction
        : "NO TRADE",
    entry: numberOrNull(raw.entry),
    stopLoss: numberOrNull(raw.stopLoss),
    tp1: numberOrNull(raw.tp1),
    tp2: numberOrNull(raw.tp2),
    tp3: numberOrNull(raw.tp3),
    riskReward: numberOrNull(raw.riskReward),
    confirmationRequired:
      typeof raw.confirmationRequired === "string"
        ? raw.confirmationRequired
        : "Wait for confirmation.",
    invalidation:
      typeof raw.invalidation === "string"
        ? raw.invalidation
        : "No valid setup.",
  };
}

function enforceRiskReward(
  tradePlan: TradePlan
): TradePlan {
  const action = tradePlan.bestAction.toUpperCase();

  const isTrade =
    action === "LONG BUY" ||
    action === "SHORT SELL";

  if (!isTrade) {
    return tradePlan;
  }

  if (
    tradePlan.entry === null ||
    tradePlan.stopLoss === null ||
    tradePlan.tp1 === null
  ) {
    return {
      ...tradePlan,
      bestAction: "NO TRADE",
      riskReward: null,
      confirmationRequired:
        "A complete entry, stop loss, and TP1 were not supplied. No trade.",
    };
  }

  const risk = Math.abs(
    tradePlan.entry - tradePlan.stopLoss
  );

  const reward = Math.abs(
    tradePlan.tp1 - tradePlan.entry
  );

  const validGeometry =
    action === "LONG BUY"
      ? tradePlan.stopLoss < tradePlan.entry &&
        tradePlan.tp1 > tradePlan.entry
      : tradePlan.stopLoss > tradePlan.entry &&
        tradePlan.tp1 < tradePlan.entry;

  if (risk <= 0 || reward <= 0 || !validGeometry) {
    return {
      ...tradePlan,
      bestAction: "NO TRADE",
      riskReward: null,
      confirmationRequired:
        "Invalid entry/stop/target geometry. No trade.",
    };
  }

  const calculatedRr = reward / risk;

  if (calculatedRr < MIN_RISK_REWARD) {
    return {
      ...tradePlan,
      bestAction: "NO TRADE",
      riskReward: Number(calculatedRr.toFixed(2)),
      confirmationRequired:
        "The supplied setup does not meet the minimum 1:3.5 risk/reward requirement. Wait.",
    };
  }

  return {
    ...tradePlan,
    riskReward: Number(calculatedRr.toFixed(2)),
  };
}

export async function GET() {
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    const twelveDataApiKey =
      process.env.TWELVE_DATA_API_KEY;

    if (!geminiApiKey) {
      console.error("GEMINI_API_KEY is missing");

      return NextResponse.json(
        {
          ...FALLBACK_ANALYSIS,
          headline: "Gemini Hydrogen API key missing",
          reasoning:
            "GEMINI_API_KEY is not configured in the Vercel environment variables.",
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    }

    if (!twelveDataApiKey) {
      console.error("TWELVE_DATA_API_KEY is missing");

      return NextResponse.json(
        {
          ...FALLBACK_ANALYSIS,
          headline: "Market data API key missing",
          reasoning:
            "TWELVE_DATA_API_KEY is not configured in the Vercel environment variables.",
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    }

    const marketData: MarketDataSet[] =
      await Promise.all(
        TIMEFRAMES.map(
          async ({ label, interval, outputsize }) => {
            const url = new URL(
              "https://api.twelvedata.com/time_series"
            );

            url.searchParams.set(
              "symbol",
              "XAU/USD"
            );
            url.searchParams.set(
              "interval",
              interval
            );
            url.searchParams.set(
              "outputsize",
              String(outputsize)
            );
            url.searchParams.set(
              "apikey",
              twelveDataApiKey
            );
            url.searchParams.set(
              "format",
              "JSON"
            );
            url.searchParams.set(
              "timezone",
              "UTC"
            );

            const response = await fetch(
              url.toString(),
              {
                next: {
                  revalidate:
                    TWELVE_DATA_CACHE_SECONDS,
                  tags: [
                    `xauusd-${label}`,
                  ],
                },
                signal: AbortSignal.timeout(
                  20_000
                ),
              }
            );

            const data = await response.json();

            if (
              !response.ok ||
              data?.status === "error"
            ) {
              throw new Error(
                `${label} market data request failed: ${
                  data?.message ||
                  `HTTP ${response.status}`
                }`
              );
            }

            const candles: Candle[] =
              Array.isArray(data?.values)
                ? data.values
                    .map((candle: any) => ({
                      datetime: String(
                        candle?.datetime ?? ""
                      ),
                      open: Number(
                        candle?.open
                      ),
                      high: Number(
                        candle?.high
                      ),
                      low: Number(
                        candle?.low
                      ),
                      close: Number(
                        candle?.close
                      ),
                      volume:
                        candle?.volume !==
                        undefined
                          ? Number(
                              candle.volume
                            )
                          : null,
                    }))
                    .filter(
                      (candle: Candle) =>
                        candle.datetime &&
                        Number.isFinite(
                          candle.open
                        ) &&
                        Number.isFinite(
                          candle.high
                        ) &&
                        Number.isFinite(
                          candle.low
                        ) &&
                        Number.isFinite(
                          candle.close
                        )
                    )
                    .sort(
                      (
                        a: Candle,
                        b: Candle
                      ) =>
                        a.datetime.localeCompare(
                          b.datetime
                        )
                    )
                : [];

            if (candles.length === 0) {
              throw new Error(
                `No valid ${label} XAU/USD candle data was returned.`
              );
            }

            return {
              timeframe: label,
              interval,
              count: candles.length,
              candles,
            };
          }
        )
      );

    const derivedContext =
      buildDerivedContext(marketData);

    const blackRodResult =
      buildBlackRodEngine(marketData);

    const blackRodContext =
      buildBlackRodContext(blackRodResult);

    const marketDataText =
      buildMarketDataText(
        marketData,
        derivedContext
      );

    const generateAnalysis = async (): Promise<
      Record<string, unknown>
    > => {
      type StageStatus = "SUCCESS" | "DISABLED" | "UNAVAILABLE" | "QUOTA_EXHAUSTED" | "TIMEOUT" | "INVALID_RESPONSE";
      type StageResult = { status: StageStatus; model: string; output: string | null; message?: string };

      const analysisId = `br-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const snapshot = {
        analysisId,
        capturedAt: new Date().toISOString(),
        symbol: "XAU/USD",
        currentPrice: derivedContext.currentPrice,
        deterministicState: blackRodContext,
        marketData: marketDataText,
      };
      const snapshotText = JSON.stringify(snapshot);

      const readTextFromInteraction = (data: any): string => {
        const parts = Array.isArray(data?.steps) ? data.steps : [];
        return parts
          .filter((step: any) => step?.type === "model_output")
          .flatMap((step: any) => Array.isArray(step?.content) ? step.content : [])
          .filter((part: any) => part?.type === "text" && typeof part?.text === "string")
          .map((part: any) => part.text)
          .join("\n")
          .trim();
      };

      const callHydrogen = async (systemInstruction: string, input: string): Promise<string> => {
        const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
          method: "POST",
          cache: "no-store",
          signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": geminiApiKey,
          },
          body: JSON.stringify({
            model: GEMINI_MODEL,
            store: false,
            system_instruction: systemInstruction,
            input,
            generation_config: { thinking_level: "medium" },
          }),
        });
        const bodyText = await response.text();
        if (!response.ok) {
          throw new Error(`Gemini Hydrogen HTTP ${response.status}: ${bodyText.slice(0, 700)}`);
        }
        const data = JSON.parse(bodyText);
        const output = readTextFromInteraction(data);
        if (!output) throw new Error("Gemini Hydrogen returned no model_output text.");
        return output;
      };

      const callOpenRouter = async (model: string, systemInstruction: string, input: string): Promise<string> => {
        const openRouterKey = process.env.OPENROUTER_API_KEY;
        if (!openRouterKey) throw new Error("OPENROUTER_API_KEY is not configured.");
        const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          cache: "no-store",
          signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS),
          headers: {
            "Authorization": `Bearer ${openRouterKey}`,
            "Content-Type": "application/json",
            "X-Title": "Project Black Rod",
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: systemInstruction },
              { role: "user", content: input },
            ],
            provider: { allow_fallbacks: false },
            stream: false,
          }),
        });
        const bodyText = await response.text();
        if (!response.ok) {
          const message = bodyText.slice(0, 700);
          if (response.status === 429) throw new Error(`QUOTA_EXHAUSTED: OpenRouter ${model} returned HTTP 429. ${message}`);
          throw new Error(`OpenRouter ${model} HTTP ${response.status}: ${message}`);
        }
        const data = JSON.parse(bodyText);
        const output = data?.choices?.[0]?.message?.content;
        if (typeof output !== "string" || !output.trim()) {
          throw new Error(`OpenRouter ${model} returned no usable text.`);
        }
        return output.trim();
      };

      const stage = async (
        model: string,
        task: () => Promise<string>,
        enabled: boolean
      ): Promise<StageResult> => {
        if (!enabled) return { status: "DISABLED", model, output: null, message: "Required API key is not configured." };
        try {
          return { status: "SUCCESS", model, output: await task() };
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unknown provider error.";
          const status: StageStatus =
            error instanceof Error && error.name === "TimeoutError" ? "TIMEOUT" :
            message.startsWith("QUOTA_EXHAUSTED:") ? "QUOTA_EXHAUSTED" :
            /no usable text|no model_output text|invalid response/i.test(message) ? "INVALID_RESPONSE" :
            "UNAVAILABLE";
          return { status, model, output: null, message };
        }
      };

      const openRouterKey = process.env.OPENROUTER_API_KEY;
      const structureTask = stage(
        GEMINI_MODEL,
        () => callHydrogen(
          "You are Project Black Rod Stage 1: an independent XAU/USD multi-timeframe structure analyst. Focus on 1D major context, 4H structure, and 1H directional bias. Examine confirmed swing highs/lows, chronological BOS/CHoCH/MSS, displacement, premium/discount, and major support/resistance only where supported by supplied OHLC. Separate facts from interpretation, state uncertainty, and never invent levels. Do not analyze or recommend an executable entry. You receive no other analyst reports.",
          `Analyze the immutable market snapshot below. Return a concise evidence-based structure report. Explicitly separate observed facts from interpretation.\n\n${snapshotText}`
        ),
        true
      );
      const qwenTask = stage(
        QWEN_MODEL,
        () => callOpenRouter(
          QWEN_MODEL,
          "You are Project Black Rod Stage 2: an independent XAU/USD liquidity and ICT analyst. Analyze liquidity pools, BSL/SSL, equal highs/lows, sweeps, displacement, FVG/iFVG, order blocks, inducement, premium/discount and 15M/5M execution evidence. Use only supplied OHLC and deterministic evidence. Do not invent levels. Do not see the Gemini report. Do not make the final trade decision.",
          `Analyze the same immutable snapshot independently. Return a concise evidence-based liquidity/ICT report, distinguishing confirmed events from candidates.\n\n${snapshotText}`
        ),
        Boolean(openRouterKey)
      );

      // Independent analysts receive the same immutable snapshot and do not receive each other's output.
      const [structureResult, qwenResult] = await Promise.all([structureTask, qwenTask]);

      const nemotronInput = JSON.stringify({
        analysisId,
        capturedAt: snapshot.capturedAt,
        deterministicState: blackRodContext,
        structureAnalyst: { status: structureResult.status, output: structureResult.output },
        liquidityIctAnalyst: { status: qwenResult.status, output: qwenResult.output },
        originalMarketData: marketDataText,
      });
      const nemotronResult = await stage(
        NEMOTRON_MODEL,
        () => callOpenRouter(
          NEMOTRON_MODEL,
          "You are Project Black Rod Stage 3: the independent challenger. Critically audit the deterministic Black Rod evidence and both analyst reports. Identify unsupported claims, contradictions, missing confirmations, invalid liquidity/sweep interpretations, and any risk/reward or execution errors. Do not simply agree. Never invent prices. Do not produce a final trade recommendation; return objections and evidence only.",
          `Challenge the preceding reports against the original evidence. The snapshot ID is ${analysisId}.\n\n${nemotronInput}`
        ),
        Boolean(openRouterKey)
      );

      const pipeline = {
        analysisId,
        snapshotCapturedAt: snapshot.capturedAt,
        stages: {
          structure: { status: structureResult.status, model: structureResult.model, message: structureResult.message ?? null },
          liquidityIct: { status: qwenResult.status, model: qwenResult.model, message: qwenResult.message ?? null },
          challenger: { status: nemotronResult.status, model: nemotronResult.model, message: nemotronResult.message ?? null },
          finalAudit: { status: "PENDING" as StageStatus | "PENDING", model: GEMINI_MODEL, message: null as string | null },
        },
      };

      const finalInput = JSON.stringify({
        analysisId,
        capturedAt: snapshot.capturedAt,
        originalSnapshot: snapshot,
        stageReports: {
          structure: { status: structureResult.status, output: structureResult.output, message: structureResult.message },
          liquidityIct: { status: qwenResult.status, output: qwenResult.output, message: qwenResult.message },
          challenger: { status: nemotronResult.status, output: nemotronResult.output, message: nemotronResult.message },
        },
        finalRequirements: [
          "Synthesize only claims supported by the original snapshot.",
          "Explicitly disclose unavailable/disabled stages; never pretend all four stages succeeded.",
          "Do not allow AI opinions to override deterministic Black Rod validation.",
          "Return one JSON object matching the existing analysis response schema.",
          "The deterministic validator is the sole authority for executable trade validity; if it rejects entry, final bestAction must remain WAIT/NO TRADE.",
          "Never recommend an executable setup below 1:3.5 risk/reward.",
        ],
      });

      let responseText = "";
      try {
        responseText = await callHydrogen(
          `${ANALYSIS_PROMPT}\n\nROLE: STAGE 4 — FINAL AUDITOR AND SYNTHESIZER. You receive the immutable evidence plus the reports/statuses from earlier stages. Audit every claim, explicitly resolve disagreements, and produce the final structured JSON. The deterministic Black Rod validator is authoritative and cannot be overridden by AI. If a prior stage is unavailable, disclose that limitation in reasoning.`,
          `Produce the final Project Black Rod analysis as valid JSON matching this schema: ${JSON.stringify(RESPONSE_SCHEMA)}\n\n${finalInput}`
        );
        pipeline.stages.finalAudit.status = "SUCCESS";
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown Gemini Hydrogen final-audit error.";
        pipeline.stages.finalAudit.status = error instanceof Error && error.name === "TimeoutError" ? "TIMEOUT" : "UNAVAILABLE";
        pipeline.stages.finalAudit.message = message;
        console.error("Gemini Hydrogen final audit failed:", message);
        return {
          ...FALLBACK_ANALYSIS,
          headline: "Final AI audit unavailable",
          reasoning: `Gemini Hydrogen could not complete the final audit. No AI trade recommendation is issued. ${message}`,
          pipeline,
          blackRod: blackRodContext,
          generatedAt: new Date().toISOString(),
        };
      }

      let parsed: any;
      try {
        const cleaned = responseText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
        const firstBrace = cleaned.indexOf("{");
        const lastBrace = cleaned.lastIndexOf("}");
        if (firstBrace < 0 || lastBrace <= firstBrace) throw new Error("No JSON object found.");
        parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch (error) {
        pipeline.stages.finalAudit.status = "INVALID_RESPONSE";
        pipeline.stages.finalAudit.message = error instanceof Error ? error.message : "Invalid JSON.";
        return {
          ...FALLBACK_ANALYSIS,
          headline: "Invalid final audit response",
          reasoning: "Gemini Hydrogen did not return valid structured analysis. No AI trade recommendation is issued.",
          pipeline,
          blackRod: blackRodContext,
          generatedAt: new Date().toISOString(),
        };
      }

      const validVerdicts = [
        "bullish",
        "bearish",
        "neutral",
      ];

      const verdict =
        validVerdicts.includes(
          parsed?.verdict
        )
          ? parsed.verdict
          : "neutral";

      const rawConfidence = Number(
        parsed?.confidence
      );

      const normalizedConfidence =
        Number.isFinite(rawConfidence)
          ? rawConfidence <= 10
            ? rawConfidence * 10
            : rawConfidence
          : 50;

      const confidence = Math.min(
        100,
        Math.max(
          0,
          normalizedConfidence
        )
      );

      const headline =
        typeof parsed?.headline ===
        "string"
          ? parsed.headline
          : "XAU/USD market analysis";

      const reasoning =
        typeof parsed?.reasoning ===
        "string"
          ? parsed.reasoning
          : "Market conditions remain mixed.";

      const keyLevels =
        sanitizeKeyLevels(
          parsed?.keyLevels
        );

      const sanitizedTradePlan =
        sanitizeTradePlan(
          parsed?.tradePlan
        );

      const deterministic =
        blackRodResult.finalValidation;

      const deterministicTradePlan: TradePlan =
        deterministic.valid
          ? {
              ...sanitizedTradePlan,
              currentPrice:
                blackRodResult.currentPrice,
              bestAction:
                deterministic.action,
              entry:
                deterministic.levels.entry,
              stopLoss:
                deterministic.levels.stopLoss,
              tp1:
                deterministic.levels.takeProfit1,
              tp2:
                deterministic.levels.takeProfit2,
              tp3:
                deterministic.levels.takeProfit3,
              riskReward:
                deterministic.levels.riskReward,
              confirmationRequired:
                deterministic.missingConfirmations.length
                  ? deterministic.missingConfirmations.join(
                      ", "
                    )
                  : sanitizedTradePlan.confirmationRequired,
              invalidation:
                deterministic.invalidation ??
                sanitizedTradePlan.invalidation,
            }
          : {
              ...sanitizedTradePlan,
              currentPrice:
                blackRodResult.currentPrice,
              bestAction:
                "NO VALID ENTRY YET — WAIT.",
              entry: null,
              stopLoss: null,
              tp1: null,
              tp2: null,
              tp3: null,
              riskReward: null,
              confirmationRequired:
                deterministic.missingConfirmations.length
                  ? deterministic.missingConfirmations.join(
                      ", "
                    )
                  : "Wait for the required Black Rod confirmation sequence.",
              invalidation:
                deterministic.invalidation ??
                sanitizedTradePlan.invalidation,
            };

      const tradePlan =
        enforceRiskReward(
          deterministicTradePlan
        );

      const finalVerdict =
        tradePlan.bestAction ===
          "LONG BUY"
          ? "bullish"
          : tradePlan.bestAction ===
            "SHORT SELL"
          ? "bearish"
          : verdict;

      return {
        verdict: finalVerdict,
        confidence,
        headline,
        reasoning,
        keyLevels,
        tradePlan,
        generatedAt:
          new Date().toISOString(),
        dataQuality: {
          requestedCandles: {
            "1D": 500,
            "4H": 800,
            "1H": 950,
            "15M": 1200,
            "5M": 1550,
          },
          receivedCandles:
            marketData.reduce(
              (acc, dataset) => {
                acc[dataset.timeframe] =
                  dataset.count;
                return acc;
              },
              {} as Record<
                string,
                number
              >
            ),
          currentPrice:
            derivedContext.currentPrice,
        },
        blackRod: blackRodContext,
        pipeline,
      };
    };

    const now = Date.now();

    if (
      recentAnalysisCache &&
      now -
        recentAnalysisCache.createdAt <
        ANALYSIS_DEDUPE_MS
    ) {
      return NextResponse.json(
        recentAnalysisCache.value,
        {
          status: 200,
          headers: {
            "Cache-Control":
              "no-store, max-age=0",
          },
        }
      );
    }

    if (!analysisInFlight) {
      analysisInFlight =
        generateAnalysis().finally(
          () => {
            analysisInFlight = null;
          }
        );
    }

    const result =
      await analysisInFlight;

    recentAnalysisCache = {
      createdAt: Date.now(),
      value: result,
    };

    return NextResponse.json(
      result,
      {
        status: 200,
        headers: {
          "Cache-Control":
            "no-store, max-age=0",
        },
      }
    );

  } catch (error) {
    console.error(
      "================================="
    );
    console.error(
      "ANALYZE ROUTE ERROR"
    );
    console.error(error);
    console.error(
      "================================="
    );

    return NextResponse.json(
      {
        ...FALLBACK_ANALYSIS,
        headline:
          "Analysis unavailable",
        reasoning:
          error instanceof Error
            ? error.name === "TimeoutError"
              ? "The external market-data or Gemini request timed out. Please retry after a short wait."
              : error.message
            : "An unexpected server error occurred while contacting the market-data or Gemini analysis service.",
      },
      {
        status: 200,
        headers: {
          "Cache-Control":
            "no-store, max-age=0",
        },
      }
    );
  }
}

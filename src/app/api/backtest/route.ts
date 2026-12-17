import { NextRequest, NextResponse } from "next/server";
import {
  runHistoricalBacktest,
  type BacktestRequest,
} from "@/lib/black-rod/backtest";
import type { BlackRodCandle, BlackRodTimeframeInput } from "@/lib/black-rod/engine";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const MAX_CANDLES_PER_SERIES = 5000;
const MAX_TIMEFRAMES = 10;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCandle(value: unknown): value is BlackRodCandle {
  if (!isRecord(value)) return false;
  const { datetime, open, high, low, close, volume } = value;
  return (
    typeof datetime === "string" &&
    datetime.trim().length > 0 &&
    Number.isFinite(Date.parse(datetime)) &&
    [open, high, low, close].every(
      (price) => typeof price === "number" && Number.isFinite(price)
    ) &&
    (volume === undefined || volume === null ||
      (typeof volume === "number" && Number.isFinite(volume))) &&
    (high as number) >= (low as number) &&
    (high as number) >= Math.max(open as number, close as number) &&
    (low as number) <= Math.min(open as number, close as number)
  );
}

function isCandleSeries(value: unknown): value is BlackRodCandle[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_CANDLES_PER_SERIES) {
    return false;
  }

  let previousTime = Number.NEGATIVE_INFINITY;
  for (const candle of value) {
    if (!isCandle(candle)) return false;
    const currentTime = Date.parse(candle.datetime);
    if (currentTime <= previousTime) return false;
    previousTime = currentTime;
  }
  return true;
}

function isTimeframeInput(value: unknown): value is BlackRodTimeframeInput {
  return (
    isRecord(value) &&
    typeof value.timeframe === "string" &&
    value.timeframe.trim().length > 0 &&
    value.timeframe.length <= 32 &&
    isCandleSeries(value.candles)
  );
}

function optionalPositiveNumber(
  body: Record<string, unknown>,
  key: string
): number | undefined | null {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

export async function POST(request: NextRequest) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  if (!isRecord(body)) {
    return NextResponse.json(
      { error: "Request body must be a JSON object." },
      { status: 400 }
    );
  }

  if (
    !Array.isArray(body.timeframes) ||
    body.timeframes.length === 0 ||
    body.timeframes.length > MAX_TIMEFRAMES ||
    !body.timeframes.every(isTimeframeInput)
  ) {
    return NextResponse.json(
      {
        error: `timeframes must contain 1 to ${MAX_TIMEFRAMES} entries; each entry needs a timeframe name and 2 to ${MAX_CANDLES_PER_SERIES} valid, chronological candles.`,
      },
      { status: 400 }
    );
  }

  for (const key of ["dailyCandles", "weeklyCandles"] as const) {
    if (body[key] !== undefined && !isCandleSeries(body[key])) {
      return NextResponse.json(
        {
          error: `${key} must contain 2 to ${MAX_CANDLES_PER_SERIES} valid, chronological candles when provided.`,
        },
        { status: 400 }
      );
    }
  }

  const startingBalance = optionalPositiveNumber(body, "startingBalance");
  const riskPercent = optionalPositiveNumber(body, "riskPercent");
  if (startingBalance === null || riskPercent === null) {
    return NextResponse.json(
      { error: "startingBalance and riskPercent must be positive finite numbers when provided." },
      { status: 400 }
    );
  }

  const spreadValue = body.spread;
  if (
    spreadValue !== undefined &&
    (typeof spreadValue !== "number" || !Number.isFinite(spreadValue) || spreadValue < 0)
  ) {
    return NextResponse.json(
      { error: "spread must be a non-negative finite number when provided." },
      { status: 400 }
    );
  }

  // The guards above establish these runtime shapes; the assertions only
  // communicate that validation to TypeScript.
  const validatedTimeframes = body.timeframes as BlackRodTimeframeInput[];
  const dailyCandles = body.dailyCandles as BlackRodCandle[] | undefined;
  const weeklyCandles = body.weeklyCandles as BlackRodCandle[] | undefined;

  const payload: BacktestRequest = {
    timeframes: validatedTimeframes,
    ...(dailyCandles === undefined ? {} : { dailyCandles }),
    ...(weeklyCandles === undefined ? {} : { weeklyCandles }),
    ...(startingBalance === undefined ? {} : { startingBalance }),
    ...(riskPercent === undefined ? {} : { riskPercent }),
    ...(spreadValue === undefined ? {} : { spread: spreadValue }),
  };

  try {
    const result = runHistoricalBacktest(payload);
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Historical backtest failed.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}

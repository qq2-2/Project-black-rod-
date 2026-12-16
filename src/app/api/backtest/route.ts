import { NextRequest, NextResponse } from "next/server";
import {
  runHistoricalBacktest,
  type HistoricalBacktestRequest,
} from "@/lib/black-rod/backtest";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const MAX_CANDLES = 5000;
const ALLOWED_TIMEFRAMES = new Set(["5min", "15min", "1h", "4h", "1day"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (!isRecord(body)) {
    return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
  }

  const timeframe = body.timeframe;
  const candles = body.candles;

  if (typeof timeframe !== "string" || !ALLOWED_TIMEFRAMES.has(timeframe)) {
    return NextResponse.json(
      { error: "Invalid timeframe. Use 5min, 15min, 1h, 4h, or 1day." },
      { status: 400 }
    );
  }

  if (!Array.isArray(candles) || candles.length < 2 || candles.length > MAX_CANDLES) {
    return NextResponse.json(
      { error: `candles must contain between 2 and ${MAX_CANDLES} rows.` },
      { status: 400 }
    );
  }

  const payload: HistoricalBacktestRequest = {
    timeframe,
    candles,
    ...(typeof body.startDate === "string" ? { startDate: body.startDate } : {}),
    ...(typeof body.endDate === "string" ? { endDate: body.endDate } : {}),
  };

  try {
    const result = runHistoricalBacktest(payload);
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Historical backtest failed.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}

import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const SYMBOL = "XAU/USD";
const REQUEST_TIMEOUT_MS = 20_000;
const CACHE_SECONDS = 60;

const VALID_INTERVALS = [
  "5min",
  "15min",
  "1h",
  "4h",
  "1day",
] as const;

type Interval = (typeof VALID_INTERVALS)[number];

type TwelveDataCandle = {
  datetime?: unknown;
  open?: unknown;
  high?: unknown;
  low?: unknown;
  close?: unknown;
  volume?: unknown;
};

function jsonError(
  error: string,
  status: number,
  details?: string
) {
  return NextResponse.json(
    {
      error,
      ...(details ? { details } : {}),
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}

function parseCandle(candle: TwelveDataCandle) {
  const datetime =
    typeof candle?.datetime === "string"
      ? candle.datetime.trim()
      : "";

  const open = Number(candle?.open);
  const high = Number(candle?.high);
  const low = Number(candle?.low);
  const close = Number(candle?.close);

  const volume =
    candle?.volume === undefined ||
    candle?.volume === null ||
    candle?.volume === ""
      ? null
      : Number(candle.volume);

  const timestamp = Date.parse(datetime);

  const validPrices =
    [open, high, low, close].every(
      (value) => Number.isFinite(value) && value > 0
    );

  const validRange =
    high >= low &&
    high >= open &&
    high >= close &&
    low <= open &&
    low <= close;

  const validVolume =
    volume === null ||
    (Number.isFinite(volume) && volume >= 0);

  if (
    !datetime ||
    !Number.isFinite(timestamp) ||
    !validPrices ||
    !validRange ||
    !validVolume
  ) {
    return null;
  }

  return {
    datetime,
    open,
    high,
    low,
    close,
    volume,
  };
}

export async function GET(request: NextRequest) {
  const apiKey = process.env.TWELVE_DATA_API_KEY;

  if (!apiKey) {
    return jsonError(
      "TWELVE_DATA_API_KEY is not configured",
      503,
      "Add the key as a server-side environment variable before requesting market data."
    );
  }

  const { searchParams } = new URL(request.url);

  const intervalParam =
    searchParams.get("interval") || "5min";

  if (
    !VALID_INTERVALS.includes(
      intervalParam as Interval
    )
  ) {
    return jsonError(
      "Invalid interval",
      400,
      "Use one of: 5min, 15min, 1h, 4h, or 1day."
    );
  }

  const rawOutputsize =
    searchParams.get("outputsize") ?? "500";

  const parsedOutputsize = Number(rawOutputsize);

  if (
    !Number.isFinite(parsedOutputsize) ||
    !Number.isInteger(parsedOutputsize)
  ) {
    return jsonError(
      "Invalid outputsize",
      400,
      "Outputsize must be a whole number between 1 and 5000."
    );
  }

  const outputsize = Math.min(
    5000,
    Math.max(1, parsedOutputsize)
  );

  const url = new URL(
    "https://api.twelvedata.com/time_series"
  );

  url.searchParams.set("symbol", SYMBOL);
  url.searchParams.set("interval", intervalParam);
  url.searchParams.set("outputsize", String(outputsize));
  url.searchParams.set("apikey", apiKey);
  url.searchParams.set("format", "JSON");
  url.searchParams.set("timezone", "UTC");

  try {
    const response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      next: {
        revalidate: CACHE_SECONDS,
      },
    });

    const responseText = await response.text();

    let data: any;

    try {
      data = JSON.parse(responseText);
    } catch {
      console.error("Twelve Data returned non-JSON candle data.", {
        httpStatus: response.status,
        interval: intervalParam,
      });

      return jsonError(
        "Twelve Data returned an unreadable response",
        502,
        "The market-data provider did not return valid JSON. Please retry shortly."
      );
    }

    if (!response.ok || data?.status === "error") {
      const providerMessage =
        typeof data?.message === "string"
          ? data.message
          : `HTTP ${response.status}`;

      console.error("Twelve Data candle request failed.", {
        httpStatus: response.status,
        interval: intervalParam,
        outputsize,
        providerMessage,
      });

      return jsonError(
        "Failed to fetch XAU/USD candles",
        502,
        providerMessage
      );
    }

    if (!Array.isArray(data?.values)) {
      console.error("Twelve Data candle response had no values array.", {
        interval: intervalParam,
        providerCode: data?.code ?? null,
        providerMessage: data?.message ?? null,
      });

      return jsonError(
        "No candle data was returned",
        502,
        typeof data?.message === "string"
          ? data.message
          : "Twelve Data returned an unexpected response."
      );
    }

    const candles = (data.values as TwelveDataCandle[])
      .map(parseCandle)
      .filter(
        (
          candle
        ): candle is NonNullable<typeof candle> =>
          candle !== null
      )
      .sort(
        (a, b) =>
          Date.parse(a.datetime) - Date.parse(b.datetime)
      );

    if (candles.length === 0) {
      return jsonError(
        "No valid XAU/USD candles were returned",
        502,
        "The provider returned data, but none of the candles passed timestamp and OHLC validation."
      );
    }

    return NextResponse.json(
      {
        symbol: SYMBOL,
        interval: intervalParam,
        requested: outputsize,
        count: candles.length,
        candles,
        meta: data?.meta ?? null,
        generatedAt: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          "Cache-Control":
            `public, s-maxage=${CACHE_SECONDS}, stale-while-revalidate=30`,
        },
      }
    );
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === "TimeoutError" ||
        error.name === "AbortError");

    console.error("Twelve Data candle route error.", {
      interval: intervalParam,
      outputsize,
      error:
        error instanceof Error
          ? error.message
          : "Unknown server error",
    });

    return jsonError(
      isTimeout
        ? "Twelve Data request timed out"
        : "Unexpected error while fetching market data",
      isTimeout ? 504 : 502,
      isTimeout
        ? "The market-data provider did not respond within 20 seconds. Please retry."
        : error instanceof Error
          ? error.message
          : "Unknown server error."
    );
  }
}

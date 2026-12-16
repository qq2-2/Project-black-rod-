# Historical Validation Data

## Purpose

This document defines the data requirements for validating Project Black Rod's XAU/USD historical replay and deterministic trade-validation logic. It is a validation specification, not a claim that a verified historical dataset is included in this repository.

## Required candle fields

Each candle must contain:

- `timestamp`: candle **open** time in UTC, represented consistently (ISO-8601 or Unix milliseconds; do not mix formats in one dataset).
- `open`: opening price.
- `high`: highest price.
- `low`: lowest price.
- `close`: closing price.
- `volume`: volume when supplied by the provider. If unavailable or not meaningful for the instrument/feed, preserve that fact rather than fabricating a value.

All prices must be finite numbers. Each candle must satisfy `high >= max(open, close)` and `low <= min(open, close)`, with `high >= low` and positive prices for XAU/USD.

## Required timeframes

The intended analysis stack is 1D, 4H, 1H, 15M and 5M. Keep each timeframe in its own ordered series. Record the provider, symbol, timeframe, retrieval time, timezone convention and any missing-data handling alongside the dataset.

## Data integrity checks

Before replay, reject or explicitly flag:

1. Duplicate timestamps within a timeframe.
2. Timestamps that are not strictly increasing after sorting.
3. Invalid OHLC relationships or non-finite prices.
4. Unexpected gaps, overlapping candles, or inconsistent candle durations.
5. Mixed symbols, providers, price scales or timestamp units.
6. Missing higher-timeframe candles required by the replay window.

Do not silently interpolate missing OHLC candles. If a provider returns incomplete data, mark the affected interval and exclude it from any metric that requires complete observations.

## No-look-ahead replay rules

- Process candles chronologically.
- At a decision timestamp, expose only candles that would have been closed and available at that time.
- Do not use a higher-timeframe candle's final high, low or close before that candle has closed.
- Confirm swings, structure breaks, liquidity sweeps, displacement, fair-value gaps and order blocks only when the engine's confirmation rules would have made them knowable.
- Apply spread, slippage, fees and execution assumptions explicitly. If these are unknown, label results as gross/theoretical rather than net/live-like.
- Keep signal time, entry time, exit time and the candle data used for each decision separately traceable.

## Validation scenarios

A reliable test dataset should include independently labelled examples of:

- A valid bullish and bearish structure transition.
- A swing that is not yet confirmed and must not be used early.
- A confirmed liquidity sweep and a move that merely touches liquidity without satisfying the sweep rule.
- Valid and invalid displacement/FVG conditions.
- An order block that is later invalidated.
- Premium/discount calculations with known dealing ranges.
- A setup that fails each validator gate, including risk/reward below the configured minimum.
- A valid setup that passes all deterministic gates.
- Missing candles and timeframe-boundary cases.

Expected labels should be written independently of the implementation being tested. Avoid generating expected outcomes by calling the same production functions under test.

## Dataset provenance and reporting

For every validation run, retain:

- Original provider/export and retrieval date.
- Symbol and timeframe for every series.
- UTC timestamp convention and candle interval convention.
- Any filtering, deduplication or excluded intervals.
- Replay start/end times and engine/configuration version.
- Execution assumptions and whether reported performance is gross or net.

Do not describe a backtest as verified, profitable, or representative of live performance solely because unit tests pass. Historical results are sensitive to data quality, execution assumptions and market-regime selection. This repository document does not supply market data or establish any performance result.

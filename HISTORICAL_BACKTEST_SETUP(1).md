# Black Rod Historical Backtest Setup

## Purpose

This document describes the intended setup and operating rules for historical candle replay in Project Black Rod. It is a setup guide, not proof that a backtest route, replay interface, data store, or test suite is already implemented.

## 1. Keep the deterministic engine in control

Historical replay must call the same deterministic Black Rod engine used for current-market analysis. Do not create a second set of swing, structure, liquidity, displacement, FVG, order-block, premium/discount, confluence, or entry-validation rules inside the backtest code.

The deterministic validator remains the final authority. AI commentary may be recorded for comparison, but it must not create, approve, or modify a trade that the deterministic validator rejects.

## 2. Historical candle input

Use timestamped OHLC candles for each timeframe. At minimum, preserve:

- timestamp / datetime;
- open;
- high;
- low;
- close.

Candles must be in strictly chronological order, with no duplicate timestamps. Do not silently sort, interpolate, or discard malformed candles. Reject invalid input and report which timeframe and candle caused the problem.

Use the same symbol and data-source conventions as the live analysis. Record the source, symbol, timeframe, retrieval period, and timezone for every dataset. Do not mix candle feeds or timezone conventions within one replay without an explicit normalization step.

## 3. Replay procedure

1. Load a fixed historical dataset and record its provenance.
2. Validate the dataset before replay. Reject malformed or out-of-order candles.
3. Replay candles in chronological order.
4. At each replay step, expose only information that would have been available at that point in time. Do not pass future candles into the engine or use future candles to confirm a pivot early.
5. Run the deterministic engine using the candle window available at that replay step.
6. Record the engine result, validation status, reason codes, entry, stop-loss, take-profit, and calculated risk-to-reward where supplied by the engine.
7. Track subsequent price movement only after the signal decision has been recorded. This later movement is outcome data, not evidence available to the signal at decision time.
8. Report rejected/invalid setups as well as accepted setups. Never omit losses or rejected signals from the report.

## 4. Avoiding look-ahead bias

A historical replay is invalid if it uses information from candles after the decision timestamp to form that decision. In particular:

- confirmed swing pivots must not be treated as known before the required right-side candles have closed;
- a liquidity sweep must be evaluated only against a liquidity level that was already confirmed;
- higher-timeframe candles must be limited to candles that had closed by the replay timestamp;
- FVG and order-block mitigation must not be inferred from later candles;
- entry, stop-loss, and target levels must be frozen at the decision point unless the strategy explicitly models a later rule-based adjustment.

## 5. Trade outcome accounting

Define the fill model before running a test. State whether entry is assumed at the signal close, next candle open, or another explicit price rule. Include spread, commission, slippage, and funding/swap costs when those costs apply and when reliable inputs are available. If costs are not modelled, label the results as gross and do not present them as net performance.

If both stop-loss and take-profit are touched within the same candle and lower-timeframe ordering is unavailable, use a conservative documented rule (for example, count the stop as hit first) rather than assuming the favorable sequence.

Do not count a setup as a completed trade unless the entry-fill rule is met. Track unfilled, expired, invalidated, stopped, and target-reached outcomes separately.

## 6. Required report fields

A replay report should identify:

- symbol and data source;
- tested date range and timezone;
- timeframe(s);
- dataset candle counts and validation errors;
- strategy / engine version;
- replay assumptions and transaction-cost assumptions;
- number of valid signals, rejected signals, filled trades, and unfilled signals;
- wins, losses, breakeven outcomes, and unresolved outcomes;
- gross and net results where costs are modelled;
- maximum drawdown and sample size;
- known limitations.

Include the raw trade/event log so aggregate metrics can be independently checked. Do not describe a small or incomplete sample as proof of profitability.

## 7. Validation and regression checks

Before relying on a replay result, run the engine regression tests, historical backtest tests, AI-pipeline configuration test, and production build. Tests should cover malformed candles, duplicate/out-of-order timestamps, right-edge swing confirmation, previously confirmed liquidity levels, opposing higher-timeframe evidence, and the validator's minimum risk-to-reward threshold of 1:3.5.

The repository's `package.json` currently declares `test:engine` as `node scripts/test-black-rod-engine.cjs`. Ensure that script exists before running `npm run test:engine`. Do not report a test as passed if its script did not run.

## 8. Current implementation status

This document specifies safe replay requirements. It does not assert that the historical backtest API route, replay UI, persistence, performance metrics, or automated tests are implemented. Verify those components in the repository and run the checks above before deployment.

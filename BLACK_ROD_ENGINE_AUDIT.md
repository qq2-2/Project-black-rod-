# Black Rod Deterministic Engine — Audit Notes

**Document purpose:** describe the deterministic engine currently present in `src/lib/black-rod/`. This is an implementation review guide, not a claim that the engine has passed independent validation, live-market testing, or a production build.

## 1. Authority and scope

The deterministic Black Rod engine is the final gate for setup validity. AI model commentary must be treated as analytical input only; it must not override deterministic candle evidence or turn an invalid setup into a valid trade.

The current engine entry points are `runBlackRodEngine` and `runBlackRodMultiTimeframeEngine` in `engine.ts`.

## 2. Processing sequence

For each supplied timeframe, the engine runs these modules in sequence:

1. **Swings** — detects confirmed swing highs and lows. The right edge is not treated as confirmed until the required right-side candles exist.
2. **Structure** — classifies swing structure and detects structure events including BOS, CHoCH, and MSS.
3. **Liquidity** — maps swing-based liquidity, equal levels, previous-period levels supplied to the module, and liquidity-sweep events.
4. **Displacement** — evaluates directional candle expansion using body/range and close-location characteristics.
5. **Fair value gaps** — detects three-candle imbalance zones and tracks mitigation state.
6. **Order blocks** — identifies candidate zones using displacement and the preceding opposing candle.
7. **Premium/discount** — evaluates price location within the dealing range derived from confirmed swing structure.
8. **Confluence** — aggregates evidence from the preceding modules. Confluence is not itself the final trade decision.
9. **Entry validator** — applies the deterministic confirmation gates and calculates/validates trade levels.

## 3. Entry-validation gates

The engine documents the intended confirmation order as:

`LIQUIDITY → SWEEP → DISPLACEMENT → MSS/CHoCH/BOS → FVG/OB → PREMIUM/DISCOUNT → MTF CONFLUENCE → R:R >= 1:3.5`

The validator checks for a confirmed wick-through-and-reclaim liquidity sweep, directional displacement, a confirmed structure shift/break, supporting FVG or order-block evidence, dealing-range location, confluence, and a minimum risk-to-reward ratio of 1:3.5. Missing confirmations should result in a wait/no-valid-entry outcome rather than a forced trade.

The exact pass/fail result is the validator's output (`EntryValidationResult`), not an AI model's confidence score.

## 4. Candle-data integrity

`engine.ts` validates candle input before analysis:

- OHLC values must be finite numbers.
- A datetime must be present and parseable.
- High/low bounds must contain the open and close.
- Candles must be strictly chronological; duplicate or out-of-order timestamps are rejected.
- The engine preserves source order and does not silently sort or filter malformed rows.
- Empty primary timeframe candle input is rejected.

The latest candle close is used as the timeframe's analysis price when available. `currentPrice` is still required to be a finite number by the public engine input contract.

## 5. Multi-timeframe handling

The engine can process a primary timeframe plus explicitly supplied higher timeframes. Each timeframe is analyzed independently. A valid primary-timeframe setup is downgraded to an invalid/partial wait state if a higher timeframe has confirmed opposing directional evidence. A higher timeframe does not independently create a trade.

Daily and weekly candle arrays are accepted by the engine. The current engine passes daily candles into liquidity analysis. Weekly candles are accepted for API compatibility but are not currently consumed by the liquidity implementation in this engine path (`weeklyCandles` is explicitly unused). Do not assume previous-week liquidity is active until that integration is implemented and tested.

## 6. Separation from AI analysis

The AI pipeline may explain market context, challenge interpretations, or summarize the deterministic findings. It must not:

- bypass a failed validator gate;
- invent a liquidity sweep, structure break, FVG, order block, or candle value;
- change entry, stop-loss, or take-profit levels without deterministic recalculation;
- lower the minimum R:R requirement;
- convert `NO VALID ENTRY` / wait status into a trade signal.

If AI analysis conflicts with the deterministic engine, preserve the engine's validation result and expose the disagreement for review.

## 7. Known limitations and items requiring verification

This document does not certify the following:

- that every detection rule is profitable or statistically robust;
- that all historical replay timestamps and candle feeds are correctly aligned;
- that the backtest route, replay UI, or persistence layer exists or works;
- that every optional data source (especially weekly liquidity) is wired into the engine;
- that the repository compiles or all tests pass in the deployment environment;
- that any result represents a guaranteed future market outcome.

Before deployment, run the repository's engine regression tests, historical replay tests, AI-pipeline configuration tests, and a production build. Inspect failures rather than weakening assertions to make tests pass. Historical tests should include malformed/out-of-order candles, unconfirmed right-edge pivots, sweeps that occur before a liquidity level is confirmed, opposing higher-timeframe evidence, and R:R values immediately below and at 1:3.5.

## 8. Change-control requirements

Any change to swing confirmation, liquidity-sweep rules, structure confirmation, validator gates, trade-level calculations, or the minimum R:R must be accompanied by:

1. a focused regression test;
2. a historical replay test using known candle data;
3. an updated explanation of the changed rule;
4. confirmation that AI output cannot bypass the deterministic validator.

**Current minimum R:R policy recorded by the implementation:** 1:3.5. Do not change this threshold without an explicit product decision.

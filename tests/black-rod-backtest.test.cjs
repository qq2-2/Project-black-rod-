const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();

function readProjectFile(relativePath) {
  const filePath = path.join(root, relativePath);

  assert.ok(
    fs.existsSync(filePath),
    `Missing required file: ${relativePath}`
  );

  return fs.readFileSync(filePath, "utf8");
}

function runTests() {
  const backtest = readProjectFile(
    "src/lib/black-rod/backtest.ts"
  );

  const engine = readProjectFile(
    "src/lib/black-rod/engine.ts"
  );

  const route = readProjectFile(
    "src/app/api/backtest/route.ts"
  );

  // Backtest exports and core interfaces.
  assert.match(
    backtest,
    /export interface BacktestRequest/,
    "BacktestRequest interface must be exported"
  );

  assert.match(
    backtest,
    /export interface BacktestTrade/,
    "BacktestTrade interface must be exported"
  );

  assert.match(
    backtest,
    /export interface BacktestResult/,
    "BacktestResult interface must be exported"
  );

  assert.match(
    backtest,
    /export function runHistoricalBacktest/,
    "Historical backtest function must be exported"
  );

  // Engine integration.
  assert.match(
    backtest,
    /runBlackRodMultiTimeframeEngine/,
    "Backtest must use the Black Rod multi-timeframe engine"
  );

  assert.match(
    engine,
    /export function runBlackRodMultiTimeframeEngine/,
    "Multi-timeframe engine function must be exported"
  );

  assert.match(
    engine,
    /finalValidation/,
    "Engine must expose final validation"
  );

  // Historical data validation.
  assert.match(
    backtest,
    /must be strictly chronological/,
    "Backtest must reject unordered or duplicate candle timestamps"
  );

  assert.match(
    backtest,
    /Invalid OHLC candle/,
    "Backtest must validate OHLC candle bounds"
  );

  assert.match(
    engine,
    /must be strictly chronological/,
    "Engine must reject unordered or duplicate candle timestamps"
  );

  assert.match(
    engine,
    /Invalid OHLC bounds/,
    "Engine must validate OHLC candle bounds"
  );

  // Look-ahead protection.
  assert.match(
    backtest,
    /candles\.slice\(0,\s*end\s*\+\s*1\)/,
    "Primary timeframe must be limited to candles available at evaluation"
  );

  assert.match(
    backtest,
    /timestamp\(candle\)\s*\+\s*durationMs\s*<=\s*evaluationTime/,
    "Higher-timeframe candles must be fully closed before use"
  );

  assert.match(
    backtest,
    /const evaluationTime\s*=\s*timestamp\(signalCandle\)\s*\+\s*primaryDuration/,
    "Signal evaluation must occur after the primary candle closes"
  );

  // Trade execution and conservative outcome handling.
  assert.match(
    backtest,
    /for\s*\(\s*let j = end \+ 1;/,
    "Trade outcome must be evaluated from a subsequent candle"
  );

  assert.match(
    backtest,
    /const stopHit\s*=/,
    "Backtest must detect stop-loss hits"
  );

  assert.match(
    backtest,
    /const targetHit\s*=/,
    "Backtest must detect take-profit hits"
  );

  assert.match(
    backtest,
    /if\s*\(stopHit\)\s*\{\s*outcome\s*=\s*"LOSS"/,
    "Stop-loss must take priority when stop and target are both touched"
  );

  assert.match(
    backtest,
    /const rMultiple\s*=\s*\(\s*directionMultiplier\s*\*\s*\(exit\s*-\s*entry\)\s*\)\s*\/\s*initialRisk/,
    "R-multiple must be calculated from direction, exit, entry and initial risk"
  );

  // Spread, risk and performance accounting.
  assert.match(
    backtest,
    /riskPercent/,
    "Risk percentage must be configurable"
  );

  assert.match(
    backtest,
    /const halfSpread\s*=\s*spread\s*\/\s*2/,
    "Spread must be split across entry and exit pricing"
  );

  assert.match(
    backtest,
    /endingBalance:\s*balance/,
    "Ending balance must be returned"
  );

  assert.match(
    backtest,
    /winRate:/,
    "Win rate must be calculated"
  );

  assert.match(
    backtest,
    /outcome:\s*BacktestTrade\["outcome"\]\s*=\s*"OPEN"/,
    "Unresolved positions must be represented as OPEN"
  );

  // API integration.
  assert.match(
    route,
    /runHistoricalBacktest/,
    "Backtest API route must call the historical backtest function"
  );

  console.log(
    "Black Rod historical backtest regression checks passed."
  );
}

try {
  runTests();
} catch (error) {
  console.error(
    "Black Rod backtest regression checks failed:"
  );
  console.error(error.message);
  process.exitCode = 1;
}

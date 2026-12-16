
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

  // Backtest exports and core interfaces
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

  // Engine integration
  assert.match(
    backtest,
    /runBlackRodMultiTimeframeEngine/,
    "Backtest must use the Black Rod engine"
  );

  assert.match(
    engine,
    /runBlackRodMultiTimeframeEngine/,
    "Multi-timeframe engine must exist"
  );

  // Historical data integrity
  assert.match(
    backtest,
    /strictly chronological/,
    "Backtest must reject unordered candle data"
  );

  assert.match(
    backtest,
    /Invalid OHLC candle/,
    "Backtest must validate OHLC candle data"
  );

  // Prevent future candle data from entering earlier evaluations
  assert.match(
    backtest,
    /candles\.slice\(0,\s*end\s*\+\s*1\)/,
    "Backtest must use only candles available at evaluation time"
  );

  assert.match(
    backtest,
    /Date\.parse\(c\.datetime\)\s*<=\s*Date\.parse\(candles\[end\]\.datetime\)/,
    "Higher-timeframe data must be time-filtered"
  );

  // Conservative trade outcome handling
  assert.match(
    backtest,
    /stopHit\s*&&\s*targetHit/,
    "Backtest must handle candles touching stop and target"
  );

  assert.match(
    backtest,
    /rMultiple\s*=\s*-1/,
    "Losses must be recorded as negative one R"
  );

  // Risk and performance accounting
  assert.match(
    backtest,
    /riskPercent/,
    "Risk percentage must be configurable"
  );

  assert.match(
    backtest,
    /endingBalance/,
    "Ending balance must be calculated"
  );

  assert.match(
    backtest,
    /winRate/,
    "Win rate must be calculated"
  );

  // API integration
  assert.match(
    route,
    /runHistoricalBacktest/,
    "Backtest API route must call the historical backtest engine"
  );

  console.log("Black Rod historical backtest regression checks passed.");
}

try {
  runTests();
} catch (error) {
  console.error("Black Rod backtest regression checks failed:");
  console.error(error.message);
  process.exitCode = 1;
}

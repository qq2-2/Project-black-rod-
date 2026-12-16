
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();

function readFile(relativePath) {
  const fullPath = path.join(root, relativePath);

  assert.ok(
    fs.existsSync(fullPath),
    `Missing required file: ${relativePath}`
  );

  return fs.readFileSync(fullPath, "utf8");
}

function testEngine() {
  const engine = readFile(
    "src/lib/black-rod/engine.ts"
  );

  const validator = readFile(
    "src/lib/black-rod/validator.ts"
  );

  const swings = readFile(
    "src/lib/black-rod/swings.ts"
  );

  const structure = readFile(
    "src/lib/black-rod/structure.ts"
  );

  const liquidity = readFile(
    "src/lib/black-rod/liquidity.ts"
  );

  // Engine public API
  assert.match(
    engine,
    /export function runBlackRodEngine/,
    "Single-timeframe engine must be exported"
  );

  assert.match(
    engine,
    /export function runBlackRodMultiTimeframeEngine/,
    "Multi-timeframe engine must be exported"
  );

  assert.match(
    engine,
    /export function getBlackRodSummary/,
    "Engine summary function must be exported"
  );

  // Core analysis modules
  assert.match(
    engine,
    /detectSwings/,
    "Engine must integrate swing detection"
  );

  assert.match(
    engine,
    /analyzeStructure/,
    "Engine must integrate market structure analysis"
  );

  assert.match(
    engine,
    /analyzeLiquidity/,
    "Engine must integrate liquidity analysis"
  );

  assert.match(
    engine,
    /detectDisplacements/,
    "Engine must integrate displacement detection"
  );

  assert.match(
    engine,
    /detectFVGs/,
    "Engine must integrate fair value gap detection"
  );

  assert.match(
    engine,
    /detectOrderBlocks/,
    "Engine must integrate order block detection"
  );

  assert.match(
    engine,
    /analyzePremiumDiscount/,
    "Engine must integrate premium/discount analysis"
  );

  assert.match(
    engine,
    /analyzeConfluence/,
    "Engine must integrate confluence analysis"
  );

  assert.match(
    engine,
    /validateEntry/,
    "Engine must integrate deterministic entry validation"
  );

  // Candle validation
  assert.match(
    engine,
    /Number\.isFinite/,
    "Engine must reject non-finite market values"
  );

  assert.match(
    engine,
    /strictly chronological/,
    "Engine must reject unordered candles"
  );

  assert.match(
    engine,
    /Invalid OHLC bounds/,
    "Engine must validate OHLC relationships"
  );

  // Validator requirements
  assert.match(
    validator,
    /minimumRiskReward:\s*3\.5/,
    "Default minimum risk/reward must be 1:3.5"
  );

  assert.match(
    validator,
    /export function validateEntry/,
    "Deterministic validator must be exported"
  );

  assert.match(
    validator,
    /NO VALID ENTRY YET/,
    "Validator must support a wait/no-entry decision"
  );

  assert.match(
    validator,
    /minimumRiskReward/,
    "Validator must enforce minimum risk/reward"
  );

  // Swing confirmation
  assert.match(
    swings,
    /export function detectSwings/,
    "Swing detector must be exported"
  );

  assert.match(
    swings,
    /confirmed/i,
    "Swing logic must account for confirmation"
  );

  // Structure and liquidity
  assert.match(
    structure,
    /export function analyzeStructure/,
    "Structure analysis must be exported"
  );

  assert.match(
    liquidity,
    /export function analyzeLiquidity/,
    "Liquidity analysis must be exported"
  );

  console.log(
    "Black Rod engine regression checks passed."
  );
}

try {
  testEngine();
} catch (error) {
  console.error(
    "Black Rod engine regression checks failed:"
  );

  console.error(error.message);
  process.exitCode = 1;
    }
    

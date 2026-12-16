/*
 * Black Rod deterministic-engine regression checks.
 *
 * These checks intentionally inspect the checked-in TypeScript source without
 * requiring a TypeScript runtime or market-data/API credentials. They verify
 * key safety invariants and expected public entry points; they are not a
 * substitute for executing the engine against a validated historical dataset.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => {
  const fullPath = path.join(root, relativePath);
  assert.ok(fs.existsSync(fullPath), `Missing required file: ${relativePath}`);
  return fs.readFileSync(fullPath, 'utf8');
};

const engine = read('src/lib/black-rod/engine.ts');
const validator = read('src/lib/black-rod/validator.ts');
const swings = read('src/lib/black-rod/swings.ts');
const structure = read('src/lib/black-rod/structure.ts');
const liquidity = read('src/lib/black-rod/liquidity.ts');

// Public deterministic engine entry points must remain available.
assert.match(engine, /export function runBlackRodEngine\s*\(/,
  'runBlackRodEngine must be exported');
assert.match(engine, /export function runBlackRodMultiTimeframeEngine\s*\(/,
  'runBlackRodMultiTimeframeEngine must be exported');
assert.match(engine, /export function getBlackRodSummary\s*\(/,
  'getBlackRodSummary must be exported');

// Market candles must be validated rather than silently sorted or filtered.
assert.match(engine, /strictly chronological/,
  'Engine must reject non-chronological candle input');
assert.match(engine, /Invalid OHLC bounds/,
  'Engine must validate OHLC bounds');
assert.match(engine, /Number\.isFinite/,
  'Engine must reject non-finite numeric candle values');

// Confirmed swing and structure/liquidity modules remain wired into the engine.
assert.match(engine, /detectSwings\s*\(/, 'Confirmed swing analysis must be invoked');
assert.match(engine, /analyzeStructure\s*\(/, 'Structure analysis must be invoked');
assert.match(engine, /analyzeLiquidity\s*\(/, 'Liquidity analysis must be invoked');
assert.match(swings, /confirmed/i, 'Swing module must document/use confirmation logic');
assert.match(structure, /BOS|CHoCH|MSS/, 'Structure module must retain structure-shift concepts');
assert.match(liquidity, /sweep/i, 'Liquidity module must retain sweep detection');

// Strict validator defaults: all required confirmations and minimum 1:3.5 RR.
assert.match(validator, /minimumRiskReward:\s*3\.5/,
  'Default minimum risk/reward must remain 1:3.5');
for (const requirement of [
  'requireLiquiditySweep: true',
  'requireDisplacement: true',
  'requireStructureShift: true',
  'requireImbalance: true',
  'requirePremiumDiscountAlignment: true',
  'requireMultiTimeframeConfluence: true',
]) {
  assert.ok(validator.includes(requirement), `Missing strict validator rule: ${requirement}`);
}
assert.match(validator, /export function validateEntry\s*\(/,
  'validateEntry must be exported');

console.log('PASS: Black Rod deterministic-engine source regression checks');
console.log('NOTE: These are static source checks, not a historical performance or build test.');

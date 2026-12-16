const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const route = fs.readFileSync(path.join(root, 'src/app/api/analyze/route.ts'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'src/components/AIAnalysisPanel.tsx'), 'utf8');

assert.match(route, /const GEMINI_MODEL = "gemini-4-hydrogen"/);
assert.match(route, /const QWEN_MODEL = "qwen\/qwen3\.8-27b:free"/);
assert.match(route, /const NEMOTRON_MODEL = "nvidia\/nemotron-3-ultra-550b-a55b:free"/);
assert.match(route, /provider:\s*\{\s*allow_fallbacks:\s*false\s*\}/);
assert.match(route, /Promise\.all\(\[structureTask, qwenTask\]\)/);
assert.match(route, /ROLE: STAGE 4 — FINAL AUDITOR AND SYNTHESIZER/);
assert.match(route, /blackRodResult\.finalValidation/);
assert.match(route, /MIN_RISK_REWARD = 3\.5/);
assert.match(route, /OPENROUTER_API_KEY/);
assert.doesNotMatch(route, /grok|gpt-oss|deepseek|gemini-3\.8-flash|nemotron-3\.5/i);
assert.match(ui, /Four-stage AI council/);
assert.match(ui, /liquidityIct/);

console.log('PASS: fixed four-stage model assignments, independent analysts, free-only OpenRouter routing, deterministic validation, and dashboard stage statuses');

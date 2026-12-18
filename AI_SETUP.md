# Project Black Rod — API and AI pipeline setup

This file documents the API providers and the exact model assignments used by the current source code.

## Required server-side environment variables

Set these variables in the hosting provider's server-side environment settings:

| Variable | Provider | Used by |
|---|---|---|
| `GEMINI_API_KEY` | Google AI Studio | Gemini 4 Hydrogen analysis stages |
| `TWELVE_DATA_API_KEY` | Twelve Data | XAU/USD candles and price data |
| `MARKETAUX_API_KEY` | Marketaux | Financial news |
| `OPENROUTER_API_KEY` | OpenRouter | Qwen and NVIDIA Nemotron analysis stages |

Important:
- Keep every key server-side.
- Never prefix these variables with `NEXT_PUBLIC_`.
- Never paste real API keys into source files or commit them to GitHub.
- One OpenRouter API key is shared by both OpenRouter model calls.
- Do not add separate API keys for Qwen and Nemotron.

## Fixed AI model assignments

The analysis route uses these exact model IDs:

1. **Gemini 4 Hydrogen** — `gemini-4-hydrogen`
   - Stage 1: independent 1D/4H/1H structure analysis.
   - Stage 4: final audit and synthesis.

2. **Qwen3.8 27B (free)** — `qwen/qwen3.8-27b:free`
   - Stage 2: independent liquidity and ICT analysis.

3. **NVIDIA Nemotron 3 Ultra 550B (free)** — `nvidia/nemotron-3-ultra-550b-a55b:free`
   - Stage 3: challenges deterministic evidence and both analyst reports.

The first two analysts receive the same immutable market snapshot and do not see each other's reports. Nemotron receives the original evidence and both reports. The final Gemini stage receives the original evidence, prior reports, and explicit stage statuses.

## OpenRouter protections

- Qwen and Nemotron use the exact `:free` model IDs above.
- `provider.allow_fallbacks` is set to `false`.
- There is no paid-model fallback, alternate-model fallback, Grok, GPT-OSS, or DeepSeek route.
- Both model calls use the same `OPENROUTER_API_KEY`.
- If the OpenRouter key is missing, those stages are disabled.
- If a free endpoint is rate-limited or unavailable, its stage reports a non-success status; it is not silently replaced.
- Free model availability and usage limits are controlled by OpenRouter.

## Gemini billing note

Gemini Hydrogen's free-tier eligibility and quota are controlled by the Google AI Studio project. If the project must remain zero-paid, keep it on the free tier and do not enable billing. The application cannot prevent charges if billing is enabled on the Google project.

## Market-data and news notes

- `TWELVE_DATA_API_KEY` is used by the candle and price routes, and by the AI analysis route's market-data retrieval.
- `MARKETAUX_API_KEY` is used by `/api/news`.
- Market-data and news providers may impose quotas, rate limits, symbol coverage, and plan restrictions. A successful API key does not guarantee every requested instrument or endpoint is available under the provider's plan.

## Deployment checklist (for when the project is deployed)

1. Add all four variables in the hosting project's environment settings:
   - `GEMINI_API_KEY`
   - `TWELVE_DATA_API_KEY`
   - `MARKETAUX_API_KEY`
   - `OPENROUTER_API_KEY`
2. Apply them to the environments you intend to use (Production, Preview, and Development as appropriate).
3. Keep the values private; do not commit them to GitHub.
4. Redeploy after adding or changing environment variables.
5. Inspect `/api/analyze` and its `pipeline.stages` response. Each stage must report `SUCCESS` or an explicit non-success status. Do not assume a stage ran merely because the dashboard loaded.
6. Check `/api/news`, `/api/price`, `/api/candles`, and `/api/market-data` separately when validating the provider connections.

## Trading safety

The deterministic Black Rod validator remains the final authority for executable entries. AI output cannot override its rejection. The minimum 1:3.5 risk/reward check remains enforced.

API connectivity is not proof that a trade signal is correct. Do not enable live execution based only on successful API responses.

Project Black Rod — AI pipeline setup
Vercel environment variables
Keep the existing market-data variable:
TWELVE_DATA_API_KEY — existing Twelve Data key for XAU/USD candles.
Set these server-side variables in Vercel:
GEMINI_API_KEY — Google AI Studio Gemini API key. The pipeline calls gemini-4-hydrogen through Google's Interactions API for Stage 1 and Stage 4.
OPENROUTER_API_KEY — one OpenRouter account key shared by the Qwen and Nemotron stages.
Do not add API keys to client-side variables (never prefix them with NEXT_PUBLIC_) and do not commit real keys to GitHub.
Fixed model assignments
Gemini 4 Hydrogen (gemini-4-hydrogen) — independent 1D/4H/1H structure analysis.
Qwen3.8 27B (qwen/qwen3.8-27b:free) — independent liquidity and ICT analysis.
NVIDIA Nemotron 3 Ultra 550B (nvidia/nemotron-3-ultra-550b-a55b:free) — challenges the deterministic evidence and both analyst reports.
Gemini 4 Hydrogen (gemini-4-hydrogen) — final audit and synthesis.
The first two analysts receive the same immutable market snapshot and do not see each other's reports. Nemotron receives the original evidence and both reports. The final Hydrogen stage receives the original evidence, prior reports, and explicit stage statuses.
Free-only protections and limitations
Qwen and Nemotron use the exact :free OpenRouter model IDs and set provider.allow_fallbacks to false.
There is no paid model fallback, alternate-model fallback, Grok, GPT-OSS, or DeepSeek route.
If OPENROUTER_API_KEY is missing, the Qwen and Nemotron stages are marked DISABLED. If a free endpoint is rate-limited or unavailable, its stage reports that status; it is not silently replaced.
OpenRouter free models have provider capacity and usage limits. A :free model may be temporarily unavailable.
Gemini Hydrogen's API free-tier eligibility and quota are controlled by the Google AI Studio project. Keep that project on its free tier and do not enable billing if the project must remain zero-paid. The application cannot prevent charges if billing is enabled on the Google project.
The deterministic Black Rod validator remains the final authority for executable entries. AI output cannot override its rejection, and the 1:3.5 minimum risk/reward check remains enforced.
Deploy checklist
Add GEMINI_API_KEY and OPENROUTER_API_KEY in Vercel Project Settings → Environment Variables (Production, Preview, and Development as needed).
Keep TWELVE_DATA_API_KEY unchanged.
Redeploy after saving the variables.
Open /api/analyze and inspect the returned pipeline.stages object. Each stage must report SUCCESS or an explicit non-success status; never assume a stage ran merely because the dashboard loaded.

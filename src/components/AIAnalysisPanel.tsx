"use client";

import { useState } from "react";

interface KeyLevel {
  label: string;
  price: number;
  type: "support" | "resistance";
}

interface TradePlan {
  currentPrice: number | null;
  dailyContext: string;
  fourHourContext: string;
  oneHourBias: string;
  fifteenMinuteStructure: string;
  fiveMinuteStatus: string;
  marketCondition: string;
  liquidityTarget: number | null;
  bestAction: string;
  entry: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  riskReward: number | null;
  confirmationRequired: string;
  invalidation: string;
}

interface Analysis {
  verdict: "bullish" | "bearish" | "neutral";
  confidence: number;
  headline: string;
  reasoning: string;
  keyLevels: KeyLevel[];
  tradePlan?: TradePlan;
  generatedAt: string;
  pipeline?: {
    stages?: Record<
      string,
      {
        status: string;
        model?: string;
        message?: string | null;
      }
    >;
  };
}

function formatPrice(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "—";
  }

  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function TradeLevel({
  label,
  value,
}: {
  label: string;
  value: number | null | undefined;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-[#23262F] bg-[#0E1016] p-3">
      <span className="text-xs text-[#8891A0]">{label}</span>
      <span className="font-mono text-sm font-semibold text-[#E5E7EB]">
        {formatPrice(value)}
      </span>
    </div>
  );
}


function ExnessGoldRiskCalculator({
  entry,
  stopLoss,
  tp1,
  tp2,
  tp3,
  direction,
}: {
  entry: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  direction: string;
}) {
  const [balance, setBalance] = useState("");
  const [riskPercent, setRiskPercent] = useState("0.5");
  const [accountCurrency, setAccountCurrency] = useState("USD");
  const [accountCurrencyPerUsd, setAccountCurrencyPerUsd] = useState("1");
  const [symbol, setSymbol] = useState("XAUUSDm");
  const [copyStatus, setCopyStatus] = useState("");

  const numericBalance = Number(balance);
  const numericRisk = Number(riskPercent);
  const conversion = Number(accountCurrencyPerUsd);
  const distance =
    entry != null && stopLoss != null
      ? Math.abs(entry - stopLoss)
      : NaN;

  const valid =
    Number.isFinite(numericBalance) &&
    numericBalance > 0 &&
    Number.isFinite(numericRisk) &&
    numericRisk > 0 &&
    numericRisk <= 100 &&
    Number.isFinite(conversion) &&
    conversion > 0 &&
    Number.isFinite(distance) &&
    distance > 0 &&
    (direction === "LONG BUY" || direction === "SHORT SELL");

  // Exness XAUUSD contract size: 100 troy ounces per 1.00 lot.
  // Gold P/L is first calculated in USD, then converted to account currency.
  const riskCash = valid ? numericBalance * (numericRisk / 100) : null;
  const rawLots =
    valid && riskCash != null
      ? riskCash / (distance * 100 * conversion)
      : null;
  const lots =
    rawLots != null
      ? Math.floor((rawLots + Number.EPSILON) * 100) / 100
      : null;
  const belowMinimum = lots != null && lots < 0.01;
  const actualRisk =
    lots != null && lots >= 0.01 && riskCash != null
      ? lots * distance * 100 * conversion
      : null;

  const money = (value: number | null) =>
    value == null
      ? "—"
      : `${accountCurrency} ${value.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`;

  const isBuy = direction === "LONG BUY";
  const estimatedProfit = (target: number | null) => {
    if (
      lots == null ||
      lots < 0.01 ||
      target == null ||
      entry == null ||
      !valid
    ) return null;
    const usdPnl = (isBuy ? target - entry : entry - target) * 100 * lots;
    return usdPnl * conversion;
  };
  const stopEstimate =
    lots != null && lots >= 0.01 && valid && riskCash != null
      ? lots * distance * 100 * conversion
      : null;

  const orderTicket = [
    "BLACK ROD — MANUAL MT5 ORDER TICKET",
    `Symbol: ${symbol.trim()}`,
    `Side: ${isBuy ? "BUY" : "SELL"}`,
    `Volume: ${lots != null && !belowMinimum ? lots.toFixed(2) : "NOT CALCULATED"} lots`,
    `Planned entry: ${formatPrice(entry)}`,
    `Stop-loss: ${formatPrice(stopLoss)}`,
    `Take-profit 1: ${formatPrice(tp1)}`,
    `Take-profit 2: ${formatPrice(tp2)}`,
    `Take-profit 3: ${formatPrice(tp3)}`,
    "Order type: Check live Bid/Ask in MT5 and choose the correct market/pending order type.",
    "Confirm symbol, volume, SL/TP and margin in MT5 before submitting.",
  ].join("\\n");

  async function copyTicket() {
    if (!valid || lots == null || lots < 0.01 || !symbol.trim()) return;
    try {
      await navigator.clipboard.writeText(orderTicket);
      setCopyStatus("Order ticket copied. Paste it into your notes or use it while entering the order in MT5.");
    } catch {
      setCopyStatus("Clipboard access was blocked by your browser. Select and copy the ticket details manually.");
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-[#343945] bg-[#0E1016] p-3 sm:p-4">
      <div className="mb-3">
        <h4 className="font-semibold text-[#E5E7EB]">
          Exness XAUUSD risk calculator
        </h4>
        <p className="mt-1 text-xs leading-5 text-[#8891A0]">
          Standard account · 100 oz contract per 1.00 lot · 0.01 lot minimum.
          Estimates only; confirm the symbol specifications in MT5.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs text-[#AAB2BF]">
          Account balance
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={balance}
            onChange={(event) => setBalance(event.target.value)}
            placeholder="e.g. 100"
            className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white outline-none focus:border-[#C9A84C]"
          />
        </label>

        <label className="text-xs text-[#AAB2BF]">
          Risk per trade (%)
          <input
            type="number"
            inputMode="decimal"
            min="0.01"
            max="100"
            step="0.01"
            value={riskPercent}
            onChange={(event) => setRiskPercent(event.target.value)}
            className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white outline-none focus:border-[#C9A84C]"
          />
        </label>

        <label className="text-xs text-[#AAB2BF]">
          Account currency
          <select
            value={accountCurrency}
            onChange={(event) => {
              const next = event.target.value;
              setAccountCurrency(next);
              setAccountCurrencyPerUsd(next === "USD" ? "1" : "");
            }}
            className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white outline-none focus:border-[#C9A84C]"
          >
            <option value="USD">USD</option>
            <option value="NGN">NGN</option>
            <option value="EUR">EUR</option>
            <option value="GBP">GBP</option>
            <option value="Other">Other</option>
          </select>
        </label>

        <label className="text-xs text-[#AAB2BF]">
          {accountCurrency} per 1 USD
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={accountCurrencyPerUsd}
            onChange={(event) =>
              setAccountCurrencyPerUsd(event.target.value)
            }
            disabled={accountCurrency === "USD"}
            className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white outline-none focus:border-[#C9A84C] disabled:opacity-60"
          />
        </label>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-[#343945] p-3">
          <p className="text-[11px] text-[#8891A0]">Entry to stop distance</p>
          <p className="mt-1 font-mono text-sm text-white">
            {Number.isFinite(distance) ? distance.toFixed(2) : "—"}
          </p>
        </div>
        <div className="rounded-lg border border-[#343945] p-3">
          <p className="text-[11px] text-[#8891A0]">Money at risk</p>
          <p className="mt-1 font-mono text-sm text-white">
            {money(riskCash)}
          </p>
        </div>
      </div>

      <div className="mt-3 rounded-lg border border-[#C9A84C]/30 bg-[#C9A84C]/5 p-3">
        <p className="text-[11px] uppercase tracking-wide text-[#C9A84C]">
          Estimated position size
        </p>
        <p className="mt-1 font-mono text-2xl font-bold text-[#E5E7EB]">
          {lots != null && !belowMinimum ? `${lots.toFixed(2)} lots` : "—"}
        </p>
        {belowMinimum && (
          <p className="mt-2 text-xs text-amber-300">
            Calculated size is below Exness Standard's 0.01 lot minimum. Do not
            round up; reduce risk or skip this setup.
          </p>
        )}
        {actualRisk != null && (
          <p className="mt-1 text-xs text-[#AAB2BF]">
            Estimated risk at rounded size: {money(actualRisk)}
          </p>
        )}
        {!valid && (
          <p className="mt-2 text-xs text-[#8891A0]">
            Enter a valid balance and ensure Black Rod has a valid entry and
            stop-loss to calculate position size.
          </p>
        )}
      </div>

      <div className="mt-4 rounded-lg border border-[#343945] p-3">
        <h5 className="font-semibold text-sm text-[#E5E7EB]">Estimated profit / loss</h5>
        <p className="mt-1 text-[11px] leading-5 text-[#8891A0]">
          Based on the calculated lot size and the 100 oz/lot assumption. These are gross estimates, not guaranteed outcomes.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-[#171A22] p-3">
            <p className="text-[11px] text-[#8891A0]">If stop-loss hits</p>
            <p className="mt-1 font-mono text-sm font-semibold text-red-300">
              {stopEstimate == null ? "—" : `−${money(stopEstimate)}`}
            </p>
          </div>
          {[["TP1", tp1], ["TP2", tp2], ["TP3", tp3]].map(([label, target]) => (
            <div key={String(label)} className="rounded-lg bg-[#171A22] p-3">
              <p className="text-[11px] text-[#8891A0]">If {label} hits</p>
              <p className="mt-1 font-mono text-sm font-semibold text-green-300">
                {estimatedProfit(target as number | null) == null
                  ? "—"
                  : `+${money(estimatedProfit(target as number | null))}`}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-[#343945] p-3">
        <h5 className="font-semibold text-sm text-[#E5E7EB]">MT5 manual order ticket</h5>
        <p className="mt-1 text-[11px] leading-5 text-[#8891A0]">
          Check the exact gold symbol shown in your Exness MT5 app. The default below is a common Standard-account suffix, but your broker's symbol may differ.
        </p>
        <label className="mt-3 block text-xs text-[#AAB2BF]">
          MT5 symbol
          <input
            type="text"
            value={symbol}
            onChange={(event) => setSymbol(event.target.value)}
            placeholder="Enter exact MT5 symbol"
            className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white outline-none focus:border-[#C9A84C]"
          />
        </label>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-[#171A22] p-2.5"><span className="text-[#8891A0]">Side</span><p className="mt-1 font-semibold text-white">{isBuy ? "BUY" : "SELL"}</p></div>
          <div className="rounded-lg bg-[#171A22] p-2.5"><span className="text-[#8891A0]">Volume</span><p className="mt-1 font-mono font-semibold text-white">{lots != null && !belowMinimum ? lots.toFixed(2) : "—"} lots</p></div>
          <div className="rounded-lg bg-[#171A22] p-2.5"><span className="text-[#8891A0]">Entry</span><p className="mt-1 font-mono text-white">{formatPrice(entry)}</p></div>
          <div className="rounded-lg bg-[#171A22] p-2.5"><span className="text-[#8891A0]">Stop-loss</span><p className="mt-1 font-mono text-white">{formatPrice(stopLoss)}</p></div>
          <div className="rounded-lg bg-[#171A22] p-2.5"><span className="text-[#8891A0]">TP1</span><p className="mt-1 font-mono text-white">{formatPrice(tp1)}</p></div>
          <div className="rounded-lg bg-[#171A22] p-2.5"><span className="text-[#8891A0]">TP2 / TP3</span><p className="mt-1 font-mono text-white">{formatPrice(tp2)} / {formatPrice(tp3)}</p></div>
        </div>
        <button
          type="button"
          onClick={copyTicket}
          disabled={!valid || lots == null || lots < 0.01 || !symbol.trim()}
          className="mt-3 w-full rounded-lg bg-[#C9A84C] px-4 py-3 text-sm font-bold text-[#111318] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Copy MT5 order ticket
        </button>
        {copyStatus && <p role="status" className="mt-2 text-xs leading-5 text-[#C9A84C]">{copyStatus}</p>}
        <p className="mt-2 text-[11px] leading-5 text-[#8891A0]">
          This does not place an order. In MT5, verify the live price and choose the correct market, Buy Limit, Buy Stop, Sell Limit or Sell Stop order type. Confirm margin and all levels before submitting.
        </p>
      </div>

      <p className="mt-3 text-[11px] leading-5 text-[#6B7280]">
        Assumes the broker's XAUUSD contract size is 100 oz per lot and converts
        USD P/L using the exchange rate you enter. Excludes spread, slippage,
        swaps and currency-conversion differences. This is a planning estimate,
        not a live broker quote. Verify volume, tick value and contract size in
        MT5 before placing an order.
      </p>
    </div>
  );
}

export default function AIAnalysisPanel() {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [journalSaved, setJournalSaved] = useState(false);

  async function runAnalysis() {
    if (loading) return;

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/analyze", {
        method: "GET",
        cache: "no-store",
        headers: {
          Accept: "application/json",
        },
      });

      const json = await response.json();

      if (!response.ok) {
        throw new Error(
          json?.reasoning ||
            json?.details ||
            json?.error ||
            `Analysis request failed (${response.status}).`
        );
      }

      if (!json || typeof json !== "object" || !json.tradePlan) {
        throw new Error(
          json?.reasoning ||
            "Black Rod returned an incomplete analysis. Please try again."
        );
      }

      setAnalysis(json as Analysis);
      setJournalSaved(false);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to complete the analysis. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  const verdictColor =
    analysis?.verdict === "bullish"
      ? "text-green-400"
      : analysis?.verdict === "bearish"
        ? "text-red-400"
        : "text-yellow-400";

  const action = analysis?.tradePlan?.bestAction ?? "";
  const isExecutable =
    action === "LONG BUY" || action === "SHORT SELL";

  const actionColor =
    action === "LONG BUY"
      ? "text-green-400"
      : action === "SHORT SELL"
        ? "text-red-400"
        : "text-yellow-400";

  return (
    <div className="panel p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#E5E7EB]">
            Black Rod analysis
          </h2>
          <p className="mt-1 text-xs text-[#8891A0]">
            On-demand XAU/USD multi-timeframe analysis
          </p>
        </div>

        <span className="rounded-full border border-[#40391F] bg-[#17150D] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[#C9A84C]">
          Manual scan
        </span>
      </div>

      <button
        type="button"
        onClick={runAnalysis}
        disabled={loading}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#C9A84C]/40 bg-[#C9A84C] px-4 py-3 text-sm font-bold text-[#111318] transition hover:bg-[#D9BA61] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {loading ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#111318]/30 border-t-[#111318]" />
            Running Black Rod analysis...
          </>
        ) : (
          <>
            <span aria-hidden="true">↻</span>
            {analysis ? "Analyse Again" : "Analyse Now"}
          </>
        )}
      </button>

      <p className="mt-2 text-center text-[11px] text-[#6B7280]">
        Analysis runs only when you press this button. No continuous scanning.
      </p>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm leading-6 text-red-300"
        >
          {error}
        </div>
      )}

      {!analysis && !loading && !error && (
        <div className="mt-5 rounded-xl border border-dashed border-[#343945] bg-[#0E1016] px-4 py-8 text-center">
          <p className="font-semibold text-[#E5E7EB]">
            Ready when you are
          </p>
          <p className="mt-2 text-sm leading-6 text-[#8891A0]">
            Tap Analyse Now when you want Black Rod to fetch fresh market data
            and evaluate the setup. It will not keep analysing in the background.
          </p>
        </div>
      )}

      {analysis && (
        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-[#8891A0]">
                Market bias
              </p>
              <p className={`text-xl font-bold ${verdictColor}`}>
                {analysis.verdict.toUpperCase()}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs uppercase tracking-wide text-[#8891A0]">
                AI confidence
              </p>
              <p className="font-mono text-lg font-semibold text-[#E5E7EB]">
                {Number.isFinite(analysis.confidence)
                  ? `${analysis.confidence}%`
                  : "—"}
              </p>
            </div>
          </div>

          <div>
            <p className="text-xs uppercase tracking-wide text-[#8891A0]">
              Analysis
            </p>
            <p className="mt-1 font-semibold text-[#E5E7EB]">
              {analysis.headline}
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#C7CDD6]">
              {analysis.reasoning}
            </p>
          </div>

          {analysis.pipeline?.stages && (
            <div className="rounded-lg border border-[#23262F] p-3">
              <p className="mb-3 text-xs uppercase tracking-wide text-[#8891A0]">
                Four-stage analyst pipeline
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    ["Structure", analysis.pipeline.stages.structure],
                    ["Liquidity / ICT", analysis.pipeline.stages.liquidityIct],
                    ["Challenger", analysis.pipeline.stages.challenger],
                    ["Final audit", analysis.pipeline.stages.finalAudit],
                  ] as const
                ).map(([label, stage]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[#C7CDD6]">{label}</span>
                    <span
                      className={
                        stage?.status === "SUCCESS"
                          ? "text-green-400"
                          : "text-yellow-400"
                      }
                    >
                      {stage?.status ?? "UNKNOWN"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {analysis.tradePlan && (
            <div className="rounded-xl border border-[#343945] bg-[#111319] p-3 sm:p-4">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h3 className="font-semibold text-[#E5E7EB]">
                  Trade plan
                </h3>
                <span className="text-[10px] uppercase tracking-wide text-[#8891A0]">
                  Black Rod validator
                </span>
              </div>

              <div className="mb-4 rounded-lg border border-[#23262F] bg-[#0E1016] p-3">
                <p className="text-[10px] uppercase tracking-wide text-[#8891A0]">
                  Setup decision
                </p>
                <p className={`mt-1 text-lg font-bold ${actionColor}`}>
                  {action || "NO TRADE"}
                </p>
                <p className="mt-1 text-xs leading-5 text-[#8891A0]">
                  {isExecutable
                    ? "The deterministic validator approved an entry candidate. Confirm current price and risk before placing any order."
                    : "No executable entry is currently approved. Do not force a trade."}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <TradeLevel
                  label="Current price"
                  value={analysis.tradePlan.currentPrice}
                />
                <TradeLevel
                  label="Planned entry"
                  value={analysis.tradePlan.entry}
                />
                <TradeLevel
                  label="Stop-loss"
                  value={analysis.tradePlan.stopLoss}
                />
                <TradeLevel
                  label="Take-profit 1"
                  value={analysis.tradePlan.tp1}
                />
                <TradeLevel
                  label="Take-profit 2"
                  value={analysis.tradePlan.tp2}
                />
                <TradeLevel
                  label="Take-profit 3"
                  value={analysis.tradePlan.tp3}
                />
              </div>

              <div className="mt-3 flex items-center justify-between rounded-lg border border-[#23262F] p-3">
                <span className="text-xs text-[#8891A0]">
                  Risk / reward
                </span>
                <span className="font-mono text-sm font-bold text-[#E5E7EB]">
                  {analysis.tradePlan.riskReward != null
                    ? `1:${analysis.tradePlan.riskReward.toFixed(2)}`
                    : "—"}
                </span>
              </div>

              <button
                type="button"
                disabled={!isExecutable || journalSaved}
                onClick={() => {
                  const plan = analysis.tradePlan!;
                  window.dispatchEvent(new CustomEvent("black-rod:journal-add", {
                    detail: {
                      symbol: "XAUUSDm",
                      side: action === "LONG BUY" ? "BUY" : "SELL",
                      status: "PENDING",
                      outcome: "OPEN",
                      entry: plan.entry,
                      stopLoss: plan.stopLoss,
                      takeProfit: plan.tp1,
                      lots: null,
                      pnl: null,
                      notes: `Saved from AI analysis. Confidence: ${analysis.confidence}%. ${analysis.headline}\nTP2: ${formatPrice(plan.tp2)} | TP3: ${formatPrice(plan.tp3)}\n${plan.confirmationRequired}`,
                    },
                  }));
                  setJournalSaved(true);
                }}
                className="mt-3 w-full rounded-lg border border-[#C9A84C]/50 bg-[#C9A84C]/10 px-4 py-3 text-sm font-semibold text-[#E5C96A] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {journalSaved ? "Setup saved to Trade Journal" : "Save setup to Trade Journal"}
              </button>
              {!isExecutable && (
                <p className="mt-2 text-center text-[11px] text-[#8891A0]">
                  Only validator-approved BUY or SELL setups can be saved from this button.
                </p>
              )}

              <ExnessGoldRiskCalculator
                entry={analysis.tradePlan.entry}
                stopLoss={analysis.tradePlan.stopLoss}
                tp1={analysis.tradePlan.tp1}
                tp2={analysis.tradePlan.tp2}
                tp3={analysis.tradePlan.tp3}
                direction={action}
              />

              <div className="mt-4 space-y-3">
                <div>
                  <p className="text-xs uppercase tracking-wide text-[#8891A0]">
                    1H directional bias
                  </p>
                  <p className="mt-1 text-sm text-[#E5E7EB]">
                    {analysis.tradePlan.oneHourBias}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-[#8891A0]">
                    15M setup
                  </p>
                  <p className="mt-1 text-sm leading-5 text-[#C7CDD6]">
                    {analysis.tradePlan.fifteenMinuteStructure}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-[#8891A0]">
                    5M execution
                  </p>
                  <p className="mt-1 text-sm leading-5 text-[#C7CDD6]">
                    {analysis.tradePlan.fiveMinuteStatus}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-[#8891A0]">
                    Required confirmation
                  </p>
                  <p className="mt-1 text-sm leading-5 text-[#C7CDD6]">
                    {analysis.tradePlan.confirmationRequired}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-[#8891A0]">
                    Invalidation
                  </p>
                  <p className="mt-1 text-sm leading-5 text-[#C7CDD6]">
                    {analysis.tradePlan.invalidation}
                  </p>
                </div>
              </div>
            </div>
          )}

          {analysis.keyLevels.length > 0 && (
            <div>
              <p className="mb-2 text-xs uppercase tracking-wide text-[#8891A0]">
                Key levels
              </p>
              <div className="space-y-2">
                {analysis.keyLevels.map((level, index) => (
                  <div
                    key={`${level.label}-${index}`}
                    className="flex items-center justify-between rounded-lg border border-[#23262F] p-3"
                  >
                    <span className="text-sm text-[#E5E7EB]">
                      {level.label}
                    </span>
                    <span
                      className={
                        level.type === "support"
                          ? "font-mono text-sm text-green-400"
                          : "font-mono text-sm text-red-400"
                      }
                    >
                      {formatPrice(level.price)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-[#6B7280]">
            Generated: {analysis.generatedAt}
          </p>
        </div>
      )}
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";

type TradeStatus = "PENDING" | "TAKEN" | "SKIPPED";
type TradeOutcome = "OPEN" | "WIN" | "LOSS" | "BREAKEVEN";

interface JournalTrade {
  id: string;
  createdAt: string;
  symbol: string;
  side: "BUY" | "SELL";
  status: TradeStatus;
  outcome: TradeOutcome;
  entry: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  lots: number | null;
  pnl: number | null;
  notes: string;
}

const STORAGE_KEY = "black-rod-trade-journal-v1";

const emptyForm = {
  symbol: "XAUUSDm",
  side: "BUY" as "BUY" | "SELL",
  status: "PENDING" as TradeStatus,
  outcome: "OPEN" as TradeOutcome,
  entry: "",
  stopLoss: "",
  takeProfit: "",
  lots: "",
  pnl: "",
  notes: "",
};

function numeric(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function money(value: number) {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function TradeJournal() {
  const [trades, setTrades] = useState<JournalTrade[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setTrades(parsed);
      }
    } catch (error) {
      console.error("Could not load Black Rod journal", error);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    function handleAnalysisSave(event: Event) {
      const customEvent = event as CustomEvent<Partial<JournalTrade>>;
      const detail = customEvent.detail;
      if (!detail || (detail.side !== "BUY" && detail.side !== "SELL")) return;

      const record: JournalTrade = {
        id: `analysis-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: new Date().toISOString(),
        symbol: typeof detail.symbol === "string" && detail.symbol.trim()
          ? detail.symbol.trim().toUpperCase()
          : "XAUUSDm",
        side: detail.side,
        status: "PENDING",
        outcome: "OPEN",
        entry: typeof detail.entry === "number" ? detail.entry : null,
        stopLoss: typeof detail.stopLoss === "number" ? detail.stopLoss : null,
        takeProfit: typeof detail.takeProfit === "number" ? detail.takeProfit : null,
        lots: null,
        pnl: null,
        notes: typeof detail.notes === "string" ? detail.notes : "Saved from AI analysis.",
      };
      setTrades((current) => [record, ...current]);
      setMessage("AI setup saved to this device's journal.");
    }

    window.addEventListener("black-rod:journal-add", handleAnalysisSave);
    return () => window.removeEventListener("black-rod:journal-add", handleAnalysisSave);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trades));
    } catch (error) {
      console.error("Could not save Black Rod journal", error);
      setMessage("Could not save on this device. Check available browser storage.");
    }
  }, [trades, loaded]);

  const stats = useMemo(() => {
    const taken = trades.filter((trade) => trade.status === "TAKEN");
    const closed = taken.filter((trade) =>
      ["WIN", "LOSS", "BREAKEVEN"].includes(trade.outcome)
    );
    const wins = closed.filter((trade) => trade.outcome === "WIN").length;
    const net = taken.reduce((sum, trade) => sum + (trade.pnl ?? 0), 0);
    return {
      total: trades.length,
      taken: taken.length,
      closed: closed.length,
      wins,
      winRate: closed.length ? (wins / closed.length) * 100 : null,
      net,
    };
  }, [trades]);

  function update<K extends keyof typeof emptyForm>(
    key: K,
    value: (typeof emptyForm)[K]
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function addTrade(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const entry = numeric(form.entry);
    const stopLoss = numeric(form.stopLoss);
    const takeProfit = numeric(form.takeProfit);
    const lots = numeric(form.lots);
    const pnl = numeric(form.pnl);

    if (!form.symbol.trim()) {
      setMessage("Enter the exact symbol used in MT5.");
      return;
    }
    if (form.status === "TAKEN" && (!lots || lots <= 0)) {
      setMessage("Enter the lot size for a taken trade.");
      return;
    }
    if (form.outcome !== "OPEN" && form.status !== "TAKEN") {
      setMessage("Only a taken trade can have a closed outcome.");
      return;
    }
    if (form.outcome !== "OPEN" && pnl === null) {
      setMessage("Enter the realised profit or loss for a closed trade.");
      return;
    }

    const record: JournalTrade = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      symbol: form.symbol.trim().toUpperCase(),
      side: form.side,
      status: form.status,
      outcome: form.status === "SKIPPED" ? "OPEN" : form.outcome,
      entry,
      stopLoss,
      takeProfit,
      lots,
      pnl: form.status === "TAKEN" ? pnl : null,
      notes: form.notes.trim(),
    };

    setTrades((current) => [record, ...current]);
    setForm(emptyForm);
    setMessage("Trade record saved on this device.");
  }

  function updateTrade(id: string, patch: Partial<JournalTrade>) {
    setTrades((current) =>
      current.map((trade) => (trade.id === id ? { ...trade, ...patch } : trade))
    );
  }

  function deleteTrade(id: string) {
    setTrades((current) => current.filter((trade) => trade.id !== id));
  }

  function exportJournal() {
    const blob = new Blob([JSON.stringify(trades, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `black-rod-journal-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="space-y-4">
      <div className="panel p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#E5E7EB]">Black Rod Trade Journal</h2>
            <p className="mt-1 text-xs text-[#8891A0]">
              Record setups, skipped signals and actual trade outcomes.
            </p>
          </div>
          <button
            type="button"
            onClick={exportJournal}
            disabled={!trades.length}
            className="rounded-lg border border-[#343945] px-3 py-2 text-xs font-semibold text-[#E5C96A] disabled:opacity-40"
          >
            Export journal
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            ["Records", String(stats.total)],
            ["Taken", String(stats.taken)],
            ["Closed", String(stats.closed)],
            ["Win rate", stats.winRate === null ? "—" : `${stats.winRate.toFixed(1)}%`],
            ["Net P/L", money(stats.net)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-[#292E38] bg-[#151820] p-3">
              <p className="text-[10px] uppercase tracking-wide text-[#8891A0]">{label}</p>
              <p className="mt-1 truncate text-sm font-semibold text-[#E5E7EB]">{value}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[10px] leading-4 text-[#77808F]">
          Win rate counts closed taken trades only. Net P/L uses the realised amounts you enter; use one consistent account currency.
        </p>
      </div>

      <form onSubmit={addTrade} className="panel space-y-3 p-4 sm:p-6">
        <h3 className="font-semibold text-[#E5E7EB]">Add journal record</h3>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-[#AAB2BF]">
            Symbol
            <input value={form.symbol} onChange={(e) => update("symbol", e.target.value)} className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white" />
          </label>
          <label className="text-xs text-[#AAB2BF]">
            Direction
            <select value={form.side} onChange={(e) => update("side", e.target.value as "BUY" | "SELL")} className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white">
              <option value="BUY">BUY</option><option value="SELL">SELL</option>
            </select>
          </label>
          <label className="text-xs text-[#AAB2BF]">
            Record type
            <select value={form.status} onChange={(e) => update("status", e.target.value as TradeStatus)} className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white">
              <option value="PENDING">Pending setup</option><option value="TAKEN">Trade taken</option><option value="SKIPPED">Skipped setup</option>
            </select>
          </label>
          <label className="text-xs text-[#AAB2BF]">
            Outcome
            <select value={form.outcome} onChange={(e) => update("outcome", e.target.value as TradeOutcome)} disabled={form.status !== "TAKEN"} className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white disabled:opacity-40">
              <option value="OPEN">Still open</option><option value="WIN">Win</option><option value="LOSS">Loss</option><option value="BREAKEVEN">Breakeven</option>
            </select>
          </label>
          {([
            ["entry", "Entry"],
            ["stopLoss", "Stop-loss"],
            ["takeProfit", "Take-profit"],
            ["lots", "Lot size"],
            ["pnl", "Realised P/L"],
          ] as const).map(([key, label]) => (
            <label key={key} className="text-xs text-[#AAB2BF]">
              {label}{key === "pnl" ? " (account currency)" : ""}
              <input type="number" step="any" value={form[key]} onChange={(e) => update(key, e.target.value)} placeholder="Optional" className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white" />
            </label>
          ))}
        </div>
        <label className="block text-xs text-[#AAB2BF]">
          Notes / reason for taking or skipping
          <textarea value={form.notes} onChange={(e) => update("notes", e.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-[#343945] bg-[#171A22] px-3 py-2.5 text-sm text-white" placeholder="Setup quality, confirmation, execution notes..." />
        </label>
        <button type="submit" className="w-full rounded-lg bg-[#C9A84C] px-4 py-3 text-sm font-bold text-[#111318]">
          Save journal record
        </button>
        {message && <p role="status" className="text-xs text-[#C9A84C]">{message}</p>}
      </form>

      <div className="panel p-4 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-[#E5E7EB]">Journal history</h3>
          <span className="text-xs text-[#8891A0]">{trades.length} records</span>
        </div>
        {!trades.length ? (
          <p className="mt-4 rounded-lg border border-dashed border-[#343945] p-5 text-center text-sm text-[#8891A0]">
            No records yet. Add the first setup above.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {trades.map((trade) => (
              <article key={trade.id} className="rounded-lg border border-[#292E38] bg-[#151820] p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#E5E7EB]">{trade.symbol} · <span className={trade.side === "BUY" ? "text-green-400" : "text-red-400"}>{trade.side}</span></p>
                    <p className="mt-1 text-[10px] text-[#8891A0]">{new Date(trade.createdAt).toLocaleString()}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-semibold text-[#C9A84C]">{trade.status}</p>
                    {trade.status === "TAKEN" && <p className="text-xs text-[#AAB2BF]">{trade.outcome}</p>}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  {[
                    ["Entry", trade.entry],
                    ["SL", trade.stopLoss],
                    ["TP", trade.takeProfit],
                    ["Lots", trade.lots],
                  ].map(([label, value]) => (
                    <div key={String(label)}><p className="text-[#77808F]">{label}</p><p className="mt-1 font-mono text-[#E5E7EB]">{value ?? "—"}</p></div>
                  ))}
                </div>
                {trade.status === "TAKEN" && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label className="text-xs text-[#AAB2BF]">Update outcome</label>
                    <select value={trade.outcome} onChange={(e) => updateTrade(trade.id, { outcome: e.target.value as TradeOutcome })} className="rounded-lg border border-[#343945] bg-[#171A22] px-2 py-1.5 text-xs text-white">
                      <option value="OPEN">Open</option><option value="WIN">Win</option><option value="LOSS">Loss</option><option value="BREAKEVEN">Breakeven</option>
                    </select>
                    <input aria-label="Realised P/L" type="number" step="any" value={trade.pnl ?? ""} onChange={(e) => updateTrade(trade.id, { pnl: numeric(e.target.value) })} placeholder="Realised P/L" className="w-28 rounded-lg border border-[#343945] bg-[#171A22] px-2 py-1.5 text-xs text-white" />
                  </div>
                )}
                {trade.notes && <p className="mt-3 whitespace-pre-wrap text-xs leading-5 text-[#AAB2BF]">{trade.notes}</p>}
                <div className="mt-3 flex justify-end">
                  <button type="button" onClick={() => deleteTrade(trade.id)} className="text-xs text-red-300">Delete record</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      <p className="text-[10px] leading-4 text-[#77808F]">
        Journal records are stored in this browser on this device. They are not synced to an account or server. Export regularly if you want a backup.
      </p>
    </section>
  );
}

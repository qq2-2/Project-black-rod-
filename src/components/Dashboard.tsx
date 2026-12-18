"use client";

import { useState } from "react";
import PriceHeader from "@/components/PriceHeader";
import TradingViewChart from "@/components/TradingViewChart";
import AIAnalysisPanel from "@/components/AIAnalysisPanel";
import NewsFeed from "@/components/NewsFeed";
import TradeJournal from "@/components/TradeJournal";

type Tab = "chart" | "analysis" | "news" | "journal";

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  {
    id: "chart",
    label: "Chart",
    icon: (
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden="true">
        <path d="M2 14l4-5 4 3 4-7 4 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: "analysis",
    label: "AI Analysis",
    icon: (
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden="true">
        <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.8" />
        <path d="M10 7v4M10 13v.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: "news",
    label: "News",
    icon: (
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden="true">
        <rect x="2" y="3" width="16" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
        <path d="M6 7h8M6 10h8M6 13h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: "journal",
    label: "Journal",
    icon: (
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden="true">
        <path d="M5 2.75h7l3 3v11.5H5a2 2 0 0 1-2-2v-10a2.5 2.5 0 0 1 2-2.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M12 2.75v3h3M7 9h6M7 12h6M7 15h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    ),
  },
];

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<Tab>("chart");

  return (
    <div className="mx-auto max-w-screen-xl px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8">
      {/* Price header — always visible */}
      <PriceHeader />

      {/* MOBILE layout */}
      <div className="mt-4 lg:hidden">
        <nav
          role="tablist"
          aria-label="Dashboard sections"
          className="grid grid-cols-4 gap-1 rounded-xl border border-[#23262F] bg-[#13151B] p-1"
        >
          {TABS.map((tab) => {
            const isActive = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                id={`mobile-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`mobile-panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 py-2.5 text-[11px] font-semibold transition-all sm:gap-2 sm:text-[12px] ${
                  isActive
                    ? "bg-[#1E2229] text-[#E5C96A] shadow-sm ring-1 ring-[#C9A84C]/25"
                    : "text-[#697181] hover:text-[#AAB2BF]"
                }`}
              >
                <span className={isActive ? "text-[#C9A84C]" : ""}>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div
          id={`mobile-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`mobile-tab-${activeTab}`}
          className="mt-4"
        >
          {activeTab === "chart" && <TradingViewChart />}
          {activeTab === "analysis" && <AIAnalysisPanel />}
          {activeTab === "news" && <NewsFeed />}
          {activeTab === "journal" && (
            <p className="rounded-xl border border-[#23262F] bg-[#13151B] p-4 text-center text-xs text-[#8891A0]">
              Your journal is displayed below.
            </p>
          )}
        </div>
      </div>

      {/* DESKTOP layout */}
      <div className="mt-6 hidden lg:block">
        <div className="grid grid-cols-[1fr_380px] gap-5 xl:grid-cols-[1fr_400px]">
          <TradingViewChart />
          <AIAnalysisPanel />
        </div>

        <div className="mt-5">
          <NewsFeed />
        </div>

      </div>

      {/* One shared journal instance: visible on desktop, opened by the Journal tab on mobile. */}
      <section
        id="trade-journal-section"
        className={`mt-5 ${activeTab === "journal" ? "block" : "hidden"} lg:block`}
        aria-label="Trade journal"
      >
        <TradeJournal />
      </section>
    </div>
  );
}

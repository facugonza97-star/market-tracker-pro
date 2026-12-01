"use client";
import { useState, useEffect, useCallback } from "react";
import { useUser, SignInButton, UserButton } from "@clerk/nextjs";
import TrackerTable from "@/components/TrackerTable";
import MyTracker from "@/components/MyTracker";
import SummaryCards from "@/components/SummaryCards";
import ForexStrip from "@/components/ForexStrip";
import YieldCurve from "@/components/YieldCurve";
import NewsPanel from "@/components/NewsPanel";
import LRMPanel from "@/components/LRMPanel";
import EconCalendar from "@/components/EconCalendar";
import BondPanel from "@/components/BondPanel";
import BubbleChart from "@/components/BubbleChart";
import PongGame from "@/components/PongGame";
import PongPVP from "@/components/PongPVP";
import MacroPanel from "@/components/MacroPanel";
import CreditSpreads from "@/components/CreditSpreads";
import CurveDecomposition from "@/components/CurveDecomposition";
import CountryReturns from "@/components/CountryReturns";
import Laboratorio from "@/components/Laboratorio";
import Header from "@/components/Header";

const TABS = ["Overview", "Tracker", "Países", "Macro", "Bonos", "Forex", "Burbujas", "Laboratorio"];

export default function Home() {
  const { user } = useUser();
  const [tab, setTab] = useState("Overview");
  const [bubblesView, setBubblesView] = useState("bubbles"); // "bubbles" | "pong"
  const [myGroups, setMyGroups] = useState(null);
  const [quotes, setQuotes] = useState(null);
  const [treasury, setTreasury] = useState(null);
  const [news, setNews] = useState(null);
  const [forex, setForex] = useState(null);
  const [macro, setMacro] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdate, setLastUpdate] = useState(null);

  const fetchAll = useCallback(async () => {
    try {
      const [qRes, tRes, nRes, fRes, mRes, mvRes] = await Promise.all([
        fetch("/api/quotes"),
        fetch("/api/treasury"),
        fetch("/api/news"),
        fetch("/api/forex"),
        fetch("/api/macro"),
      ]);
      const [qData, tData, nData, fData, mData] = await Promise.all([
        qRes.json(),
        tRes.json(),
        nRes.json(),
        fRes.json(),
        mRes.json(),
      ]);
      setQuotes(qData);
      setTreasury(tData);
      setNews(nData);
      setForex(fData);
      setMacro(mData);
      setLastUpdate(new Date());
      setLoading(false);
    } catch (e) {
      console.error("Fetch error:", e);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();

    const startInterval = () => {
      return setInterval(() => {
        if (document.visibilityState === "visible") {
          fetchAll();
        }
      }, 5 * 60 * 1000);
    };

    let interval = startInterval();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchAll(); // actualizar inmediatamente al volver
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchAll]);

  // Cargar el tracker del usuario cuando se loguea
  useEffect(() => {
    if (!user) {
      setMyGroups(null);
      if (tab === "Mi Tracker") setTab("Overview");
      return;
    }
    fetch("/api/user-tracker")
      .then((r) => r.json())
      .then((d) => setMyGroups(d.groups || []))
      .catch(() => setMyGroups([]));
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const tabs = user ? [...TABS, "Mi Tracker"] : TABS;

  const authSlot = user ? (
    <UserButton afterSignOutUrl="/" />
  ) : (
    <SignInButton mode="modal">
      <button className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/10 border border-white/30 text-white hover:bg-white/20 transition">
        Iniciar sesión
      </button>
    </SignInButton>
  );

  return (
    <div className="min-h-screen bg-bg">
      <Header tab={tab} setTab={setTab} tabs={tabs} lastUpdate={lastUpdate} authSlot={authSlot} />

      {loading && (
        <div className="flex items-center justify-center h-64">
          <div className="text-text-sec text-sm">Loading market data...</div>
        </div>
      )}

      {!loading && tab === "Overview" && (
        <div className="px-8 py-6 space-y-6">
          <SummaryCards quotes={quotes} treasury={treasury} macro={macro} />
          <ForexStrip forex={forex} />
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            <div className="lg:col-span-3">
              <YieldCurve treasury={treasury} />
            </div>
            <div className="lg:col-span-2">
              <LRMPanel />
            </div>
          </div>
          <CurveDecomposition />
          <CreditSpreads />
          <EconCalendar />
        </div>
      )}

      {!loading && tab === "Tracker" && (
        <div className="px-6 py-5">
          <TrackerTable quotes={quotes} />
        </div>
      )}

      {!loading && tab === "Bonos" && (
        <BondPanel />
      )}

      {!loading && tab === "Forex" && (
        <div className="px-6 py-5">
          <ForexStrip forex={forex} full />
        </div>
      )}

      {!loading && tab === "Burbujas" && (
        <>
          <div className="px-6 pt-5 flex gap-1">
            {[
              { id: "bubbles", label: "Burbujas" },
              { id: "pong", label: "Pong" },
              { id: "pvp", label: "PvP" },
            ].map((v) => (
              <button
                key={v.id}
                onClick={() => setBubblesView(v.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                  bubblesView === v.id
                    ? "bg-white/10 border-white/30 text-white"
                    : "bg-card border-border text-text-sec hover:text-white"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          {bubblesView === "bubbles" ? (
            <BubbleChart sections={quotes?.sections} />
          ) : bubblesView === "pong" ? (
            <PongGame />
          ) : (
            <PongPVP />
          )}
        </>
      )}

      {!loading && tab === "Macro" && (
        <MacroPanel />
      )}

      {!loading && tab === "Países" && (
        <CountryReturns />
      )}

      {!loading && tab === "Laboratorio" && (
        <Laboratorio />
      )}

      {!loading && tab === "Mi Tracker" && user && (
        <MyTracker quotes={quotes} myGroups={myGroups} setMyGroups={setMyGroups} />
      )}

      {/* Footer */}
      <footer className="border-t border-border px-6 py-4 mt-10 flex justify-between">
        <span className="text-[10px] text-text-dim">Data delayed ~15 min · Refresh every 5 min · Not investment advice</span>
        <span className="text-[10px] text-text-dim">Indicative quotes</span>
      </footer>
    </div>
  );
}

"use client";
import { useState, useEffect, useMemo } from "react";
import {
  ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer,
} from "recharts";

const ACCENT = "#5B8DEF";   // tasa real esperada
const AMBER = "#F8A11E";    // inflación esperada
const VIOLET = "#B48EF7";   // term premium
const POS = "#4AF6C3";
const NEG = "#FF433D";

const PERIODS = [
  { key: "1A", days: 365 },
  { key: "3A", days: 1095 },
  { key: "5A", days: 1825 },
  { key: "10A", days: 3650 },
  { key: "Máx", days: null },
];

function fmtPct(v, dec = 2) {
  if (v == null || !isFinite(v)) return "–";
  return v.toFixed(dec).replace(".", ",");
}
function fmtBps(v) {
  if (v == null) return "–";
  return (v > 0 ? "+" : "") + v;
}
function fmtDate(d) {
  if (!d) return "–";
  return new Date(d + "T00:00:00Z").toLocaleDateString("es-UY", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}
function fmtMonth(d) {
  if (!d) return "–";
  return new Date(d + "T00:00:00Z").toLocaleDateString("es-UY", { month: "long", year: "numeric", timeZone: "UTC" });
}

const MES_ABBR = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
function fmtAxis(dateStr) {
  const d = new Date(dateStr + "T00:00:00Z");
  return `${MES_ABBR[d.getUTCMonth()]} ${String(d.getUTCFullYear() % 100).padStart(2, "0")}`;
}
// Evenly-spaced category ticks: first data point of each interval bucket,
// thinned to at most maxTicks so labels never overlap.
function buildTicks(data, stepMonths, maxTicks = 11) {
  const raw = [];
  let lastKey = null;
  for (const p of data) {
    const d = new Date(p.date + "T00:00:00Z");
    const m = d.getUTCMonth();
    if (m % stepMonths !== 0) continue;
    const key = `${d.getUTCFullYear()}-${m}`;
    if (key !== lastKey) { raw.push(p.date); lastKey = key; }
  }
  if (raw.length <= maxTicks) return raw;
  const step = Math.ceil(raw.length / maxTicks);
  return raw.filter((_, i) => i % step === 0);
}

function isoWeekKey(dateStr) {
  const d = new Date(dateStr + "T00:00:00Z");
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d - firstThu) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-${String(week).padStart(2, "0")}`;
}
function toWeekly(arr) {
  const m = new Map();
  for (const p of arr) m.set(isoWeekKey(p.date), p);
  return [...m.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

function lastOnOrBefore(arr, target) {
  let lo = 0, hi = arr.length - 1, idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].date <= target) { idx = mid; lo = mid + 1; } else { hi = mid - 1; }
  }
  return idx >= 0 ? arr[idx] : null;
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  const row = (name, val, color) => (
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 3 }}>
      <span style={{ color: "#94A3B8", fontSize: 12, minWidth: 92 }}>{name}</span>
      <span style={{ color, fontSize: 14, fontWeight: 600, fontFamily: "monospace" }}>{fmtPct(val)}%</span>
    </div>
  );
  return (
    <div style={{ background: "#0F1520", border: "1px solid #2A3A50", borderRadius: 8, padding: "8px 12px" }}>
      <div style={{ color: "#94A3B8", fontSize: 12, marginBottom: 4 }}>{fmtDate(label)}</div>
      {row("10Y", p.y10, "#FFFFFF")}
      {row("Tasa real", p.real, ACCENT)}
      {row("Inflación", p.infl, AMBER)}
      {row("Term premium", p.tp, VIOLET)}
    </div>
  );
}

export default function CurveDecomposition() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [period, setPeriod] = useState("5A");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/curve-decomposition")
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d && Array.isArray(d.series) && d.series.length) setData(d);
        else setError(true);
      })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, []);

  const series = data?.series || [];
  const last = data?.last || null;

  const chartData = useMemo(() => {
    if (!series.length) return [];
    const p = PERIODS.find((x) => x.key === period) || PERIODS[2];
    let slice = series;
    if (p.days) {
      const cut = new Date(new Date(series[series.length - 1].date + "T00:00:00Z").getTime() - p.days * 86400000)
        .toISOString().split("T")[0];
      slice = series.filter((x) => x.date >= cut);
    }
    // weekly when the range is longer than 3 years
    const weekly = p.days === null || p.days > 1095;
    return weekly ? toWeekly(slice) : slice;
  }, [series, period]);

  // change table (bps) for 1M / 3M / YTD / 1A
  const changes = useMemo(() => {
    if (!series.length) return null;
    const lastP = series[series.length - 1];
    const back = (days) =>
      lastOnOrBefore(series, new Date(new Date(lastP.date + "T00:00:00Z").getTime() - days * 86400000).toISOString().split("T")[0]);
    const ytdBase = lastOnOrBefore(series, `${Number(lastP.date.slice(0, 4)) - 1}-12-31`);
    const delta = (base) => base ? {
      y10: Math.round((lastP.y10 - base.y10) * 100),
      real: Math.round((lastP.real - base.real) * 100),
      infl: Math.round((lastP.infl - base.infl) * 100),
      tp: Math.round((lastP.tp - base.tp) * 100),
    } : null;
    return { "1M": delta(back(30)), "3M": delta(back(91)), YTD: delta(ytdBase), "1A": delta(back(365)) };
  }, [series]);

  // integer, evenly-spaced Y ticks with headroom above and below
  const { yDomain, yTicks } = useMemo(() => {
    if (!chartData.length) return { yDomain: [0, 6], yTicks: [0, 1, 2, 3, 4, 5, 6] };
    let mn = 0, mx = 0;
    for (const p of chartData) {
      const pos = Math.max(0, p.real) + Math.max(0, p.infl) + Math.max(0, p.tp);
      const neg = Math.min(0, p.real) + Math.min(0, p.infl) + Math.min(0, p.tp);
      mx = Math.max(mx, pos, p.y10);
      mn = Math.min(mn, neg, p.y10);
    }
    const lo = Math.floor(mn) - 1;
    const hi = Math.ceil(mx) + 1;
    const ticks = [];
    for (let i = lo; i <= hi; i++) ticks.push(i);
    return { yDomain: [lo, hi], yTicks: ticks };
  }, [chartData]);

  const stepMonths = period === "1A" ? 2 : (period === "3A" || period === "5A") ? 6 : 12;
  const xTicks = useMemo(() => buildTicks(chartData, stepMonths), [chartData, stepMonths]);

  if (error && !data) {
    return (
      <div className="bg-card border border-border rounded-xl p-5">
        <Eyebrow />
        <div className="text-sm text-text-sec h-40 flex items-center justify-center">No se pudo cargar la descomposición.</div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="bg-card border border-border rounded-xl p-5">
        <Eyebrow />
        <div className="text-sm text-text-sec h-40 flex items-center justify-center">Cargando descomposición...</div>
      </div>
    );
  }

  const cols = ["1M", "3M", "YTD", "1A"];
  const rows = [
    { key: "real", label: "Tasa real esperada", color: ACCENT },
    { key: "infl", label: "Inflación esperada", color: AMBER },
    { key: "tp", label: "Term premium", color: VIOLET },
  ];
  const bpsColor = (v) => (v == null ? "#64748B" : v > 0 ? POS : v < 0 ? NEG : "#94A3B8");

  return (
    <div className="bg-card border border-border rounded-xl p-5">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-3">
        <Eyebrow />
        <div className="flex gap-1">
          {PERIODS.map((p) => {
            const on = p.key === period;
            return (
              <button key={p.key} onClick={() => setPeriod(p.key)}
                className="px-3 py-1.5 rounded text-[13px] font-semibold transition border"
                style={on ? { background: "rgba(248,161,30,.12)", borderColor: "rgba(248,161,30,.6)", color: AMBER }
                          : { background: "#0d0d1a", borderColor: "#1C2536", color: "#94A3B8" }}>
                {p.key}
              </button>
            );
          })}
        </div>
      </div>

      {/* summary row */}
      {last && (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 mb-3 font-mono">
          <span className="text-[15px] font-bold text-white">10Y {fmtPct(last.y10)}%</span>
          <span className="text-[14px] text-text-sec">=</span>
          <span className="text-[14px]">Tasa real <b style={{ color: ACCENT }}>{fmtPct(last.real)}</b></span>
          <span className="text-[14px] text-text-sec">+</span>
          <span className="text-[14px]">Inflación <b style={{ color: AMBER }}>{fmtPct(last.infl)}</b></span>
          <span className="text-[14px] text-text-sec">+</span>
          <span className="text-[14px]">Term premium <b style={{ color: VIOLET }}>{fmtPct(last.tp)}</b></span>
        </div>
      )}

      {/* chart */}
      <div style={{ background: "#000000", borderRadius: 8, padding: "8px 4px" }}>
        <ResponsiveContainer width="100%" height={260}>
          <ComposedChart data={chartData} stackOffset="sign" margin={{ top: 10, right: 15, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="2 2" stroke="#FFFFFF" strokeOpacity={0.15} />
            <XAxis dataKey="date" ticks={xTicks} tick={{ fill: "#94A3B8", fontSize: 12 }} tickLine={false}
              axisLine={{ stroke: "#1E2D40" }} tickFormatter={fmtAxis} interval={0} />
            <YAxis domain={yDomain} ticks={yTicks} tick={{ fill: "#94A3B8", fontSize: 12 }} tickLine={false}
              axisLine={false} tickFormatter={(v) => v + "%"} width={44} allowDecimals={false} />
            <Tooltip content={<CustomTooltip />} cursor={{ stroke: "#5B8DEF", strokeOpacity: 0.3 }} />
            <ReferenceLine y={0} stroke="#FFFFFF" strokeOpacity={0.35} />
            <Area type="monotone" dataKey="real" stackId="1" stroke="none" fill={ACCENT} fillOpacity={0.9} isAnimationActive={false} />
            <Area type="monotone" dataKey="infl" stackId="1" stroke="none" fill={AMBER} fillOpacity={0.9} isAnimationActive={false} />
            <Area type="monotone" dataKey="tp" stackId="1" stroke="none" fill={VIOLET} fillOpacity={0.9} isAnimationActive={false} />
            <Line type="monotone" dataKey="y10" stroke="#FFFFFF" strokeWidth={1.6} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* note */}
      <div className="text-[12px] text-text-dim mt-1.5">
        Cuando un componente es negativo se apila debajo del cero; la línea blanca es el 10Y nominal.
      </div>

      {/* legend */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[13px]">
        <LegendItem color="#FFFFFF" label="10Y nominal" line />
        <LegendItem color={ACCENT} label="Tasa real esperada" />
        <LegendItem color={AMBER} label="Inflación esperada" />
        <LegendItem color={VIOLET} label="Term premium" />
      </div>

      {/* change table */}
      {changes && (
        <div className="mt-4 overflow-x-auto">
          <div className="text-[13px] font-bold text-accent uppercase tracking-wider mb-2">Qué explica el movimiento del 10Y</div>
          <table className="w-full" style={{ minWidth: 420, borderCollapse: "collapse" }}>
            <thead>
              <tr className="text-[13px] text-text-sec border-b border-border">
                <th className="text-left font-semibold py-1.5 pr-3"></th>
                {cols.map((c) => <th key={c} className="text-right font-semibold py-1.5 px-2">{c}</th>)}
              </tr>
            </thead>
            <tbody className="font-mono">
              <tr className="border-b border-border/60">
                <td className="text-left py-1.5 pr-3 text-[14px] text-white font-semibold" style={{ fontFamily: "var(--font-sans)" }}>Variación del 10Y</td>
                {cols.map((c) => (
                  <td key={c} className="text-right py-1.5 px-2 text-[14px] font-bold" style={{ color: bpsColor(changes[c]?.y10) }}>
                    {changes[c] ? fmtBps(changes[c].y10) : "–"}
                  </td>
                ))}
              </tr>
              <tr><td className="text-[12px] text-text-dim pt-2 pb-1" colSpan={cols.length + 1} style={{ fontFamily: "var(--font-sans)" }}>de la cual (bps):</td></tr>
              {rows.map((r) => (
                <tr key={r.key} className="border-b border-border/40">
                  <td className="text-left py-1.5 pr-3 text-[14px]" style={{ color: r.color, fontFamily: "var(--font-sans)" }}>{r.label}</td>
                  {cols.map((c) => (
                    <td key={c} className="text-right py-1.5 px-2 text-[14px]" style={{ color: bpsColor(changes[c]?.[r.key]) }}>
                      {changes[c] ? fmtBps(changes[c][r.key]) : "–"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* footer */}
      <div className="text-[12px] text-text-dim mt-4 leading-relaxed border-t border-border pt-3">
        Fuente: FRED. Term premium: modelo ACM de la Fed de Nueva York. Inflación esperada: modelo del Cleveland Fed
        (último dato: {fmtMonth(data.inflMonth)}). La tasa real esperada es el residual y absorbe las diferencias entre modelos.
        Son estimaciones: sirven para ver tendencias y órdenes de magnitud, no como datos observados. Datos al {fmtDate(data.lastDate)}.
      </div>
    </div>
  );
}

function Eyebrow() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-[3px] h-3.5 rounded-full bg-accent" />
      <span className="text-[13px] font-bold text-accent uppercase tracking-[0.15em]">Descomposición del 10Y UST</span>
    </div>
  );
}

function LegendItem({ color, label, line }) {
  return (
    <span className="flex items-center gap-1.5 text-text-sec">
      <span style={{ width: 14, height: line ? 2 : 11, background: color, display: "inline-block", borderRadius: 2 }} />
      {label}
    </span>
  );
}

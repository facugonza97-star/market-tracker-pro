"use client";
import { useState, useEffect, useMemo } from "react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer, LabelList,
} from "recharts";

const ACCENT = "#5B8DEF";   // tasa real (TIPS)
const AMBER = "#F8A11E";    // breakeven
const POS = "#4AF6C3";
const NEG = "#FF433D";

const PERIODS = [
  { key: "1M", days: 30 },
  { key: "3M", days: 91 },
  { key: "6M", days: 182 },
  { key: "1A", days: 365 },
  { key: "3A", days: 1095 },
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

const MES_ABBR = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
function fmtMonthYear(dateStr) {
  const d = new Date(dateStr + "T00:00:00Z");
  return `${MES_ABBR[d.getUTCMonth()]} ${String(d.getUTCFullYear() % 100).padStart(2, "0")}`;
}
function fmtDayMonth(dateStr) {
  const d = new Date(dateStr + "T00:00:00Z");
  return `${d.getUTCDate()} ${MES_ABBR[d.getUTCMonth()]}`;
}

// month-bucket ticks (first point of each interval), thinned to <= maxTicks
function monthTicks(data, stepMonths, maxTicks = 11) {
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
// evenly-spaced ticks by index, for short ranges
function evenTicks(data, n = 7) {
  if (data.length <= n) return data.map((p) => p.date);
  const out = [];
  for (let i = 0; i < n; i++) out.push(data[Math.round((i * (data.length - 1)) / (n - 1))].date);
  return [...new Set(out)];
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

// Nice domain + round ticks fitted to [min,max] with a fractional margin.
function makeTicks(min, max, steps, margin = 0.1) {
  if (!isFinite(min) || !isFinite(max)) return { domain: [0, 1], ticks: [0, 1] };
  const span = (max - min) || Math.abs(max) || 1;
  const m = span * margin;
  const lo = min - m, hi = max + m;
  let step = steps[steps.length - 1];
  for (const s of steps) { if ((hi - lo) / s <= 8) { step = s; break; } }
  const dlo = Math.floor(lo / step) * step;
  const dhi = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = dlo; v <= dhi + 1e-9; v += step) ticks.push(+v.toFixed(4));
  return { domain: [dlo, dhi], ticks };
}

// automatic plain-language sentence for a change (formula, not AI)
function changeSentence(prefix, base, cur) {
  if (!base || !cur) return null;
  const tot = Math.round((cur.y10 - base.y10) * 100);
  const real = Math.round((cur.real - base.real) * 100);
  const be = Math.round((cur.be - base.be) * 100);
  if (Math.abs(tot) < 5) return `${prefix} el 10Y sin cambios relevantes.`;
  const verb = tot > 0 ? "subió" : "bajó";
  if (real * be < 0) {
    return `${prefix} el 10Y ${verb} ${Math.abs(tot)} bps: tasa real ${fmtBps(real)} bps, breakeven ${fmtBps(be)} bps.`;
  }
  const ar = Math.abs(real), ab = Math.abs(be), den = ar + ab || 1;
  const pr = Math.round((ar / den) * 100);
  return `${prefix} el 10Y ${verb} ${Math.abs(tot)} bps: ${pr}% por tasa real y ${100 - pr}% por breakeven.`;
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  const row = (name, color, chg, lvl) => (
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 3 }}>
      <span style={{ color: "#94A3B8", fontSize: 13, minWidth: 92 }}>{name}</span>
      <span style={{ color, fontSize: 14, fontWeight: 600, fontFamily: "monospace", minWidth: 56, textAlign: "right" }}>{fmtBps(chg)} bps</span>
      <span style={{ color, fontSize: 14, fontWeight: 600, fontFamily: "monospace", minWidth: 52, textAlign: "right" }}>{fmtPct(lvl)}%</span>
    </div>
  );
  return (
    <div style={{ background: "#0F1520", border: "1px solid #2A3A50", borderRadius: 8, padding: "8px 12px" }}>
      <div style={{ color: "#94A3B8", fontSize: 12, marginBottom: 2 }}>{fmtDate(label)}</div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", color: "#64748B", fontSize: 11, marginBottom: 2 }}>
        <span style={{ minWidth: 92 }} /><span style={{ minWidth: 56, textAlign: "right" }}>cambio</span><span style={{ minWidth: 52, textAlign: "right" }}>nivel</span>
      </div>
      {row("10Y nominal", "#FFFFFF", p.d10, p.y10)}
      {row("Tasa real", ACCENT, p.dreal, p.real)}
      {row("Breakeven", AMBER, p.dbe, p.be)}
    </div>
  );
}

// end-of-line value label (rendered only at the last point)
function endLabel(lastIdx, color, fmt) {
  return (props) => {
    const { x, y, index, value } = props;
    if (index !== lastIdx || value == null) return null;
    return (
      <text x={x + 6} y={y} dy={4} fontSize={13} fontWeight={700} fontFamily="monospace" fill={color} textAnchor="start">
        {fmt(value)}
      </text>
    );
  };
}

export default function CurveDecomposition() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [period, setPeriod] = useState("1A");
  const [chartView, setChartView] = useState("cambio"); // "cambio" | "niveles"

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
    const p = PERIODS.find((x) => x.key === period) || PERIODS[3];
    const cut = new Date(new Date(series[series.length - 1].date + "T00:00:00Z").getTime() - p.days * 86400000)
      .toISOString().split("T")[0];
    const slice = series.filter((x) => x.date >= cut);
    return period === "3A" ? toWeekly(slice) : slice;
  }, [series, period]);

  // change table (bps) for 1S / 1M / 3M / YTD / 1A
  const changes = useMemo(() => {
    if (!series.length) return null;
    const lastP = series[series.length - 1];
    const back = (days) =>
      lastOnOrBefore(series, new Date(new Date(lastP.date + "T00:00:00Z").getTime() - days * 86400000).toISOString().split("T")[0]);
    const ytdBase = lastOnOrBefore(series, `${Number(lastP.date.slice(0, 4)) - 1}-12-31`);
    const delta = (base) => base ? {
      y10: Math.round((lastP.y10 - base.y10) * 100),
      real: Math.round((lastP.real - base.real) * 100),
      be: Math.round((lastP.be - base.be) * 100),
    } : null;
    return {
      bases: { "1M": back(30), YTD: ytdBase },
      cols: { "1S": delta(back(7)), "1M": delta(back(30)), "3M": delta(back(91)), YTD: delta(ytdBase), "1A": delta(back(365)) },
    };
  }, [series]);

  // X axis config per period
  const xConfig = useMemo(() => {
    if (period === "1A") return { ticks: monthTicks(chartData, 2), fmt: fmtMonthYear };
    if (period === "3A") return { ticks: monthTicks(chartData, 6), fmt: fmtMonthYear };
    return { ticks: evenTicks(chartData, 7), fmt: fmtDayMonth };
  }, [chartData, period]);

  // enrich with cumulative change (bps) from the first point of the period
  const plotData = useMemo(() => {
    if (!chartData.length) return [];
    const base = chartData[0];
    return chartData.map((p) => ({
      ...p,
      d10: Math.round((p.y10 - base.y10) * 100),
      dreal: Math.round((p.real - base.real) * 100),
      dbe: Math.round((p.be - base.be) * 100),
    }));
  }, [chartData]);

  const lastIdx = plotData.length - 1;

  // Y ticks for "cambio" (bps) and "niveles" (%)
  const cambioAxis = useMemo(() => {
    if (!plotData.length) return { domain: [0, 1], ticks: [0, 1] };
    let mn = Infinity, mx = -Infinity;
    for (const p of plotData) {
      mn = Math.min(mn, p.d10, p.dreal, p.dbe, 0);
      mx = Math.max(mx, p.d10, p.dreal, p.dbe, 0);
    }
    return makeTicks(mn, mx, [10, 25, 50, 100, 200]);
  }, [plotData]);

  const nivelAxis = useMemo(() => {
    if (!plotData.length) return { domain: [0, 5], ticks: [0, 5] };
    let mn = Infinity, mx = -Infinity;
    for (const p of plotData) {
      mn = Math.min(mn, p.y10, p.real, p.be);
      mx = Math.max(mx, p.y10, p.real, p.be);
    }
    return makeTicks(mn, mx, [0.25, 0.5, 1, 2]);
  }, [plotData]);

  const isCambio = chartView === "cambio";
  const yAxis = isCambio ? cambioAxis : nivelAxis;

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

  const cols = ["1S", "1M", "3M", "YTD", "1A"];
  const rows = [
    { key: "real", label: "Tasa real", color: ACCENT },
    { key: "be", label: "Breakeven", color: AMBER },
  ];
  const bpsColor = (v) => (v == null ? "#64748B" : v > 0 ? POS : v < 0 ? NEG : "#94A3B8");

  const s1m = changes ? changeSentence("En el último mes", changes.bases["1M"], last) : null;
  const sytd = changes ? changeSentence("En lo que va del año", changes.bases.YTD, last) : null;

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
          <span className="text-[14px]">Breakeven <b style={{ color: AMBER }}>{fmtPct(last.be)}</b></span>
        </div>
      )}

      <style>{`
        .cd-grid { display: flex; flex-direction: column; gap: 18px; }
        @media (min-width: 1200px) {
          .cd-grid { flex-direction: row; align-items: stretch; }
          .cd-chart { flex: 0 0 62%; max-width: 62%; }
          .cd-side { flex: 1 1 38%; min-width: 0; }
        }
      `}</style>

      <div className="cd-grid">
        {/* chart column */}
        <div className="cd-chart">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[13px] text-text-sec">{isCambio ? "Cambio acumulado (bps)" : "Nivel (%)"}</span>
            <div className="flex gap-1">
              {[{ k: "cambio", l: "Cambio (bps)" }, { k: "niveles", l: "Niveles (%)" }].map((v) => {
                const on = chartView === v.k;
                return (
                  <button key={v.k} onClick={() => setChartView(v.k)}
                    className="px-3 py-1.5 rounded text-[13px] font-semibold transition border"
                    style={on ? { background: "rgba(248,161,30,.12)", borderColor: "rgba(248,161,30,.6)", color: AMBER }
                              : { background: "#0d0d1a", borderColor: "#1C2536", color: "#94A3B8" }}>
                    {v.l}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ background: "#000000", borderRadius: 8, padding: "8px 4px" }}>
            <ResponsiveContainer width="100%" height={400}>
              <LineChart data={plotData} margin={{ top: 10, right: 54, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="2 2" stroke="#FFFFFF" strokeOpacity={0.15} />
                <XAxis dataKey="date" ticks={xConfig.ticks} tick={{ fill: "#94A3B8", fontSize: 13 }} tickLine={false}
                  axisLine={{ stroke: "#1E2D40" }} tickFormatter={xConfig.fmt} interval={0} />
                <YAxis domain={yAxis.domain} ticks={yAxis.ticks} tick={{ fill: "#94A3B8", fontSize: 13 }} tickLine={false}
                  axisLine={false} width={46}
                  tickFormatter={(v) => isCambio ? (v > 0 ? "+" + v : "" + v) : (Number.isInteger(v) ? v : v.toFixed(2).replace(".", ",")) + "%"} />
                <Tooltip content={<CustomTooltip />} cursor={{ stroke: "#5B8DEF", strokeOpacity: 0.3 }} />
                {isCambio && <ReferenceLine y={0} strokeDasharray="4 4" stroke="#FFFFFF" strokeOpacity={0.3} />}
                {isCambio ? (
                  <>
                    <Line type="monotone" dataKey="d10" stroke="#FFFFFF" strokeWidth={2.4} dot={false} isAnimationActive={false}>
                      <LabelList content={endLabel(lastIdx, "#FFFFFF", fmtBps)} />
                    </Line>
                    <Line type="monotone" dataKey="dreal" stroke={ACCENT} strokeWidth={1.8} dot={false} isAnimationActive={false}>
                      <LabelList content={endLabel(lastIdx, ACCENT, fmtBps)} />
                    </Line>
                    <Line type="monotone" dataKey="dbe" stroke={AMBER} strokeWidth={1.8} dot={false} isAnimationActive={false}>
                      <LabelList content={endLabel(lastIdx, AMBER, fmtBps)} />
                    </Line>
                  </>
                ) : (
                  <>
                    <Line type="monotone" dataKey="y10" stroke="#FFFFFF" strokeWidth={2.4} dot={false} isAnimationActive={false}>
                      <LabelList content={endLabel(lastIdx, "#FFFFFF", (v) => fmtPct(v))} />
                    </Line>
                    <Line type="monotone" dataKey="real" stroke={ACCENT} strokeWidth={1.8} dot={false} isAnimationActive={false}>
                      <LabelList content={endLabel(lastIdx, ACCENT, (v) => fmtPct(v))} />
                    </Line>
                    <Line type="monotone" dataKey="be" stroke={AMBER} strokeWidth={1.8} dot={false} isAnimationActive={false}>
                      <LabelList content={endLabel(lastIdx, AMBER, (v) => fmtPct(v))} />
                    </Line>
                  </>
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* legend */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[13px]">
            <LegendItem color="#FFFFFF" label="10Y nominal" line />
            <LegendItem color={ACCENT} label="Tasa real (TIPS)" />
            <LegendItem color={AMBER} label="Breakeven" />
          </div>
        </div>

        {/* table + sentence column */}
        {changes && (
          <div className="cd-side overflow-x-auto">
            <div className="text-[13px] font-bold text-accent uppercase tracking-wider mb-2">Qué explica el movimiento del 10Y</div>
            <table className="w-full" style={{ minWidth: 300, borderCollapse: "collapse" }}>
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
                    <td key={c} className="text-right py-1.5 px-2 text-[14px] font-bold" style={{ color: bpsColor(changes.cols[c]?.y10) }}>
                      {changes.cols[c] ? fmtBps(changes.cols[c].y10) : "–"}
                    </td>
                  ))}
                </tr>
                <tr><td className="text-[12px] text-text-dim pt-2 pb-1" colSpan={cols.length + 1} style={{ fontFamily: "var(--font-sans)" }}>de la cual (bps):</td></tr>
                {rows.map((r) => (
                  <tr key={r.key} className="border-b border-border/40">
                    <td className="text-left py-1.5 pr-3 text-[14px]" style={{ color: r.color, fontFamily: "var(--font-sans)" }}>{r.label}</td>
                    {cols.map((c) => (
                      <td key={c} className="text-right py-1.5 px-2 text-[14px]" style={{ color: bpsColor(changes.cols[c]?.[r.key]) }}>
                        {changes.cols[c] ? fmtBps(changes.cols[c][r.key]) : "–"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {/* automatic sentence */}
            <div className="text-[13px] text-text-sec mt-3 leading-relaxed">
              {s1m && <div>{s1m}</div>}
              {sytd && <div>{sytd}</div>}
            </div>
          </div>
        )}
      </div>

      {/* footer */}
      <div className="text-[12px] text-text-dim mt-4 leading-relaxed border-t border-border pt-3">
        Fuente: FRED. Tasa real = rendimiento de los TIPS (indexados al CPI). Breakeven = nominal menos TIPS; incluye prima
        de riesgo de inflación y de liquidez de los TIPS, por lo que no equivale a inflación esperada pura. El term premium
        está repartido dentro de ambas piezas. Datos al {fmtDate(data.lastDate)}.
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

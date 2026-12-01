import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// 10Y UST decomposition from FRED (keyless CSV):
//   DGS10        = nominal 10Y yield (daily)
//   THREEFYTP10  = 10Y term premium, NY Fed ACM model (daily)
//   EXPINF10YR   = 10Y expected inflation, Cleveland Fed (monthly)
// Expected real rate is the residual: DGS10 - term premium - expected inflation,
// so the three components sum exactly to DGS10 at every point.
let cache = { data: null, timestamp: 0 };
const CACHE_TTL = 6 * 3600 * 1000; // 6h

// date (YYYY-MM-DD) -> value (percent); only numeric rows kept
async function fetchSeries(id) {
  const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, {
    next: { revalidate: CACHE_TTL / 1000 },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} (${id})`);
  const text = await res.text();
  const lines = text.trim().split("\n").slice(1);
  const rows = [];
  for (const line of lines) {
    const [date, raw] = line.split(",");
    const v = parseFloat(raw);
    if (date && !isNaN(v)) rows.push([date, v]);
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return rows;
}

// forward-fill: latest monthly value on or before `date`
function makeForwardFill(rows) {
  const dates = rows.map((r) => r[0]);
  return (target) => {
    let lo = 0, hi = dates.length - 1, idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] <= target) { idx = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return idx >= 0 ? rows[idx][1] : null;
  };
}

export async function GET() {
  const now = Date.now();
  if (cache.data && now - cache.timestamp < CACHE_TTL) {
    return NextResponse.json(cache.data);
  }

  try {
    const [dgs10, tp, infl] = await Promise.all([
      fetchSeries("DGS10"),
      fetchSeries("THREEFYTP10"),
      fetchSeries("EXPINF10YR"),
    ]);

    const tpMap = new Map(tp);
    const inflFill = makeForwardFill(infl);
    const inflStart = infl.length ? infl[0][0] : "9999";
    const inflLastMonth = infl.length ? infl[infl.length - 1][0] : null;

    // daily axis where both DGS10 and term premium exist and inflation ff is available
    const series = [];
    for (const [date, y10] of dgs10) {
      const tpv = tpMap.get(date);
      if (tpv == null) continue;
      if (date < inflStart) continue;
      const inflv = inflFill(date);
      if (inflv == null) continue;
      // round components first, then derive real so the three sum to y10 exactly
      const y10r = +y10.toFixed(4);
      const inflr = +inflv.toFixed(4);
      const tpr = +tpv.toFixed(4);
      const real = +(y10r - tpr - inflr).toFixed(4);
      series.push({ date, y10: y10r, real, infl: inflr, tp: tpr });
    }

    if (!series.length) throw new Error("no overlapping data");

    const last = series[series.length - 1];
    const result = {
      series,
      last,
      inflMonth: inflLastMonth,
      lastDate: last.date,
      updatedAt: new Date().toISOString(),
    };
    cache = { data: result, timestamp: now };
    return NextResponse.json(result);
  } catch (error) {
    console.error("curve-decomposition API error:", error.message);
    if (cache.data) return NextResponse.json(cache.data);
    return NextResponse.json({ series: [], last: null, inflMonth: null, lastDate: null }, { status: 500 });
  }
}

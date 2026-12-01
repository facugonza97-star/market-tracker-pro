import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// 10Y UST breakdown from observed FRED data (no models):
//   DGS10  = nominal 10Y yield (daily)
//   DFII10 = 10Y real yield (TIPS, CPI-indexed) (daily)
//   breakeven = DGS10 - DFII10  (equals FRED's T10YIE)
// Aligned only on dates where both series have a value (FRED uses "." on holidays).
let cache = { data: null, timestamp: 0 };
const CACHE_TTL = 6 * 3600 * 1000; // 6h

function ymd(d) {
  return d.toISOString().split("T")[0];
}

// date (YYYY-MM-DD) -> value (percent); only numeric rows kept. Retries on empty.
async function fetchSeries(id, cosd, attempt = 0) {
  try {
    const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${cosd}`, {
      next: { revalidate: CACHE_TTL / 1000 },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const lines = text.trim().split("\n").slice(1);
    const map = new Map();
    for (const line of lines) {
      const [date, raw] = line.split(",");
      const v = parseFloat(raw);
      if (date && !isNaN(v)) map.set(date, v);
    }
    if (!map.size) throw new Error("empty");
    return map;
  } catch (e) {
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      return fetchSeries(id, cosd, attempt + 1);
    }
    throw e;
  }
}

export async function GET() {
  const now = Date.now();
  if (cache.data && now - cache.timestamp < CACHE_TTL) {
    return NextResponse.json(cache.data);
  }

  try {
    const cosd = ymd(new Date(Date.now() - 1278 * 86400000)); // ~3.5 years
    const [dgs10, dfii10] = await Promise.all([
      fetchSeries("DGS10", cosd),
      fetchSeries("DFII10", cosd),
    ]);

    // common dates (both have a value), no fill
    const series = [];
    for (const [date, y10] of dgs10) {
      const real = dfii10.get(date);
      if (real == null) continue;
      const y10r = +y10.toFixed(4);
      const realr = +real.toFixed(4);
      const be = +(y10r - realr).toFixed(4);
      series.push({ date, y10: y10r, real: realr, be });
    }
    series.sort((a, b) => (a.date < b.date ? -1 : 1));

    if (!series.length) throw new Error("no overlapping data");

    const last = series[series.length - 1];
    const result = { series, last, lastDate: last.date, updatedAt: new Date().toISOString() };
    cache = { data: result, timestamp: now };
    return NextResponse.json(result);
  } catch (error) {
    console.error("curve-decomposition API error:", error.message);
    if (cache.data) return NextResponse.json(cache.data);
    return NextResponse.json({ series: [], last: null, lastDate: null }, { status: 500 });
  }
}

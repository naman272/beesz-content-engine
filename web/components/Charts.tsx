"use client";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ACCOUNTS } from "@/lib/accounts";

type Row = { day: string } & Record<string, number | string>;

// SVG attributes can't read CSS variables, so resolve the theme tokens in the browser (and on theme change)
function useTokens() {
  const read = () => {
    const s = getComputedStyle(document.documentElement);
    const v = (n: string) => s.getPropertyValue(n).trim();
    return { series: ACCOUNTS.map((_, i) => v(`--series-${i + 1}`)), grid: v("--grid"), text: v("--text-2"),
      surface: v("--surface"), border: v("--border"), ink: v("--text") };
  };
  const [tokens, setTokens] = useState<ReturnType<typeof read> | null>(null);
  useEffect(() => {
    setTokens(read());
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => setTokens(read());
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return tokens;
}

const short = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function Legend({ colors }: { colors: string[] }) {
  return (
    <div className="legend">
      {ACCOUNTS.map((a, i) => <span key={a.id}><i style={{ background: colors[i] }} />@{a.handle}</span>)}
    </div>
  );
}

function tooltipProps(t: NonNullable<ReturnType<typeof useTokens>>) {
  return {
    contentStyle: { background: t.surface, border: `1px solid ${t.border}`, borderRadius: 8, fontSize: 13, color: t.ink },
    labelFormatter: (d: unknown) => short(String(d)),
    formatter: (v: unknown, key: unknown) =>
      [Number(v ?? 0).toLocaleString("en-IN"), "@" + (ACCOUNTS.find((a) => a.id === key)?.handle || String(key))] as [string, string],
  };
}

export function FollowersChart({ data }: { data: Row[] }) {
  const t = useTokens();
  if (!t) return <div style={{ height: 260 }} />;
  if (!data.length) return <p className="muted small">No follower snapshots yet.</p>;
  return (
    <>
      <Legend colors={t.series} />
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis dataKey="day" tickFormatter={short} tick={{ fill: t.text, fontSize: 12 }} stroke={t.grid} minTickGap={24} />
          <YAxis tick={{ fill: t.text, fontSize: 12 }} stroke={t.grid} allowDecimals={false} />
          <Tooltip {...tooltipProps(t)} cursor={{ stroke: t.text, strokeDasharray: "3 3" }} />
          {ACCOUNTS.map((a, i) => (
            <Line key={a.id} type="monotone" dataKey={a.id} stroke={t.series[i]} strokeWidth={2} connectNulls
              dot={false} activeDot={{ r: 4, stroke: t.surface, strokeWidth: 2 }} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </>
  );
}

export function ViewsChart({ data }: { data: Row[] }) {
  const t = useTokens();
  if (!t) return <div style={{ height: 260 }} />;
  if (!data.length) return <p className="muted small">No published posts in this window.</p>;
  return (
    <>
      <Legend colors={t.series} />
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={data} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis dataKey="day" tickFormatter={short} tick={{ fill: t.text, fontSize: 12 }} stroke={t.grid} minTickGap={24} />
          <YAxis tick={{ fill: t.text, fontSize: 12 }} stroke={t.grid}
            tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v))} />
          <Tooltip {...tooltipProps(t)} cursor={{ fill: t.grid }} />
          {ACCOUNTS.map((a, i) => (
            <Bar key={a.id} dataKey={a.id} stackId="v" fill={t.series[i]} stroke={t.surface} strokeWidth={1}
              radius={i === ACCOUNTS.length - 1 ? [4, 4, 0, 0] : 0} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

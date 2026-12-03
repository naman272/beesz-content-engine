export const n = (v: number | null | undefined) => (v == null ? "–" : v.toLocaleString("en-IN"));
export const pct = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(Number(v))}%`);
export const when = (t: string | null) =>
  t ? new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "–";
export function delta(now: number, before: number | null) {
  if (before == null) return null;
  const d = now - before;
  return { text: `${d >= 0 ? "+" : ""}${d.toLocaleString("en-IN")}`, cls: d > 0 ? "up" : d < 0 ? "down" : "" };
}

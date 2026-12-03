import type { Activity } from "@/lib/data";
import { HANDLE } from "@/lib/accounts";
import { when } from "@/lib/format";

export default function Feed({ items }: { items: Activity[] }) {
  if (!items.length) return <p className="muted small">No activity logged yet. Jobs start writing here once the activity table exists.</p>;
  return (
    <ul className="feed">
      {items.map((a) => (
        <li key={a.id}>
          <time>{when(a.created_at)}</time>
          <span className={`badge ${a.status === "failed" ? "failed" : ""}`}>{a.kind}</span>
          <span className="summary">
            {a.account_id ? <span className="muted">@{HANDLE[a.account_id] || a.account_id} · </span> : null}
            {a.summary.length > 400 ? a.summary.slice(0, 400) + "…" : a.summary}
          </span>
        </li>
      ))}
    </ul>
  );
}

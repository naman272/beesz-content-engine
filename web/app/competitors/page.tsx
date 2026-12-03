import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { competitors, type CompetitorReel } from "@/lib/data";
import { ACCOUNTS, HANDLE } from "@/lib/accounts";
import { n, when } from "@/lib/format";
import { addCreator, markCopy, removeCreator, setStatus } from "./actions";

export const dynamic = "force-dynamic";

const TABS = [["review", "To review"], ["copying", "Copying"], ["built", "Built"], ["skipped", "Skipped"], ["failed", "Failed"],
  ["creators", "Creators"]] as const;

const short = (v: number | null) => (v == null ? "–" : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(v));

function Reel({ r, view, followers }: { r: CompetitorReel; view: string; followers?: number | null }) {
  return (
    <div className="card reel">
      <a href={r.permalink} target="_blank" rel="noreferrer" className="thumb" title="Watch on Instagram">
        {r.thumb_url ? <img src={r.thumb_url} alt="" /> : <span className="muted small">no cover</span>}
        <span className="play">▶</span>
      </a>
      <div style={{ minWidth: 0 }}>
        <div className="row small">
          <strong>@{r.handle}</strong>
          <span className="muted">{short(followers ?? null)} followers</span>
          <span className="badge">{short(r.views)} views</span>
          {r.ratio ? <span className="badge" title={`their median: ${n(r.median_views)}`}>{Number(r.ratio).toFixed(1)}× their usual</span> : null}
          <span className="muted">{r.posted_at ? new Date(r.posted_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : ""}</span>
        </div>
        <p className="small clamp">{r.caption || <span className="muted">(no caption)</span>}</p>
        <div className="small muted">{n(r.likes)} likes · {n(r.comments)} comments · <a href={r.permalink} target="_blank" rel="noreferrer">open on Instagram</a></div>

        {view === "review" ? (
          <details>
            <summary>Copy this Reel</summary>
            <form action={markCopy}>
              <input type="hidden" name="id" value={r.id} />
              <label>What it&apos;s about</label><textarea name="about" rows={2} required />
              <label>Why it worked</label><textarea name="what_worked" rows={2} required />
              <label>What to copy exactly</label><textarea name="what_to_copy" rows={2} required placeholder="e.g. the hook line structure, the 3-beat reveal, the comment-bait question at the end" />
              <label>Post on</label>
              <div className="row small">
                {ACCOUNTS.map((a) => <label key={a.id} className="check"><input type="checkbox" name={`acc_${a.id}`} /> @{a.handle}</label>)}
              </div>
              <div className="row" style={{ marginTop: 12 }}><button type="submit">Copy it</button></div>
            </form>
          </details>
        ) : (
          <div className="small" style={{ marginTop: 8 }}>
            {r.about ? <p className="notes"><b>About:</b> {r.about}<br /><b>Worked:</b> {r.what_worked}<br /><b>Copy:</b> {r.what_to_copy}</p> : null}
            {r.account_ids?.length ? <div className="muted">For {r.account_ids.map((a) => "@" + HANDLE[a]).join(", ")} · marked by {r.marked_by} {when(r.marked_at)}</div> : null}
            {r.status === "building" ? <div className="muted">Building now…</div> : null}
            {r.status === "copy" ? <div className="muted">Waiting for the engine (within the hour)</div> : null}
            {r.status === "built" ? <div className="up">{r.post_ids.length} post{r.post_ids.length === 1 ? "" : "s"} queued · see Posts → Queued</div> : null}
            {r.error ? <div className="down">{r.error}</div> : null}
          </div>
        )}
        <div className="row" style={{ marginTop: 8 }}>
          {view === "review" ? <StatusButton id={r.id} status="skipped" label="Skip" /> : null}
          {view === "skipped" ? <StatusButton id={r.id} status="new" label="Back to review" /> : null}
          {view === "failed" ? <StatusButton id={r.id} status="copy" label="Try again" /> : null}
        </div>
      </div>
    </div>
  );
}

function StatusButton({ id, status, label }: { id: string; status: string; label: string }) {
  return (
    <form action={setStatus}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={status} />
      <button className="ghost" type="submit">{label}</button>
    </form>
  );
}

export default async function CompetitorsPage({ searchParams }: { searchParams: Promise<{ view?: string; handle?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const view = TABS.some(([k]) => k === sp.view) ? sp.view! : "review";
  const { missing, creators, reels, counts } = await competitors(view, sp.handle);
  const followers = Object.fromEntries(creators.map((c) => [c.handle, c.followers]));
  const active = new Set(creators.filter((c) => c.status === "active").map((c) => c.handle));
  const shown = view === "review" ? reels.filter((r) => active.has(r.handle)) : reels;
  const q = (extra: Record<string, string>) => "/competitors?" + new URLSearchParams({ ...(sp.handle ? { handle: sp.handle } : {}), ...extra });

  return (
    <main>
      <h1>Competitors</h1>
      <p className="muted small" style={{ marginTop: -6 }}>
        Each creator&apos;s 10 most-viewed Reels, refreshed daily. Watch one, write what worked and what to copy, pick the
        accounts: the engine remakes it as our reaction Reel and puts it in that account&apos;s next slot.
      </p>
      {missing ? <p className="card down small">The competitor tables aren&apos;t set up yet (run supabase/006_competitors.sql).</p> : null}
      <div className="tabs">
        {TABS.map(([k, label]) => (
          <Link key={k} href={q({ view: k })} className={view === k ? "on" : ""}>
            {label} {k === "creators" ? creators.filter((c) => c.status === "active").length : counts[k] ?? 0}
          </Link>
        ))}
      </div>

      {view === "creators" ? (
        <div className="grid kb">
          <div className="card tablewrap">
            <table>
              <thead><tr><th>Creator</th><th className="num">Followers</th><th>Added by</th><th>Status</th><th /></tr></thead>
              <tbody>
                {creators.filter((c) => c.status !== "removed").map((c) => (
                  <tr key={c.handle}>
                    <td><Link href={`/competitors?view=review&handle=${c.handle}`}>@{c.handle}</Link>
                      {c.why ? <div className="small muted">{c.why}</div> : null}</td>
                    <td className="num">{n(c.followers)}</td>
                    <td className="small">{c.added_by === "ai" ? "found by AI" : c.added_by}</td>
                    <td className="small">{c.status === "invalid" ? <span className="down" title={c.error || ""}>not a creator/business account</span>
                      : c.last_checked ? `checked ${when(c.last_checked)}` : "waiting for first check"}</td>
                    <td><form action={removeCreator}><input type="hidden" name="handle" value={c.handle} /><button className="ghost" type="submit">Remove</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!creators.length ? <p className="muted small">No creators yet. The engine finds about 10 a week, or add your own.</p> : null}
          </div>
          <form action={addCreator} className="card">
            <h2>Track a creator</h2>
            <label>Instagram handle or profile link</label><input name="handle" required placeholder="@creator" />
            <label>Why (optional)</label><input name="why" placeholder="their breakdown Reels keep going viral" />
            <div style={{ marginTop: 14 }}><button type="submit">Add</button></div>
            <p className="small muted">Their Reels show up within the hour. Only creator or business accounts can be read.</p>
          </form>
        </div>
      ) : (
        <>
          {sp.handle ? <p className="small">Showing @{sp.handle} only · <Link href={`/competitors?view=${view}`}>show all</Link></p> : null}
          <div className="grid">
            {shown.map((r) => <Reel key={r.id} r={r} view={view} followers={followers[r.handle]} />)}
            {!shown.length && !missing ? <p className="muted small">Nothing here.</p> : null}
          </div>
        </>
      )}
    </main>
  );
}

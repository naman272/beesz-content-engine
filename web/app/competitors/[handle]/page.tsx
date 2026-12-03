import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { clippedFrom, creatorDetail, type CompetitorReel } from "@/lib/data";
import { saveReelToStock } from "../../clips/actions";
import { ACCOUNTS, HANDLE } from "@/lib/accounts";
import { n, when } from "@/lib/format";
import { recreate, refreshCreator, saveAnalysis, saveSummary } from "../actions";
import SubmitButton from "@/components/SubmitButton";

export const dynamic = "force-dynamic";
export const maxDuration = 60;  // its forms fetch from Instagram and copy videos to R2

const short = (v: number | null) => (v == null ? "–" : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(v));

function Reel({ r, rank, clipped, clipError }: { r: CompetitorReel; rank: number; clipped: boolean; clipError?: string }) {
  const busy = r.status === "copy" || r.status === "building";
  return (
    <div className="card reel" id={r.id}>
      <a href={r.permalink} target="_blank" rel="noreferrer" className="thumb" title="Watch on Instagram">
        {r.thumb_url ? <img src={r.thumb_url} alt="" /> : <span className="muted small">no cover</span>}
        <span className="play">▶</span>
      </a>
      <div style={{ minWidth: 0 }}>
        <div className="row small">
          <strong>#{rank}</strong>
          <span className="badge">{short(r.views)} views</span>
          {r.ratio ? <span className="badge" title={`their median: ${n(r.median_views)}`}>{Number(r.ratio).toFixed(1)}× their usual</span> : null}
          <span className="muted">{n(r.likes)} likes · {n(r.comments)} comments</span>
          <span className="muted">{r.posted_at ? new Date(r.posted_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : ""}</span>
          {r.analysed_at ? <span className="badge ok">analysed</span> : null}
        </div>
        <details className="small" style={{ margin: "6px 0" }}>
          <summary>Caption</summary>
          <p style={{ whiteSpace: "pre-line" }}>{r.caption || "(no caption)"}</p>
        </details>
        <div className="row small">
          <a href={r.permalink} target="_blank" rel="noreferrer">Watch on Instagram ↗</a>
          {clipped ? <Link href="/clips" className="badge ok">in clip stock</Link> : (
            <form action={saveReelToStock}>
              <input type="hidden" name="id" value={r.id} />
              <SubmitButton className="ghost" busy="Saving clip…">+ Save to clip stock</SubmitButton>
            </form>
          )}
        </div>
        {clipError ? <p className="small down">{clipError}</p> : null}

        <form action={saveAnalysis} className="analysis">
          <input type="hidden" name="id" value={r.id} />
          <div><label>What it&apos;s about</label><textarea name="about" rows={2} defaultValue={r.about || ""} /></div>
          <div><label>What worked</label><textarea name="what_worked" rows={2} defaultValue={r.what_worked || ""} /></div>
          <div><label>What didn&apos;t work</label><textarea name="what_didnt_work" rows={2} defaultValue={r.what_didnt_work || ""} /></div>
          <div><label>What to copy exactly</label><textarea name="what_to_copy" rows={2} defaultValue={r.what_to_copy || ""} /></div>
          <div className="row small">
            <button type="submit">Save analysis</button>
            {r.analysed_at ? <span className="muted">saved by {r.analysed_by}, {when(r.analysed_at)}</span> : null}
          </div>
        </form>

        {r.analysed_at ? (
          <details className="recreate" open={busy || r.status === "built" || r.status === "failed"}>
            <summary>Recreate on our accounts</summary>
            {busy ? <p className="small muted">Being recreated for {r.account_ids.map((a) => "@" + HANDLE[a]).join(", ")} (within the hour).</p>
              : r.status === "built" ? <p className="small up">Recreated for {r.account_ids.map((a) => "@" + HANDLE[a]).join(", ")}: {r.post_ids.length} post(s) queued.</p>
              : null}
            {r.status === "failed" && r.error ? <p className="small down">{r.error}</p> : null}
            {!busy ? (
              <form action={recreate}>
                <input type="hidden" name="id" value={r.id} />
                <div className="row small" style={{ marginTop: 6 }}>
                  {ACCOUNTS.map((a) => <label key={a.id} className="check"><input type="checkbox" name={`acc_${a.id}`} /> @{a.handle}</label>)}
                </div>
                <div className="row" style={{ marginTop: 8 }}><button type="submit">{r.status === "built" ? "Recreate again" : "Recreate"}</button></div>
              </form>
            ) : null}
          </details>
        ) : null}
      </div>
    </div>
  );
}

export default async function CreatorPage({ params, searchParams }: { params: Promise<{ handle: string }>;
  searchParams: Promise<{ clip_error?: string; clip_id?: string; error?: string }> }) {
  await requireUser();
  const { handle } = await params;
  const { clip_error, clip_id, error } = await searchParams;
  const { creator, reels } = await creatorDetail(decodeURIComponent(handle));
  const clipped = await clippedFrom(decodeURIComponent(handle)).catch(() => new Set<string>());
  if (!creator) notFound();
  const analysed = reels.filter((r) => r.analysed_at).length;
  return (
    <main>
      <p className="small"><Link href="/competitors">← Competitors</Link></p>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <h1>@{creator.handle}</h1>
        <form action={refreshCreator}>
          <input type="hidden" name="handle" value={creator.handle} />
          <SubmitButton busy="Fetching Reels…">↻ Fetch Reels now</SubmitButton>
        </form>
      </div>
      <p className="muted small" style={{ marginTop: -6 }}>
        {creator.name ? `${creator.name} · ` : ""}{n(creator.followers)} followers · {analysed}/{reels.length} Reels analysed ·{" "}
        {creator.last_checked ? `refreshed ${when(creator.last_checked)}` : "fetching Reels (within the hour)"} ·{" "}
        <a href={`https://www.instagram.com/${creator.handle}/`} target="_blank" rel="noreferrer">profile ↗</a>
      </p>
      {error ? <p className="card down small">{error}</p> : null}
      {creator.status === "invalid" ? <p className="card down small">Instagram can&apos;t read this account: only creator or business accounts work. {creator.error}</p> : null}

      <form action={saveSummary} className="card" style={{ marginBottom: 16 }}>
        <h2>What works for this creator</h2>
        <input type="hidden" name="handle" value={creator.handle} />
        <div className="two grid" style={{ marginBottom: 0 }}>
          <div><label>Patterns that win</label><textarea name="wins" rows={4} defaultValue={creator.wins || ""} placeholder="hook styles, topics, formats, length, CTA that keep going viral" /></div>
          <div><label>Patterns that flop</label><textarea name="flops" rows={4} defaultValue={creator.flops || ""} placeholder="what their weaker Reels have in common" /></div>
        </div>
        <div className="row small" style={{ marginTop: 10 }}>
          <button type="submit">Save summary</button>
          {creator.summary_at ? <span className="muted">saved by {creator.summary_by}, {when(creator.summary_at)}</span> : null}
        </div>
      </form>

      <div className="grid">
        {reels.map((r, i) => <Reel key={r.id} r={r} rank={i + 1} clipped={clipped.has(r.permalink)}
          clipError={clip_id === r.id ? clip_error : undefined} />)}
        {!reels.length ? <p className="muted small">No Reels yet. They appear within the hour of adding the creator.</p> : null}
      </div>
    </main>
  );
}

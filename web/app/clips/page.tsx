import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { clips } from "@/lib/data";
import { when } from "@/lib/format";
import SubmitButton from "@/components/SubmitButton";
import { removeClip, updateClip } from "./actions";
import UploadClip from "./UploadClip";

export const dynamic = "force-dynamic";
export const maxDuration = 60;  // its forms fetch from Instagram and copy videos to R2

const media = (key: string) => `${(process.env.R2_PUBLIC_URL || "").replace(/\/$/, "")}/${key}`;

export default async function ClipsPage({ searchParams }: { searchParams: Promise<{ q?: string; tag?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const { items, tags, missing } = await clips(sp.q, sp.tag);
  return (
    <main>
      <h1>Clip stock</h1>
      <p className="muted">
        Real founders and people talking, used after a hook or as the whole Reel. Save them from a competitor&apos;s Reel or
        upload your own. Posts that use a clip credit it in the caption; remove a clip if anyone complains.
      </p>
      {missing ? <p className="card down small">The clips table isn&apos;t set up yet (run supabase/009_clips.sql).</p> : null}
      <div className="grid kb">
        <div>
          <form className="row" style={{ marginBottom: 12 }}>
            <input name="q" defaultValue={sp.q} placeholder="Search what they say, speaker or credit" style={{ flex: 1, width: "auto" }} />
            <button type="submit">Search</button>
          </form>
          {tags.length ? (
            <div className="tabs">
              <Link href="/clips" className={!sp.tag ? "on" : ""}>all</Link>
              {tags.map(([t, c]) => <Link key={t} href={`/clips?tag=${encodeURIComponent(t)}`} className={sp.tag === t ? "on" : ""}>{t} {c}</Link>)}
            </div>
          ) : null}
          <div className="grid">
            {items.map((c) => (
              <div key={c.id} id={c.id} className="card reel">
                <video src={media(c.file_key)} controls preload="metadata" playsInline className="clipvideo" />
                <div style={{ minWidth: 0 }}>
                  <div className="row small">
                    <strong>{c.speaker || "Speaker not set"}</strong>
                    {c.seconds ? <span className="badge">{Math.round(Number(c.seconds))}s</span> : null}
                    {c.start_s != null || c.end_s != null ? <span className="badge">uses {c.start_s ?? 0}s–{c.end_s ?? "end"}</span> : null}
                    {c.used_count ? <span className="badge ok">used in {c.used_count}</span> : null}
                    <span className="muted">{c.source_url ? <a href={c.source_url} target="_blank" rel="noreferrer">source ↗</a> : "uploaded"} · {when(c.created_at)}</span>
                  </div>
                  <p className="small" style={{ margin: "8px 0", whiteSpace: "pre-line" }}>
                    {c.transcript || <span className="muted">Transcript appears within the hour.</span>}
                  </p>
                  <form action={updateClip} className="analysis">
                    <input type="hidden" name="id" value={c.id} />
                    <div><label>Speaker</label><input name="speaker" defaultValue={c.speaker || ""} placeholder="e.g. Nikhil Kamath" /></div>
                    <div><label>Credit in caption</label><input name="credit" defaultValue={c.credit || ""} placeholder="e.g. Nikhil Kamath on WTF" /></div>
                    <div><label>Tags (comma separated)</label><input name="tags" defaultValue={c.tags.join(", ")} placeholder="fundraising, hiring, failure" /></div>
                    <div className="row" style={{ flexWrap: "nowrap", marginTop: 0 }}>
                      <div style={{ flex: 1 }}><label>Use from (s)</label><input name="start_s" type="number" step="0.1" min="0" defaultValue={c.start_s ?? ""} /></div>
                      <div style={{ flex: 1 }}><label>to (s)</label><input name="end_s" type="number" step="0.1" min="0" defaultValue={c.end_s ?? ""} /></div>
                    </div>
                    <div><label>Notes</label><input name="notes" defaultValue={c.notes || ""} /></div>
                    <div className="row small"><SubmitButton busy="Saving…">Save</SubmitButton></div>
                  </form>
                  <form action={removeClip} style={{ marginTop: 8 }}>
                    <input type="hidden" name="id" value={c.id} />
                    <button className="ghost" type="submit">Remove from stock</button>
                  </form>
                </div>
              </div>
            ))}
            {!items.length && !missing ? <p className="muted small">No clips yet. Save one from a competitor&apos;s Reel or upload one.</p> : null}
          </div>
        </div>
        <UploadClip />
      </div>
    </main>
  );
}

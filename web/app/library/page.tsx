import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { BUILT_IN, mediaLibrary } from "@/lib/data";
import { when } from "@/lib/format";
import SubmitButton from "@/components/SubmitButton";
import { describeMedia, removeMedia } from "./actions";
import UploadMedia from "./UploadMedia";

export const dynamic = "force-dynamic";

const KINDS = [["background", "Backgrounds"], ["music", "Music"], ["reaction", "Reaction faces"], ["hook_clip", "Hook clips"]] as const;
const media = (key: string) => `${(process.env.R2_PUBLIC_URL || "").replace(/\/$/, "")}/${key}`;

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ kind?: string; cat?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const kind = KINDS.some(([k]) => k === sp.kind) ? sp.kind! : "background";
  const { missing, counts, pending, items } = await mediaLibrary(kind, sp.cat);
  const mine = counts[kind] || {};
  const categories = [...new Set([...BUILT_IN[kind], ...Object.keys(mine)])].sort();
  const base = `/library?kind=${kind}`;
  return (
    <main>
      <h1>Media library</h1>
      <p className="muted">
        Add backgrounds, music, reaction faces and hook clips. New uploads are prepared in about 10 minutes and mixed into
        every new post right away, next to the built-in library.
      </p>
      {missing ? <p className="card down small">The media library table isn&apos;t set up yet (run supabase/010_media_library.sql).</p> : null}
      {pending ? <p className="small muted">{pending} file(s) being prepared…</p> : null}
      <div className="tabs">
        {KINDS.map(([k, label]) => (
          <Link key={k} href={`/library?kind=${k}`} className={k === kind ? "on" : ""}>
            {label} {Object.values(counts[k] || {}).reduce((a, b) => a + b, 0) || ""}
          </Link>
        ))}
      </div>
      <div className="grid kb">
        <div>
          {Object.keys(mine).length ? (
            <div className="tabs">
              <Link href={base} className={!sp.cat ? "on" : ""}>all</Link>
              {Object.entries(mine).sort().map(([c, n]) => (
                <Link key={c} href={`${base}&cat=${encodeURIComponent(c)}`} className={sp.cat === c ? "on" : ""}>{c} {n}</Link>
              ))}
            </div>
          ) : null}
          <div className="grid">
            {items.map((m) => (
              <div key={m.id} id={m.id} className="card reel">
                {m.status === "ready" && m.file_key ? (
                  kind === "background" ? <img src={media(m.file_key)} alt={m.name || ""} className="clipvideo" style={{ objectFit: "cover" }} />
                  : kind === "music" ? <audio src={media(m.file_key)} controls preload="none" style={{ width: "100%" }} />
                  : <video src={media(m.file_key)} controls preload="metadata" playsInline className="clipvideo" />
                ) : <div className="clipvideo skeleton" />}
                <div style={{ minWidth: 0 }}>
                  <div className="row small">
                    <strong style={{ overflowWrap: "anywhere" }}>{m.name || "file"}</strong>
                    <span className="badge">{m.category}</span>
                    {m.status === "ready" ? <span className="badge ok">ready</span>
                      : m.status === "failed" ? <span className="badge down">failed</span>
                      : <span className="badge">preparing</span>}
                    {typeof m.meta?.seconds === "number" ? <span className="badge">{Math.round(m.meta.seconds as number)}s</span> : null}
                  </div>
                  <p className="small muted" style={{ margin: "6px 0" }}>{m.added_by} · {when(m.created_at)}</p>
                  {m.error ? <p className="small down">{m.error}</p> : null}
                  {kind === "hook_clip" ? (
                    <form action={describeMedia} className="analysis">
                      <input type="hidden" name="id" value={m.id} />
                      <div><label>What happens in it</label>
                        <textarea name="description" defaultValue={m.description || ""} rows={3} /></div>
                      <label className="row small" style={{ gap: 8, alignItems: "center" }}>
                        <input type="checkbox" name="own_text" defaultChecked={!!m.meta?.own_text} style={{ width: "auto" }} />
                        Has its own text on screen (keep it as the hook)
                      </label>
                      <div className="row small"><SubmitButton busy="Saving…">Save</SubmitButton></div>
                    </form>
                  ) : null}
                  <form action={removeMedia} style={{ marginTop: 8 }}>
                    <input type="hidden" name="id" value={m.id} />
                    <button className="ghost" type="submit">Remove</button>
                  </form>
                </div>
              </div>
            ))}
            {!items.length && !missing ? <p className="muted small">Nothing uploaded here yet. The built-in library is still used.</p> : null}
          </div>
        </div>
        <UploadMedia key={kind} kind={kind} categories={categories} />
      </div>
    </main>
  );
}

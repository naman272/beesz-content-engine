import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { knowledge } from "@/lib/data";
import { when } from "@/lib/format";
import { addItem, removeItem } from "./actions";
import AddFromFile from "./AddFromFile";

export const dynamic = "force-dynamic";

export default async function KnowledgePage({ searchParams }: { searchParams: Promise<{ q?: string; tag?: string; show?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const { items, tags, missing } = await knowledge(sp);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main>
      <h1>Knowledge bank</h1>
      {missing ? <p className="card down small">The knowledge tables aren&apos;t set up yet (run supabase/004_knowledge.sql).</p> : null}
      <div className="grid kb">
        <div>
          <AddFromFile />
          <form className="row" style={{ marginBottom: 12 }}>
            <input name="q" defaultValue={sp.q} placeholder="Search titles and notes" style={{ flex: 1, width: "auto" }} />
            {sp.tag ? <input type="hidden" name="tag" value={sp.tag} /> : null}
            <button type="submit">Search</button>
          </form>
          <div className="tabs">
            <Link href="/knowledge" className={!sp.tag && sp.show !== "rejected" ? "on" : ""}>all</Link>
            {tags.map(([t, c]) => <Link key={t} href={`/knowledge?tag=${encodeURIComponent(t)}`} className={sp.tag === t ? "on" : ""}>{t} {c}</Link>)}
            <Link href="/knowledge?show=rejected" className={sp.show === "rejected" ? "on" : ""}>failed verification</Link>
          </div>
          <div className="grid">
            {items.map((k) => {
              const expired = k.expires_at && k.expires_at.slice(0, 10) < today;
              return (
                <div key={k.id} className="card item">
                  <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                    <h3>{k.title}</h3>
                    {sp.show !== "rejected" ? (
                      <form action={removeItem}><input type="hidden" name="id" value={k.id} /><button className="ghost" type="submit">Remove</button></form>
                    ) : null}
                  </div>
                  <p style={{ margin: "4px 0" }}>{k.body}</p>
                  {k.facts?.length ? <ul className="small">{k.facts.map((f, i) => <li key={i}>{f.claim}</li>)}</ul> : null}
                  <div className="row small muted">
                    {k.tags.map((t) => <span key={t} className="badge">{t}</span>)}
                    {k.region ? <span className="badge">{k.region}</span> : null}
                    {k.expires_at ? <span className={`badge ${expired ? "failed" : ""}`}>until {k.expires_at.slice(0, 10)}</span> : null}
                    <span>{k.added_by === "ai" ? (k.verified ? "AI research, verified" : "AI research, not verified") : `added by ${k.added_by}`}</span>
                    <span>· {when(k.created_at)}</span>
                    <span>· used in {k.used_count} post{k.used_count === 1 ? "" : "s"}</span>
                    {k.source_url ? <a href={k.source_url} target="_blank" rel="noreferrer">· {k.source_name || "source"}</a> : null}
                  </div>
                  {sp.show === "rejected" && k.verify_note ? <p className="small down">{k.verify_note}</p> : null}
                </div>
              );
            })}
            {!items.length && !missing ? <p className="muted small">Nothing here yet.</p> : null}
          </div>
        </div>
        <form action={addItem} className="card">
          <h2>Add to the bank</h2>
          <p className="muted small" style={{ marginTop: -6 }}>Anything a founder needs. Items you add are used in posts as written.</p>
          <label>Title</label><input name="title" required placeholder="e.g. Antler India is taking applications" />
          <label>What it is / why it matters</label><textarea name="body" rows={3} />
          <label>Facts and figures (one per line)</label><textarea name="facts" rows={4} placeholder={"Invests $150k for 9%\nApplications close 15 Jan 2027"} />
          <label>Tags (comma separated)</label><input name="tags" placeholder="funding, accelerator, india" />
          <label>Source link</label><input name="source_url" type="url" placeholder="https://" />
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <div style={{ flex: 1 }}><label>Region</label><input name="region" placeholder="global" /></div>
            <div style={{ flex: 1 }}><label>Valid until</label><input name="expires_at" type="date" /></div>
          </div>
          <div style={{ marginTop: 14 }}><button type="submit">Add item</button></div>
        </form>
      </div>
    </main>
  );
}

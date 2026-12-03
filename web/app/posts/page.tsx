import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ACCOUNTS, HANDLE } from "@/lib/accounts";
import { posts } from "@/lib/data";
import { n, pct, when } from "@/lib/format";

export const dynamic = "force-dynamic";
const VIEWS = ["published", "queued", "failed"] as const;
type View = (typeof VIEWS)[number];

export default async function Posts({ searchParams }: { searchParams: Promise<{ view?: string; account?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const view: View = (VIEWS as readonly string[]).includes(sp.view || "") ? (sp.view as View) : "published";
  const rows = await posts(view, sp.account);
  const media = process.env.R2_PUBLIC_URL?.replace(/\/$/, "");
  const link = (v: string, a?: string) => `/posts?view=${v}${a ? `&account=${a}` : ""}`;
  return (
    <main>
      <h1>Posts</h1>
      <div className="tabs">
        {VIEWS.map((v) => <Link key={v} href={link(v, sp.account)} className={v === view ? "on" : ""}>{v}</Link>)}
        <span style={{ width: 12 }} />
        <Link href={link(view)} className={!sp.account ? "on" : ""}>all pages</Link>
        {ACCOUNTS.map((a) => <Link key={a.id} href={link(view, a.id)} className={sp.account === a.id ? "on" : ""}>@{a.handle}</Link>)}
      </div>
      <div className="card tablewrap">
        <table>
          <thead><tr>
            <th>Video</th><th>Post</th><th>{view === "queued" ? "Scheduled" : view === "failed" ? "Error" : "Published"}</th>
            {view === "published" ? <><th className="num">Views</th><th className="num">Skip</th><th className="num">Shares</th><th className="num">Saves</th><th className="num">Follows</th></> : null}
          </tr></thead>
          <tbody>{rows.map((p) => {
            const key = p.media_keys?.[0];
            const video = media && key && key.endsWith(".mp4") ? `${media}/${key}` : null;
            const facts = p.post_knowledge.map((k) => k.knowledge).filter(Boolean);
            return (
              <tr key={p.id}>
                <td>{video ? <video src={video} controls preload="none" /> : <span className="muted small">{p.format}</span>}</td>
                <td style={{ minWidth: 260 }}>
                  {p.permalink ? <a href={p.permalink} target="_blank" rel="noreferrer">{p.hook}</a> : p.hook}
                  <div className="muted small">@{HANDLE[p.account_id]} · {p.format} · {p.kind}</div>
                  {facts.length ? <div className="small" style={{ marginTop: 4 }}>📚 {facts.map((k) => <Link key={k!.id} href={`/knowledge?q=${encodeURIComponent(k!.title.slice(0, 40))}`}>{k!.title}</Link>).reduce<React.ReactNode[]>((acc, el, i) => (i ? [...acc, " · ", el] : [el]), [])}</div> : null}
                  {p.content?.caption ? <details><summary>caption</summary><p className="small" style={{ whiteSpace: "pre-line" }}>{p.content.caption}</p></details> : null}
                </td>
                <td className="small" style={{ whiteSpace: view === "failed" ? "normal" : "nowrap" }}>
                  {view === "failed" ? <span className="down">{p.error}</span> : when(view === "queued" ? p.scheduled_at : p.published_at)}
                  {view === "queued" ? <div className="muted">{p.status === "ready" ? "rendered" : "to render"}</div> : null}
                </td>
                {view === "published" ? <>
                  <td className="num">{n(p.m?.views)}</td><td className="num">{pct(p.m?.skip_rate)}</td>
                  <td className="num">{n(p.m?.shares)}</td><td className="num">{n(p.m?.saves)}</td><td className="num">{n(p.m?.follows)}</td>
                </> : null}
              </tr>);
          })}</tbody>
        </table>
        {!rows.length ? <p className="muted small">Nothing here.</p> : null}
      </div>
    </main>
  );
}

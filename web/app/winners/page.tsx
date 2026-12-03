import Link from "next/link";
import CopyButton from "@/components/CopyButton";
import { requireUser } from "@/lib/auth";
import { HANDLE } from "@/lib/accounts";
import { winners } from "@/lib/data";
import { n, pct, when } from "@/lib/format";

export const dynamic = "force-dynamic";

const median = (xs: number[]) => {
  const s = xs.filter((x) => x != null && !Number.isNaN(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

export default async function Winners({ searchParams }: { searchParams: Promise<{ style?: string }> }) {
  await requireUser();
  const { style } = await searchParams;
  const all = await winners();
  const list = style ? all.filter((w) => w.style === style) : all;
  const styles = ["who told you", "wait…??", "other"].map((s) => {
    const ws = all.filter((w) => w.style === s);
    return { s, count: ws.length, views: median(ws.map((w) => w.views)), skip: median(ws.map((w) => Number(w.m?.skip_rate))) };
  }).filter((x) => x.count);
  const sendTo = all.filter((w) => /^send this/i.test(w.cta));
  const script = (w: (typeof all)[number]) =>
    [`HOOK: ${w.hook}`, ...w.points.map((p, i) => `${i + 1}. ${p}`), `CTA: ${w.cta}`, "", `CAPTION:\n${w.caption}`].join("\n");

  return (
    <main>
      <h1>Winning hooks and scripts</h1>
      <p className="muted" style={{ marginTop: -8 }}>Every Reel that reached 1,000+ views or 3x its page&apos;s usual. Updates every night.</p>

      <div className="grid tiles">
        {styles.map((x) => (
          <div key={x.s} className="card tile">
            <div className="label">&quot;{x.s}&quot; hooks</div>
            <div className="value">{x.count}</div>
            <div className="delta">median {n(x.views)} views · skip {pct(x.skip)}</div>
          </div>
        ))}
        <div className="card tile">
          <div className="label">&quot;send this to…&quot; CTA</div>
          <div className="value">{sendTo.length}</div>
          <div className="delta">median {n(median(sendTo.map((w) => Number(w.m?.shares || 0))))} shares vs {n(median(all.filter((w) => !sendTo.includes(w)).map((w) => Number(w.m?.shares || 0))))} for other CTAs</div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>The formula</h2>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          <li><b>wait &lt;company / you&gt; &lt;shocking fact&gt;??</b> with a shocked face, e.g. <i>wait jio got 5 crore users in 83 days by charging nothing??</i></li>
          <li><b>who told you &lt;belief founders hold&gt;</b> with a skeptical face, e.g. <i>who told you investors sign NDAs before the pitch</i></li>
          <li>Hook, 3–4 one-line points (fact, twist, result, lesson), CTA. About 12–16 seconds.</li>
          <li>Topics: famous companies with a shocking number, founder myths, cash mistakes, India rules.</li>
          <li>Under 40% skip means the hook works; above 45%, it isn&apos;t stopping people.</li>
        </ul>
      </div>

      <div className="tabs">
        <Link href="/winners" className={!style ? "on" : ""}>all {all.length}</Link>
        {styles.map((x) => <Link key={x.s} href={`/winners?style=${encodeURIComponent(x.s)}`} className={style === x.s ? "on" : ""}>{x.s} {x.count}</Link>)}
      </div>

      <div className="grid">
        {list.map((w, i) => (
          <div key={w.id} className="card item">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <h3>{i + 1}. {w.hook}</h3>
              <CopyButton text={script(w)} />
            </div>
            <div className="row small muted">
              <b style={{ color: "var(--text)" }}>{n(w.views)} views</b>
              <span>· skip {pct(w.m?.skip_rate)}</span><span>· {n(w.m?.shares)} shares</span><span>· {n(w.m?.saves)} saves</span>
              <span>· @{HANDLE[w.account_id]}</span><span>· {w.kind}</span>{w.face ? <span>· {w.face} face</span> : null}
              <span>· {when(w.published_at)}</span>
              {w.permalink ? <a href={w.permalink} target="_blank" rel="noreferrer">· watch</a> : null}
            </div>
            <ol style={{ margin: "10px 0 6px", paddingLeft: 20 }}>{w.points.map((p, j) => <li key={j}>{p}</li>)}</ol>
            <div><span className="muted small">CTA</span> {w.cta}</div>
            {w.caption ? <details style={{ marginTop: 6 }}><summary>caption</summary><p className="small" style={{ whiteSpace: "pre-line" }}>{w.caption}</p></details> : null}
          </div>
        ))}
      </div>
    </main>
  );
}

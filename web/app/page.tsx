import { FollowersChart, ViewsChart } from "@/components/Charts";
import Feed from "@/components/Feed";
import { requireUser } from "@/lib/auth";
import { HANDLE } from "@/lib/accounts";
import { dashboard } from "@/lib/data";
import { delta, n, pct } from "@/lib/format";

export const dynamic = "force-dynamic";
const GOAL = 100_000;

export default async function Dashboard() {
  await requireUser();
  const d = await dashboard();
  const best = d.best?.views || 0;
  const followers = delta(d.followersNow, d.followersWeekAgo);
  const views = delta(d.viewsWeek, d.viewsPrevWeek);
  return (
    <main>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <div className="muted small">Goal: one Reel at 100k views</div>
            <div style={{ fontSize: 30, fontWeight: 700 }}>{n(best)} <span className="muted" style={{ fontSize: 15, fontWeight: 400 }}>best so far · {(best / GOAL * 100).toFixed(1)}%</span></div>
          </div>
          {d.best ? <div className="muted small" style={{ maxWidth: 420 }}>“{d.best.hook}” · @{HANDLE[d.best.account_id] || ""}</div> : null}
        </div>
        <div className="progress"><span style={{ width: `${Math.min(100, best / GOAL * 100)}%` }} /></div>
      </div>

      <div className="grid tiles">
        <div className="card tile"><div className="label">Followers (all pages)</div><div className="value">{n(d.followersNow)}</div>
          <div className="delta">{followers ? <><span className={followers.cls}>{followers.text}</span> in 7 days</> : "–"}</div></div>
        <div className="card tile"><div className="label">Views, posts of the last 7 days</div><div className="value">{n(d.viewsWeek)}</div>
          <div className="delta">{views ? <><span className={views.cls}>{views.text}</span> vs the week before</> : "–"}</div></div>
        <div className="card tile"><div className="label">Posts published today</div><div className="value">{n(d.postsToday)}</div>
          <div className="delta">India time</div></div>
        <div className="card tile"><div className="label">Knowledge bank, added this week</div><div className="value">{n(d.bankWeek)}</div>
          <div className="delta">usable items</div></div>
      </div>

      <div className="grid two">
        <div className="card"><h2>Followers by day</h2><FollowersChart data={d.followerSeries} /></div>
        <div className="card"><h2>Views by publish day (latest counts)</h2><ViewsChart data={d.viewSeries} /></div>
      </div>

      <div className="grid two">
        <div className="card">
          <h2>Top posts, last 7 days</h2>
          <div className="tablewrap"><table>
            <thead><tr><th>Post</th><th className="num">Views</th><th className="num">Skip</th><th className="num">Shares</th></tr></thead>
            <tbody>{d.top.map((p) => (
              <tr key={p.id}>
                <td><a href={p.permalink || "#"} target="_blank" rel="noreferrer">{p.hook}</a><div className="muted small">@{HANDLE[p.account_id]} · {p.format}</div></td>
                <td className="num">{n(p.views)}</td><td className="num">{pct(p.skip)}</td><td className="num">{n(p.shares)}</td>
              </tr>))}
            </tbody>
          </table></div>
        </div>
        <div className="card"><h2>Engine activity</h2><Feed items={d.feed} /></div>
      </div>
    </main>
  );
}

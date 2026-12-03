import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { competitorOverview } from "@/lib/data";
import { HANDLE } from "@/lib/accounts";
import { n, when } from "@/lib/format";
import { addCreator, removeCreator, retry } from "./actions";
import SubmitButton from "@/components/SubmitButton";

export const dynamic = "force-dynamic";
export const maxDuration = 60;  // its forms fetch from Instagram and copy videos to R2

const STATUS: Record<string, string> = { copy: "waiting (within the hour)", building: "building now", built: "queued",
  failed: "failed" };

export default async function CompetitorsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireUser();
  const { error } = await searchParams;
  const { missing, creators, queue } = await competitorOverview();
  return (
    <main>
      <h1>Competitors</h1>
      {error ? <p className="card down small">{error}</p> : null}
      <p className="muted small" style={{ marginTop: -6 }}>
        Add a creator, and their 10 most-viewed Reels appear within the hour (refreshed daily). Open a creator, write what
        worked and what didn&apos;t for each Reel and for the creator overall, then recreate the ones worth copying.
      </p>
      {missing ? <p className="card down small">The competitor tables aren&apos;t set up yet (run supabase/006 and 007).</p> : null}
      <div className="grid kb">
        <div className="card tablewrap">
          <table>
            <thead><tr><th>Creator</th><th className="num">Followers</th><th className="num">Reels analysed</th><th>Summary</th><th /></tr></thead>
            <tbody>
              {creators.map((c) => (
                <tr key={c.handle}>
                  <td><Link href={`/competitors/${c.handle}`}><b>@{c.handle}</b></Link>
                    {c.status === "invalid" ? <div className="small down">Instagram can&apos;t read this account (personal or private). Only creator/business accounts work.</div>
                      : !c.last_checked ? <div className="small muted">no Reels yet: open it and click Fetch Reels now</div> : null}</td>
                  <td className="num">{n(c.followers)}</td>
                  <td className="num">{c.analysed}/{c.reels}</td>
                  <td className="small">{c.summary_at ? <span className="up">written</span> : <span className="muted">not yet</span>}</td>
                  <td><form action={removeCreator}><input type="hidden" name="handle" value={c.handle} /><button className="ghost" type="submit">Remove</button></form></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!creators.length && !missing ? <p className="muted small">No creators yet. Add the first one on the right.</p> : null}
        </div>
        <form action={addCreator} className="card">
          <h2>Add a creator</h2>
          <label>Instagram handle or profile link</label><input name="handle" required placeholder="@creator" />
          <label>Why (optional)</label><input name="why" placeholder="founder audience, breakdown Reels go viral" />
          <div style={{ marginTop: 14 }}><SubmitButton busy="Adding and fetching Reels…">Add and fetch Reels</SubmitButton></div>
        </form>
      </div>

      <h2 style={{ marginTop: 28 }}>Recreating</h2>
      <div className="card tablewrap">
        <table>
          <thead><tr><th>Original</th><th>Accounts</th><th>Status</th><th>Asked</th></tr></thead>
          <tbody>
            {queue.map((r) => (
              <tr key={r.id}>
                <td><a href={r.permalink} target="_blank" rel="noreferrer">@{r.handle}</a> <span className="muted small">{n(r.views)} views</span>
                  {r.what_to_copy ? <div className="small muted">copy: {r.what_to_copy}</div> : null}</td>
                <td className="small">{r.account_ids.map((a) => "@" + HANDLE[a]).join(", ")}</td>
                <td className="small">
                  <span className={r.status === "failed" ? "down" : r.status === "built" ? "up" : ""}>{STATUS[r.status]}</span>
                  {r.status === "built" ? <div className="muted">{r.post_ids.length} post(s), see Posts → Queued</div> : null}
                  {r.error ? <div className="down">{r.error}</div> : null}
                  {r.status === "failed" ? <form action={retry}><input type="hidden" name="id" value={r.id} /><button className="ghost" type="submit">Try again</button></form> : null}
                </td>
                <td className="small">{r.marked_by}<br />{when(r.marked_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!queue.length ? <p className="muted small">Nothing recreated yet.</p> : null}
      </div>
    </main>
  );
}

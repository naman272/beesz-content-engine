import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { when } from "@/lib/format";
import { asText, GROUPS, type Playbook, SECTIONS } from "@/lib/playbook";
import SubmitButton from "@/components/SubmitButton";
import { decideProposal, savePlaybook } from "./actions";

export const dynamic = "force-dynamic";

type Version = { id: number; created_at: string; created_by: string; note: string | null; content: Playbook };
type Proposal = { id: number; created_at: string; section: string; current: string | null; proposed: string; why: string };

export default async function PlaybookPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const versions = await db.from("playbook_versions").select("id,created_at,created_by,note,content")
    .order("id", { ascending: false }).limit(15);
  const proposals = await db.from("playbook_proposals").select("id,created_at,section,current,proposed,why")
    .eq("status", "pending").order("id");
  const missing = !!versions.error;
  const list = (versions.data || []) as Version[];
  const current = list[0]?.content;
  const pending = (proposals.data || []) as Proposal[];
  const label = (key: string) => SECTIONS.find((s) => s.key === key)?.label || key;

  return (
    <main>
      <h1>Playbook</h1>
      <p className="muted">
        The playbook is what every AI step reads: the writer, the weekly review, the planner, news scoring, research and
        competitor copies. Change direction here, once. Changes apply to the next thing the engine writes. Posts already
        written stay as they are.
      </p>
      {missing ? <p className="card down small">The playbook tables aren&apos;t set up yet (run supabase/011_playbook.sql).</p> : null}
      {sp.error ? <p className="card down small">{sp.error}</p> : null}
      {sp.saved ? <p className="card small">Saved. The next posts will use it.</p> : null}

      {pending.length ? (
        <section className="card">
          <h2>Suggested by the weekly review</h2>
          {pending.map((p) => (
            <div key={p.id} className="analysis" style={{ marginBottom: 16 }}>
              <div className="row small"><strong>{label(p.section)}</strong><span className="muted">{when(p.created_at)}</span></div>
              <p className="small muted" style={{ margin: "6px 0" }}>Why: {p.why}</p>
              {p.current ? <p className="small" style={{ whiteSpace: "pre-wrap" }}><span className="muted">Now: </span>{p.current}</p> : null}
              <p className="small" style={{ whiteSpace: "pre-wrap" }}><span className="muted">Suggested: </span>{p.proposed}</p>
              <div className="row small">
                <form action={decideProposal}><input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="decision" value="accept" /><SubmitButton busy="Saving…">Accept</SubmitButton></form>
                <form action={decideProposal}><input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="decision" value="reject" />
                  <button className="ghost" type="submit">Reject</button></form>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {current ? (
        <form action={savePlaybook} style={{ display: "grid", gap: 16, maxWidth: 860, marginTop: 16 }}>
          {GROUPS.map((g) => (
            <section key={g.title} className="card">
              <h2>{g.title}</h2>
              {g.sections.map((s) => (
                <div key={s.key} style={{ marginTop: 12 }}>
                  <label htmlFor={s.key}>{s.label}</label>
                  <p className="small muted" style={{ margin: "2px 0 6px" }}>{s.help}</p>
                  <textarea id={s.key} name={`s:${s.key}`} defaultValue={asText(current, s)} rows={s.rows || 3}
                    style={{ width: "100%" }} />
                </div>
              ))}
            </section>
          ))}
          <div className="card">
            <label htmlFor="note">What changed and why (optional)</label>
            <input id="note" name="note" style={{ width: "100%" }} placeholder="e.g. flash Reels get no saves, so the writer goes back to 3-point Reels" />
            <div className="row small" style={{ marginTop: 10 }}><SubmitButton busy="Saving…">Save playbook</SubmitButton></div>
          </div>
        </form>
      ) : !missing ? <p className="card small">No playbook saved yet. The engine is using config/playbook.yaml.</p> : null}

      {list.length ? (
        <section className="card">
          <h2>History</h2>
          <div className="tablewrap"><table>
            <thead><tr><th>When</th><th>Who</th><th>What changed</th></tr></thead>
            <tbody>{list.map((v) => (
              <tr key={v.id}><td className="small">{when(v.created_at)}</td><td className="small">{v.created_by}</td>
                <td className="small">{v.note || ""}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      ) : null}
    </main>
  );
}

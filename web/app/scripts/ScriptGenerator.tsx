"use client";
import { useState } from "react";
import CopyButton from "@/components/CopyButton";
import Markdown from "@/components/Markdown";
import { ACCOUNTS } from "@/lib/accounts";

const TYPES = ["Talking head (face to camera)", "Reaction clip + text", "Voiceover + b-roll", "Screen recording / demo",
  "Street or podcast clip", "Animation / text only", "Carousel", "Any"];

export default function ScriptGenerator() {
  const [idea, setIdea] = useState("");
  const [type, setType] = useState(TYPES[0]);
  const [account, setAccount] = useState("");
  const [count, setCount] = useState(3);
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState(false);

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setOut("");
    try {
      const res = await fetch("/api/scripts", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea, videoType: type, account, count }) });
      if (!res.ok || !res.body) throw new Error(`Request failed (${res.status})`);
      const reader = res.body.getReader(), dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        setOut((o) => o + dec.decode(value, { stream: true }));
      }
    } catch (err) {
      setOut((o) => o + `\n\n${err instanceof Error ? err.message : "Something went wrong"}`);
    }
    setBusy(false);
  }

  return (
    <div className="grid kb">
      <div className="card">
        {out ? <><div className="row" style={{ justifyContent: "flex-end" }}><CopyButton text={out} label="Copy all" /></div><Markdown text={out} /></>
          : <p className="muted">Describe the video you want to make. You&apos;ll get script options in our winning style: hook, beats with on-screen text and timing, shots, CTA and caption.</p>}
        {busy ? <p className="muted small">Writing…</p> : null}
      </div>
      <form className="card" onSubmit={go}>
        <h2>New script</h2>
        <label>Idea or topic</label>
        <textarea rows={4} required value={idea} onChange={(e) => setIdea(e.target.value)}
          placeholder="e.g. why most Indian founders shouldn't raise a seed round in year one" />
        <label>Video type</label>
        <select value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        <label>Page voice (optional)</label>
        <select value={account} onChange={(e) => setAccount(e.target.value)}>
          <option value="">Any / our own account</option>
          {ACCOUNTS.map((a) => <option key={a.id} value={`@${a.handle} (${a.persona})`}>@{a.handle} · {a.persona}</option>)}
        </select>
        <label>How many options</label>
        <select value={count} onChange={(e) => setCount(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select>
        <div style={{ marginTop: 14 }}><button disabled={busy}>{busy ? "Writing…" : "Write scripts"}</button></div>
      </form>
    </div>
  );
}

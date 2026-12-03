"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Markdown from "@/components/Markdown";
import { HANDLE } from "@/lib/accounts";
import { uploadFile } from "@/lib/upload";

type Msg = { role: "user" | "assistant"; content: string };
type Build = { format: string; account: string; script: string };
type Job = { id: string; created_at: string; status: string; format: string; account_id: string;
  post: { hook?: string } | null; media_urls: string[] | null; error: string | null };

const BUILD = /```build\s*([\s\S]*?)```/;

function parseBuild(text: string): Build | null {
  const m = text.match(BUILD);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

export default function Studio() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [footage, setFootage] = useState<{ key: string; name: string } | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [note, setNote] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const loadJobs = useCallback(async () => {
    const res = await fetch("/api/studio/jobs");
    if (res.ok) setJobs((await res.json()).jobs);
  }, []);
  useEffect(() => { loadJobs(); }, [loadJobs]);
  useEffect(() => {  // keep refreshing while anything is building
    if (!jobs.some((j) => j.status === "queued" || j.status === "rendering")) return;
    const t = setInterval(loadJobs, 8000);
    return () => clearInterval(t);
  }, [jobs, loadJobs]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [messages]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    const next: Msg[] = [...messages, { role: "user", content: text }];
    setMessages([...next, { role: "assistant", content: "" }]);
    setInput(""); setBusy(true);
    try {
      const res = await fetch("/api/studio/chat", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next, footage: footage?.key }) });
      if (!res.ok || !res.body) throw new Error(`Request failed (${res.status})`);
      const reader = res.body.getReader(), dec = new TextDecoder();
      let reply = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        reply += dec.decode(value, { stream: true });
        setMessages([...next, { role: "assistant", content: reply }]);
      }
    } catch (e) {
      setMessages([...next, { role: "assistant", content: e instanceof Error ? e.message : "Something went wrong" }]);
    }
    setBusy(false);
  }

  async function onFootage(file: File) {
    setUploading(0);
    try {
      const key = await uploadFile(file, "footage", setUploading);
      setFootage({ key, name: file.name });
      await send(`I uploaded footage: ${file.name}. Use it for this post.`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Upload failed");
    }
    setUploading(null);
  }

  async function build(b: Build) {
    setNote("");
    const res = await fetch("/api/studio/jobs", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...b, footage: footage?.key }) });
    const data = await res.json();
    if (!res.ok) { setNote(data.error || "Couldn't queue the build"); return; }
    setNote("Building. It usually takes 2-5 minutes; it'll appear below.");
    loadJobs();
  }

  return (
    <div className="grid kb">
      <div className="card" style={{ display: "flex", flexDirection: "column", minHeight: 480 }}>
        <div style={{ flex: 1, overflowY: "auto", maxHeight: "62vh" }}>
          {!messages.length ? (
            <div className="muted">
              <p>Tell Claude what post you want, for example:</p>
              <ul className="small">
                <li>a reaction Reel for @foundr_world on how Zerodha grew without ads</li>
                <li>a myth vs fact Reel busting 3 fundraising myths</li>
                <li>use my footage: I&apos;m explaining why we priced at ₹999 (upload the video below)</li>
              </ul>
            </div>
          ) : null}
          {messages.map((m, i) => {
            const b = m.role === "assistant" ? parseBuild(m.content) : null;
            return (
              <div key={i} className={`bubble ${m.role}`}>
                {m.role === "assistant" ? <Markdown text={m.content.replace(BUILD, "").trim() || (busy && i === messages.length - 1 ? "…" : "")} /> : <p>{m.content}</p>}
                {b ? (
                  <div className="buildcard">
                    <div className="small muted">{b.format} · @{HANDLE[b.account] || b.account}</div>
                    <p className="small" style={{ whiteSpace: "pre-line" }}>{b.script}</p>
                    <button type="button" onClick={() => build(b)}>Build this post</button>
                  </div>
                ) : null}
              </div>
            );
          })}
          <div ref={end} />
        </div>
        {note ? <p className="small muted">{note}</p> : null}
        <form className="row" style={{ marginTop: 10, flexWrap: "nowrap" }} onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <label className="ghostbtn" title="Upload your own footage">
            {uploading !== null ? `${uploading}%` : footage ? "🎞 ✓" : "🎞"}
            <input type="file" accept="video/*" hidden onChange={(e) => e.target.files?.[0] && onFootage(e.target.files[0])} />
          </label>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Describe the post, or ask for changes" style={{ flex: 1 }} />
          <button disabled={busy}>Send</button>
        </form>
        {footage ? <p className="small muted" style={{ marginBottom: 0 }}>Footage: {footage.name}</p> : null}
      </div>

      <div className="card">
        <h2>Built posts</h2>
        {!jobs.length ? <p className="muted small">Nothing built yet.</p> : null}
        <div className="grid">
          {jobs.map((j) => (
            <div key={j.id} style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
              <div className="row small">
                <span className={`badge ${j.status === "failed" ? "failed" : j.status === "done" ? "ok" : ""}`}>{j.status}</span>
                <span className="muted">{j.format} · @{HANDLE[j.account_id]}</span>
              </div>
              {j.post?.hook ? <p className="small" style={{ margin: "6px 0" }}>{j.post.hook}</p> : null}
              {j.error ? <p className="small down">{j.error}</p> : null}
              {(j.media_urls || []).map((u, i) => (
                <div key={u} style={{ marginTop: 6 }}>
                  {u.endsWith(".mp4") ? <video src={u} controls preload="metadata" style={{ width: "100%", maxWidth: 260 }} />
                    : <img src={u} alt={`slide ${i + 1}`} style={{ width: "100%", maxWidth: 260, borderRadius: 8 }} />}
                  <div><a href={u} download className="small">Download{(j.media_urls || []).length > 1 ? ` ${i + 1}` : ""}</a></div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

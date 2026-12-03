"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { uploadFile } from "@/lib/upload";
import { registerMedia } from "./actions";

const ACCEPT: Record<string, string> = { background: "image/*", music: "audio/*", reaction: "video/*", hook_clip: "video/*" };
const HINT: Record<string, string> = {
  background: "Photos and images used behind carousels and Reels. Cropped to fit automatically.",
  music: "Background music. Name files \"Title - Artist\" if you want credits. A 60s segment is kept.",
  reaction: "A face reacting (shocked, skeptical, excited…). Shown under the hook. First 15s kept.",
  hook_clip: "A short attention-grabbing clip, played untouched (its own text is the hook) before our points. First 15s kept.",
};

export default function UploadMedia({ kind, categories }: { kind: string; categories: string[] }) {
  const router = useRouter();
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [ownText, setOwnText] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const hook = kind === "hook_clip";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!files.length) return setStatus("Choose at least one file");
    setBusy(true);
    try {
      const done: { key: string; name: string }[] = [];
      for (const [i, f] of files.entries()) {
        done.push({ key: await uploadFile(f, `library:${kind}`, (p) => setStatus(`Uploading ${i + 1}/${files.length} (${f.name}): ${p}%`)), name: f.name });
      }
      const n = await registerMedia(kind, category, done, description, ownText);
      setStatus(`Uploaded ${n}. Ready to use in about 10 minutes.`);
      setFiles([]); setDescription(""); setOwnText(false);
      (e.target as HTMLFormElement).reset();
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      setStatus(/Server Action|failed-to-find/i.test(msg) ? "The site was just updated. Refresh the page and upload again." : msg);
    }
    setBusy(false);
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Upload</h2>
      <p className="small muted" style={{ marginTop: -6 }}>{HINT[kind]}</p>
      <label>Category</label>
      <input list={`cats-${kind}`} value={category} onChange={(e) => setCategory(e.target.value)} required
        placeholder="pick one or type a new one" />
      <datalist id={`cats-${kind}`}>{categories.map((c) => <option key={c} value={c} />)}</datalist>
      {hook ? (
        <>
          <label style={{ marginTop: 10 }}>What happens in this hook clip?</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} required rows={3}
            placeholder={"e.g. Text on screen: \"look at what's in the water\". A woman pushes a big ice ball off a dam; it ends mid-splash before you see anything."} />
          <label className="row small" style={{ marginTop: 10, gap: 8, alignItems: "center" }}>
            <input type="checkbox" checked={ownText} onChange={(e) => setOwnText(e.target.checked)} style={{ width: "auto" }} />
            Has its own text on screen (keep it as the hook)
          </label>
          <p className="small muted" style={{ margin: "4px 0 0" }}>
            With its own text, the clip plays untouched and that text is the hook. Without, our hook line goes over it.
            Applies to every file in this upload.
          </p>
        </>
      ) : null}
      <label className="ghostbtn" style={{ width: "100%", height: 44, marginTop: 12, opacity: busy ? 0.6 : 1 }}>
        {files.length ? `${files.length} file(s) chosen` : "Choose files"}
        <input type="file" accept={ACCEPT[kind]} multiple hidden disabled={busy}
          onChange={(e) => setFiles(Array.from(e.target.files || []))} />
      </label>
      <div className="row" style={{ marginTop: 10 }}>
        <button type="submit" disabled={busy || !files.length}>{busy ? "Uploading…" : "Upload"}</button>
      </div>
      {status ? <p className="small muted" style={{ marginBottom: 0 }}>{status}</p> : null}
    </form>
  );
}

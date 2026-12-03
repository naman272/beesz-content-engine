"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { uploadFile } from "@/lib/upload";

const ACCEPT = ".pdf,.docx,.xlsx,.csv,.txt,.md,image/*";

export default function AddFromFile() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function extract(body: object, label: string) {
    setBusy(true);
    setStatus(`Reading ${label}… (can take a minute for long files)`);
    try {
      const res = await fetch("/api/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Failed (${res.status})`);
      setStatus(data.count ? `Added ${data.count} item${data.count === 1 ? "" : "s"}: ${data.titles.slice(0, 5).join(" · ")}${data.count > 5 ? " …" : ""}` : "Nothing useful found in it.");
      router.refresh();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Something went wrong");
    }
    setBusy(false);
  }

  async function onFile(file: File) {
    setBusy(true);
    try {
      const key = await uploadFile(file, "file", (p) => setStatus(`Uploading ${file.name}: ${p}%`));
      await extract({ key, name: file.name, type: file.type }, file.name);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Upload failed");
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Add from a file or link</h2>
      <p className="muted small" style={{ marginTop: -6 }}>PDF, Word, Excel/CSV, screenshots or a web page. Claude pulls out the useful facts and adds them to the bank.</p>
      <div className="row">
        <label className="ghostbtn" style={{ padding: "0 12px" }}>
          Choose file
          <input type="file" accept={ACCEPT} hidden disabled={busy} onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </label>
        <form className="row" style={{ flex: 1, flexWrap: "nowrap" }} onSubmit={(e) => { e.preventDefault(); if (url) extract({ url }, url); }}>
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="or paste a link" style={{ flex: 1 }} />
          <button disabled={busy || !url}>Add</button>
        </form>
      </div>
      {status ? <p className="small" style={{ marginBottom: 0 }}>{status}</p> : null}
    </div>
  );
}

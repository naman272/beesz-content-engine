"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { uploadFile } from "@/lib/upload";
import { addUploadedClip } from "./actions";

export default function UploadClip() {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function onFile(file: File) {
    setBusy(true);
    try {
      const key = await uploadFile(file, "clip", (p) => setStatus(`Uploading ${file.name}: ${p}%`));
      const { id, error } = await addUploadedClip(key, file.name);
      if (error) throw new Error(error);
      setStatus("Added. The transcript appears within the hour.");
      router.push(`/clips#${id}`);
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Upload failed";
      setStatus(/Server Action|failed-to-find/i.test(msg) ? "The site was just updated. Refresh the page and upload again." : msg);
    }
    setBusy(false);
  }

  return (
    <div className="card">
      <h2>Upload a clip</h2>
      <p className="small muted" style={{ marginTop: -6 }}>Your own recordings, podcast cuts, anything with a real person talking.</p>
      <label className="ghostbtn" style={{ width: "100%", height: 44, opacity: busy ? 0.6 : 1 }}>
        {busy ? "Uploading…" : "Choose a video"}
        <input type="file" accept="video/*" hidden disabled={busy} onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      </label>
      {status ? <p className="small muted" style={{ marginBottom: 0 }}>{status}</p> : null}
    </div>
  );
}

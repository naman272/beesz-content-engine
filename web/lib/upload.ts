"use client";

/** Uploads a file to R2 through a short-lived link and returns its storage key. */
export async function uploadFile(file: File, purpose: "footage" | "file" | "clip" | `library:${string}`, onProgress?: (pct: number) => void): Promise<string> {
  const res = await fetch("/api/upload", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: file.name, type: file.type, purpose }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't start the upload");
  const { key, url } = await res.json();
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Upload blocked. The R2 bucket needs the upload (CORS) rule."));
    xhr.send(file);
  });
  return key;
}

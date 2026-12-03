"use client";
import { useState } from "react";

export default function CopyButton({ text, label = "Copy script" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="ghost" type="button" onClick={async () => {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    }}>{done ? "Copied" : label}</button>
  );
}

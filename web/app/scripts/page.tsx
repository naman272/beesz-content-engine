import { requireUser } from "@/lib/auth";
import ScriptGenerator from "./ScriptGenerator";

export const dynamic = "force-dynamic";

export default async function ScriptsPage() {
  await requireUser();
  return (
    <main>
      <h1>Script generator</h1>
      <p className="muted" style={{ marginTop: -8 }}>Scripts for any video, written from what&apos;s working on our pages and the facts in the knowledge bank.</p>
      <ScriptGenerator />
    </main>
  );
}

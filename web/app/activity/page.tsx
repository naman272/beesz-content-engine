import Link from "next/link";
import Feed from "@/components/Feed";
import { requireUser } from "@/lib/auth";
import { activity } from "@/lib/data";

export const dynamic = "force-dynamic";
const KINDS = ["publish", "render", "plan", "collect", "research", "news", "nightly", "review", "winner", "inbox"];

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  await requireUser();
  const { kind } = await searchParams;
  const items = await activity(300, kind);
  return (
    <main>
      <h1>Activity</h1>
      <div className="tabs">
        <Link href="/activity" className={!kind ? "on" : ""}>everything</Link>
        {KINDS.map((k) => <Link key={k} href={`/activity?kind=${k}`} className={kind === k ? "on" : ""}>{k}</Link>)}
      </div>
      <div className="card"><Feed items={items} /></div>
    </main>
  );
}

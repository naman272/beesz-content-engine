import { requireUser } from "@/lib/auth";
import Studio from "./Studio";

export const dynamic = "force-dynamic";

export default async function StudioPage() {
  await requireUser();
  return (
    <main>
      <h1>Create a post</h1>
      <p className="muted" style={{ marginTop: -8 }}>Chat with Claude to make any post (reaction, flash, animation, carousel, explainer, or your own footage), then build and download it. Built posts are not published by the engine.</p>
      <Studio />
    </main>
  );
}

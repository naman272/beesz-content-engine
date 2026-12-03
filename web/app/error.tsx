"use client";
// Fallback for anything that fails while showing a page or running a form
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main>
      <h1>Something went wrong</h1>
      <p className="muted">That didn&apos;t work. If the site was just updated, refreshing the page usually fixes it.</p>
      <div className="row">
        <button onClick={() => window.location.reload()}>Refresh</button>
        <button className="ghost" onClick={() => reset()}>Try again</button>
      </div>
    </main>
  );
}

import { sendLink } from "./actions";

export default async function Login({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const sp = await searchParams;
  return (
    <main style={{ maxWidth: 380, margin: "12vh auto 0" }}>
      <div className="card">
        <h1>Beesz engine</h1>
        {sp.sent ? (
          <p>If that email has access, a sign-in link is on its way. Open it on this device.</p>
        ) : (
          <form action={sendLink}>
            <label>Email</label>
            <input name="email" type="email" required autoFocus />
            <div style={{ marginTop: 12 }}><button type="submit">Email me a sign-in link</button></div>
            {sp.error ? <p className="down small">That link didn&apos;t work or has expired. Ask for a new one.</p> : null}
          </form>
        )}
      </div>
    </main>
  );
}

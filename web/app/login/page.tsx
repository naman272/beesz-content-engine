import { login } from "./actions";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  return (
    <main style={{ maxWidth: 380, margin: "12vh auto 0" }}>
      <form action={login} className="card">
        <h1>Beesz engine</h1>
        <label>Email</label>
        <input name="email" type="email" required autoFocus autoComplete="username" />
        <label>Password</label>
        <input name="password" type="password" required autoComplete="current-password" />
        <div style={{ marginTop: 12 }}><button type="submit">Log in</button></div>
        {sp.error ? <p className="down small">Wrong email or password.</p> : null}
      </form>
    </main>
  );
}

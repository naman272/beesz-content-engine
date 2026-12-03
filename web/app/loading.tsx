export default function Loading() {
  return (
    <main aria-busy="true">
      <div className="skeleton" style={{ width: 220, height: 28, marginBottom: 20 }} />
      <div className="grid tiles">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 96 }} />)}</div>
      <div className="skeleton" style={{ height: 300 }} />
    </main>
  );
}

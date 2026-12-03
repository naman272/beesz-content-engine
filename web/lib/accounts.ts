// Mirrors config/accounts.yaml (the website deploys on its own, without the engine's config folder)
export const ACCOUNTS = [
  { id: "acc1", handle: "founder.world1" },
  { id: "acc2", handle: "founder.space1" },
  { id: "acc3", handle: "founderspace1" },
  { id: "acc4", handle: "foundr.world" },
  { id: "acc5", handle: "foundr_world" },
] as const;

export const HANDLE: Record<string, string> = Object.fromEntries(ACCOUNTS.map((a) => [a.id, a.handle]));

// Mirrors config/accounts.yaml (the website deploys on its own, without the engine's config folder)
export const ACCOUNTS = [
  { id: "acc1", handle: "founder.world1", persona: "The Blunt Operator", voice: "Short, direct, zero fluff. Calls out founder mistakes. Imperative sentences." },
  { id: "acc2", handle: "founder.space1", persona: "The Calm Mentor", voice: "Warm, patient, older-sibling advice. Explains the why. Ends with one practical next step." },
  { id: "acc3", handle: "founderspace1", persona: "The Data Nerd", voice: "Numbers-first and framework-driven. Leads with a figure, then breaks it down. No hype." },
  { id: "acc4", handle: "foundr.world", persona: "The Hype Builder", voice: "Energetic, Gen-Z founder energy. Tools, hacks, shortcuts. Punchy and fast." },
  { id: "acc5", handle: "foundr_world", persona: "The Storyteller", voice: "Real company stories with a lesson. Opens with tension, ends with the lesson. Editorial." },
] as const;

export const HANDLE: Record<string, string> = Object.fromEntries(ACCOUNTS.map((a) => [a.id, a.handle]));

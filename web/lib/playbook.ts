// The playbook's sections (same shape as config/playbook.yaml, read by every AI prompt via engine/playbook.py).
export type Playbook = Record<string, unknown>;

export type Section = { key: string; label: string; help: string; list?: boolean; owner?: boolean; rows?: number };

export const GROUPS: { title: string; sections: Section[] }[] = [
  { title: "Direction (owner's decisions)", sections: [
    { key: "goal", label: "Goal", help: "What we're trying to achieve right now.", owner: true, rows: 2 },
    { key: "focus", label: "Current focus", help: "What we post and what's paused. Format and content mixes per account stay in config/accounts.yaml.", owner: true, rows: 4 },
    { key: "audience", label: "Audience", help: "Who every post is for.", owner: true, rows: 4 },
    { key: "rules", label: "Rules", help: "Hard rules for every post, one per line.", list: true, owner: true, rows: 6 },
  ] },
  { title: "Writing", sections: [
    { key: "writing", label: "What good looks like", help: "How posts should read.", rows: 5 },
    { key: "reels", label: "Reels", help: "Length, openers, what holds viewers.", rows: 4 },
    { key: "cta", label: "CTA", help: "How posts end.", rows: 3 },
    { key: "caption", label: "Caption", help: "What goes in the caption.", rows: 4 },
    { key: "breakdowns", label: "Company breakdowns", help: "How to tell a company story.", rows: 6 },
  ] },
  { title: "Hooks", sections: [
    { key: "hooks.style", label: "Hook voice", help: "How hooks should sound.", rows: 3 },
    { key: "hooks.winning.evidence", label: "What our data says", help: "The numbers behind the winning styles.", rows: 2 },
    { key: "hooks.winning.styles", label: "Winning styles", help: "One per line, with examples.", list: true, rows: 4 },
    { key: "hooks.other_examples", label: "Other voices that work", help: "Example hooks, one per line.", list: true, rows: 3 },
    { key: "hooks.faces", label: "Reaction faces", help: "When to use which face.", rows: 3 },
    { key: "hooks.never", label: "Never", help: "Phrases and styles to avoid.", rows: 2 },
  ] },
  { title: "Planning and research", sections: [
    { key: "angles", label: "Advice angles", help: "What the Sunday planner looks for in advice posts.", rows: 3 },
    { key: "news", label: "News scoring", help: "Which news stories score high.", rows: 3 },
    { key: "research", label: "Research", help: "What the weekly research looks for.", rows: 3 },
  ] },
];

export const SECTIONS = GROUPS.flatMap((g) => g.sections);

export function getPath(pb: Playbook, key: string): unknown {
  return key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), pb);
}

export function setPath(pb: Playbook, key: string, value: unknown): Playbook {
  const out = structuredClone(pb);
  const parts = key.split(".");
  let o = out as Record<string, unknown>;
  for (const p of parts.slice(0, -1)) {
    if (!o[p] || typeof o[p] !== "object") o[p] = {};
    o = o[p] as Record<string, unknown>;
  }
  o[parts[parts.length - 1]] = value;
  return out;
}

/** A section as editable text (lists: one item per line). */
export function asText(pb: Playbook, s: Section): string {
  const v = getPath(pb, s.key);
  if (Array.isArray(v)) return v.map((x) => String(x).replace(/\s+/g, " ").trim()).join("\n");
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}

/** Editable text back to the stored value. */
export function fromText(s: Section, text: string): string | string[] {
  const clean = text.replace(/\r/g, "");
  return s.list ? clean.split("\n").map((x) => x.trim()).filter(Boolean) : clean.replace(/\s+/g, " ").trim();
}

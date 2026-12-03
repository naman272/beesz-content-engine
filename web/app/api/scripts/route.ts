import { requireUser } from "@/lib/auth";
import { claude, MODEL } from "@/lib/claude";
import { ACCOUNTS_TEXT, FORMULA, bankFacts, streamText, winnerExamples } from "@/lib/playbook";

export const maxDuration = 300;

export async function POST(req: Request) {
  await requireUser();
  const { idea, videoType, account, count } = await req.json();
  const [examples, facts] = await Promise.all([winnerExamples(25), bankFacts()]);
  const system = `You write short-form video scripts (Instagram Reels) for startup founders, based on what has worked for our pages.

${FORMULA}

OUR WINNING REELS (hook, points, CTA, with real views and skip rate):
${examples}

OUR PAGES:
${ACCOUNTS_TEXT}

FACTS YOU MAY USE (real, checked; copy numbers exactly, never invent others):
${facts || "(none)"}

Rules: use the winning hook styles and script shape, adapted to the video type. Specific names and numbers only from the facts
above or from the user's idea. If a needed fact is missing, write [ADD FACT: what's needed] instead of making it up.`;

  const n = Math.min(5, Math.max(1, Number(count) || 3));
  const prompt = `Video type: ${videoType || "any"}
${account ? `Page: ${account}\n` : ""}Idea / topic: ${idea}

Write ${n} different script options. For each, in Markdown:
### Option N: <one-line angle>
**Hook (on screen):** ...
**Hook (spoken, if any):** ...
**Script:** numbered beats, each with what's said or shown, on-screen text, and rough timing (aim for 12-16s unless the video type needs longer)
**Shots / visuals:** what to film or show for this video type
**CTA:** ...
**Caption:** 3-6 short lines
**Why it should work:** one line, tied to our winners`;

  const stream = claude.messages.stream({
    model: MODEL, max_tokens: 16000, output_config: { effort: "medium" },
    system, messages: [{ role: "user", content: prompt }],
  });
  return streamText(stream);
}

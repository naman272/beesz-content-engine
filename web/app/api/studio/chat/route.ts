import { requireUser } from "@/lib/auth";
import { claude, MODEL } from "@/lib/claude";
import { ACCOUNTS_TEXT, FORMATS, FORMULA, bankFacts, streamText, winnerExamples } from "@/lib/playbook";

export const maxDuration = 300;

type Msg = { role: "user" | "assistant"; content: string };

export async function POST(req: Request) {
  await requireUser();
  const { messages, footage } = (await req.json()) as { messages: Msg[]; footage?: string };
  const [examples, facts] = await Promise.all([winnerExamples(15), bankFacts(40)]);
  const system = `You are the post creator for our founder-focused Instagram pages. The team chats with you to make a post;
our engine then renders it. Help them pick the format and page, write the script in our winning style, and refine it.

FORMATS THE ENGINE CAN BUILD:
${Object.entries(FORMATS).map(([k, v]) => `- ${k}: ${v}`).join("\n")}

${FORMULA}

OUR WINNING REELS:
${examples}

OUR PAGES (the post uses that page's look, handle and voice):
${ACCOUNTS_TEXT}

FACTS YOU MAY USE (real, checked; copy exactly, never invent other names or numbers):
${facts || "(none)"}
${footage ? "\nThe team uploaded footage for this post, so use the footage format unless they say otherwise." : ""}

How to work:
- Be brief. Propose a script quickly (hook + points + CTA + caption idea) instead of asking many questions.
- Only names and numbers from the facts above or from what the team gives you.
- When the script is agreed, or the team asks to build it, end your reply with exactly one block:
\`\`\`build
{"format": "<one of: ${Object.keys(FORMATS).join(", ")}>", "account": "<acc1-acc5>", "script": "<the full agreed script: hook, every point, CTA, caption notes>"}
\`\`\`
The team clicks Build on that block to render it.`;
  const stream = claude.messages.stream({
    model: MODEL, max_tokens: 8000, output_config: { effort: "low" }, system,
    messages: messages.slice(-30).map((m) => ({ role: m.role, content: m.content })),
  });
  return streamText(stream);
}

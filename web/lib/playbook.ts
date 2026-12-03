import "server-only";
import type { RawMessageStreamEvent } from "@anthropic-ai/sdk/resources/messages";
import { ACCOUNTS } from "./accounts";
import { winners } from "./data";

export const FORMATS: Record<string, string> = {
  reaction: "Reaction Reel (our best format): a reaction face clip, hook in a white box on top, 3-4 points over images, CTA card. 12-16s.",
  flash: "3-second flash Reel: face + hook + 'details in caption'; the caption carries all the value (for replays).",
  footage: "Our own footage: the team's uploaded video with the hook box, points and CTA card on top (reaction layout).",
  carousel: "Instagram carousel: cover (hook + subtitle), 4-7 slides (title + body), CTA slide.",
  chat: "Animated chat Reel: a text-message conversation between two roles (e.g. founder and investor) that makes the point.",
  myth_fact: "Myth vs fact Reel: 2-4 myth/fact pairs flipped on screen, with our presenter character.",
  checklist: "Checklist Reel: a list ticked off item by item, with our presenter character.",
  animated: "Animated text Reel: kinetic typography scenes, no face.",
  explainer: "Narrated explainer Reel: AI voiceover with our presenter character and simple visuals, 30-45s.",
};

export const FORMULA = `WHAT WORKS FOR US (from our own numbers):
- Two hook styles win almost everything: "wait <company / you> <shocking fact>??" (shocked face) and "who told you <belief founders hold>" (skeptical face, no question mark). Lowercase, like a real person reacting. Never AI-template openers ("Unpopular opinion:", "POV:", "Here's why").
- Best topics: famous companies with a shocking checkable number (OYO, WeWork, Ola, Jio, InMobi), founder myths (NDAs, structure, equity, valuation), cash mistakes, India rules (DPIIT).
- Script: hook -> 3-4 one-line points (fact, twist, result, lesson) -> CTA. About 12-16 seconds. Short sentences.
- CTAs: "send this to the founder who...", "save this before...", or a debatable question ("would you...?").
- Under 40% skip rate means the hook works; above 45% it isn't stopping people.
- Audience is ALWAYS startup founders (mostly India). Never invent stories, people, quotes or numbers.`;

/** Our winners as compact examples for the model. */
export async function winnerExamples(limit = 20): Promise<string> {
  const ws = (await winners()).slice(0, limit);
  return ws.map((w, i) => [`${i + 1}. [${w.views} views, skip ${Math.round(Number(w.m?.skip_rate ?? 0))}%] ${w.hook}`,
    ...w.points.map((p) => `   - ${p}`), `   CTA: ${w.cta}`].join("\n")).join("\n");
}

export const ACCOUNTS_TEXT = ACCOUNTS.map((a) => `${a.id} @${a.handle}: ${a.persona}. ${a.voice}`).join("\n");

/** Usable knowledge-bank facts (verified research or added by the team), for real numbers in scripts. */
export async function bankFacts(limit = 60): Promise<string> {
  const { db } = await import("./db");
  const { data } = await db.from("knowledge").select("id,title,facts,added_by,verified,expires_at")
    .eq("status", "active").order("created_at", { ascending: false }).limit(limit * 2);
  const today = new Date().toISOString().slice(0, 10);
  return (data || []).filter((k) => (k.verified || k.added_by !== "ai") && (!k.expires_at || k.expires_at.slice(0, 10) >= today))
    .slice(0, limit)
    .map((k) => `[kb-${k.id}] ${k.title}. ${(k.facts || []).map((f: { claim: string }) => f.claim).join("; ")}`).join("\n");
}

/** Streams a Claude reply as plain text to the browser. */
export function streamText(stream: AsyncIterable<RawMessageStreamEvent>): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      try {
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }
      } catch (e) {
        controller.enqueue(encoder.encode(`\n\n[error: ${e instanceof Error ? e.message : "stream failed"}]`));
      }
      controller.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

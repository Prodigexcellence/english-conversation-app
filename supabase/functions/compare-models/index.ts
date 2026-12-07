// Fonction de TEST TEMPORAIRE (étape 5 du cahier des charges : comparer Claude et OpenAI
// sur les mêmes conversations). Fait jouer la même conversation fictive aux deux modèles,
// avec exactement la même consigne que la vraie fonction `conversation`, et renvoie les
// répliques, les délais et la consommation. Rien n'est enregistré en base.
//
// Réservée aux comptes de test (adresse en @newlanguage-test.com) et désactivée une fois
// la comparaison faite.

import Anthropic from "npm:@anthropic-ai/sdk@1.14.0";

import { buildKickoff, buildSystemPrompt, buildTurnNote, type PartnerId } from "./prompt.ts";

const CLAUDE_MODEL = "claude-haiku-5-5";

const REPLY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "correction", "levelEstimate", "finished"],
  properties: {
    reply: {
      type: "string",
      description: "What you say out loud, in English: 1 to 3 short sentences, under 35 words, ending with one question.",
    },
    correction: {
      anyOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["said", "better"],
          properties: {
            said: { type: "string", description: "The learner's exact wrong words, as short as possible." },
            better: { type: "string", description: "The natural version. No explanation." },
          },
        },
        { type: "null" },
      ],
      description: "At most one per turn, only for a real mistake; null when the sentence is correct or nothing is worth correcting.",
    },
    levelEstimate: { type: "null", description: "Always null in this mode." },
    finished: { type: "boolean", description: "False unless the learner clearly wants to stop." },
  },
} as const;

type Turn = { reply: string; correction: { said: string; better: string } | null; ms: number; tokensIn: number; tokensOut: number };

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function emailFromToken(authorization: string): string {
  try {
    const p = JSON.parse(atob(authorization.replace(/^Bearer\s+/i, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof p.email === "string" ? p.email : "";
  } catch {
    return "";
  }
}

Deno.serve(async (req) => {
  const authorization = req.headers.get("Authorization") ?? "";
  if (!emailFromToken(authorization).endsWith("@newlanguage-test.com")) return json(403, { error: "forbidden" });

  const openaiKey = Deno.env.get("OPENAI_API_KEY")!;
  const anthropic = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY")! });

  if (req.method === "GET") {
    // Liste des modèles accessibles avec la clé OpenAI du projet.
    const r = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${openaiKey}` } });
    const body = await r.json();
    return json(r.status, r.ok ? { models: (body.data ?? []).map((m: { id: string }) => m.id).sort() } : body);
  }

  const { level, partnerId, angle, lines, openaiModel, openaiExtra } = (await req.json()) as {
    level: string;
    partnerId: PartnerId;
    angle: string;
    lines: string[];
    openaiModel: string;
    openaiExtra?: Record<string, unknown>;
  };
  const system = buildSystemPrompt({
    mode: "conversation",
    partnerId,
    nativeLanguage: "fr",
    level,
    goal: null,
    goalNote: "",
    memories: [],
  });
  const kickoff = buildKickoff(angle, []);

  async function claudeTurn(history: { role: "user" | "assistant"; content: string }[], learnerTurns: number): Promise<Turn> {
    const t0 = Date.now();
    const r = await anthropic.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 4000,
      system: [
        { type: "text", text: system, cache_control: { type: "ephemeral" } },
        { type: "text", text: buildTurnNote("conversation", learnerTurns) },
      ],
      messages: history,
      output_config: { effort: "low", format: { type: "json_schema", schema: REPLY_SCHEMA } },
    });
    const text = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const parsed = JSON.parse(text);
    return {
      reply: parsed.reply,
      correction: parsed.correction,
      ms: Date.now() - t0,
      tokensIn: (r.usage.input_tokens ?? 0) + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0),
      tokensOut: r.usage.output_tokens ?? 0,
    };
  }

  async function openaiTurn(history: { role: "user" | "assistant"; content: string }[], learnerTurns: number): Promise<Turn> {
    const t0 = Date.now();
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: openaiModel,
        messages: [
          { role: "system", content: system },
          { role: "system", content: buildTurnNote("conversation", learnerTurns) },
          ...history,
        ],
        response_format: { type: "json_schema", json_schema: { name: "reply", strict: true, schema: REPLY_SCHEMA } },
        max_completion_tokens: 4000,
        ...(openaiExtra ?? {}),
      }),
    });
    const body = await r.json();
    if (!r.ok) throw new Error(`OpenAI ${r.status}: ${JSON.stringify(body.error ?? body)}`);
    const parsed = JSON.parse(body.choices[0].message.content);
    return {
      reply: parsed.reply,
      correction: parsed.correction,
      ms: Date.now() - t0,
      tokensIn: body.usage?.prompt_tokens ?? 0,
      tokensOut: body.usage?.completion_tokens ?? 0,
    };
  }

  // Chaque modèle garde son propre historique : l'apprenant fictif dit les mêmes phrases
  // aux deux, mais chacun répond à sa façon.
  const claudeHistory: { role: "user" | "assistant"; content: string }[] = [{ role: "user", content: kickoff }];
  const openaiHistory: { role: "user" | "assistant"; content: string }[] = [{ role: "user", content: kickoff }];
  const turns: { learner: string | null; claude: Turn; openai: Turn }[] = [];
  try {
    for (let i = 0; i <= lines.length; i++) {
      const learner = i === 0 ? null : lines[i - 1];
      if (learner) {
        claudeHistory.push({ role: "user", content: learner });
        openaiHistory.push({ role: "user", content: learner });
      }
      const [c, o] = await Promise.all([claudeTurn(claudeHistory, i), openaiTurn(openaiHistory, i)]);
      claudeHistory.push({ role: "assistant", content: c.reply });
      openaiHistory.push({ role: "assistant", content: o.reply });
      turns.push({ learner, claude: c, openai: o });
    }
  } catch (e) {
    return json(502, { error: e instanceof Error ? e.message : String(e), turns });
  }
  return json(200, { turns });
});

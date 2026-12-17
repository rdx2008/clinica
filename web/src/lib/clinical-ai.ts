import Anthropic from "@anthropic-ai/sdk";
import { db } from "./db";
import { buildSummaryPrompt, draftSystem, SUMMARY_SYSTEM, type DraftFormat, type SummaryInput } from "./clinical-ai-core";

// Modelo usado nos recursos de IA do prontuário. Pode ser trocado pela variável AI_CLINICAL_MODEL.
const MODEL = process.env.AI_CLINICAL_MODEL || "claude-opus-5-5";

export function clinicalAiAvailable(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

// A clínica precisa ligar a IA no prontuário (Configurações) e o servidor precisa ter a chave.
export async function clinicalAiEnabled(clinicId: string): Promise<boolean> {
  if (!clinicalAiAvailable()) return false;
  const c = await db.clinic.findUnique({ where: { id: clinicId }, select: { settings: true } });
  const s = c?.settings as Record<string, unknown> | null;
  return !!s && s.clinicalAi === true;
}

export type AiResult = { ok: true; text: string } | { ok: false; error: string };

async function callClinical(system: string, userText: string): Promise<AiResult> {
  if (!clinicalAiAvailable()) return { ok: false, error: "A IA não está configurada no servidor." };
  const client = new Anthropic({ timeout: 60_000 });
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system,
      messages: [{ role: "user", content: userText }],
    });
    if (response.stop_reason === "refusal") return { ok: false, error: "A IA não gerou texto para este material." };
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    if (!text) return { ok: false, error: "A IA não devolveu texto. Tente de novo." };
    return { ok: true, text };
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return { ok: false, error: "Muitos pedidos à IA agora. Tente em um minuto." };
    if (error instanceof Anthropic.AuthenticationError) return { ok: false, error: "Chave da IA inválida no servidor." };
    if (error instanceof Anthropic.APIError) return { ok: false, error: `A IA está indisponível (código ${error.status ?? "?"}). Tente de novo.` };
    return { ok: false, error: "Não foi possível falar com a IA. Tente de novo." };
  }
}

export function generateSessionSummary(input: SummaryInput): Promise<AiResult> {
  return callClinical(SUMMARY_SYSTEM, buildSummaryPrompt(input));
}

export function generateEvolutionDraft(notes: string, format: DraftFormat): Promise<AiResult> {
  return callClinical(draftSystem(format), notes);
}

// Montagem do material enviado à IA para o resumo antes da sessão (puro, testável).
// Regra: só o necessário, sem nome, CPF, telefone ou e-mail do paciente.

export type SummaryInput = {
  sessions: number;
  lastEvolutions: { date: string; text: string }[]; // mais recente primeiro
  goals: { text: string; progress: number }[];
  tasks: { title: string; status: "PENDENTE" | "FEITA"; response?: string | null }[];
  scales: { name: string; date: string; score: number; max: number; severity: string; risk: boolean }[];
};

const MAX_EVOLUTION_CHARS = 4000;

// Troca o nome do paciente por "o paciente" (todas as partes do nome com 3+ letras).
export function redactName(text: string, fullName: string): string {
  let out = text;
  const parts = fullName.split(/\s+/).filter((p) => p.length >= 3);
  for (const p of [fullName, ...parts]) {
    const esc = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`\\b${esc}\\b`, "gi"), "[paciente]");
  }
  return out;
}

export function buildSummaryPrompt(input: SummaryInput): string {
  const lines: string[] = [];
  lines.push(`Sessões com comparecimento registrado: ${input.sessions}.`);
  lines.push("");
  lines.push("## Últimas evoluções (mais recente primeiro)");
  if (input.lastEvolutions.length === 0) lines.push("Nenhuma.");
  for (const e of input.lastEvolutions) {
    lines.push(`### ${e.date}`);
    lines.push(e.text.length > MAX_EVOLUTION_CHARS ? `${e.text.slice(0, MAX_EVOLUTION_CHARS)}…` : e.text);
  }
  lines.push("");
  lines.push("## Metas do plano terapêutico");
  if (input.goals.length === 0) lines.push("Nenhuma em andamento.");
  for (const g of input.goals) lines.push(`- ${g.text} (progresso ${g.progress}%)`);
  lines.push("");
  lines.push("## Tarefas entre sessões");
  if (input.tasks.length === 0) lines.push("Nenhuma.");
  for (const t of input.tasks) lines.push(`- ${t.title}: ${t.status === "FEITA" ? `feita${t.response ? `; retorno do paciente: "${t.response}"` : ", sem retorno escrito"}` : "pendente"}`);
  lines.push("");
  lines.push("## Escalas respondidas");
  if (input.scales.length === 0) lines.push("Nenhuma.");
  for (const s of input.scales) lines.push(`- ${s.name} em ${s.date}: ${s.score}/${s.max} (${s.severity})${s.risk ? " — item de risco marcado" : ""}`);
  return lines.join("\n");
}

export const SUMMARY_SYSTEM = [
  "Você apoia um psicólogo clínico a se preparar para a próxima sessão.",
  "Escreva em português do Brasil, em até 8 tópicos curtos, só com base no material enviado.",
  "Cubra: o que foi trabalhado recentemente, evolução nas metas, tarefas e retornos, mudanças nas escalas e pontos para retomar.",
  "Não faça diagnóstico, não sugira medicação e não invente informação. Se o material for pouco, diga isso.",
  "Se houver item de risco em escala, comece o resumo por esse aviso.",
  "O texto é um apoio de leitura: a avaliação clínica é sempre do profissional.",
].join(" ");

export type DraftFormat = "SOAP" | "LIVRE";

// Rascunho de evolução: organiza as anotações do profissional, sem acrescentar nada.
export function draftSystem(format: DraftFormat): string {
  const layout =
    format === "SOAP"
      ? "Use as seções: S — Relato do paciente; O — Observações do profissional; A — Avaliação / formulação; P — Plano e próximos passos."
      : "Use as seções: Temas trabalhados; Intervenções; Observações e próximos passos.";
  return [
    "Você ajuda um psicólogo a redigir a evolução da sessão a partir das anotações rápidas dele.",
    "Escreva em português do Brasil, em linguagem técnica e objetiva, na terceira pessoa.",
    layout,
    "Use somente o que está nas anotações. Não invente falas, fatos, sintomas ou intervenções.",
    "Se uma seção não tiver informação, escreva [completar].",
    "Não faça diagnóstico e não sugira medicação. Mantenha [paciente] onde aparecer.",
    "Responda apenas com o texto da evolução, sem comentários.",
  ].join(" ");
}

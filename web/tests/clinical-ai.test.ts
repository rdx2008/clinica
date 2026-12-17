import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSummaryPrompt, redactName } from "../src/lib/clinical-ai-core.ts";

test("troca o nome do paciente no texto", () => {
  const t = redactName("Ana Almeida relatou que a Ana ficou ansiosa; ALMEIDA disse que melhorou.", "Ana Almeida");
  assert.ok(!/ana|almeida/i.test(t.replace(/\[paciente\]/g, "")));
  assert.equal(redactName("Sem nomes aqui.", "Bruno Gomes"), "Sem nomes aqui.");
});

test("material do resumo sem dados de contato e com risco em destaque", () => {
  const p = buildSummaryPrompt({
    sessions: 4,
    lastEvolutions: [{ date: "10/12/2026", text: "Trabalhamos respiração." }],
    goals: [{ text: "Reduzir crises", progress: 40 }],
    tasks: [{ title: "Diário", status: "FEITA", response: "Fiz 3 dias" }],
    scales: [{ name: "PHQ-9", date: "09/12/2026", score: 12, max: 27, severity: "moderada", risk: true }],
  });
  assert.match(p, /Sessões com comparecimento registrado: 4/);
  assert.match(p, /item de risco marcado/);
  assert.match(p, /retorno do paciente: "Fiz 3 dias"/);
});

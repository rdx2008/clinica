"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { decryptField } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/session";
import { requireClinician } from "@/lib/clinical";
import { localDate } from "@/lib/agenda";
import { isScaleKey, SCALES, scoreScale } from "@/lib/scales";
import { readScaleData } from "@/lib/scale-data";
import { registerFailure, tooManyAttempts } from "@/lib/rate-limit";
import { redactName, type SummaryInput } from "@/lib/clinical-ai-core";
import { clinicalAiEnabled, generateSessionSummary } from "@/lib/clinical-ai";

export type SummaryState = { text?: string; error?: string };

const fmt = (d: Date) => localDate(d).split("-").reverse().join("/");

// Liga ou desliga a IA no prontuário (administração).
export async function setClinicalAiAction(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const enabled = formData.get("enabled") === "on";
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: admin.clinicId }, select: { settings: true } });
  const base = clinic.settings && typeof clinic.settings === "object" && !Array.isArray(clinic.settings) ? (clinic.settings as Prisma.JsonObject) : {};
  await db.clinic.update({ where: { id: admin.clinicId }, data: { settings: { ...base, clinicalAi: enabled } as Prisma.InputJsonValue } });
  await audit({ clinicId: admin.clinicId, userId: admin.id, action: enabled ? "IA_PRONTUARIO_LIGADA" : "IA_PRONTUARIO_DESLIGADA", entity: "Clinic", entityId: admin.clinicId });
  revalidatePath("/configuracoes");
  redirect("/configuracoes");
}

// Resumo antes da sessão: lê só os dados do próprio profissional sobre o paciente e não guarda o texto gerado.
export async function summarizeSessionAction(_prev: SummaryState, formData: FormData): Promise<SummaryState> {
  const { user, professionalId } = await requireClinician();
  if (!(await clinicalAiEnabled(user.clinicId))) return { error: "A IA no prontuário não está ligada (configuração da clínica ou chave da IA no servidor)." };

  const key = `ia-resumo|${user.id}`;
  if (tooManyAttempts(key, 20)) return { error: "Limite de resumos por hora atingido. Tente mais tarde." };
  registerFailure(key, 60 * 60_000);

  const a = await db.appointment.findFirst({
    where: { id: String(formData.get("appointmentId") ?? ""), clinicId: user.clinicId, professionalId },
    include: { patient: { select: { id: true, fullName: true } } },
  });
  if (!a) return { error: "Consulta não encontrada." };
  const pid = a.patient.id;
  const name = a.patient.fullName;

  const [evolutions, plan, tasks, scales, sessions] = await Promise.all([
    db.clinicalRecord.findMany({ where: { clinicId: user.clinicId, patientId: pid, professionalId, type: "EVOLUCAO" }, orderBy: { createdAt: "desc" }, take: 3, select: { contentEnc: true, createdAt: true } }),
    db.therapyPlan.findFirst({ where: { clinicId: user.clinicId, patientId: pid, professionalId, status: "ATIVO" }, include: { goals: { where: { status: "EM_ANDAMENTO" } } } }),
    db.patientTask.findMany({ where: { clinicId: user.clinicId, patientId: pid, professionalId, status: { in: ["PENDENTE", "FEITA"] } }, orderBy: { createdAt: "desc" }, take: 6 }),
    db.scaleAssignment.findMany({ where: { clinicId: user.clinicId, patientId: pid, professionalId, status: "RESPONDIDA" }, orderBy: { answeredAt: "desc" }, take: 6 }),
    db.appointment.count({ where: { clinicId: user.clinicId, patientId: pid, professionalId, status: "COMPARECEU" } }),
  ]);

  const input: SummaryInput = {
    sessions,
    lastEvolutions: evolutions.map((e) => ({ date: fmt(e.createdAt), text: redactName(decryptField(e.contentEnc), name) })),
    goals: (plan?.goals ?? []).map((g) => ({ text: redactName(decryptField(g.textEnc), name), progress: g.progress })),
    tasks: tasks.map((t) => ({
      title: redactName(decryptField(t.titleEnc), name),
      status: t.status === "FEITA" ? "FEITA" : "PENDENTE",
      response: t.responseEnc ? redactName(decryptField(t.responseEnc), name) : null,
    })),
    scales: scales.flatMap((s) => {
      const data = readScaleData(s.dataEnc);
      if (!data || !isScaleKey(s.scaleKey)) return [];
      const res = scoreScale(s.scaleKey, data.answers);
      if (!res) return [];
      return [{ name: SCALES[s.scaleKey].name, date: fmt(s.answeredAt ?? s.sentAt), score: res.score, max: SCALES[s.scaleKey].max, severity: res.severity, risk: s.riskFlag }];
    }),
  };

  if (input.lastEvolutions.length === 0 && input.goals.length === 0 && input.tasks.length === 0 && input.scales.length === 0) {
    return { error: "Ainda não há registros, metas, tarefas ou escalas deste paciente para resumir." };
  }

  const r = await generateSessionSummary(input);
  await audit({ clinicId: user.clinicId, userId: user.id, action: r.ok ? "IA_RESUMO_SESSAO" : "IA_RESUMO_SESSAO_FALHOU", entity: "Appointment", entityId: a.id });
  return r.ok ? { text: r.text } : { error: r.error };
}

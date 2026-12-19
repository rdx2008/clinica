import { Prisma } from "@prisma/client";
import { db } from "./db";
import { encryptField } from "./crypto";
import { localDate, localTime } from "./agenda";
import { placeholderCount, renderTemplate, waToE164 } from "./whatsapp";
import { EVO_DAILY_CAP, EVO_PER_RUN, isEvolution, pause, typingDelay, waSendTemplate } from "./wa-send";
import { automatedSentToday } from "./wa-limits";
import { reminderState, reminderVars } from "./reminders";

const HORIZON_MS = 8 * 24 * 3600_000; // só olha consultas dos próximos 8 dias

// Percorre as automações ativas e envia os lembretes que venceram. Seguro para rodar várias vezes:
// a unicidade (automação, atendimento) garante no máximo um envio por consulta.
export async function runReminders(now: Date = new Date()) {
  const stats = { enviados: 0, falhas: 0, ignorados: 0 };
  const automations = await db.automation.findMany({
    where: { active: true, trigger: "LEMBRETE" },
    include: { template: true },
  });

  for (const auto of automations) {
    const account = await db.waAccount.findFirst({ where: { clinicId: auto.clinicId, status: "ATIVA" } });
    if (!account) continue;
    // Na API oficial o modelo precisa estar aprovado pela Meta; pela Evolution vale o texto cadastrado.
    if (!isEvolution(account) && auto.template.status !== "APROVADO") continue;
    const evo = isEvolution(account);
    let sentThisRun = 0;
    let dailyLeft = evo ? EVO_DAILY_CAP - (await automatedSentToday(auto.clinicId)) : Infinity;

    const appointments = await db.appointment.findMany({
      where: {
        clinicId: auto.clinicId,
        status: { in: ["AGENDADA", "CONFIRMADA"] },
        startsAt: { gt: now, lt: new Date(now.getTime() + HORIZON_MS) },
        runs: { none: { automationId: auto.id } },
      },
      include: {
        patient: { select: { id: true, fullName: true, phoneE164: true } },
        professional: { include: { user: { select: { name: true } } } },
      },
      take: 200,
    });

    for (const a of appointments) {
      const state = reminderState(a.startsAt, auto.offsetMin, now);
      if (state === "cedo") continue;
      // Evolution: no máximo alguns envios por execução e um teto por dia (os demais saem nas próximas execuções).
      if (evo && state === "enviar" && (sentThisRun >= EVO_PER_RUN || dailyLeft <= 0)) continue;

      // Reserva o envio (idempotência): se outro processo já reservou, pula.
      let runId: string;
      try {
        const run = await db.automationRun.create({
          data: { automationId: auto.id, appointmentId: a.id, scheduledFor: now, status: "PROCESSANDO" },
        });
        runId = run.id;
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
        throw e;
      }
      const finish = (status: string) => db.automationRun.update({ where: { id: runId }, data: { status } });

      if (state !== "enviar") {
        await finish(state === "atrasado" ? "IGNORADA_ATRASO" : "IGNORADA_PROXIMA");
        stats.ignorados++;
        continue;
      }

      // Só com autorização vigente de WhatsApp e telefone válido.
      const optin = await db.consent.findFirst({ where: { patientId: a.patient.id, type: "WHATSAPP_OPTIN", revokedAt: null }, select: { id: true } });
      if (!optin || !a.patient.phoneE164) {
        await finish("IGNORADA_SEM_OPTIN");
        stats.ignorados++;
        continue;
      }

      const vars = reminderVars({
        patientName: a.patient.fullName,
        date: localDate(a.startsAt),
        time: localTime(a.startsAt),
        professional: a.professional.user.name,
      }).slice(0, Math.max(placeholderCount(auto.template.body), 0));

      if (evo && sentThisRun > 0) await pause();
      const result = await waSendTemplate(
        account,
        { to: a.patient.phoneE164, name: auto.template.name, language: auto.template.language, body: auto.template.body, vars },
        evo ? { delayMs: typingDelay() } : undefined,
      );
      sentThisRun++;
      dailyLeft--;

      const contact = waToE164(a.patient.phoneE164);
      const conv = await db.waConversation.upsert({
        where: { clinicId_waContact: { clinicId: auto.clinicId, waContact: contact } },
        create: { clinicId: auto.clinicId, waContact: contact, patientId: a.patient.id, aiState: "PAUSADA" },
        update: { patientId: a.patient.id },
      });
      await db.waMessage.create({
        data: {
          conversationId: conv.id,
          direction: "SAIDA",
          type: "template",
          body: encryptField(renderTemplate(auto.template.body, vars)),
          templateId: auto.template.id,
          waMessageId: result.ok ? result.id : null,
          status: result.ok ? "ENVIADA" : "FALHOU",
          error: result.ok ? null : result.error,
        },
      });
      await finish(result.ok ? "ENVIADA" : "FALHOU");
      if (result.ok) stats.enviados++;
      else stats.falhas++;
    }
  }
  return stats;
}

import { Prisma } from "@prisma/client";
import { db } from "./db";
import { encryptField } from "./crypto";
import { isStopKeyword, WINDOW_MS } from "./whatsapp";
import { brazilVariants } from "./evolution-core";
import { handleInbound } from "./ai-runner";
import { handleConfirmationReply } from "./wa-confirm";

export type Incoming = { id: string; fromDigits: string; type: string; text: string | null; at: Date };

// Grava uma mensagem recebida (Meta ou Evolution). Devolve o id da conversa, ou null se for reenvio.
// Celulares brasileiros chegam às vezes sem o nono dígito: procura a conversa e o paciente pelas duas formas.
export async function storeInbound(clinicId: string, m: Incoming): Promise<string | null> {
  const variants = brazilVariants(m.fromDigits).map((d) => `+${d}`);
  const [patient, existing] = await Promise.all([
    db.patient.findFirst({ where: { clinicId, phoneE164: { in: variants } }, select: { id: true, phoneE164: true } }),
    db.waConversation.findFirst({ where: { clinicId, waContact: { in: variants } }, select: { waContact: true } }),
  ]);
  const contact = existing?.waContact ?? patient?.phoneE164 ?? `+${m.fromDigits}`;

  const conv = await db.waConversation.upsert({
    where: { clinicId_waContact: { clinicId, waContact: contact } },
    create: { clinicId, waContact: contact, patientId: patient?.id ?? null, lastMsgAt: m.at, windowExpiresAt: new Date(m.at.getTime() + WINDOW_MS), unread: 1 },
    update: { lastMsgAt: m.at, windowExpiresAt: new Date(m.at.getTime() + WINDOW_MS), unread: { increment: 1 }, ...(patient ? { patientId: patient.id } : {}) },
  });

  try {
    await db.waMessage.create({
      data: { conversationId: conv.id, direction: "ENTRADA", type: m.type, body: m.text ? encryptField(m.text) : null, waMessageId: m.id, status: "RECEBIDA" },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null; // reenvio já processado
    throw e;
  }

  // Pedido de descadastro: revoga a autorização de WhatsApp do paciente (LGPD).
  if (patient && isStopKeyword(m.text)) {
    await db.consent.updateMany({ where: { patientId: patient.id, type: "WHATSAPP_OPTIN", revokedAt: null }, data: { revokedAt: new Date() } });
    await db.auditLog.create({ data: { clinicId, action: "WHATSAPP_OPTOUT_POR_MENSAGEM", entity: "Patient", entityId: patient.id } });
  }
  return conv.id;
}

// Depois de responder ao webhook: confirmação por resposta curta tem prioridade; o resto vai para a IA (se ligada).
export async function processAfterInbound(items: { conversationId: string; text: string }[]) {
  for (const item of items) {
    try {
      if (await handleConfirmationReply(item.conversationId, item.text)) continue;
      await handleInbound(item.conversationId, item.text);
    } catch {
      // falha da IA nunca derruba o webhook; a conversa segue para atendimento humano
    }
  }
}

import { db } from "./db";

// Mensagens automáticas (modelos: lembretes e avisos) enviadas hoje pela clínica, para o teto diário.
export async function automatedSentToday(clinicId: string): Promise<number> {
  const start = new Date();
  start.setUTCHours(3, 0, 0, 0); // meia-noite em Brasília (UTC-3)
  if (start > new Date()) start.setUTCDate(start.getUTCDate() - 1);
  return db.waMessage.count({ where: { direction: "SAIDA", type: "template", createdAt: { gte: start }, conversation: { clinicId } } });
}

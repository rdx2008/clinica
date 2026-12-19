import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { db } from "@/lib/db";
import { decryptField } from "@/lib/crypto";
import { parseEvolutionWebhook } from "@/lib/evolution-core";
import { processAfterInbound, storeInbound } from "@/lib/wa-inbound";

export const dynamic = "force-dynamic";

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// Webhook da Evolution API (WhatsApp Web). Autenticado pelo segredo que o sistema gravou na instância
// (cabeçalho x-clinica-secret) ou, na falta dele, pela chave da instância que a Evolution envia no corpo.
export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const ev = parseEvolutionWebhook(payload);
  if (!ev) return new Response("OK", { status: 200 });

  const account = await db.waAccount.findFirst({ where: { provider: "EVOLUTION", evoInstance: ev.instance } });
  if (!account) return new Response("Unknown instance", { status: 404 });
  const headerSecret = request.headers.get("x-clinica-secret") ?? "";
  const instanceToken = account.evoTokenEnc ? decryptField(account.evoTokenEnc) : "";
  const authorized = (!!account.webhookSecret && !!headerSecret && same(headerSecret, account.webhookSecret)) || (!!instanceToken && !!ev.apikey && same(ev.apikey, instanceToken));
  if (!authorized) return new Response("Unauthorized", { status: 401 });

  try {
    if (ev.event === "connection.update" && ev.state) {
      const status = ev.state === "open" ? "ATIVA" : ev.state === "connecting" ? "CONECTANDO" : "DESCONECTADA";
      await db.waAccount.update({ where: { id: account.id }, data: { status, ...(ev.wuid ? { evoNumber: `+${ev.wuid}` } : {}) } });
      if (status !== account.status) await db.auditLog.create({ data: { clinicId: account.clinicId, action: `WHATSAPP_${status}`, entity: "WaAccount", entityId: account.id } });
      return new Response("OK", { status: 200 });
    }

    const forAi: { conversationId: string; text: string }[] = [];
    for (const m of ev.messages) {
      const convId = await storeInbound(account.clinicId, { id: m.id, fromDigits: m.from, type: m.type, text: m.text, at: m.at });
      if (convId && m.type === "text" && m.text) forAi.push({ conversationId: convId, text: m.text });
    }
    if (forAi.length) after(() => processAfterInbound(forAi));
  } catch {
    return new Response("Error", { status: 500 });
  }
  return new Response("OK", { status: 200 });
}

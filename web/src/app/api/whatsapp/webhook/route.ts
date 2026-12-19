import { after } from "next/server";
import { db } from "@/lib/db";
import { parseWebhook, verifySignature } from "@/lib/whatsapp";
import { processAfterInbound, storeInbound } from "@/lib/wa-inbound";

export const dynamic = "force-dynamic";

// Verificação do webhook pela Meta (configuração inicial no painel de desenvolvedores).
export async function GET(request: Request) {
  const url = new URL(request.url);
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  if (expected && url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === expected) {
    return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// Recebimento de mensagens e status da API oficial. Idempotente: a Meta reenvia eventos, o waMessageId é único.
export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET ?? "";
  const raw = await request.text();
  if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), secret)) {
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const { messages, statuses } = parseWebhook(payload);
  const forAi: { conversationId: string; text: string }[] = [];

  try {
    for (const m of messages) {
      const account = await db.waAccount.findFirst({ where: { provider: "META", phoneNumberId: m.phoneNumberId }, select: { clinicId: true } });
      if (!account) continue; // número não cadastrado em nenhuma clínica
      const convId = await storeInbound(account.clinicId, { id: m.id, fromDigits: m.from, type: m.type, text: m.text, at: m.at });
      if (convId && m.type === "text" && m.text) forAi.push({ conversationId: convId, text: m.text });
    }

    for (const s of statuses) {
      const map: Record<string, string> = { sent: "ENVIADA", delivered: "ENTREGUE", read: "LIDA", failed: "FALHOU" };
      const status = map[s.status];
      if (!status) continue;
      await db.waMessage.updateMany({ where: { waMessageId: s.id }, data: { status, ...(s.error ? { error: s.error } : {}) } });
    }
  } catch {
    // 500 faz a Meta reenviar; a idempotência torna o reenvio seguro.
    return new Response("Error", { status: 500 });
  }
  // A IA responde depois de confirmar o recebimento à Meta (que espera resposta rápida).
  if (forAi.length) after(() => processAfterInbound(forAi));
  return new Response("OK", { status: 200 });
}

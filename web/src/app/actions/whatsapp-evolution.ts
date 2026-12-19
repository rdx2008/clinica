"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { encryptField } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/session";
import { normalizePhoneBR } from "@/lib/br";
import { instanceNameFor, toEvolutionNumber } from "@/lib/evolution-core";
import * as evo from "@/lib/evolution";

export type EvoConnectState = { qr?: string | null; pairingCode?: string | null; error?: string; state?: string };

async function appBaseUrl(): Promise<string> {
  const env = (process.env.APP_URL ?? process.env.COOLIFY_URL ?? "").split(",")[0].trim().replace(/\/+$/, "");
  if (env) return /^https?:\/\//.test(env) ? env : `https://${env}`;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}

// Garante a instância da clínica na Evolution (criada automaticamente, com o webhook do sistema).
async function ensureInstance(clinicId: string, userId: string): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const account = await db.waAccount.findFirst({ where: { clinicId } });
  if (account && account.provider === "META" && account.tokenEnc) {
    return { ok: false, error: "Esta clínica está configurada com a API oficial da Meta. Fale com o suporte para trocar a forma de conexão." };
  }
  if (account?.evoInstance) return { ok: true, name: account.evoInstance };

  const name = instanceNameFor(clinicId);
  const secret = randomBytes(24).toString("hex");
  const webhookUrl = `${await appBaseUrl()}/api/whatsapp/evolution`;
  let token = "";
  const created = await evo.createInstance({ name, webhookUrl, secret });
  if (created.ok) token = created.data.token;
  else {
    // A instância pode já existir (tentativa anterior): só reaponta o webhook.
    const hook = await evo.setWebhook({ name, webhookUrl, secret });
    if (!hook.ok) return { ok: false, error: `Não foi possível preparar o WhatsApp: ${created.error}` };
  }
  const data = { provider: "EVOLUTION", evoInstance: name, evoTokenEnc: token ? encryptField(token) : null, webhookSecret: secret, status: "CONECTANDO" };
  if (account) await db.waAccount.update({ where: { id: account.id }, data });
  else await db.waAccount.create({ data: { clinicId, ...data } });
  await audit({ clinicId, userId, action: "WHATSAPP_INSTANCIA_CRIADA", entity: "WaAccount", entityId: name });
  return { ok: true, name };
}

// Gera o QR code ou o código de pareamento para conectar o número da clínica.
export async function evoConnectAction(_prev: EvoConnectState, formData: FormData): Promise<EvoConnectState> {
  const user = await requireRole("ADMIN");
  if (!evo.evolutionConfigured()) return { error: "A conexão por QR code não está disponível neste servidor." };
  const mode = formData.get("mode") === "code" ? "code" : "qr";
  const phone = normalizePhoneBR(String(formData.get("number") ?? ""));
  if (mode === "code" && !phone) return { error: "Informe o número do WhatsApp da clínica com DDD." };

  const inst = await ensureInstance(user.clinicId, user.id);
  if (!inst.ok) return { error: inst.error };

  const current = await evo.connectionState(inst.name);
  if (current.ok && current.data.state === "open") return { state: "open" };
  // Para um código de pareamento novo, a tentativa anterior precisa ser encerrada.
  if (mode === "code" && current.ok && current.data.state === "connecting") {
    await evo.logout(inst.name);
    await new Promise((r) => setTimeout(r, 1500));
  }
  const r = await evo.connect(inst.name, mode === "code" && phone ? toEvolutionNumber(phone) : undefined);
  if (!r.ok) return { error: r.error };
  if (phone) await db.waAccount.updateMany({ where: { clinicId: user.clinicId }, data: { evoNumber: phone } });
  await audit({ clinicId: user.clinicId, userId: user.id, action: mode === "code" ? "WHATSAPP_CODIGO_PAREAMENTO" : "WHATSAPP_QR_GERADO", entity: "WaAccount", entityId: inst.name });
  if (mode === "code" && !r.data.pairingCode) return { error: "A Evolution não devolveu o código de pareamento. Tente de novo ou use o QR code." };
  return { qr: mode === "qr" ? r.data.qr : null, pairingCode: mode === "code" ? r.data.pairingCode : null, state: "connecting" };
}

// Situação da conexão (usada enquanto o QR code está na tela).
export async function evoStatusAction(): Promise<{ state: string }> {
  const user = await requireRole("ADMIN");
  const account = await db.waAccount.findFirst({ where: { clinicId: user.clinicId, provider: "EVOLUTION" } });
  if (!account?.evoInstance) return { state: "close" };
  const r = await evo.connectionState(account.evoInstance);
  const state = r.ok ? r.data.state : "close";
  const status = state === "open" ? "ATIVA" : state === "connecting" ? "CONECTANDO" : "DESCONECTADA";
  if (status !== account.status) await db.waAccount.update({ where: { id: account.id }, data: { status } });
  return { state };
}

export async function evoDisconnectAction() {
  const user = await requireRole("ADMIN");
  const account = await db.waAccount.findFirst({ where: { clinicId: user.clinicId, provider: "EVOLUTION" } });
  if (account?.evoInstance) {
    await evo.logout(account.evoInstance);
    await db.waAccount.update({ where: { id: account.id }, data: { status: "DESCONECTADA" } });
    await audit({ clinicId: user.clinicId, userId: user.id, action: "WHATSAPP_DESCONECTADO", entity: "WaAccount", entityId: account.evoInstance });
  }
  revalidatePath("/configuracoes/whatsapp/conexao");
  redirect("/configuracoes/whatsapp/conexao");
}

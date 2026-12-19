import type { WaAccount } from "@prisma/client";
import { decryptField } from "./crypto";
import { renderTemplate, sendTemplate, sendText, windowOpen } from "./whatsapp";
import * as evo from "./evolution";

// Camada única de envio: o resto do sistema não precisa saber se a clínica usa a API oficial
// da Meta ou o WhatsApp Web pela Evolution.

export type SendResult = { ok: true; id: string } | { ok: false; error: string };

export const isEvolution = (a: Pick<WaAccount, "provider">) => a.provider === "EVOLUTION";

// Na API oficial, texto livre só dentro da janela de 24h; pela Evolution não há essa regra.
export function canSendFreeText(a: Pick<WaAccount, "provider">, windowExpiresAt: Date | null): boolean {
  return isEvolution(a) || windowOpen(windowExpiresAt);
}

export async function waSendText(a: WaAccount, to: string, body: string, opts?: { delayMs?: number }): Promise<SendResult> {
  if (isEvolution(a)) {
    if (!a.evoInstance) return { ok: false, error: "WhatsApp não conectado." };
    return evo.sendText({ name: a.evoInstance, token: a.evoTokenEnc ? decryptField(a.evoTokenEnc) : "", to, text: body, delayMs: opts?.delayMs });
  }
  if (!a.tokenEnc || !a.phoneNumberId) return { ok: false, error: "WhatsApp não configurado." };
  return sendText({ token: decryptField(a.tokenEnc), phoneNumberId: a.phoneNumberId, to, body });
}

// Mensagem modelo: na Meta, o modelo aprovado; na Evolution, o mesmo texto com as variáveis preenchidas.
export async function waSendTemplate(
  a: WaAccount,
  p: { to: string; name: string; language: string; body: string; vars: string[] },
  opts?: { delayMs?: number },
): Promise<SendResult> {
  if (isEvolution(a)) return waSendText(a, p.to, renderTemplate(p.body, p.vars), opts);
  if (!a.tokenEnc || !a.phoneNumberId) return { ok: false, error: "WhatsApp não configurado." };
  return sendTemplate({ token: decryptField(a.tokenEnc), phoneNumberId: a.phoneNumberId, to: p.to, name: p.name, language: p.language, vars: p.vars });
}

// Envios automáticos pela Evolution: um por vez, com intervalo aleatório, e teto diário por clínica.
export const EVO_DAILY_CAP = Math.max(10, Number(process.env.EVOLUTION_DAILY_CAP ?? 150) || 150);
export const EVO_PER_RUN = 12;
export const pause = () => new Promise((r) => setTimeout(r, 4000 + Math.floor(Math.random() * 5000)));
export const typingDelay = () => 1200 + Math.floor(Math.random() * 1800);

// Cliente da Evolution API v2 (2.3.x). Usa a chave global do servidor (EVOLUTION_API_KEY) para criar
// e administrar instâncias, e a chave de cada instância para enviar mensagens.

type Ok<T> = { ok: true; data: T };
type Fail = { ok: false; error: string; status?: number };

const base = () => (process.env.EVOLUTION_API_URL ?? "").replace(/\/+$/, "");
const globalKey = () => process.env.EVOLUTION_API_KEY ?? "";

export function evolutionConfigured(): boolean {
  return !!(base() && globalKey());
}

export const WEBHOOK_EVENTS = ["MESSAGES_UPSERT", "CONNECTION_UPDATE"];

async function call<T>(method: string, path: string, key: string, body?: unknown): Promise<Ok<T> | Fail> {
  if (!base()) return { ok: false, error: "Evolution API não configurada no servidor." };
  try {
    const res = await fetch(`${base()}${path}`, {
      method,
      headers: { apikey: key, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const resp = json.response as { message?: unknown } | undefined;
      const msg = Array.isArray(resp?.message) ? resp!.message.join("; ") : String(resp?.message ?? json.message ?? json.error ?? "");
      return { ok: false, error: msg || `Erro ${res.status} da Evolution API`, status: res.status };
    }
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, error: "Não foi possível falar com a Evolution API." };
  }
}

// Cria a instância (WhatsApp Web) já com o webhook do sistema. Devolve a chave da instância.
export async function createInstance(p: { name: string; webhookUrl: string; secret: string }) {
  const r = await call<{ hash?: string | { apikey?: string } }>("POST", "/instance/create", globalKey(), {
    instanceName: p.name,
    integration: "WHATSAPP-BAILEYS",
    qrcode: false,
    groupsIgnore: true,
    alwaysOnline: false,
    readMessages: false,
    syncFullHistory: false,
    webhook: { enabled: true, url: p.webhookUrl, byEvents: false, base64: false, headers: { "x-clinica-secret": p.secret }, events: WEBHOOK_EVENTS },
  });
  if (!r.ok) return r;
  const hash = typeof r.data.hash === "string" ? r.data.hash : (r.data.hash?.apikey ?? "");
  return { ok: true as const, data: { token: hash } };
}

// Reaponta o webhook (por exemplo, se o endereço do sistema mudar).
export function setWebhook(p: { name: string; webhookUrl: string; secret: string }) {
  return call("POST", `/webhook/set/${encodeURIComponent(p.name)}`, globalKey(), {
    webhook: { enabled: true, url: p.webhookUrl, byEvents: false, base64: false, headers: { "x-clinica-secret": p.secret }, events: WEBHOOK_EVENTS },
  });
}

// Inicia a conexão: devolve o QR code e, se o número for informado, o código de pareamento.
export async function connect(name: string, number?: string) {
  const q = number ? `?number=${encodeURIComponent(number)}` : "";
  const r = await call<{ pairingCode?: string | null; code?: string; base64?: string; instance?: { state?: string } }>("GET", `/instance/connect/${encodeURIComponent(name)}${q}`, globalKey());
  if (!r.ok) return r;
  return { ok: true as const, data: { qr: r.data.base64 ?? null, pairingCode: r.data.pairingCode ?? null, state: r.data.instance?.state ?? null } };
}

export async function connectionState(name: string) {
  const r = await call<{ instance?: { state?: string } }>("GET", `/instance/connectionState/${encodeURIComponent(name)}`, globalKey());
  if (!r.ok) return r;
  return { ok: true as const, data: { state: r.data.instance?.state ?? "close" } };
}

export function logout(name: string) {
  return call("DELETE", `/instance/logout/${encodeURIComponent(name)}`, globalKey());
}

// Envia texto. `delayMs` faz o WhatsApp mostrar "digitando…" antes da mensagem.
export async function sendText(p: { name: string; token: string; to: string; text: string; delayMs?: number }) {
  const r = await call<{ key?: { id?: string } }>("POST", `/message/sendText/${encodeURIComponent(p.name)}`, p.token || globalKey(), {
    number: p.to.replace(/\D/g, ""),
    text: p.text,
    linkPreview: false,
    ...(p.delayMs ? { delay: p.delayMs } : {}),
  });
  if (!r.ok) return { ok: false as const, error: r.error };
  return { ok: true as const, id: r.data.key?.id ?? `evo-${Date.now()}` };
}

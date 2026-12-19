// Evolution API (WhatsApp Web via Baileys): funções puras, testáveis. Sem dependências internas.

export type EvoInbound = { id: string; from: string; type: string; text: string | null; at: Date; pushName: string | null };
export type EvoEvent = { event: string; instance: string; apikey: string | null; messages: EvoInbound[]; state: string | null; wuid: string | null };

// Nome da instância de cada clínica na Evolution (prefixo próprio para não colidir com outras instâncias do servidor).
export function instanceNameFor(clinicId: string): string {
  return `clinica-${clinicId}`;
}

// "+55 (11) 98888-7777" -> "5511988887777" (como a Evolution espera).
export function toEvolutionNumber(e164: string): string {
  return e164.replace(/\D/g, "");
}

// Número brasileiro com e sem o nono dígito. O WhatsApp às vezes entrega celulares antigos sem o 9.
export function brazilVariants(digits: string): string[] {
  const d = digits.replace(/\D/g, "");
  const out = new Set([d]);
  if (d.startsWith("55") && d.length === 13 && d[4] === "9") out.add(d.slice(0, 4) + d.slice(5));
  if (d.startsWith("55") && d.length === 12 && /[6-9]/.test(d[4])) out.add(`${d.slice(0, 4)}9${d.slice(4)}`);
  return [...out];
}

const PLACEHOLDER: Record<string, string> = {
  imageMessage: "[imagem recebida]",
  audioMessage: "[áudio recebido]",
  videoMessage: "[vídeo recebido]",
  documentMessage: "[documento recebido]",
  documentWithCaptionMessage: "[documento recebido]",
  stickerMessage: "[figurinha recebida]",
  locationMessage: "[localização recebida]",
  contactMessage: "[contato recebido]",
};

// Extrai o telefone (só dígitos) de um JID. Grupos, status e listas são ignorados.
function phoneFromJid(jid: string | undefined | null): string | null {
  if (!jid) return null;
  if (!jid.endsWith("@s.whatsapp.net")) return null;
  const digits = jid.split("@")[0].split(":")[0].replace(/\D/g, "");
  return digits.length >= 10 ? digits : null;
}

type Raw = Record<string, unknown>;

function parseMessage(raw: Raw): EvoInbound | null {
  const key = (raw.key ?? {}) as Raw;
  if (key.fromMe === true) return null;
  const remote = String(key.remoteJid ?? "");
  // Endereçamento novo do WhatsApp (LID): o telefone vem em campos alternativos.
  const from = phoneFromJid(remote) ?? phoneFromJid(String(key.remoteJidAlt ?? "")) ?? phoneFromJid(String(key.senderPn ?? ""));
  if (!from || !key.id) return null;
  const msg = (raw.message ?? {}) as Raw;
  const type = String(raw.messageType ?? Object.keys(msg)[0] ?? "conversation");
  const ext = msg.extendedTextMessage as Raw | undefined;
  const text =
    typeof msg.conversation === "string"
      ? msg.conversation
      : typeof ext?.text === "string"
        ? (ext.text as string)
        : (PLACEHOLDER[type] ?? null);
  const ts = Number(raw.messageTimestamp);
  return {
    id: String(key.id),
    from,
    type: type === "conversation" || type === "extendedTextMessage" ? "text" : type.replace(/Message$/, ""),
    text,
    at: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date(),
    pushName: typeof raw.pushName === "string" ? raw.pushName : null,
  };
}

// Lê o corpo do webhook da Evolution. Tolerante a formatos inesperados.
export function parseEvolutionWebhook(payload: unknown): EvoEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Raw;
  const event = String(p.event ?? "").toLowerCase().replace(/_/g, ".");
  const instance = String(p.instance ?? "");
  if (!event || !instance) return null;
  const data = p.data as unknown;
  const messages: EvoInbound[] = [];
  let state: string | null = null;
  let wuid: string | null = null;

  if (event === "messages.upsert") {
    const list = Array.isArray(data) ? data : Array.isArray((data as Raw)?.messages) ? ((data as Raw).messages as unknown[]) : [data];
    for (const m of list) {
      if (m && typeof m === "object") {
        const parsed = parseMessage(m as Raw);
        if (parsed) messages.push(parsed);
      }
    }
  } else if (event === "connection.update") {
    const d = (data ?? {}) as Raw;
    state = typeof d.state === "string" ? d.state : null;
    wuid = phoneFromJid(typeof d.wuid === "string" ? d.wuid : null);
  }
  return { event, instance, apikey: typeof p.apikey === "string" ? p.apikey : null, messages, state, wuid };
}

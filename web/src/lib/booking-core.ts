// Regras puras do agendamento online (sem dependências internas, testável isoladamente).
// Fuso da clínica: America/Sao_Paulo, UTC-3 fixo.

const OFFSET_MS = 3 * 3600_000;

export type BookingSettings = {
  enabled: boolean;
  minHoursAhead: number; // antecedência mínima para marcar
  maxDaysAhead: number; // até quantos dias à frente
  stepMin: number; // de quanto em quanto tempo começam os horários
  serviceIds: string[]; // serviços liberados (vazio = nenhum)
  professionalIds: string[]; // profissionais liberados (vazio = nenhum)
  message: string; // aviso exibido na página (ex.: política de cancelamento)
};

export const DEFAULT_BOOKING: BookingSettings = {
  enabled: false,
  minHoursAhead: 12,
  maxDaysAhead: 30,
  stepMin: 30,
  serviceIds: [],
  professionalIds: [],
  message: "",
};

const clamp = (n: unknown, min: number, max: number, def: number) => {
  const v = typeof n === "number" ? n : Number(n);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def;
};

// Lê as configurações guardadas em Clinic.settings.onlineBooking, com valores seguros.
export function readBooking(settings: unknown): BookingSettings {
  const raw = (settings && typeof settings === "object" ? (settings as Record<string, unknown>).onlineBooking : null) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object") return { ...DEFAULT_BOOKING };
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 200) : []);
  return {
    enabled: raw.enabled === true,
    minHoursAhead: clamp(raw.minHoursAhead, 0, 168, DEFAULT_BOOKING.minHoursAhead),
    maxDaysAhead: clamp(raw.maxDaysAhead, 1, 120, DEFAULT_BOOKING.maxDaysAhead),
    stepMin: [15, 20, 30, 45, 60].includes(Number(raw.stepMin)) ? Number(raw.stepMin) : DEFAULT_BOOKING.stepMin,
    serviceIds: ids(raw.serviceIds),
    professionalIds: ids(raw.professionalIds),
    message: typeof raw.message === "string" ? raw.message.slice(0, 500) : "",
  };
}

export type Window = { weekday: number; startTime: string; endTime: string };
export type Busy = { start: Date; end: Date };

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

// Data local (YYYY-MM-DD) + minuto do dia -> instante UTC.
function localInstant(date: string, minute: number): Date {
  const [y, mo, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, 0, minute) + OFFSET_MS);
}

function weekdayOf(date: string): number {
  const [y, mo, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
}

// Horários livres (HH:mm, horário local) num dia: dentro das janelas de atendimento, sem bater em
// consulta ou bloqueio, e respeitando a antecedência mínima.
export function freeSlots(p: { date: string; windows: Window[]; busy: Busy[]; durationMin: number; stepMin: number; notBefore: Date }): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date) || p.durationMin <= 0 || p.stepMin <= 0) return [];
  const wd = weekdayOf(p.date);
  const out = new Set<string>();
  for (const w of p.windows.filter((x) => x.weekday === wd)) {
    const ws = toMin(w.startTime);
    const we = toMin(w.endTime);
    for (let m = ws; m + p.durationMin <= we; m += p.stepMin) {
      const start = localInstant(p.date, m);
      const end = new Date(start.getTime() + p.durationMin * 60_000);
      if (start < p.notBefore) continue;
      if (p.busy.some((b) => b.start < end && b.end > start)) continue;
      out.add(toHHMM(m));
    }
  }
  return [...out].sort();
}

// Dias (YYYY-MM-DD) que podem ser oferecidos a partir de hoje.
export function bookingDays(today: string, maxDaysAhead: number): string[] {
  const [y, mo, d] = today.split("-").map(Number);
  return Array.from({ length: maxDaysAhead + 1 }, (_, i) => new Date(Date.UTC(y, mo - 1, d + i)).toISOString().slice(0, 10));
}

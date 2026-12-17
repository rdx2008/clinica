import { db } from "./db";
import { ACTIVE_STATUSES, dayRange, localDate } from "./agenda";
import { bookingDays, freeSlots, readBooking, type BookingSettings } from "./booking-core";

// Dados públicos do agendamento online de uma clínica (pelo endereço do portal).
export async function loadBooking(slug: string) {
  const clinic = await db.clinic.findUnique({ where: { portalSlug: slug }, select: { id: true, name: true, settings: true, phone: true } });
  if (!clinic) return null;
  const settings = readBooking(clinic.settings);
  if (!settings.enabled) return { clinic, settings, services: [], professionals: [] };

  const [services, professionals] = await Promise.all([
    db.service.findMany({ where: { clinicId: clinic.id, id: { in: settings.serviceIds } }, orderBy: { name: "asc" }, select: { id: true, name: true, durationMin: true, priceCents: true, modality: true } }),
    db.professional.findMany({
      where: { clinicId: clinic.id, id: { in: settings.professionalIds }, user: { active: true }, availability: { some: {} } },
      include: { user: { select: { name: true } }, availability: true },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  return { clinic, settings, services, professionals };
}

// Horários livres de um profissional num dia, para um serviço.
export async function slotsFor(params: { professionalId: string; windows: { weekday: number; startTime: string; endTime: string }[]; date: string; durationMin: number; settings: BookingSettings }) {
  const range = dayRange(params.date);
  if (!range) return [];
  const today = localDate(new Date());
  if (!bookingDays(today, params.settings.maxDaysAhead).includes(params.date)) return [];
  const [appts, blocks] = await Promise.all([
    db.appointment.findMany({
      where: { professionalId: params.professionalId, status: { in: [...ACTIVE_STATUSES] }, startsAt: { lt: range.end }, endsAt: { gt: range.start } },
      select: { startsAt: true, endsAt: true },
    }),
    db.block.findMany({ where: { professionalId: params.professionalId, startsAt: { lt: range.end }, endsAt: { gt: range.start } }, select: { startsAt: true, endsAt: true } }),
  ]);
  return freeSlots({
    date: params.date,
    windows: params.windows,
    busy: [...appts, ...blocks].map((b) => ({ start: b.startsAt, end: b.endsAt })),
    durationMin: params.durationMin,
    stepMin: params.settings.stepMin,
    notBefore: new Date(Date.now() + params.settings.minHoursAhead * 3600_000),
  });
}

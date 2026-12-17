"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/session";
import { audit, clientIp } from "@/lib/audit";
import { normalizePhoneBR } from "@/lib/br";
import { parseLocal } from "@/lib/agenda";
import { readBooking } from "@/lib/booking-core";
import { loadBooking, slotsFor } from "@/lib/booking";
import { normalizeEmail } from "@/lib/portal-core";
import { registerFailure, tooManyAttempts } from "@/lib/rate-limit";

const CONSENT_VERSION = "v1";
const MAX_FUTURE_ONLINE = 2; // consultas futuras marcadas online por paciente

// ---- Configuração (administração) ----

export async function saveBookingSettingsAction(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const clinic = await db.clinic.findUniqueOrThrow({ where: { id: admin.clinicId }, select: { settings: true, portalSlug: true } });
  const enabled = formData.get("enabled") === "on";
  if (enabled && !clinic.portalSlug) redirect(`/configuracoes/agendamento?erro=${encodeURIComponent("Defina o endereço do portal em Configurações antes de ligar o agendamento online.")}`);

  const [services, professionals] = await Promise.all([
    db.service.findMany({ where: { clinicId: admin.clinicId, id: { in: formData.getAll("serviceIds").map(String) } }, select: { id: true } }),
    db.professional.findMany({ where: { clinicId: admin.clinicId, id: { in: formData.getAll("professionalIds").map(String) } }, select: { id: true } }),
  ]);
  const next = readBooking({
    onlineBooking: {
      enabled,
      minHoursAhead: Number(formData.get("minHoursAhead")),
      maxDaysAhead: Number(formData.get("maxDaysAhead")),
      stepMin: Number(formData.get("stepMin")),
      serviceIds: services.map((s) => s.id),
      professionalIds: professionals.map((p) => p.id),
      message: String(formData.get("message") ?? "").trim(),
    },
  });
  const base = clinic.settings && typeof clinic.settings === "object" && !Array.isArray(clinic.settings) ? (clinic.settings as Prisma.JsonObject) : {};
  await db.clinic.update({ where: { id: admin.clinicId }, data: { settings: { ...base, onlineBooking: next } as Prisma.InputJsonValue } });
  await audit({ clinicId: admin.clinicId, userId: admin.id, action: enabled ? "AGENDAMENTO_ONLINE_LIGADO" : "AGENDAMENTO_ONLINE_SALVO", entity: "Clinic", entityId: admin.clinicId });
  revalidatePath("/configuracoes/agendamento");
  redirect(`/configuracoes/agendamento?ok=${encodeURIComponent("Configurações salvas.")}`);
}

// ---- Página pública: marcar consulta ----

export async function bookOnlineAction(formData: FormData) {
  const slug = String(formData.get("slug") ?? "");
  const serviceId = String(formData.get("serviceId") ?? "");
  const professionalId = String(formData.get("professionalId") ?? "");
  const date = String(formData.get("date") ?? "");
  const time = String(formData.get("time") ?? "");
  const back = (m: string): never =>
    redirect(`/p/${slug}/agendar?${new URLSearchParams({ servico: serviceId, prof: professionalId, data: date, hora: time, erro: m })}`);

  // Campo escondido: robôs preenchem, pessoas não.
  if (String(formData.get("website") ?? "")) redirect(`/p/${slug}/agendar`);

  const ip = await clientIp();
  const ipKey = `agendar|${ip}`;
  if (tooManyAttempts(ipKey, 6)) return back("Muitas tentativas em pouco tempo. Aguarde alguns minutos ou fale com a clínica.");
  registerFailure(ipKey, 60 * 60_000); // conta cada tentativa: no máximo 6 por hora por endereço

  const ctx = await loadBooking(slug);
  if (!ctx || !ctx.settings.enabled) redirect(`/p/${slug}`);
  const service = ctx.services.find((s) => s.id === serviceId);
  const prof = ctx.professionals.find((p) => p.id === professionalId);
  if (!service || !prof) return back("Escolha o serviço e o profissional de novo.");

  const fullName = String(formData.get("fullName") ?? "").trim().replace(/\s+/g, " ");
  const phone = normalizePhoneBR(String(formData.get("phone") ?? ""));
  const emailRaw = String(formData.get("email") ?? "").trim();
  const email = emailRaw ? normalizeEmail(emailRaw) : null;
  if (fullName.length < 5 || !fullName.includes(" ")) return back("Informe o nome completo.");
  if (!phone) return back("Informe um celular válido com DDD.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return back("E-mail inválido.");
  if (formData.get("consent") !== "on") return back("É preciso concordar com o uso dos dados para marcar a consulta.");

  // Confere de novo, no servidor, se o horário continua livre.
  const slots = await slotsFor({ professionalId: prof.id, windows: prof.availability, date, durationMin: service.durationMin, settings: ctx.settings });
  if (!slots.includes(time)) return back("Esse horário acabou de ser ocupado. Escolha outro.");
  const startsAt = parseLocal(date, time);
  if (!startsAt) return back("Horário inválido.");
  const endsAt = new Date(startsAt.getTime() + service.durationMin * 60_000);
  const clinicId = ctx.clinic.id;

  // Paciente já cadastrado (mesmo celular ou e-mail) ou novo cadastro.
  const existing = await db.patient.findFirst({
    where: { clinicId, status: "ATIVO", OR: [{ phoneE164: phone }, ...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : [])] },
    select: { id: true },
  });
  if (existing) {
    const future = await db.appointment.count({ where: { patientId: existing.id, source: "ONLINE", status: { in: ["AGENDADA", "CONFIRMADA"] }, startsAt: { gt: new Date() } } });
    if (future >= MAX_FUTURE_ONLINE) return back("Você já tem consultas marcadas pela internet. Para marcar mais, fale com a clínica.");
  }

  const optin = formData.get("whatsapp") === "on";
  let appointmentId = "";
  try {
    appointmentId = await db.$transaction(async (tx) => {
      // Trava simples contra dois pedidos no mesmo horário ao mesmo tempo.
      const clash = await tx.appointment.findFirst({
        where: { professionalId: prof.id, status: { in: ["AGENDADA", "CONFIRMADA", "COMPARECEU", "FALTOU"] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
        select: { id: true },
      });
      if (clash) throw new Error("OCUPADO");
      const patientId =
        existing?.id ??
        (
          await tx.patient.create({
            data: {
              clinicId,
              fullName,
              phoneE164: phone,
              email,
              source: "Agendamento online",
              consents: {
                create: [
                  { type: "TRATAMENTO_DADOS", version: CONSENT_VERSION, channel: "ONLINE" },
                  ...(optin ? [{ type: "WHATSAPP_OPTIN", version: CONSENT_VERSION, channel: "ONLINE" }] : []),
                ],
              },
            },
            select: { id: true },
          })
        ).id;
      const a = await tx.appointment.create({
        data: {
          clinicId,
          patientId,
          professionalId: prof.id,
          serviceId: service.id,
          startsAt,
          endsAt,
          status: "AGENDADA",
          source: "ONLINE",
          meetingUrl: service.modality === "ONLINE" ? prof.defaultMeetingUrl : null,
        },
        select: { id: true },
      });
      return a.id;
    });
  } catch (e) {
    if (e instanceof Error && e.message === "OCUPADO") return back("Esse horário acabou de ser ocupado. Escolha outro.");
    throw e;
  }

  await db.auditLog.create({ data: { clinicId, action: "CONSULTA_MARCADA_ONLINE", entity: "Appointment", entityId: appointmentId, ip } });
  redirect(`/p/${slug}/agendar/feito?${new URLSearchParams({ data: date, hora: time, servico: service.name, prof: prof.user.name })}`);
}

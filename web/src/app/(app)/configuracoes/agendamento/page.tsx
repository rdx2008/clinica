import Link from "next/link";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/session";
import { formatBRL } from "@/lib/money";
import { readBooking } from "@/lib/booking-core";
import { saveBookingSettingsAction } from "@/app/actions/booking";

export const dynamic = "force-dynamic";

const input = "rounded border bg-white px-3 py-2 text-sm";

export default async function OnlineBookingSettingsPage({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const user = await requireRole("ADMIN");
  const sp = await searchParams;
  const [clinic, services, professionals] = await Promise.all([
    db.clinic.findUniqueOrThrow({ where: { id: user.clinicId }, select: { settings: true, portalSlug: true } }),
    db.service.findMany({ where: { clinicId: user.clinicId }, orderBy: { name: "asc" } }),
    db.professional.findMany({ where: { clinicId: user.clinicId, user: { active: true } }, include: { user: { select: { name: true } }, _count: { select: { availability: true } } }, orderBy: { user: { name: "asc" } } }),
  ]);
  const s = readBooking(clinic.settings);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const publicUrl = clinic.portalSlug ? `https://${host}/p/${clinic.portalSlug}/agendar` : null;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link href="/configuracoes" className="text-xs text-zinc-500 underline">← Configurações</Link>
      <h1 className="text-2xl">Agendamento online</h1>
      <p className="text-sm text-zinc-600">
        O paciente escolhe o serviço, o profissional e um horário livre, informa nome e celular, e a consulta entra na agenda como <strong>Agendada</strong>.
        A recepção vê os agendamentos online no início do sistema. Só aparecem horários dentro dos horários de atendimento de cada profissional.
      </p>
      {sp.erro && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{sp.erro}</p>}
      {sp.ok && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{sp.ok}</p>}

      {s.enabled && publicUrl && (
        <p className="rounded-lg border bg-white p-3 text-sm">
          Endereço para divulgar: <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="break-all text-emerald-800 underline">{publicUrl}</a>
        </p>
      )}

      <form action={saveBookingSettingsAction} className="space-y-5 rounded border bg-white p-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="enabled" defaultChecked={s.enabled} /> Ligar o agendamento online
        </label>
        {!clinic.portalSlug && <p className="text-xs text-amber-700">Defina antes o endereço do portal em Configurações.</p>}

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Serviços que podem ser marcados</legend>
          {services.map((sv) => (
            <label key={sv.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="serviceIds" value={sv.id} defaultChecked={s.serviceIds.includes(sv.id)} />
              {sv.name} <span className="text-xs text-zinc-500">({sv.durationMin} min · {formatBRL(sv.priceCents)} · {sv.modality === "ONLINE" ? "online" : "presencial"})</span>
            </label>
          ))}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Profissionais que aparecem</legend>
          {professionals.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="professionalIds" value={p.id} defaultChecked={s.professionalIds.includes(p.id)} />
              {p.user.name}
              {p._count.availability === 0 && <span className="text-xs text-amber-700">sem horário de atendimento cadastrado (não aparece)</span>}
            </label>
          ))}
          <p className="text-xs text-zinc-500">Os horários de atendimento são cadastrados em Agenda → Horários de atendimento.</p>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm">Antecedência mínima (horas)<input name="minHoursAhead" type="number" min={0} max={168} defaultValue={s.minHoursAhead} className={`${input} mt-1 w-full`} /></label>
          <label className="block text-sm">Até quantos dias à frente<input name="maxDaysAhead" type="number" min={1} max={120} defaultValue={s.maxDaysAhead} className={`${input} mt-1 w-full`} /></label>
          <label className="block text-sm">Horários a cada
            <select name="stepMin" defaultValue={s.stepMin} className={`${input} mt-1 w-full`}>
              {[15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} min</option>)}
            </select>
          </label>
        </div>

        <label className="block text-sm">Aviso na página (opcional)
          <textarea name="message" rows={3} maxLength={500} defaultValue={s.message} placeholder="Ex.: Cancelamentos com até 24 h de antecedência. Primeira consulta: avaliação inicial." className={`${input} mt-1 w-full`} />
        </label>

        <button className="rounded bg-emerald-700 px-4 py-2 text-sm text-white">Salvar</button>
      </form>
    </div>
  );
}

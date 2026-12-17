import Link from "next/link";
import { notFound } from "next/navigation";
import { localDate, weekdayLabel } from "@/lib/agenda";
import { formatBRL } from "@/lib/money";
import { bookingDays } from "@/lib/booking-core";
import { loadBooking, slotsFor } from "@/lib/booking";
import { bookOnlineAction } from "@/app/actions/booking";

export const dynamic = "force-dynamic";

const pill = "rounded-lg border bg-white px-3 py-2 text-sm shadow-sm hover:border-emerald-600";
const pillOn = "rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-2 text-sm text-white";
const input = "mt-1 w-full rounded border bg-white px-3 py-2 text-sm";
const fmt = (d: string) => d.split("-").reverse().slice(0, 2).join("/");

export default async function PublicBookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ servico?: string; prof?: string; data?: string; hora?: string; erro?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const ctx = await loadBooking(slug);
  if (!ctx) notFound();
  if (!ctx.settings.enabled || ctx.services.length === 0 || ctx.professionals.length === 0) {
    return (
      <div className="space-y-3 rounded-2xl border bg-white p-6 shadow-sm">
        <h1 className="text-2xl">Agendar consulta</h1>
        <p className="text-sm text-zinc-600">O agendamento pela internet não está disponível no momento. Fale com a clínica{ctx.clinic.phone ? ` pelo ${ctx.clinic.phone}` : ""}.</p>
      </div>
    );
  }

  const service = ctx.services.find((s) => s.id === sp.servico) ?? (ctx.services.length === 1 ? ctx.services[0] : undefined);
  const prof = ctx.professionals.find((p) => p.id === sp.prof) ?? (ctx.professionals.length === 1 ? ctx.professionals[0] : undefined);
  const link = (q: Record<string, string | undefined>) => {
    const merged = { servico: service?.id, prof: prof?.id, data: sp.data, ...q };
    return `/p/${slug}/agendar?${new URLSearchParams(Object.entries(merged).filter((e): e is [string, string] => !!e[1]))}`;
  };

  // Dias com horário livre (para o serviço e profissional escolhidos).
  const days = bookingDays(localDate(new Date()), ctx.settings.maxDaysAhead);
  const openDays: string[] = [];
  if (service && prof) {
    const weekdays = new Set(prof.availability.map((w) => w.weekday));
    for (const d of days) {
      if (!weekdays.has(new Date(`${d}T12:00:00Z`).getUTCDay())) continue;
      const s = await slotsFor({ professionalId: prof.id, windows: prof.availability, date: d, durationMin: service.durationMin, settings: ctx.settings });
      if (s.length > 0) openDays.push(d);
      if (openDays.length >= 14) break;
    }
  }
  const date = sp.data && openDays.includes(sp.data) ? sp.data : undefined;
  const slots = service && prof && date ? await slotsFor({ professionalId: prof.id, windows: prof.availability, date, durationMin: service.durationMin, settings: ctx.settings }) : [];
  const time = sp.hora && slots.includes(sp.hora) ? sp.hora : undefined;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl">Agendar consulta</h1>
        <p className="text-sm text-zinc-600">Escolha o atendimento, o profissional e um horário livre.</p>
      </div>
      {sp.erro && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{sp.erro}</p>}
      {ctx.settings.message && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{ctx.settings.message}</p>}

      <section className="space-y-2">
        <h2 className="text-base">Atendimento</h2>
        <div className="flex flex-wrap gap-2">
          {ctx.services.map((s) => (
            <Link key={s.id} href={link({ servico: s.id, data: undefined })} className={service?.id === s.id ? pillOn : pill}>
              {s.name} · {s.durationMin} min · {formatBRL(s.priceCents)}{s.modality === "ONLINE" ? " · online" : ""}
            </Link>
          ))}
        </div>
      </section>

      {service && (
        <section className="space-y-2">
          <h2 className="text-base">Profissional</h2>
          <div className="flex flex-wrap gap-2">
            {ctx.professionals.map((p) => (
              <Link key={p.id} href={link({ prof: p.id, data: undefined })} className={prof?.id === p.id ? pillOn : pill}>
                {p.user.name}{p.specialty ? ` · ${p.specialty}` : ""}
              </Link>
            ))}
          </div>
        </section>
      )}

      {service && prof && (
        <section className="space-y-2">
          <h2 className="text-base">Dia</h2>
          {openDays.length === 0 ? (
            <p className="text-sm text-zinc-500">Sem horários livres nos próximos dias. Fale com a clínica ou escolha outro profissional.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {openDays.map((d) => (
                <Link key={d} href={link({ data: d })} className={date === d ? pillOn : pill}>
                  {weekdayLabel(d).slice(0, 3)} {fmt(d)}
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      {date && (
        <section className="space-y-2">
          <h2 className="text-base">Horário</h2>
          <div className="flex flex-wrap gap-2">
            {slots.map((t) => (
              <Link key={t} href={`${link({})}&hora=${t}#dados`} className={time === t ? pillOn : pill}>{t}</Link>
            ))}
          </div>
        </section>
      )}

      {service && prof && date && time && (
        <form id="dados" action={bookOnlineAction} className="space-y-3 rounded-2xl border bg-white p-5 shadow-sm">
          <h2 className="text-base">Seus dados</h2>
          <p className="text-sm text-zinc-700">
            {service.name} com <strong>{prof.user.name}</strong> em <strong>{weekdayLabel(date)}, {fmt(date)} às {time}</strong>.
          </p>
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="serviceId" value={service.id} />
          <input type="hidden" name="professionalId" value={prof.id} />
          <input type="hidden" name="date" value={date} />
          <input type="hidden" name="time" value={time} />
          <div aria-hidden="true" className="hidden">
            <label>Site<input name="website" tabIndex={-1} autoComplete="off" /></label>
          </div>
          <label className="block text-sm">Nome completo<input name="fullName" required minLength={5} maxLength={120} autoComplete="name" className={input} /></label>
          <label className="block text-sm">Celular com DDD<input name="phone" required inputMode="tel" autoComplete="tel" placeholder="(11) 98888-7777" className={input} /></label>
          <label className="block text-sm">E-mail (opcional, para acessar o portal)<input name="email" type="email" autoComplete="email" className={input} /></label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="consent" required className="mt-1" />
            Autorizo a clínica a usar estes dados para agendar e me atender, conforme a Lei Geral de Proteção de Dados.
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="whatsapp" className="mt-1" />
            Quero receber lembretes da consulta pelo WhatsApp.
          </label>
          <button className="w-full rounded bg-emerald-700 px-4 py-3 text-white">Confirmar agendamento</button>
        </form>
      )}
    </div>
  );
}

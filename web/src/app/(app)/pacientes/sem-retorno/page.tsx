import Link from "next/link";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/session";
import { formatPhoneBR } from "@/lib/br";
import { localDate } from "@/lib/agenda";
import { listDropouts } from "@/lib/dropout";

export const dynamic = "force-dynamic";

const OPTIONS = [30, 45, 60, 90];

export default async function NoReturnPage({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  const user = await requireRole("ADMIN", "RECEPCAO", "PROFISSIONAL");
  const sp = await searchParams;
  const days = OPTIONS.includes(Number(sp.dias)) ? Number(sp.dias) : 30;
  const prof = user.role === "PROFISSIONAL" ? await db.professional.findUnique({ where: { userId: user.id }, select: { id: true } }) : null;
  const rows = user.role === "PROFISSIONAL" && !prof ? [] : await listDropouts(user.clinicId, days, prof?.id);
  const isProf = user.role === "PROFISSIONAL";

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/pacientes" className="text-xs text-zinc-500 underline">← Pacientes</Link>
      <h1 className="text-2xl">Pacientes sem retorno</h1>
      <p className="text-sm text-zinc-600">
        {isProf ? "Seus pacientes" : "Pacientes"} que já vieram, não voltam há mais de {days} dias, não têm consulta marcada e não têm encerramento registrado.
        Vale entrar em contato ou registrar o encerramento do acompanhamento.
      </p>
      <div className="flex flex-wrap gap-1.5 text-xs">
        {OPTIONS.map((d) => (
          <Link key={d} href={`/pacientes/sem-retorno?dias=${d}`} className={`rounded-full border px-2.5 py-1 ${d === days ? "bg-zinc-800 text-white" : "bg-white"}`}>{d} dias</Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border bg-white p-4 text-sm text-zinc-500">Nenhum paciente nessa situação.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-white text-sm">
          {rows.map((r) => (
            <li key={r.patientId} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span>
                <Link href={`/pacientes/${r.patientId}`} className="font-medium underline">{r.fullName}</Link>
                <span className="block text-xs text-zinc-500">
                  última sessão em {localDate(r.lastAttended).split("-").reverse().join("/")} com {r.professionalName} · {r.sessions} sessão(ões)
                  {r.phoneE164 && !isProf ? ` · ${formatPhoneBR(r.phoneE164)}` : ""}
                </span>
              </span>
              <span className="flex gap-2">
                <Link href={`/agenda/novo?patient=${r.patientId}`} className="rounded border px-2 py-1 text-xs">Agendar</Link>
                {isProf && <Link href={`/pacientes/${r.patientId}/prontuario/novo?tipo=ENCERRAMENTO`} className="rounded border px-2 py-1 text-xs">Registrar encerramento</Link>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

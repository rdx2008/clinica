import { db } from "./db";

export type Dropout = {
  patientId: string;
  fullName: string;
  phoneE164: string | null;
  lastAttended: Date;
  professionalName: string;
  sessions: number;
};

// Pacientes que pararam de vir: compareceram ao menos uma vez, a última sessão foi há mais de `days` dias,
// não há consulta futura marcada e não há registro de encerramento depois da última sessão.
// Se `professionalId` vier, considera só o vínculo com esse profissional.
export async function listDropouts(clinicId: string, days: number, professionalId?: string): Promise<Dropout[]> {
  const cutoff = new Date(Date.now() - days * 24 * 3600_000);
  const scope = professionalId ? { professionalId } : {};

  const last = await db.appointment.groupBy({
    by: ["patientId"],
    where: { clinicId, status: "COMPARECEU", ...scope },
    _max: { startsAt: true },
    _count: { _all: true },
  });
  const stale = last.filter((l) => l._max.startsAt && l._max.startsAt < cutoff);
  if (stale.length === 0) return [];
  const ids = stale.map((s) => s.patientId);

  const [future, closures, patients, lastRows] = await Promise.all([
    db.appointment.findMany({ where: { clinicId, patientId: { in: ids }, status: { in: ["AGENDADA", "CONFIRMADA"] }, startsAt: { gt: new Date() }, ...scope }, select: { patientId: true }, distinct: ["patientId"] }),
    db.clinicalRecord.findMany({ where: { clinicId, patientId: { in: ids }, type: "ENCERRAMENTO", ...scope }, select: { patientId: true, createdAt: true } }),
    db.patient.findMany({ where: { clinicId, id: { in: ids }, status: "ATIVO" }, select: { id: true, fullName: true, phoneE164: true } }),
    db.appointment.findMany({
      where: { clinicId, patientId: { in: ids }, status: "COMPARECEU", ...scope },
      orderBy: { startsAt: "desc" },
      distinct: ["patientId"],
      select: { patientId: true, professional: { select: { user: { select: { name: true } } } } },
    }),
  ]);
  const hasFuture = new Set(future.map((f) => f.patientId));
  const profOf = new Map(lastRows.map((r) => [r.patientId, r.professional.user.name]));
  const byId = new Map(patients.map((p) => [p.id, p]));

  return stale
    .flatMap((s) => {
      const p = byId.get(s.patientId);
      const lastAt = s._max.startsAt!;
      if (!p || hasFuture.has(s.patientId)) return [];
      if (closures.some((c) => c.patientId === s.patientId && c.createdAt >= lastAt)) return [];
      return [{ patientId: p.id, fullName: p.fullName, phoneE164: p.phoneE164, lastAttended: lastAt, professionalName: profOf.get(s.patientId) ?? "", sessions: s._count._all }];
    })
    .sort((a, b) => b.lastAttended.getTime() - a.lastAttended.getTime());
}

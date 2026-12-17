import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function BookingDone({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ data?: string; hora?: string; servico?: string; prof?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const valid = sp.data && /^\d{4}-\d{2}-\d{2}$/.test(sp.data) && sp.hora && /^\d{2}:\d{2}$/.test(sp.hora);
  return (
    <div className="space-y-4 rounded-2xl border bg-white p-6 shadow-sm">
      <h1 className="text-2xl">Consulta agendada</h1>
      {valid && (
        <p className="text-sm text-zinc-700">
          {sp.servico?.slice(0, 80)} com <strong>{sp.prof?.slice(0, 80)}</strong> em <strong>{sp.data!.split("-").reverse().join("/")} às {sp.hora}</strong>.
        </p>
      )}
      <p className="text-sm text-zinc-600">A clínica pode entrar em contato para confirmar. Se precisar remarcar ou cancelar, fale com a clínica.</p>
      <Link href={`/p/${slug}`} className="inline-block rounded border px-4 py-2 text-sm">Ir para o portal</Link>
    </div>
  );
}

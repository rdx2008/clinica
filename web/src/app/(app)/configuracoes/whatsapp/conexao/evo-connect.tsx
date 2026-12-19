"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { evoConnectAction, evoStatusAction, type EvoConnectState } from "@/app/actions/whatsapp-evolution";

const initial: EvoConnectState = {};

export function EvoConnect({ defaultNumber }: { defaultNumber: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(evoConnectAction, initial);
  const [connected, setConnected] = useState(false);
  const waiting = !!(state.qr || state.pairingCode);

  // Enquanto o QR code ou o código está na tela, confere a conexão a cada 4 segundos.
  useEffect(() => {
    if (!waiting && state.state !== "open") return;
    let stop = false;
    const tick = async () => {
      const r = await evoStatusAction();
      if (stop) return;
      if (r.state === "open") {
        setConnected(true);
        router.refresh();
        return;
      }
      setTimeout(tick, 4000);
    };
    const t = setTimeout(tick, state.state === "open" ? 0 : 4000);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [waiting, state.state, router]);

  if (connected) return <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">WhatsApp conectado.</p>;

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-3">
        <label className="block text-sm">Número do WhatsApp da clínica (com DDD)
          <input name="number" inputMode="tel" defaultValue={defaultNumber} placeholder="(11) 98888-7777" className="mt-1 w-full rounded border px-3 py-2 text-sm" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button name="mode" value="qr" disabled={pending} className="rounded bg-emerald-700 px-4 py-2 text-sm text-white disabled:opacity-60">
            {pending ? "Gerando…" : "Gerar QR code"}
          </button>
          <button name="mode" value="code" disabled={pending} className="rounded border px-4 py-2 text-sm disabled:opacity-60">
            Gerar código de pareamento
          </button>
        </div>
        {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      </form>

      {state.qr && (
        <div className="space-y-2 rounded-xl border bg-white p-4 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={state.qr} alt="QR code para conectar o WhatsApp" className="mx-auto h-64 w-64" />
          <p className="text-sm text-zinc-600">No celular da clínica: WhatsApp → Aparelhos conectados → Conectar um aparelho, e aponte para o código. Ele expira em cerca de 1 minuto; se expirar, gere de novo.</p>
        </div>
      )}
      {state.pairingCode && (
        <div className="space-y-2 rounded-xl border bg-white p-4 text-center">
          <p className="text-3xl font-semibold tracking-[0.3em] tabular-nums">{state.pairingCode}</p>
          <p className="text-sm text-zinc-600">No celular da clínica: WhatsApp → Aparelhos conectados → Conectar um aparelho → Conectar com número de telefone, e digite este código.</p>
        </div>
      )}
      {waiting && <p className="text-xs text-zinc-500">Aguardando a conexão…</p>}
    </div>
  );
}

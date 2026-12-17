"use client";

import { useActionState } from "react";
import { summarizeSessionAction, type SummaryState } from "@/app/actions/clinical-ai";

const initial: SummaryState = {};

export function AiSummary({ appointmentId }: { appointmentId: string }) {
  const [state, action, pending] = useActionState(summarizeSessionAction, initial);
  return (
    <section className="space-y-2 rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base">Resumo antes da sessão</h2>
        <form action={action}>
          <input type="hidden" name="appointmentId" value={appointmentId} />
          <button disabled={pending} className="rounded border px-3 py-1.5 text-sm disabled:opacity-60">
            {pending ? "Gerando…" : state.text ? "Gerar de novo" : "Gerar resumo com IA"}
          </button>
        </form>
      </div>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state.text && <div className="whitespace-pre-wrap rounded bg-zinc-50 p-3 text-sm leading-relaxed">{state.text}</div>}
      <p className="text-xs text-zinc-500">
        Gerado a partir das suas últimas evoluções, metas, tarefas e escalas deste paciente, sem nome nem contato. É um apoio de leitura: confira no prontuário. O texto não é salvo.
      </p>
    </section>
  );
}

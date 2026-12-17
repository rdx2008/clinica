"use client";

import { useActionState, useState } from "react";
import { createRecordAction } from "@/app/actions/records";
import { draftEvolutionAction, type DraftState } from "@/app/actions/clinical-ai";

export type TemplateOption = { key: string; name: string; type: string; content: string; own?: boolean };

const input = "w-full rounded border px-3 py-2 text-sm";

export function RecordForm({
  patientId,
  typeLabels,
  appointments,
  templates,
  defaultAppointment,
  defaultType,
  max,
  aiEnabled,
}: {
  patientId: string;
  typeLabels: Record<string, string>;
  appointments: { id: string; label: string }[];
  templates: TemplateOption[];
  defaultAppointment: string;
  defaultType: string;
  max: number;
  aiEnabled: boolean;
}) {
  const [type, setType] = useState(defaultType);
  const [content, setContent] = useState("");
  // Rascunho com IA: o texto devolvido vai para o campo Conteúdo, para o profissional revisar.
  const [draft, draftAction, drafting] = useActionState(async (prev: DraftState, fd: FormData): Promise<DraftState> => {
    const r = await draftEvolutionAction(prev, fd);
    if (r.text && (!content.trim() || window.confirm("Substituir o texto atual pelo rascunho da IA?"))) {
      setContent(r.text);
      setType("EVOLUCAO");
    }
    return r;
  }, {});

  const applyTemplate = (key: string) => {
    const t = templates.find((x) => x.key === key);
    if (!t) return;
    if (content.trim() && !window.confirm("Substituir o texto atual pelo modelo?")) return;
    setType(t.type);
    setContent(t.content);
  };

  return (
    <div className="space-y-4">
    {aiEnabled && (
      <details className="rounded-xl border bg-white p-3 text-sm">
        <summary className="cursor-pointer font-medium">Organizar anotações com IA</summary>
        <form action={draftAction} className="mt-3 space-y-2">
          <input type="hidden" name="patientId" value={patientId} />
          <textarea name="notes" rows={6} maxLength={6000} placeholder="Tópicos rápidos da sessão: o que o paciente trouxe, o que você observou, o que foi feito, próximos passos." className={input} />
          <div className="flex flex-wrap items-center gap-2">
            <select name="format" defaultValue="SOAP" className="rounded border px-2 py-1.5 text-sm">
              <option value="SOAP">Formato SOAP</option>
              <option value="LIVRE">Formato livre</option>
            </select>
            <button disabled={drafting} className="rounded border px-3 py-1.5 text-sm disabled:opacity-60">{drafting ? "Organizando…" : "Gerar rascunho"}</button>
          </div>
          {draft.error && <p role="alert" className="text-sm text-red-700">{draft.error}</p>}
          <p className="text-xs text-zinc-500">A IA só organiza o que você escreveu, sem nome do paciente, e marca [completar] onde faltar informação. Revise antes de salvar: o registro é seu.</p>
        </form>
      </details>
    )}
    <form action={createRecordAction} className="space-y-3">
      <input type="hidden" name="patientId" value={patientId} />

      {templates.length > 0 && (
        <label className="block text-sm">Começar de um modelo (opcional)
          <select className={input} defaultValue="" onChange={(e) => applyTemplate(e.target.value)}>
            <option value="">Texto em branco</option>
            {templates.map((t) => (
              <option key={t.key} value={t.key}>{t.name}{t.own ? " (meu modelo)" : ""}</option>
            ))}
          </select>
        </label>
      )}

      <label className="block text-sm">Tipo
        <select name="type" value={type} onChange={(e) => setType(e.target.value)} className={input}>
          {Object.entries(typeLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label className="block text-sm">Atendimento relacionado (opcional)
        <select name="appointmentId" defaultValue={defaultAppointment} className={input}>
          <option value="">Nenhum</option>
          {appointments.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </label>
      <label className="block text-sm">Conteúdo
        <textarea name="content" required rows={16} maxLength={max} value={content} onChange={(e) => setContent(e.target.value)} className={input} />
      </label>
      <p className="text-xs text-zinc-500">Salvo como rascunho e criptografado. Depois de aprovado, o registro não pode mais ser alterado.</p>
      <button className="rounded bg-emerald-700 px-4 py-2 text-sm text-white">Salvar rascunho</button>
    </form>
    </div>
  );
}

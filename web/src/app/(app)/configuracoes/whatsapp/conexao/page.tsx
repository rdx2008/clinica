import Link from "next/link";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/session";
import { formatPhoneBR } from "@/lib/br";
import { evolutionConfigured } from "@/lib/evolution";
import { saveAccountAction } from "@/app/actions/whatsapp";
import { evoDisconnectAction } from "@/app/actions/whatsapp-evolution";
import { EvoConnect } from "./evo-connect";

export const dynamic = "force-dynamic";

const input = "w-full rounded border px-3 py-2 text-sm";

export default async function WhatsappConfig({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const user = await requireRole("ADMIN");
  const sp = await searchParams;
  const account = await db.waAccount.findFirst({ where: { clinicId: user.clinicId } });
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  const evoAvailable = evolutionConfigured();
  const usesMeta = account?.provider === "META" && !!account.tokenEnc;
  const evoConnected = account?.provider === "EVOLUTION" && account.status === "ATIVA";

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Link href="/configuracoes/whatsapp" className="text-xs text-zinc-500 underline">← WhatsApp</Link>
      <h1 className="text-2xl">Conexão do WhatsApp</h1>
      {sp.erro && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{sp.erro}</p>}
      {sp.ok && <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">Configuração salva.</p>}

      {evoAvailable && !usesMeta && (
        <section className="space-y-4 rounded border p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2>Conectar pelo celular</h2>
              <p className="text-sm text-zinc-600">Use o número que a clínica já tem. Basta ler o QR code ou digitar o código de pareamento no WhatsApp do celular.</p>
            </div>
            <span className={`rounded-full px-2.5 py-0.5 text-xs ${evoConnected ? "bg-green-100 text-green-800" : "bg-zinc-100 text-zinc-600"}`}>
              {evoConnected ? "Conectado" : account?.status === "CONECTANDO" ? "Aguardando conexão" : "Desconectado"}
            </span>
          </div>

          {evoConnected ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-zinc-50 p-3 text-sm">
              <span>Número conectado: <strong>{account?.evoNumber ? formatPhoneBR(account.evoNumber) : "—"}</strong></span>
              <form action={evoDisconnectAction}>
                <button className="rounded border px-3 py-1.5 text-sm text-red-700">Desconectar</button>
              </form>
            </div>
          ) : (
            <EvoConnect defaultNumber={account?.evoNumber ? formatPhoneBR(account.evoNumber) : ""} />
          )}

          <p className="rounded-lg border-l-4 border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            Esta conexão usa o WhatsApp Web, que não é a API oficial do WhatsApp. O sistema envia os lembretes um por vez, com intervalo entre eles e limite diário,
            só para pacientes que autorizaram, o que reduz bastante o risco, mas o WhatsApp pode restringir números que fogem do uso normal.
          </p>
        </section>
      )}

      <details className="rounded border p-5" open={usesMeta || !evoAvailable}>
        <summary className="cursor-pointer font-medium">API oficial da Meta (WhatsApp Business Platform)</summary>
        <div className="mt-4 space-y-4">
          <div className="space-y-1 text-sm">
            <p className="font-medium">No painel da Meta (WhatsApp → Configuração → Webhook)</p>
            <p>URL de callback: <code className="break-all">{proto}://{host}/api/whatsapp/webhook</code></p>
            <p>Token de verificação: o valor da variável <code>WHATSAPP_VERIFY_TOKEN</code> do servidor.</p>
            <p>Assine o campo <code>messages</code>. A variável <code>WHATSAPP_APP_SECRET</code> deve ser o segredo do aplicativo Meta.</p>
          </div>
          {account?.provider === "EVOLUTION" ? (
            <p className="text-sm text-zinc-600">A clínica está usando a conexão pelo celular. Desconecte antes de mudar para a API oficial.</p>
          ) : (
            <form action={saveAccountAction} className="space-y-3">
              <label className="block text-sm">ID do número de telefone (Phone number ID)
                <input name="phoneNumberId" required defaultValue={account?.phoneNumberId ?? ""} className={input} />
              </label>
              <label className="block text-sm">ID da conta WhatsApp Business (WABA ID)
                <input name="wabaId" required defaultValue={account?.wabaId ?? ""} className={input} />
              </label>
              <label className="block text-sm">Token de acesso permanente
                <input name="token" type="password" autoComplete="off" placeholder={account ? "Deixe em branco para manter o atual" : ""} className={input} />
              </label>
              <button className="rounded bg-emerald-700 px-4 py-2 text-sm text-white">Salvar</button>
              <p className="text-xs text-zinc-500">O token é guardado criptografado e nunca é exibido de novo.</p>
            </form>
          )}
        </div>
      </details>
    </div>
  );
}

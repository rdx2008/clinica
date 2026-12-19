import { test } from "node:test";
import assert from "node:assert/strict";
import { brazilVariants, instanceNameFor, parseEvolutionWebhook, toEvolutionNumber } from "../src/lib/evolution-core.ts";

test("nome da instância e número no formato da Evolution", () => {
  assert.equal(instanceNameFor("abc123"), "clinica-abc123");
  assert.equal(toEvolutionNumber("+55 (11) 98888-7777"), "5511988887777");
});

test("celular brasileiro com e sem o nono dígito", () => {
  assert.deepEqual(brazilVariants("5511988887777").sort(), ["551188887777", "5511988887777"].sort());
  assert.deepEqual(brazilVariants("551188887777").sort(), ["551188887777", "5511988887777"].sort());
  assert.deepEqual(brazilVariants("551133334444"), ["551133334444"]); // fixo: sem variação
});

test("mensagem de texto recebida", () => {
  const e = parseEvolutionWebhook({
    event: "messages.upsert",
    instance: "clinica-x",
    apikey: "TOKEN",
    data: { key: { remoteJid: "5511988887777@s.whatsapp.net", fromMe: false, id: "ABC" }, pushName: "Ana", message: { conversation: "1" }, messageType: "conversation", messageTimestamp: 1766150000 },
  });
  assert.ok(e);
  assert.equal(e.apikey, "TOKEN");
  assert.equal(e.messages.length, 1);
  assert.equal(e.messages[0].from, "5511988887777");
  assert.equal(e.messages[0].text, "1");
  assert.equal(e.messages[0].type, "text");
});

test("ignora mensagens enviadas pela própria clínica, grupos e status", () => {
  const base = { event: "messages.upsert", instance: "i" };
  assert.equal(parseEvolutionWebhook({ ...base, data: { key: { remoteJid: "5511988887777@s.whatsapp.net", fromMe: true, id: "1" }, message: { conversation: "oi" } } })!.messages.length, 0);
  assert.equal(parseEvolutionWebhook({ ...base, data: { key: { remoteJid: "1203630@g.us", fromMe: false, id: "2" }, message: { conversation: "oi" } } })!.messages.length, 0);
  assert.equal(parseEvolutionWebhook({ ...base, data: { key: { remoteJid: "status@broadcast", fromMe: false, id: "3" }, message: { conversation: "oi" } } })!.messages.length, 0);
});

test("endereço LID usa o telefone alternativo; mídia vira marcador", () => {
  const e = parseEvolutionWebhook({
    event: "MESSAGES_UPSERT",
    instance: "i",
    data: { key: { remoteJid: "123@lid", remoteJidAlt: "5511988887777@s.whatsapp.net", fromMe: false, id: "9" }, message: { imageMessage: {} }, messageType: "imageMessage" },
  });
  assert.equal(e!.messages[0].from, "5511988887777");
  assert.equal(e!.messages[0].text, "[imagem recebida]");
  assert.equal(e!.messages[0].type, "image");
});

test("atualização de conexão", () => {
  const e = parseEvolutionWebhook({ event: "connection.update", instance: "i", data: { state: "open", wuid: "5511988887777@s.whatsapp.net" } });
  assert.equal(e!.state, "open");
  assert.equal(e!.wuid, "5511988887777");
  assert.equal(parseEvolutionWebhook({}), null);
});

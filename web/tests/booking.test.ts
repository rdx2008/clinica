import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingDays, freeSlots, readBooking } from "../src/lib/booking-core.ts";

// 2026-12-21 é segunda-feira (weekday 1).
const MON = "2026-12-21";
const windows = [{ weekday: 1, startTime: "09:00", endTime: "12:00" }];
const early = new Date("2026-01-01T00:00:00Z");

test("horários dentro da janela, sem passar do fim", () => {
  const s = freeSlots({ date: MON, windows, busy: [], durationMin: 50, stepMin: 30, notBefore: early });
  assert.deepEqual(s, ["09:00", "09:30", "10:00", "10:30", "11:00"]);
});

test("consulta ou bloqueio tira os horários que se sobrepõem", () => {
  // 10:00–10:50 local = 13:00–13:50 UTC
  const busy = [{ start: new Date("2026-12-21T13:00:00Z"), end: new Date("2026-12-21T13:50:00Z") }];
  const s = freeSlots({ date: MON, windows, busy, durationMin: 50, stepMin: 30, notBefore: early });
  assert.deepEqual(s, ["09:00", "11:00"]);
});

test("antecedência mínima", () => {
  // agora = 09:40 local (12:40 UTC): 09:00 e 09:30 ficam de fora
  const s = freeSlots({ date: MON, windows, busy: [], durationMin: 50, stepMin: 30, notBefore: new Date("2026-12-21T12:40:00Z") });
  assert.deepEqual(s, ["10:00", "10:30", "11:00"]);
});

test("dia sem janela não tem horário", () => {
  assert.deepEqual(freeSlots({ date: "2026-12-22", windows, busy: [], durationMin: 50, stepMin: 30, notBefore: early }), []);
});

test("configuração lida com valores seguros", () => {
  const b = readBooking({ onlineBooking: { enabled: true, minHoursAhead: 999, stepMin: 7, serviceIds: ["a", 3], maxDaysAhead: "15" } });
  assert.equal(b.enabled, true);
  assert.equal(b.minHoursAhead, 168);
  assert.equal(b.stepMin, 30);
  assert.deepEqual(b.serviceIds, ["a"]);
  assert.equal(b.maxDaysAhead, 15);
  assert.equal(readBooking(null).enabled, false);
});

test("dias oferecidos", () => {
  const d = bookingDays("2026-12-30", 3);
  assert.deepEqual(d, ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
});

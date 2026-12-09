import { integration } from "./integration";
import { lookupFood, assessPortion, validBarcode } from "./nutrition";
import { availableSlots, listProfessionals } from "./ambatufit";
import { activityGuidance, checkInjury } from "./health-guidance";

const fetchMock = jest.fn();
const original = globalThis.fetch;
beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});
afterAll(() => {
  globalThis.fetch = original;
});
function reply(envelope: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce({
    ok: status < 300,
    status,
    headers: { get: () => null },
    json: async () => envelope,
  });
}
const signal = new AbortController().signal;
test("barcode and generic food unwrap the gateway envelope and respect mass/volume", async () => {
  const data = {
    name: "Produk uji",
    basis: "VOLUME",
    nutrientsPer100: { protein: 0 },
    serving: { unit: "ml", quantity: 180 },
  };
  reply({ data });
  expect(await lookupFood("123456789012", true, signal)).toMatchObject({
    protein: 0,
    unit: "ml",
    quantity: 180,
  });
  expect(fetchMock.mock.calls[0][1]).toMatchObject({
    method: "GET",
    credentials: "omit",
    headers: { Accept: "application/json" },
  });
  expect(fetchMock.mock.calls[0][1].headers).toEqual({
    Accept: "application/json",
  });
  reply({ data: { ...data, basis: "MASS" } });
  expect(await lookupFood("Mi kocok", false, signal)).toMatchObject({
    unit: "g",
    quantity: 100,
  });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    query: "Mi kocok",
  });
  expect(validBarcode("12345678")).toBe(false);
});
test("portion assessment uses the selected quantity and rejects missing protein", async () => {
  reply({
    data: { portion: { quantity: 30, unit: "g" }, values: { protein: 1.89 } },
  });
  expect(await assessPortion("3017620422003", 30, "g", signal)).toBe(1.89);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    barcode: "3017620422003",
    portion: { quantity: 30, unit: "g" },
    preferences: [],
  });
  reply({
    data: { portion: { quantity: 30, unit: "g" }, values: { protein: null } },
  });
  await expect(
    assessPortion("3017620422003", 30, "g", signal),
  ).rejects.toThrow();
});
test("directory and slots use the gateway without a partner login", async () => {
  reply({
    data: {
      items: [
        {
          id: "doc",
          display_name: "Dokter uji",
          description: "",
          specialty: "doctor",
          is_active: true,
        },
      ],
    },
  });
  expect(await listProfessionals()).toHaveLength(1);
  const slot = {
    professional_id: "doc",
    is_available: true,
    starts_at: "2099-05-02T01:00:00Z",
    ends_at: "2099-05-02T01:30:00Z",
  };
  reply({
    data: {
      items: [
        slot,
        { ...slot, is_available: false },
        { ...slot, professional_id: "other" },
      ],
    },
  });
  expect(await availableSlots("doc")).toEqual([slot]);
});
test("health guidance suppresses general activity when injury gate is missing", async () => {
  reply({ data: { safety_status: "clear", items: [], disclaimer: "Panduan" } });
  await expect(activityGuidance(true, signal)).rejects.toThrow("pembatasan");
  reply({
    data: {
      safety_status: "caution_injury_reported",
      items: [{ title: "a", readiness: "ready", injury_safe: false }],
      disclaimer: "Panduan",
    },
  });
  expect((await activityGuidance(true, signal)).items).toHaveLength(0);
  reply({
    data: {
      urgency_level: "urgent",
      summary: "Ringkasan",
      safety_message: "Pesan",
      recommended_actions: [],
      when_to_seek_urgent_care: [],
      disclaimer: "Panduan",
    },
  });
  expect((await checkInjury("Keluhan uji", signal)).urgent).toBe(true);
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
    complaint: "Keluhan uji",
  });
});
test("surfaces gateway error codes and request IDs without accepting missing data", async () => {
  reply({ error: { code: "RATE_LIMITED" }, meta: { request_id: "req" } }, 429);
  await expect(integration("/professionals")).rejects.toMatchObject({
    status: 429,
    code: "RATE_LIMITED",
    requestId: "req",
  });
  reply({ meta: {} });
  await expect(integration("/professionals")).rejects.toThrow(
    "tidak memuat data",
  );
});

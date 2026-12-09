import { integration, record } from "./integration";
export type Professional = {
  id: string;
  display_name: string;
  specialty: string;
  description: string;
  is_active: boolean;
};
type Slot = {
  professional_id: string;
  starts_at: string;
  ends_at: string;
  is_available: boolean;
};

export async function listProfessionals(
  signal?: AbortSignal,
): Promise<Professional[]> {
  const data = await integration("/professionals", undefined, signal);
  if (
    !record(data) ||
    !Array.isArray(data.items) ||
    !data.items.every(
      (p: Professional) =>
        p &&
        typeof p.id === "string" &&
        typeof p.display_name === "string" &&
        typeof p.specialty === "string" &&
        typeof p.description === "string" &&
        typeof p.is_active === "boolean",
    )
  )
    throw new Error("Format direktori AmbatuFit tidak sesuai.");
  return data.items.filter((p: Professional) => p.is_active);
}
export async function availableSlots(
  id: string,
  signal?: AbortSignal,
): Promise<Slot[]> {
  const data = await integration(
    "/professionals/" + encodeURIComponent(id) + "/slots",
    undefined,
    signal,
  );
  if (!record(data) || !Array.isArray(data.items))
    throw new Error("Format jadwal tidak sesuai.");
  return data.items
    .filter(
      (s: Slot) =>
        s?.professional_id === id &&
        s.is_available === true &&
        Date.parse(s.starts_at) > Date.now() &&
        Date.parse(s.ends_at) > Date.parse(s.starts_at),
    )
    .sort(
      (a: Slot, b: Slot) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
    );
}

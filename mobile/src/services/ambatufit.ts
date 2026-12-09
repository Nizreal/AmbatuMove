import { Platform } from "react-native";

const base =
  __DEV__ && Platform.OS === "web"
    ? "/__dev_proxy/ambatufit"
    : "https://ambatufit.stei.fun/api/v1";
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

async function read(path: string, init?: RequestInit) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(base + path, {
      ...init,
      signal: controller.signal,
    });
    if ([401, 403].includes(response.status))
      throw new Error("Masuk dengan akun AmbatuFit Anda untuk melihat jadwal.");
    if (!response.ok)
      throw new Error(
        "AmbatuFit belum dapat diakses (HTTP " + response.status + ").",
      );
    return await response.json();
  } catch (error) {
    if (error instanceof TypeError || controller.signal.aborted)
      throw new Error("Koneksi ke AmbatuFit terputus. Silakan coba lagi.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function listProfessionals(): Promise<Professional[]> {
  const data = await read("/professionals");
  if (
    !Array.isArray(data?.items) ||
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
export async function fitLogin(
  email: string,
  password: string,
): Promise<string> {
  const data = await read("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.trim(), password }),
  });
  if (typeof data?.access_token !== "string" || !data.access_token)
    throw new Error("Sesi AmbatuFit belum tersedia.");
  return data.access_token;
}
export async function availableSlots(
  id: string,
  token: string,
): Promise<Slot[]> {
  const data = await read(
    "/professionals/" + encodeURIComponent(id) + "/slots",
    { headers: { Authorization: "Bearer " + token } },
  );
  if (!Array.isArray(data?.items))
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

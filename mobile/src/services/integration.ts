const origin = (
  process.env.EXPO_PUBLIC_INTEGRATION_API_URL?.trim() ||
  "https://integration.nizreal.my.id"
).replace(/\/+$/, "");

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export class IntegrationError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}
export async function integration(
  path: string,
  body?: object,
  signal?: AbortSignal,
): Promise<unknown> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, 15000);
  try {
    const response = await fetch(origin + "/api/v1" + path, {
      method: body === undefined ? "GET" : "POST",
      headers:
        body === undefined
          ? { Accept: "application/json" }
          : { Accept: "application/json", "Content-Type": "application/json" },
      credentials: "omit",
      signal: controller.signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const envelope: unknown = await response.json().catch(() => null);
    const meta =
      record(envelope) && record(envelope.meta) ? envelope.meta : null;
    const id =
      response.headers.get("X-Request-ID") ||
      (typeof meta?.request_id === "string" ? meta.request_id : undefined);
    if (!response.ok) {
      const err =
        record(envelope) && record(envelope.error) ? envelope.error : null;
      const messages: Record<number, string> = {
        401: "Akses gateway ke layanan mitra ditolak.",
        403: "Akses gateway ke layanan mitra ditolak.",
        404: "Data tidak ditemukan.",
        422: "Pilihan atau masukan belum dapat diproses. Periksa kembali.",
        429: "Terlalu banyak permintaan. Tunggu sebentar sebelum mencoba lagi.",
        502: "Layanan mitra sedang tidak tersedia. Coba lagi nanti.",
        504: "Layanan mitra terlalu lama merespons. Coba lagi.",
      };
      throw new IntegrationError(
        messages[response.status] ??
          (response.status >= 500
            ? "Layanan mitra sedang tidak tersedia. Coba lagi nanti."
            : "Permintaan ke layanan mitra gagal."),
        response.status,
        typeof err?.code === "string" ? err.code : undefined,
        id,
      );
    }
    if (!record(envelope) || envelope.data == null)
      throw new IntegrationError(
        "Respons gateway tidak memuat data.",
        response.status,
        undefined,
        id,
      );
    return envelope.data;
  } catch (e) {
    if (e instanceof IntegrationError) throw e;
    throw new IntegrationError(
      controller.signal.aborted
        ? "Permintaan terhenti atau melewati batas waktu."
        : "Gateway tidak dapat dijangkau. Periksa koneksi Anda.",
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : "Permintaan belum berhasil.";
}

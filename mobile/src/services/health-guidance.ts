import { integration, record } from "./integration";
function requiredText(v: unknown): string {
  if (typeof v !== "string" || !v.trim())
    throw new Error("Informasi panduan AmbatuFit belum lengkap.");
  return v;
}
function strings(v: unknown): string[] {
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string"))
    throw new Error("Format petunjuk AmbatuFit tidak sesuai.");
  return v;
}
export async function activityGuidance(injury: boolean, signal: AbortSignal) {
  const d = await integration(
    "/health/recommendations/physical-activity" +
      (injury ? "?has_injury=true" : ""),
    undefined,
    signal,
  );
  if (
    !record(d) ||
    !Array.isArray(d.items) ||
    !["clear", "caution_injury_reported"].includes(String(d.safety_status))
  )
    throw new Error("Status keamanan aktivitas belum tersedia.");
  if (injury && d.safety_status !== "caution_injury_reported")
    throw new Error(
      "AmbatuFit belum mengonfirmasi pembatasan untuk cedera. Lihat tenaga profesional.",
    );
  const restricted = injury || d.safety_status === "caution_injury_reported";
  const items = d.items
    .filter(
      (x) =>
        record(x) &&
        x.readiness === "ready" &&
        (!restricted || x.injury_safe === true),
    )
    .map((x) => ({
      title: requiredText(x.title),
      description: requiredText(x.description),
      precautions: strings(x.precautions),
    }));
  return {
    items,
    notice: typeof d.safety_notice === "string" ? d.safety_notice : "",
    disclaimer: requiredText(d.disclaimer),
    consult: restricted || d.consultation_recommended === true,
  };
}
export async function checkInjury(complaint: string, signal: AbortSignal) {
  const d = await integration("/health/injury-check", { complaint }, signal);
  if (
    !record(d) ||
    !["urgent", "review_recommended", "self_care"].includes(
      String(d.urgency_level),
    ) ||
    !Array.isArray(d.recommended_actions)
  )
    throw new Error(
      "Hasil pemeriksaan AmbatuFit belum lengkap. Anda dapat menghubungi tenaga profesional.",
    );
  return {
    summary: requiredText(d.summary),
    urgent: d.urgency_level === "urgent",
    safety: requiredText(d.safety_message),
    actions: d.recommended_actions.map((x) => {
      if (!record(x))
        throw new Error("Format tindakan AmbatuFit tidak sesuai.");
      return {
        title: requiredText(x.title),
        instruction: requiredText(x.instruction),
      };
    }),
    alerts: strings(d.when_to_seek_urgent_care),
    disclaimer: requiredText(d.disclaimer),
  };
}

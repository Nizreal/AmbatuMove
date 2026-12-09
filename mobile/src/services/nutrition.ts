import { integration, record } from "./integration";

export const validBarcode = (code: string) => /^\d{12,13}$/.test(code);
const nutrient = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
export function parseFood(data: unknown) {
  if (
    !record(data) ||
    typeof data.name !== "string" ||
    !data.name.trim() ||
    data.basisKnown === false ||
    (data.basis !== "MASS" && data.basis !== "VOLUME") ||
    !record(data.nutrientsPer100) ||
    !nutrient(data.nutrientsPer100.protein)
  )
    throw new Error(
      "Data protein atau satuan belum lengkap. Gunakan label kemasan.",
    );
  const unit = data.basis === "MASS" ? "g" : "ml";
  const serving = data.serving;
  return {
    name: data.name,
    protein: data.nutrientsPer100.protein,
    unit,
    quantity:
      record(serving) &&
      serving.unit === unit &&
      nutrient(serving.quantity) &&
      serving.quantity > 0
        ? serving.quantity
        : 100,
    stale: data.isStale === true,
  };
}
export async function lookupFood(
  value: string,
  barcode: boolean,
  signal: AbortSignal,
) {
  if (barcode && !validBarcode(value))
    throw new Error("Gunakan barcode UPC-A atau EAN-13 (12 atau 13 angka).");
  return parseFood(
    await (barcode
      ? integration(
          "/nutrition/products/barcode/" + encodeURIComponent(value),
          undefined,
          signal,
        )
      : integration(
          "/nutrition/products/generic-estimate",
          { query: value },
          signal,
        )),
  );
}
export async function assessPortion(
  barcode: string,
  quantity: number,
  unit: string,
  signal: AbortSignal,
) {
  const data = await integration(
    "/nutrition/assessment/product",
    { barcode, portion: { quantity, unit }, preferences: [] },
    signal,
  );
  if (
    !record(data) ||
    !record(data.values) ||
    !nutrient(data.values.protein) ||
    !record(data.portion) ||
    data.portion.quantity !== quantity ||
    data.portion.unit !== unit
  )
    throw new Error("Data protein untuk porsi ini belum tersedia.");
  return data.values.protein;
}

import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Button, Input, Notice, Txt, styles } from "./ui";
import { assessPortion, lookupFood } from "../services/nutrition";
import { IntegrationError, errorMessage } from "../services/integration";

export function ProductLookup({
  barcode,
  onUse,
}: {
  barcode?: string;
  onUse: (name: string, grams: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [submitted, submitQuery] = useState("");
  const [attempt, retry] = useState(0);
  const [food, setFood] = useState<Awaited<
    ReturnType<typeof lookupFood>
  > | null>(null);
  const [error, setError] = useState("");
  const [quantity, setQuantity] = useState("");
  const [assessment, setAssessment] = useState<number | null>(null);
  const [assessing, setAssessing] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const value = barcode ?? submitted;
  useEffect(() => {
    const ctrl = new AbortController();
    if (value)
      void lookupFood(value, !!barcode, ctrl.signal)
        .then((result) => {
          if (!ctrl.signal.aborted) {
            setFood(result);
            setQuantity(String(result.quantity));
          }
        })
        .catch((e) => {
          if (!ctrl.signal.aborted)
            setError(
              e instanceof IntegrationError && e.status === 404
                ? "Makanan belum ditemukan. Anda dapat mencatat protein secara manual."
                : errorMessage(e),
            );
        });
    return () => {
      ctrl.abort();
      pending.current?.abort();
    };
  }, [value, barcode, attempt]);
  function search() {
    setFood(null);
    setError("");
    setAssessment(null);
    submitQuery(query.trim());
    retry((n) => n + 1);
  }
  const amount = Number(quantity.replace(",", "."));
  const valid = Number.isFinite(amount) && amount > 0;
  const grams = barcode
    ? assessment
    : food && valid
      ? Math.round(food.protein * amount) / 100
      : null;
  async function assess() {
    if (!food || !barcode || !valid || pending.current) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setAssessing(true);
    setError("");
    try {
      const result = await assessPortion(
        barcode,
        amount,
        food.unit,
        ctrl.signal,
      );
      if (!ctrl.signal.aborted) setAssessment(result);
    } catch (e) {
      if (!ctrl.signal.aborted) setError(errorMessage(e));
    } finally {
      pending.current = null;
      if (!ctrl.signal.aborted) setAssessing(false);
    }
  }
  return (
    <View style={styles.formSection}>
      {barcode ? (
        <Txt variant="label">Barcode {barcode}</Txt>
      ) : (
        <>
          <Input
            label="Cari estimasi makanan"
            placeholder="Contoh: mi kocok"
            value={query}
            onChangeText={(q) => {
              setQuery(q);
              submitQuery("");
              setFood(null);
              setAssessment(null);
              setError("");
            }}
          />
          <Button
            secondary
            title="Cari estimasi"
            disabled={!query.trim() || (!!value && !food && !error)}
            onPress={search}
          />
        </>
      )}
      {value && !food && !error ? (
        <Notice message="Mencari makanan di AmbatuNourish…" />
      ) : null}
      {food ? (
        <>
          <Txt variant="heading">{food.name}</Txt>
          {barcode ? null : (
            <Txt variant="small">
              Estimasi berdasarkan rata-rata kategori makanan.
            </Txt>
          )}
          {food.stale ? (
            <Txt variant="small">
              Data produk tersimpan di sumber. Periksa label kemasan bila
              berbeda.
            </Txt>
          ) : null}
          <Txt>
            {food.protein} g protein per 100 {food.unit}
          </Txt>
          <Input
            label={"Jumlah dikonsumsi (" + food.unit + ")"}
            keyboardType="decimal-pad"
            value={quantity}
            editable={!assessing}
            onChangeText={(q) => {
              setQuantity(q);
              setAssessment(null);
              setError("");
            }}
          />
          {barcode && grams === null ? (
            <Button
              title="Hitung protein porsi"
              busy={assessing}
              disabled={!valid}
              onPress={() => void assess()}
            />
          ) : null}
          {grams !== null && valid ? (
            <Button
              secondary
              title={"Gunakan " + grams + " g protein"}
              disabled={grams > 250}
              onPress={() => onUse(food.name, grams)}
            />
          ) : null}
          {grams !== null && grams > 250 ? (
            <Notice message="Porsi melebihi batas pencatatan 250 g protein." />
          ) : null}
        </>
      ) : null}
      {error ? (
        <>
          <Notice error message={error} />
          {!food && barcode ? (
            <Button secondary title="Coba lagi" onPress={search} />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

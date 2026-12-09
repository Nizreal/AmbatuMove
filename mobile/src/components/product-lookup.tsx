import { useState } from "react";
import { Platform, View } from "react-native";
import { Button, Input, Notice, Txt, styles } from "./ui";

const base =
  __DEV__ && Platform.OS === "web"
    ? "/__dev_proxy/ambatunourish"
    : "https://stb.stei.fun/api/v1";
async function request(path: string, init: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(base + path, {
      ...init,
      signal: controller.signal,
    });
    if (!response.ok)
      throw new Error(
        response.status === 401
          ? "Periksa akun AmbatuNourish Anda."
          : response.status === 404
            ? "Barcode belum ada di katalog."
            : "AmbatuNourish belum tersedia.",
      );
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
export function ProductLookup({
  barcode,
  onUse,
}: {
  barcode: string;
  onUse: (name: string, grams: number) => void;
}) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [quantity, setQuantity] = useState("100");
  const [product, setProduct] = useState<{
    name: string;
    unit: string;
    protein: number;
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function lookup() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const session = await request("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setPassword("");
      if (typeof session.token !== "string")
        throw new Error("Sesi AmbatuNourish tidak tersedia.");
      const p = await request(
        "/products/barcode/" + encodeURIComponent(barcode),
        { headers: { Authorization: "Bearer " + session.token } },
      );
      if (
        typeof p.name !== "string" ||
        !["MASS", "VOLUME"].includes(p.basis) ||
        p.basisKnown === false ||
        typeof p.nutrientsPer100?.protein !== "number" ||
        p.nutrientsPer100.protein < 0
      )
        throw new Error(
          "Data protein atau satuan produk belum lengkap. Gunakan label kemasan.",
        );
      const unit = p.basis === "MASS" ? "g" : "ml";
      setProduct({ name: p.name, unit, protein: p.nutrientsPer100.protein });
      if (p.serving?.unit === unit && p.serving.quantity > 0)
        setQuantity(String(p.serving.quantity));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Produk belum dapat dimuat.");
    } finally {
      setBusy(false);
    }
  }
  const amount = Number(quantity.replace(",", "."));
  const grams = product ? Math.round(product.protein * amount) / 100 : 0;
  return (
    <View style={styles.formSection}>
      <Txt variant="label">Barcode {barcode}</Txt>
      {product ? (
        <>
          <Txt variant="heading">{product.name}</Txt>
          <Txt>
            {product.protein} g protein per 100 {product.unit}
          </Txt>
          <Input
            label={"Jumlah dikonsumsi (" + product.unit + ")"}
            value={quantity}
            keyboardType="decimal-pad"
            onChangeText={setQuantity}
          />
          <Button
            secondary
            title={
              "Gunakan " + (Number.isFinite(grams) ? grams : 0) + " g protein"
            }
            disabled={!Number.isFinite(grams) || grams <= 0 || grams > 250}
            onPress={() => onUse(product.name, grams)}
          />
        </>
      ) : (
        <>
          <Input
            label="Email AmbatuNourish"
            value={email}
            autoCapitalize="none"
            onChangeText={setEmail}
          />
          <Input
            label="Kata sandi AmbatuNourish"
            value={password}
            secureTextEntry
            onChangeText={setPassword}
          />
          <Button
            secondary
            title="Cari produk di AmbatuNourish"
            disabled={!email.trim() || !password}
            busy={busy}
            onPress={() => void lookup()}
          />
        </>
      )}
      {error ? <Notice error message={error} /> : null}
    </View>
  );
}

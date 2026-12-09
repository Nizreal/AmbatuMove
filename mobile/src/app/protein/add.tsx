import { useState, useEffect, useRef } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Input, Notice, Screen, Txt } from "../../components/ui";
import { Alert } from "../../components/confirm";
import { ProductLookup } from "../../components/product-lookup";
import { useStore } from "../../hooks/store";
import { readDiary, changeDiary } from "../../services/calorie-log";
import { uid } from "../../domain/workout";
export default function AddMeal() {
  const { user } = useStore();
  const { barcode, id } = useLocalSearchParams<{
    barcode?: string;
    id?: string;
  }>();
  const [name, setName] = useState(""),
    [amount, setAmount] = useState(""),
    [error, fail] = useState(""),
    [ready, loaded] = useState(!id),
    [busy, wait] = useState(false),
    [search, show] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let live = true;
    if (id && user)
      void readDiary(user)
        .then((d) => {
          const meal = d.entries.find((e) => e.id === id);
          if (!meal) throw Error();
          if (live) {
            setName(meal.name);
            setAmount(String(meal.kcal));
            loaded(true);
          }
        })
        .catch(() => {
          if (live) fail("Catatan makanan tidak dapat dimuat.");
        });
    return () => {
      live = false;
    };
  }, [id, user]);
  async function save(remove = false) {
    if (!user || !ready || lock.current) return;
    const kcal = Number(amount.replace(",", "."));
    if (
      !remove &&
      (!name.trim() || !amount.trim() || !Number.isFinite(kcal) || kcal < 0)
    ) {
      fail("Isi nama makanan dan jumlah kalori yang valid.");
      return;
    }
    lock.current = true;
    wait(true);
    try {
      await changeDiary(user, (d) => ({
        ...d,
        entries: id
          ? remove
            ? d.entries.filter((e) => e.id !== id)
            : d.entries.map((e) =>
                e.id === id ? { ...e, name: name.trim(), kcal } : e,
              )
          : [
              {
                id: uid(),
                name: name.trim(),
                kcal,
                barcode,
                createdAt: new Date().toISOString(),
              },
              ...d.entries,
            ],
      }));
      router.dismissTo("/protein");
    } catch {
      fail("Perubahan belum tersimpan. Coba lagi.");
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <Screen>
      <Txt variant="title">
        {id
          ? "Edit makanan"
          : barcode
            ? "Makanan dari barcode"
            : "Tambah makanan"}
      </Txt>
      {!barcode && !id && (
        <Button
          secondary
          title={search ? "Tutup pencarian" : "Cari estimasi makanan"}
          onPress={() => show(!search)}
        />
      )}
      {barcode || search ? (
        <ProductLookup
          barcode={barcode}
          onUse={(n, k) => {
            setName(n);
            setAmount(String(k));
            show(false);
          }}
        />
      ) : null}
      <Input
        label="Nama makanan"
        value={name}
        editable={ready && !busy}
        onChangeText={setName}
      />
      <Input
        label="Kalori porsi yang dikonsumsi (kkal)"
        value={amount}
        editable={ready && !busy}
        keyboardType="decimal-pad"
        onChangeText={setAmount}
      />
      {!!error && <Notice error message={error} />}
      <Button
        title="Simpan asupan"
        busy={busy}
        disabled={!ready}
        onPress={() => void save()}
      />
      {!!id && (
        <Button
          secondary
          title="Hapus catatan"
          disabled={busy || !ready}
          onPress={() =>
            Alert.alert("Hapus catatan makanan?", name, [
              { text: "Batal", style: "cancel" },
              {
                text: "Hapus",
                style: "destructive",
                onPress: () => void save(true),
              },
            ])
          }
        />
      )}
    </Screen>
  );
}

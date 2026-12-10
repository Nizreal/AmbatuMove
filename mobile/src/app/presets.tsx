import {duration} from "../domain/duration";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Alert } from "../components/confirm";
import { Button, Input, Notice, Screen, Txt, styles } from "../components/ui";
import { useStore } from "../hooks/store";
import { featureStorage, WorkoutPreset } from "../services/user-features";
import { colors } from "../theme";

export default function Presets() {
  const s = useStore();
  const { create } = useLocalSearchParams<{
    create?: string;
  }>();
  const [formOpen, showForm] = useState(create === "1");
  const [editing, edit] = useState<WorkoutPreset | null>(null);
  const [name, setName] = useState("");
  const [items, setItems] = useState<WorkoutPreset[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  useFocusEffect(useCallback(() => {
    let alive = true;
    if (!s.user) return;
    void featureStorage
      .presets(s.user)
      .then((values) => {
        if (alive) setItems(values);
      })
      .catch(() => {
        if (alive) setError("Preferensi tersimpan belum dapat dimuat.");
      })
      .finally(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, [s.user]));
  async function save() {
    if (!s.user) return;
    if (!name.trim()) {
      setError("Masukkan nama preferensi.");
      return;
    }
    const value: WorkoutPreset = {
      id:
        editing?.id ??
        `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: name.trim().slice(0, 60),
      constraints: editing?.constraints ?? s.conditions,
      weekly: editing?.weekly,
      createdAt: new Date().toISOString(),
    };
    const next = [value, ...items.filter((i) => i.id !== value.id)];
    try {
      await featureStorage.setPresets(s.user, next);
      setItems(next);
      edit(null);
      showForm(false);
      setName("");
      setError("");
    } catch {
      setError("Preferensi belum tersimpan. Coba lagi.");
    }
  }
  async function remove(item: WorkoutPreset) {
    if (!s.user) return;
    Alert.alert("Hapus preferensi tersimpan?", item.name, [
      { text: "Batal", style: "cancel" },
      {
        text: "Hapus",
        style: "destructive",
        onPress: () => {
          const next = items.filter((value) => value.id !== item.id);
          void featureStorage
            .setPresets(s.user!, next)
            .then(() => setItems(next))
            .catch(() => setError("Preferensi belum terhapus. Coba lagi."));
        },
      },
    ]);
  }
  return (
    <Screen>
      <Txt variant="title">
        {formOpen
          ? editing
            ? "Ubah nama preset"
            : "Simpan preset"
          : "Preset tersimpan"}
      </Txt>
      {formOpen && (
        <View style={styles.formSection}>
          <Input
            label="Nama preset"
            value={name}
            onChangeText={setName}
            maxLength={60}
            placeholder="Contoh: latihan pagi di rumah"
          />
          <Button
            title={
              editing
                ? "Simpan perubahan"
                : "Simpan"
            }
            onPress={() => void save()}
            disabled={!ready || !name.trim()}
          />
          <Button
            secondary
            title="Batal"
            onPress={() => {
              showForm(false);
              edit(null);
              setName("");
              setError("");
            }}
          />
        </View>
      )}
      {!!error && <Notice error message={error} />}
      {!ready && <Notice message="Memuat preferensi…" />}
      {!formOpen && [true, false].map(isWeekly => {
        const group = items.filter(item => !!item.weekly === isWeekly);
        return <View key={String(isWeekly)} style={styles.formSection}>
          <Txt variant="heading">{isWeekly ? "Preset mingguan" : "Preset rekomendasi"}</Txt>
          <Button secondary title={isWeekly ? "Buat preset mingguan" : "Buat preset rekomendasi"}
            onPress={() => isWeekly ? router.push({ pathname: "/weekly", params: { create: "1" } }) : router.push("/recommendation/form")} />
          {ready && !group.length && <Txt color={colors.muted}>Belum ada preset tersimpan.</Txt>}
          {group.map(item => (
        <View key={item.id} style={styles.card}>
          <Txt variant="heading">{item.name}</Txt>
          <Txt variant="small" color={colors.muted}>
            {item.constraints.goal} · {duration(60*item.constraints.durationMinutes)} ·{" "}
            {item.constraints.environment} · {item.constraints.experience}
          </Txt>
          <Txt variant="small">
            Alat: {item.constraints.equipment.join(", ") || "belum dipilih"}
          </Txt>
          <View style={styles.row}>
            <Button
              title="Gunakan"
              onPress={() => {
                s.setConditions(item.constraints);
                if (item.weekly)
                  router.push({
                    pathname: "/weekly",
                    params: { presetId: item.id },
                  });
                else router.push({
                  pathname: "/recommendation/form",
                  params: { mode: "review" },
                });
              }}
            />
            <Button
              secondary
              title="Ubah nama"
              onPress={() => {
                showForm(true);
                edit(item);
                setName(item.name);
              }}
            />
            <Button secondary title="Hapus" onPress={() => remove(item)} />
          </View>
        </View>
          ))}
        </View>;
      })}
    </Screen>
  );
}

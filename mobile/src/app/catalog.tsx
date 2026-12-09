import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Button,
  Chips,
  Input,
  Notice,
  Screen,
  Txt,
  styles,
} from "../components/ui";
import {
  ExerciseInfo,
  ExercisePhoto,
  FavoriteToggle,
} from "../components/exercise";
import { Exercise, itemFor, labels, validateItem } from "../domain/workout";
import { useStore } from "../hooks/store";
import {
  describeApiError,
  getExerciseAlternatives,
} from "../services/ambatumove";
import { colors, space } from "../theme";
export default function Catalog() {
  const s = useStore(),
    { swap, mode } = useLocalSearchParams<{ swap?: string; mode?: string }>(),
    [filtersOpen, setFiltersOpen] = useState(false),
    [query, setQuery] = useState(""),
    [muscle, setMuscle] = useState("full"),
    [equipment, setEquipment] = useState("all"),
    [selectedId, setSelectedId] = useState(""),
    [alternativeIds, setAlternativeIds] = useState<string[]>([]),
    [alternativesLoading, setAlternativesLoading] = useState(false),
    [alternativesError, setAlternativesError] = useState("");
  const insets = useSafeAreaInsets();
  const catalog = s.catalog;
  const index = swap === undefined ? null : Number(swap);
  const manual = mode === "manual" && index === null && s.plan?.source === "manual";
  const [sets, setSets] = useState("");
  const [target, setTarget] = useState("");
  const current = index !== null ? s.plan?.items[index] : null;
  const currentExercise = current?.exercise;
  const constraints = s.plan?.constraints;
  useEffect(() => {
    let alive = true;
    if (index === null || !currentExercise || !constraints) return;
    void Promise.resolve()
      .then(() => {
        if (!alive) return undefined;
        setAlternativesLoading(true);
        setAlternativesError("");
        return getExerciseAlternatives(currentExercise, constraints);
      })
      .then((ids) => {
        if (alive && ids) setAlternativeIds(ids);
      })
      .catch((error) => {
        if (alive) {
          setAlternativeIds([]);
          setAlternativesError(describeApiError(error));
        }
      })
      .finally(() => {
        if (alive) setAlternativesLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [currentExercise, index, constraints]);
  const candidates = useMemo(
    () =>
      index !== null
        ? catalog.filter((exercise) => alternativeIds.includes(exercise.id))
        : catalog,
    [index, catalog, alternativeIds],
  );
  const results = candidates.filter(
    (e) =>
      (e.name + " " + labels[e.muscle])
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (muscle === "full" || e.muscle === muscle) &&
      (equipment === "all" ||
        (equipment === "none"
          ? e.equipment.length === 0
          : e.equipment.includes(equipment))),
  );
  function choose(e: Exercise) {
    const p = s.plan;
    if (!p) return;
    const item = itemFor(e, p.constraints);
    const localItems = p.items.map(
      ({ backendItemId: _backendItemId, ...old }) => old,
    );
    if (index !== null) {
      const updated = {
        ...p,
        backendWorkoutId: null,
        backendVersion: undefined,
        items: localItems.map((old, i) =>
          i === index
            ? {
                ...item,
                sets: old.sets,
                rest: old.rest,
                target:
                  old.exercise.timed === e.timed ? old.target : item.target,
              }
            : old,
        ),
      };
      s.setPlan(updated);
    } else if (manual) {
      if (localItems.some((old) => old.exercise.id === e.id)) return;
      const configured = { ...item, sets: Number(sets), target: Number(target) };
      if (!validateItem(configured)) return;
      s.setPlan({
        ...p,
        backendWorkoutId: null,
        backendVersion: undefined,
        items: [...localItems, configured],
      });
    }
    router.back();
  }
  if (index !== null && current) {
    const selected = results.find((e) => e.id === selectedId);
    return (
      <Screen
        footer={
          <Button
            title="Simpan perubahan"
            disabled={!selected}
            onPress={() => selected && choose(selected)}
          />
        }
      >
        <Txt variant="title">Ganti gerakan</Txt>
        <Notice
          message={`Pilih pengganti dengan fokus ${(labels[current.exercise.muscle] ?? current.exercise.muscle).toLowerCase()} yang sama dan sesuai kondisi latihan.`}
        />
        {alternativesLoading && (
          <Notice message="Mencari alternatif dari AmbatuMove…" />
        )}
        {!!alternativesError && (
          <Notice
            error
            message={`Alternatif belum tersedia. ${alternativesError}`}
          />
        )}
        <View style={styles.planCard}>
          <Txt variant="small" color={colors.primary}>
            Gerakan saat ini
          </Txt>
          <View style={styles.planRow}>
            <ExercisePhoto exercise={current.exercise} compact />
            <View style={{ flex: 1 }}>
              <Txt variant="exercise">{current.exercise.name}</Txt>
              <Txt variant="small">
                Fokus: {labels[current.exercise.muscle]}
              </Txt>
            </View>
          </View>
        </View>
        <Txt variant="label">Pilih gerakan alternatif</Txt>
        <Chips
          values={[
            "all",
            ...new Set(
              candidates.flatMap((item) =>
                item.equipment.length ? item.equipment : ["none"],
              ),
            ),
          ]}
          names={{ ...labels, all: "Semua alat", none: "Tanpa alat" }}
          selected={equipment}
          onSelect={(id) => {
            setEquipment(id);
            setSelectedId("");
          }}
        />
        {results.map((exercise) => {
          const active = selectedId === exercise.id;
          return (
            <Pressable
              key={exercise.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              onPress={() => setSelectedId(exercise.id)}
              style={({ pressed }) => [
                styles.alternativeRow,
                active && styles.alternativeSelected,
                pressed && { opacity: 0.8 },
              ]}
            >
              <ExercisePhoto exercise={exercise} compact />
              <View style={{ flex: 1, gap: 2 }}>
                <Txt variant="exercise">{exercise.name}</Txt>
                <Txt variant="small" color={colors.muted}>
                  Fokus: {labels[exercise.muscle]} · {labels[exercise.level]}
                </Txt>
                <Txt variant="small">
                  {exercise.equipment.length
                    ? exercise.equipment.map((e) => labels[e]).join(", ")
                    : "Tanpa alat"}
                </Txt>
              </View>
              <MaterialCommunityIcons
                name={active ? "radiobox-marked" : "radiobox-blank"}
                size={22}
                color={active ? colors.primary : colors.muted}
              />
            </Pressable>
          );
        })}
        {!alternativesLoading && !alternativesError && !results.length && (
          <Notice message="AmbatuMove tidak menemukan alternatif yang sesuai untuk kondisi ini." />
        )}
      </Screen>
    );
  }
  const configuring = manual && catalog.find((e) => e.id === selectedId);
  if (configuring) {
    const valid = validateItem({ ...itemFor(configuring), sets: Number(sets), target: Number(target) });
    return (
      <Screen footer={<Button title="Tambahkan ke latihan" disabled={!valid} onPress={() => choose(configuring)} />}>
        <Txt variant="title">Atur gerakan</Txt>
        <ExerciseInfo exercise={configuring} />
        <Input label="Jumlah set (1–10)" keyboardType="number-pad" value={sets} onChangeText={(v) => setSets(v.replace(/[^0-9]/g, ""))} />
        <Input label={configuring.timed ? "Durasi per set (1–600 detik)" : "Repetisi per set (1–100)"} keyboardType="number-pad" value={target} onChangeText={(v) => setTarget(v.replace(/[^0-9]/g, ""))} />
        <Button secondary title="Pilih gerakan lain" onPress={() => setSelectedId("")} />
      </Screen>
    );
  }
  return (
    <FlatList
      style={styles.fill}
      contentContainerStyle={{
        width: "100%",
        alignSelf: "center",
        maxWidth: 540,
        padding: 20,
        paddingBottom: insets.bottom + space.xl,
        gap: 12,
      }}
      keyboardShouldPersistTaps="handled"
      data={results}
      keyExtractor={(e) => e.id}
      ListHeaderComponent={
        <View style={styles.group}>
          <Txt variant="title">
            {index === null ? "Temukan gerakan." : "Pilihan pengganti."}
          </Txt>
          <Txt>
            {index === null
              ? `${catalog.length} gerakan dari katalog AmbatuMove`
              : "Pilihan dari katalog AmbatuMove dengan fokus dan alat yang sesuai."}
          </Txt>
          {s.catalogLoading && <Notice message="Memuat katalog resmi…" />}
          {!!s.catalogError && <Notice error message={s.catalogError} />}
          {!!s.catalogError && catalog.length > 0 && (
            <Notice message="Data tersimpan dari sinkronisasi terakhir yang berhasil; daftar ini mungkin belum terbaru." />
          )}
          {!!s.catalogError && !s.catalogLoading && (
            <Button
              secondary
              title="Coba hubungkan ulang"
              onPress={() => void s.refreshCatalog()}
            />
          )}
          <Input
            label="Cari gerakan atau otot"
            value={query}
            onChangeText={setQuery}
          />
          <Button
            secondary
            title={
              filtersOpen
                ? "Tutup filter"
                : muscle !== "full" || equipment !== "all"
                  ? "Ubah filter aktif"
                  : "Filter otot dan alat"
            }
            onPress={() => setFiltersOpen(!filtersOpen)}
          />
          {index === null && filtersOpen && (
            <>
              <Chips
                values={[
                  "full",
                  ...Array.from(new Set(catalog.map((e) => e.muscle))),
                ]}
                selected={muscle}
                names={{ ...labels, full: "Semua otot" }}
                onSelect={setMuscle}
              />
              <Chips
                values={["all", ...s.equipment.map((item) => item.id)]}
                selected={equipment}
                names={{
                  ...labels,
                  ...Object.fromEntries(
                    s.equipment.map((item) => [item.id, item.label]),
                  ),
                  all: "Semua alat",
                }}
                onSelect={setEquipment}
              />
            </>
          )}
          <Txt variant="small">{results.length} pilihan ditemukan</Txt>
        </View>
      }
      ListEmptyComponent={
        <Notice message="Tidak ada gerakan yang cocok. Ubah pencarian atau kembali untuk mengubah kondisi." />
      }
      renderItem={({ item }) => {
        const added =
          index === null &&
          s.plan?.items.some((p) => p.exercise.id === item.id);
        return (
          <View style={styles.card}>
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={"Lihat panduan " + item.name}
                onPress={() =>
                  router.push({
                    pathname: "/exercise/[id]",
                    params: { id: item.id },
                  })
                }
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  minHeight: 68,
                }}
              >
                <ExercisePhoto exercise={item} compact />
                <View style={{ flex: 1 }}>
                  <ExerciseInfo exercise={item} />
                </View>
              </Pressable>
              <FavoriteToggle exercise={item} />
            </View>
            {manual && (
              <Button
                title={added ? "Sudah ditambahkan" : "Tambahkan gerakan"}
                disabled={added || !s.plan}
                onPress={() => { setSets(""); setTarget(""); setSelectedId(item.id); }}
              />
            )}
          </View>
        );
      }}
    />
  );
}

import { Reveal, Fill } from "../../components/motion";
import { duration } from "../../domain/duration";
import { useEffect, useState, useRef } from "react";
import { ActivityIndicator, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  Input,
  Button,
  OptionRow,
  Chips,
  Notice,
  Screen,
  SectionTitle,
  Txt,
  styles,
} from "../../components/ui";
import { useStore } from "../../hooks/store";
import { labels, validateConstraints } from "../../domain/workout";
import {
  ApiError,
  EquipmentOption,
  describeApiError,
  generateWorkout,
  getGymEquipment,
  saveFitnessPreferences,
} from "../../services/ambatumove";
import { colors } from "../../theme";

export default function Form() {
  const s = useStore();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const weekly = mode === "weekly";
  const c = s.conditions;
  const [hours, setHours] = useState(
    String(Math.floor(c.durationMinutes / 60)),
  );
  const [minutes, setMinutes] = useState(String(c.durationMinutes % 60));
  const total = Number(hours) * 60 + Number(minutes);
  const valid =
    /^\d*$/.test(hours) &&
    /^\d*$/.test(minutes) &&
    Number(minutes) < 60 &&
    total >= 5 &&
    total <= 180;
  const [direction, setDirection] = useState(1);
  const steps = [
    "Tujuan",
    ...(c.goal === "cardio" ? [] : ["Fokus"]),
    "Durasi",
    "Lokasi",
    "Alat",
    "Tinjau",
  ];
  const [step, setStep] = useState(() => mode === "review" ? steps.length - 1 : 0);
  const current = steps[step];
  function advance() {
    if (current === "Durasi") {
      if (!valid) {
        setError("Pilih total 5–180 menit, dengan kolom menit antara 0 dan 59.");
        return;
      }
      set({ durationMinutes: total });
    }
    if (current === "Fokus" && specific && mainFocus.includes(c.focus)) {
      setError("Pilih kelompok otot untuk melanjutkan.");
      return;
    }
    if (
      current === "Alat" &&
      c.equipmentSource === "gym_inventory" &&
      (inventory.gymId !== c.gymId ||
        inventory.error ||
        inventory.items.length === 0)
    ) {
      setError("Tunggu inventaris atau pilih alat sendiri.");
      return;
    }
    const invalid = current === "Lokasi" ? validateConstraints(c) : "";
    if (invalid) {
      setError(invalid);
      return;
    }
    setError("");
    setDirection(1);
    setStep(step + 1);
  }
  const { gyms, gymsLoading, gymsError, refreshGyms } = s;
  const { setConditions } = s;
  const generating = useRef(false);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [inventory, setInventory] = useState<{
    gymId: string;
    items: EquipmentOption[];
    error: string;
  }>({ gymId: "", items: [], error: "" });
  const set = (patch: Partial<typeof c>) => s.setConditions({ ...c, ...patch });

  useEffect(() => {
    let live = true;
    if (c.environment !== "gym" || !c.gymId)
      return () => {
        live = false;
      };
    void getGymEquipment(c.gymId)
      .then((items) => {
        if (!live) return;
        setInventory({ gymId: c.gymId!, items, error: "" });
        setConditions((previous) =>
          previous.gymId === c.gymId &&
          previous.environment === "gym" &&
          previous.equipmentSource === "gym_inventory"
            ? { ...previous, equipment: items.map((item) => item.id) }
            : previous,
        );
      })
      .catch((e) => {
        if (live)
          setInventory({
            gymId: c.gymId!,
            items: [],
            error: describeApiError(e),
          });
      });
    return () => {
      live = false;
    };
  }, [c.environment, c.gymId, setConditions]);

  useEffect(() => {
    if (c.environment === "gym" && !gyms.length && !gymsLoading && !gymsError)
      void refreshGyms();
  }, [c.environment, gyms.length, gymsLoading, gymsError, refreshGyms]);

  async function generate() {
    if (generating.current) return;
    const invalid = validateConstraints(c);
    if (invalid) return setError(invalid);
    if (!s.catalog.length) {
      setError(
        s.catalogError || "Katalog AmbatuMove belum tersedia. Coba muat ulang.",
      );
      return;
    }
    generating.current = true;
    setBusy(true);
    setError("");
    try {
      s.setPlan(
        await s.withAuth(async (token) => {
          let preferenceWarning = "";
          try {
            await saveFitnessPreferences(token, c);
          } catch (preferenceError) {
            if (
              preferenceError instanceof ApiError &&
              preferenceError.kind === "authentication"
            )
              throw preferenceError;
            preferenceWarning =
              "Preferensi akun belum tersinkron. Rencana dibuat dari pilihan formulir ini.";
          }
          const generated = await generateWorkout(c, s.catalog, token);
          return preferenceWarning
            ? {
                ...generated,
                warnings: [...(generated.warnings ?? []), preferenceWarning],
              }
            : generated;
        }),
      );
      router.push("/recommendation/result");
    } catch (e) {
      if (e instanceof ApiError && e.code === "UNFEASIBLE_PLAN") {
        setUnavailable(true);
        setError(
          "Belum ada rencana yang memenuhi semua pilihan latihan saat ini. Pilihan Anda tetap tersimpan. Coba ubah durasi, fokus, atau alat yang tersedia.",
        );
      } else {
        setError(describeApiError(e));
      }
    } finally {
      generating.current = false;
      setBusy(false);
    }
  }

  const availableEquipment = s.equipment.map((item) => item.id);
  const inventoryItems = inventory.gymId === c.gymId ? inventory.items : [];
  const selectedInventory = inventoryItems.map((item) => item.id);
  const inventoryLoading =
    c.environment === "gym" && !!c.gymId && inventory.gymId !== c.gymId;
  const inventoryError = inventory.gymId === c.gymId ? inventory.error : "";
  const equipmentChoices =
    c.environment === "gym" &&
    c.equipmentSource === "gym_inventory" &&
    selectedInventory.length
      ? selectedInventory
      : availableEquipment;
  const equipmentLabels = Object.fromEntries(
    s.equipment.map((item) => [item.id, item.label]),
  );
  const focusNames = {
    full: "Seluruh tubuh",
    upper: "Tubuh atas",
    lower: "Tubuh bawah",
    core: "Inti tubuh",
    chest: "Dada",
    back: "Punggung",
    biceps: "Biseps",
    triceps: "Triseps",
    shoulders: "Bahu",
    quadriceps: "Paha depan",
    hamstrings: "Paha belakang",
    glutes: "Gluteus",
    calves: "Betis",
    forearms: "Lengan bawah",
  };

  const mainFocus = ["full", "upper", "lower", "core"];
  const [equipmentOpen, setEquipmentOpen] = useState(
    c.equipment.some((id) => id !== "bodyweight"),
  );
  const [specific, setSpecific] = useState(!mainFocus.includes(c.focus));
  if (busy)
    return (
      <Screen>
        <View
          accessibilityLiveRegion="polite"
          style={{ paddingVertical: 128, gap: 16, alignItems: "center" }}
        >
          <ActivityIndicator color={colors.primary} />
          <Txt variant="title">Menyiapkan latihanmu</Txt>
          <Txt color={colors.muted}>
            Mencocokkan pilihanmu dengan katalog gerakan.
          </Txt>
        </View>
      </Screen>
    );
  if (unavailable)
    return (
      <Screen>
        <Txt variant="title">Belum ada latihan yang sesuai</Txt>
        <Notice message={error} />
        <Button
          title="Ubah preferensi"
          onPress={() => {
            setUnavailable(false);
            setError("");
            setDirection(-1);
            setStep(0);
          }}
        />
        <Button
          secondary
          title="Coach AI"
          onPress={() => router.push("/coach")}
        />
      </Screen>
    );
  return (
    <Screen
      footer={
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          {step > 0 ? (
            <Button
              secondary
              disabled={busy}
              title="Kembali"
              onPress={() => {
                setError("");
                setDirection(-1);
                setStep(step - 1);
              }}
            />
          ) : null}
          <View style={{ flex: 1 }}>
            <Button
              title={
                current === "Tinjau"
                  ? weekly
                    ? "Gunakan preferensi"
                    : "Buat rekomendasi"
                  : "Lanjut"
              }
              busy={busy}
              onPress={() =>
                current === "Tinjau"
                  ? weekly
                    ? router.back()
                    : void generate()
                  : advance()
              }
            />
          </View>
        </View>
      }
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Txt color={colors.muted}>
          Langkah {step + 1} dari {steps.length}
        </Txt>
        <Txt variant="label" color={colors.primary}>
          {Math.round((100 * (step + 1)) / steps.length)}%
        </Txt>
      </View>
      <View
        style={{ height: 6, backgroundColor: colors.border, borderRadius: 4 }}
      >
        <Fill value={(step + 1) / steps.length} color={colors.primary} />
      </View>
      <Reveal key={current} direction={direction} style={{ gap: 16 }}>
        {!!error && <Notice error message={error} />}
        {s.catalogLoading && (
          <Notice message="Memuat katalog gerakan AmbatuMove…" />
        )}
        {!!s.catalogError && <Notice error message={s.catalogError} />}
        {current === "Tujuan" ? (
          <>
            <Txt variant="title">Apa tujuan latihanmu?</Txt>
            <Txt color={colors.muted}>
              Pilih tujuan utama untuk sesi kali ini. Pilihan ini menentukan
              pertanyaan berikutnya.
            </Txt>
            {(["general", "strength", "cardio"] as const).map((goal) => (
              <OptionRow
                key={goal}
                label={labels[goal]}
                description={
                  {
                    general: "Latihan umum dan kebugaran tubuh",
                    strength: "Fokus membangun kekuatan otot",
                    cardio: "Fokus aktivitas daya tahan",
                  }[goal]
                }
                selected={c.goal === goal}
                onPress={() => {
                  if (goal === "cardio") setSpecific(false);
                  set(goal === "cardio" ? { goal, focus: "full" } : { goal });
                }}
              />
            ))}
          </>
        ) : null}
        {current === "Fokus" ? (
          <>
            <Txt variant="title">Bagian tubuh mana?</Txt>
            <Txt color={colors.muted}>
              Pilih area latihan. Pilih seluruh tubuh untuk latihan umum.
            </Txt>
            {(["full", "upper", "lower", "core", "specific"] as const).map(
              (focus) => (
                <OptionRow
                  key={focus}
                  label={
                    focus === "specific" ? "Otot tertentu" : focusNames[focus]
                  }
                  description={
                    {
                      full: "Latihan berbagai kelompok otot",
                      upper: "Dada, punggung, bahu, dan lengan",
                      lower: "Paha, gluteus, dan betis",
                      core: "Fokus otot core",
                      specific: "Pilih kelompok otot secara spesifik",
                    }[focus]
                  }
                  selected={specific ? focus === "specific" : focus === c.focus}
                  onPress={() => {
                    setSpecific(focus === "specific");
                    if (focus !== "specific") set({ focus });
                  }}
                />
              ),
            )}
            {specific && (
              <Reveal>
                <Chips
                  values={Object.keys(focusNames).filter(
                    (k) => !mainFocus.includes(k),
                  )}
                  names={focusNames}
                  selected={c.focus}
                  onSelect={(focus) => {
                    setError("");
                    set({ focus });
                  }}
                />
              </Reveal>
            )}
          </>
        ) : null}
        {current === "Durasi" ? (
          <>
            <Txt variant="title">Berapa lama waktumu?</Txt>
            <Txt color={colors.muted}>
              Atur durasi sesi dan tingkat pengalaman.
            </Txt>
            <View style={styles.formSection}>
              <SectionTitle>Durasi latihan</SectionTitle>
              <Txt variant="stat">
                {valid
                  ? String(Number(hours)).padStart(2, "0") +
                    ":" +
                    String(Number(minutes)).padStart(2, "0")
                  : "—"}
              </Txt>
              <View style={{ flexDirection: "row", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Jam"
                    keyboardType="number-pad"
                    value={hours}
                    onChangeText={setHours}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Menit"
                    keyboardType="number-pad"
                    value={minutes}
                    onChangeText={setMinutes}
                  />
                </View>
              </View>
              <Txt variant="small">
                Total 5–180 menit. Isi kolom menit dengan 0–59.
              </Txt>
            </View>
            <SectionTitle>Pengalaman latihan</SectionTitle>
            {(["beginner", "intermediate", "advanced"] as const).map(
              (experience) => (
                <OptionRow
                  key={experience}
                  label={labels[experience]}
                  description={
                    {
                      beginner: "Baru mulai atau kembali berlatih",
                      intermediate: "Sudah terbiasa berlatih",
                      advanced: "Berpengalaman dengan latihan",
                    }[experience]
                  }
                  selected={c.experience === experience}
                  onPress={() => set({ experience })}
                />
              ),
            )}
          </>
        ) : null}
        {current === "Lokasi" ? (
          <>
            <View style={styles.formSection}>
              <Txt variant="title">Di mana kamu berlatih?</Txt>
              <Txt color={colors.muted}>
                Lokasi membantu memilih gerakan dan alat yang sesuai.
              </Txt>
              {(["home", "gym", "indoor", "outdoor"] as const).map(
                (environment) => (
                  <OptionRow
                    key={environment}
                    selected={environment === c.environment}
                    label={
                      {
                        home: "Rumah",
                        gym: "Gym",
                        indoor: "Dalam ruangan",
                        outdoor: "Luar ruangan",
                      }[environment]
                    }
                    description={
                      {
                        home: "Latihan di rumah",
                        gym: "Gunakan fasilitas gym pilihan",
                        indoor: "Latihan di dalam ruangan",
                        outdoor: "Latihan di area terbuka",
                      }[environment]
                    }
                    onPress={() => {
                      if (environment === c.environment) return;
                      setEquipmentOpen(false);
                      set({
                        environment,
                        gymId: undefined,
                        unregisteredGym: false,
                        assumedEquipment: false,
                        equipment: environment === "gym" ? [] : ["bodyweight"],
                        equipmentSource: "explicit",
                      });
                    }}
                  />
                ),
              )}
            </View>
            {c.environment === "gym" && (
              <View style={styles.formSection}>
                <SectionTitle>Pilih gym</SectionTitle>
                <Button
                  secondary
                  title={
                    c.unregisteredGym
                      ? "Gym tidak terdaftar dipilih"
                      : "Gym saya tidak terdaftar"
                  }
                  onPress={() =>
                    set({
                      gymId: undefined,
                      unregisteredGym: true,
                      assumedEquipment: false,
                      equipmentSource: "explicit",
                      equipment: [],
                    })
                  }
                />
                {s.gymsLoading && <Notice message="Memuat direktori gym…" />}
                {!!s.gymsError && <Notice error message={s.gymsError} />}
                {!s.gymsLoading && !s.gyms.length && (
                  <Button
                    secondary
                    title="Muat daftar gym"
                    onPress={() => void s.refreshGyms()}
                  />
                )}
                {!!s.gyms.length && (
                  <Chips
                    values={s.gyms.map((gym) => gym.id)}
                    selected={c.gymId ?? ""}
                    names={Object.fromEntries(
                      s.gyms.map((gym) => [gym.id, gym.name]),
                    )}
                    onSelect={(gymId) =>
                      set({
                        gymId,
                        unregisteredGym: false,
                        assumedEquipment: false,
                        equipment: [],
                        equipmentSource: "gym_inventory",
                      })
                    }
                  />
                )}
                {!!c.gymId && (
                  <Txt variant="small" color={colors.muted}>
                    Status data:{" "}
                    {s.gyms.find((gym) => gym.id === c.gymId)
                      ?.verificationStatus ?? "belum diverifikasi"}
                  </Txt>
                )}
                {!!c.gymId && (
                  <>
                    {inventoryLoading && (
                      <Notice message="Memuat inventaris gym…" />
                    )}
                    {!!inventoryError && (
                      <Notice
                        error
                        message={`Inventaris gym belum bisa dimuat. ${inventoryError} Pilih alat secara manual.`}
                      />
                    )}
                    {!inventoryLoading &&
                      !inventoryError &&
                      selectedInventory.length === 0 && (
                        <Notice message="Gym ini belum memiliki inventaris alat yang tercatat. Pilih alat secara manual agar rekomendasi tetap sesuai." />
                      )}
                  </>
                )}
              </View>
            )}
          </>
        ) : null}
        {current === "Alat" ? (
          <>
            <Txt variant="title">Apa yang tersedia?</Txt>
            <Txt color={colors.muted}>
              Pilih alat yang dapat digunakan saat latihan.
            </Txt>
            <View style={styles.formSection}>
              <SectionTitle>Alat tersedia</SectionTitle>
              {c.environment !== "gym" && (
                <>
                  <OptionRow
                    label="Tanpa alat"
                    description="Gunakan berat badan sendiri"
                    selected={!equipmentOpen}
                    onPress={() => {
                      setEquipmentOpen(false);
                      set({
                        equipment: ["bodyweight"],
                        equipmentSource: "explicit",
                      });
                    }}
                  />
                  <OptionRow
                    label="Pilih peralatan"
                    description="Pilih alat dari katalog yang tersedia"
                    selected={equipmentOpen}
                    onPress={() => setEquipmentOpen(true)}
                  />
                </>
              )}
              {c.environment === "gym" ? (
                <>
                  <Chips
                    values={[
                      "unknown",
                      ...(selectedInventory.length ? ["inventory"] : []),
                      "manual",
                    ]}
                    selected={
                      c.assumedEquipment
                        ? "unknown"
                        : c.equipmentSource === "gym_inventory"
                          ? "inventory"
                          : "manual"
                    }
                    names={{
                      unknown: "Saya tidak tahu",
                      inventory: "Pakai data gym",
                      manual: "Pilih sendiri",
                    }}
                    onSelect={(mode) =>
                      set({
                        assumedEquipment: mode === "unknown",
                        equipmentSource:
                          mode === "inventory" ? "gym_inventory" : "explicit",
                        equipment:
                          mode === "inventory"
                            ? selectedInventory
                            : mode === "unknown"
                              ? availableEquipment.filter((id) =>
                                  ["bodyweight", "dumbbell", "bench"].includes(
                                    id,
                                  ),
                                )
                              : [],
                      })
                    }
                  />
                  {c.assumedEquipment ? (
                    <Notice
                      message={
                        "Perkiraan alat belum terverifikasi: " +
                        (c.equipment
                          .map((id) => equipmentLabels[id])
                          .join(", ") || "tanpa alat")
                      }
                    />
                  ) : null}
                </>
              ) : null}
              {c.environment !== "gym" &&
              !equipmentOpen ? null : c.environment === "gym" &&
                c.equipmentSource === "gym_inventory" &&
                selectedInventory.length > 0 ? (
                <Txt variant="small" color={colors.muted}>
                  Rekomendasi menggunakan inventaris gym yang terdaftar.
                </Txt>
              ) : c.environment === "gym" &&
                c.equipmentSource === "gym_inventory" &&
                inventoryLoading ? (
                <Notice message="Tunggu sampai inventaris gym selesai dimuat." />
              ) : equipmentChoices.length ? (
                <Chips
                  values={equipmentChoices}
                  selected={c.equipment}
                  names={equipmentLabels}
                  onSelect={(id) =>
                    set({
                      equipmentSource: "explicit",
                      assumedEquipment: false,
                      equipment: c.equipment.includes(id)
                        ? c.equipment.filter((value) => value !== id)
                        : [
                            ...c.equipment.filter(
                              (value) => value !== "bodyweight",
                            ),
                            id,
                          ],
                    })
                  }
                />
              ) : (
                <Notice message="Daftar alat AmbatuMove sedang dimuat." />
              )}
            </View>
            <View style={styles.formSection}>
              <SectionTitle>Intensitas latihan</SectionTitle>
              {(["low", "moderate", "vigorous"] as const).map((intensity) => (
                <OptionRow
                  key={intensity}
                  label={
                    { low: "Ringan", moderate: "Sedang", vigorous: "Tinggi" }[
                      intensity
                    ]
                  }
                  description={
                    {
                      low: "Usaha ringan",
                      moderate: "Usaha terkontrol",
                      vigorous: "Usaha lebih menantang",
                    }[intensity]
                  }
                  selected={intensity === c.intensity}
                  onPress={() => set({ intensity })}
                />
              ))}
            </View>
          </>
        ) : null}
        {c.environment === "gym" && !!c.gymId && (
          <Notice message="Direktori gym berisi data fasilitas yang bisa belum terverifikasi. Periksa alat di lokasi sebelum latihan." />
        )}
        {current === "Tinjau" ? (
          <View style={styles.formSection}>
            <Txt variant="title">Siap buat rencana?</Txt>
            <Txt color={colors.muted}>
              Periksa pilihanmu sebelum mendapatkan rekomendasi.
            </Txt>
            {[
              ["Tujuan", labels[c.goal]],
              ...(c.goal === "cardio"
                ? []
                : [
                    [
                      "Fokus",
                      focusNames[c.focus as keyof typeof focusNames] ?? c.focus,
                    ],
                  ]),
              ["Durasi", duration(c.durationMinutes * 60)],
              ["Pengalaman", labels[c.experience]],
              [
                "Lokasi",
                {
                  gym: "Gym",
                  home: "Rumah",
                  indoor: "Dalam ruangan",
                  outdoor: "Luar ruangan",
                }[c.environment],
              ],

              [
                "Alat",
                c.equipment.map((id) => equipmentLabels[id] ?? id).join(", ") ||
                  "Tanpa alat",
              ],
              [
                "Intensitas",
                { low: "Ringan", moderate: "Sedang", vigorous: "Tinggi" }[
                  c.intensity
                ],
              ],
            ].map(([key, value]) => (
              <View
                key={key}
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  paddingVertical: 8,
                  gap: 16,
                  borderBottomWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Txt color={colors.muted}>{key}</Txt>
                <Txt variant="label" style={{ flex: 1, textAlign: "right" }}>
                  {value}
                </Txt>
              </View>
            ))}
            <Button
              secondary
              title="Simpan preset"
              onPress={() =>
                router.push({ pathname: "/presets", params: { create: "1" } })
              }
            />
            <Button
              secondary
              title="Tanya Coach AI"
              onPress={() => router.push("/coach")}
            />
          </View>
        ) : null}
      </Reveal>
    </Screen>
  );
}

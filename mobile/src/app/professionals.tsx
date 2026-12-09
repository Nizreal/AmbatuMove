import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { openApplication } from "expo-intent-launcher";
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
  availableSlots,
  fitLogin,
  listProfessionals,
  Professional,
} from "../services/ambatufit";
import { colors, space } from "../theme";

const names: Record<string, string> = {
  doctor: "Dokter",
  dietitian: "Ahli gizi",
};
function Booking() {
  const [error, setError] = useState("");
  if (Platform.OS !== "android")
    return (
      <Notice message="Untuk booking, buka aplikasi AmbatuFit di perangkat Android Anda." />
    );
  return (
    <View style={{ gap: space.sm }}>
      <Button
        title="Booking di AmbatuFit"
        onPress={async () => {
          try {
            await openApplication("id.ambatufit.app");
          } catch {
            setError(
              "AmbatuFit belum bisa dibuka. Pastikan aplikasinya terpasang.",
            );
          }
        }}
      />
      {error ? <Notice error message={error} /> : null}
    </View>
  );
}
function Schedule({ doctor }: { doctor: Professional }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [slots, setSlots] = useState<Awaited<
    ReturnType<typeof availableSlots>
  > | null>(null);
  async function load() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const token = await fitLogin(email, password);
      setPassword("");
      setSlots(await availableSlots(doctor.id, token));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Jadwal belum dapat dimuat.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.formSection}>
      <Txt variant="heading">{doctor.display_name}</Txt>
      <Txt variant="label">{names[doctor.specialty] ?? doctor.specialty}</Txt>
      <Txt>{doctor.description}</Txt>
      <Txt variant="heading">Jadwal konsultasi</Txt>
      {slots === null ? (
        <>
          <Txt color={colors.muted}>
            Masuk ke AmbatuFit untuk melihat jadwal dokter ini.
          </Txt>
          <Input
            label="Email AmbatuFit"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <Input
            label="Kata sandi AmbatuFit"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />
          <Button
            title="Lihat jadwal"
            busy={busy}
            disabled={!email.trim() || !password}
            onPress={() => void load()}
          />
        </>
      ) : slots.length ? (
        <>
          <Txt variant="small">Waktu lokal perangkat</Txt>
          {slots.map((s) => (
            <Txt key={s.professional_id + "/" + s.starts_at}>
              {new Date(s.starts_at).toLocaleString("id-ID")} –{" "}
              {new Date(s.ends_at).toLocaleTimeString("id-ID")}
            </Txt>
          ))}
        </>
      ) : (
        <Notice message="Belum ada jadwal konsultasi yang tersedia." />
      )}
      {error ? <Notice error message={error} /> : null}
      <Booking />
    </View>
  );
}
export default function Professionals() {
  const [attempt, retry] = useState(0);
  const [items, setItems] = useState<Professional[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("doctor");
  const [selected, select] = useState<Professional | null>(null);
  useEffect(() => {
    let current = true;
    void listProfessionals()
      .then((list) => {
        if (current) setItems(list);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [attempt]);
  const visible = items?.filter((p) => p.specialty === filter);
  const specialties = Array.from(
    new Set([...Object.keys(names), ...(items ?? []).map((p) => p.specialty)]),
  );
  return (
    <Screen>
      {selected ? (
        <>
          <Button
            secondary
            title="Kembali ke daftar"
            onPress={() => select(null)}
          />
          <Schedule key={selected.id} doctor={selected} />
        </>
      ) : (
        <>
          <Txt variant="title">Tenaga profesional</Txt>
          <Txt color={colors.muted}>
            Pilih tenaga profesional untuk melihat profil dan jadwal konsultasi
            di AmbatuFit.
          </Txt>
          <Chips
            values={specialties}
            selected={filter}
            names={names}
            onSelect={setFilter}
          />
          {error ? (
            <>
              <Notice error message={error} />
              <Button
                secondary
                title="Coba lagi"
                onPress={() => {
                  setError("");
                  retry((n) => n + 1);
                }}
              />
              <Booking />
            </>
          ) : !visible ? (
            <Notice message="Memuat direktori AmbatuFit…" />
          ) : visible.length ? (
            visible.map((p) => (
              <Button
                key={p.id}
                secondary
                title={
                  p.display_name + " · " + (names[p.specialty] ?? p.specialty)
                }
                onPress={() => select(p)}
              />
            ))
          ) : (
            <Notice message="Belum ada tenaga profesional aktif untuk pilihan ini." />
          )}
        </>
      )}
    </Screen>
  );
}

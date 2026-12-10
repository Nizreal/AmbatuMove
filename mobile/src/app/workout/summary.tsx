import { useState } from "react";
import { router } from "expo-router";
import { Button, Input, Notice, Screen } from "../../components/ui";
import { SessionSummary } from "../../components/session-summary";
import { ApiError, describeApiError } from "../../services/ambatumove";
import { hasSavedWorkout, manualMeasurement } from "../../domain/workout";
import { useStore } from "../../hooks/store";
export default function Summary() {
  const s = useStore(),
    [session] = useState(s.active),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [error, setError] = useState("");
  const [measures, setMeasures] = useState<Record<number, string>>({});
  const missingUnits = session && !hasSavedWorkout(session.plan)
    ? session.plan.items.flatMap((item, index) => {
        const timed = manualMeasurement(item) === "seconds";
        const completed = session.actual[index].filter((v) => v === "completed").length;
        return completed && timed !== item.exercise.timed ? [{ item, index, timed, completed }] : [];
      }) : [];
  const validMeasures = missingUnits.every(({ index, timed, completed }) => {
    const value = Number(measures[index]);
    return Number.isInteger(value) && value > 0 && value <= (timed ? Math.floor(86400 / completed) : 1000);
  });
  async function save() {
    if (!session || busy || saved || !validMeasures) return;
    setBusy(true);
    setError("");
    try {
      await s.save({ ...session, measuredTargets: Object.fromEntries(
        missingUnits.map(({ index }) => [index, Number(measures[index])])
      ) });
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof ApiError
        ? describeApiError(cause)
        : "Penyimpanan perangkat gagal. Periksa ruang kosong, lalu coba simpan lagi.");
    } finally {
      setBusy(false);
    }
  }
  if (!session?.finishedAt)
    return (
      <Screen>
        <Notice message="Belum ada hasil sesi untuk disimpan." />
        <Button title="Beranda" onPress={() => router.replace("/")} />
      </Screen>
    );
  return (
    <Screen>
      <SessionSummary session={session} />
      {!saved && missingUnits.map(({ item, index, timed }) => (
        <Input key={index} label={`${item.exercise.name} · ${timed ? "detik" : "repetisi"} aktual per set`}
          value={measures[index] ?? ""} keyboardType="number-pad"
          onChangeText={(value) => setMeasures((previous) => ({ ...previous, [index]: value.replace(/[^0-9]/g, "") }))} />
      ))}
      {!!error && <Notice error message={error} />}
      <Notice
        key={saved ? "saved" : "draft"}
        message={
          saved
            ? "Hasil workout tersimpan di akun AmbatuMove."
            : "Simpan hasil untuk mencatat sesi pada riwayat akun."
        }
      />
      {!saved ? (
        <Button
          title="Simpan hasil latihan"
          busy={busy}
          disabled={!validMeasures}
          onPress={() => void save()}
        />
      ) : (
        <>
          <Button
            title="Lihat riwayat"
            onPress={() => router.replace("/(tabs)/progress")}
          />
          <Button
            secondary
            title="Kembali ke beranda"
            onPress={() => router.replace("/")}
          />
        </>
      )}
    </Screen>
  );
}

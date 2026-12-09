import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Button, Input, Notice, Txt, styles } from "./ui";
import { activityGuidance, checkInjury } from "../services/health-guidance";
import { errorMessage } from "../services/integration";
import { colors } from "../theme";

export function HealthGuidance() {
  const [mode, setMode] = useState<"activity" | "check" | null>(null);
  const [complaint, setComplaint] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [activity, setActivity] = useState<Awaited<
    ReturnType<typeof activityGuidance>
  > | null>(null);
  const [result, setResult] = useState<Awaited<
    ReturnType<typeof checkInjury>
  > | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  function change(next: typeof mode) {
    pending.current?.abort();
    pending.current = null;
    setMode(next === mode ? null : next);
    setBusy(false);
    setError("");
    setActivity(null);
    setResult(null);
    setComplaint("");
  }
  async function request(injury = false) {
    if (!mode || pending.current) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setError("");
    setActivity(null);
    setResult(null);
    try {
      if (mode === "check") {
        const data = await checkInjury(complaint.trim(), ctrl.signal);
        if (!ctrl.signal.aborted) setResult(data);
      } else {
        const data = await activityGuidance(injury, ctrl.signal);
        if (!ctrl.signal.aborted) setActivity(data);
      }
    } catch (e) {
      if (!ctrl.signal.aborted) setError(errorMessage(e));
    } finally {
      if (!ctrl.signal.aborted) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <View style={styles.formSection}>
      <Txt variant="heading">Panduan AmbatuFit</Txt>
      <Button
        secondary
        title="Panduan aktivitas fisik"
        onPress={() => change("activity")}
      />
      {mode === "activity" ? (
        <>
          <Txt>Pilih kondisi Anda untuk meminta panduan dari AmbatuFit.</Txt>
          <Button
            secondary
            title="Aktivitas tanpa keluhan cedera"
            disabled={busy}
            onPress={() => void request(false)}
          />
          <Button
            secondary
            title="Aktivitas dengan keluhan cedera"
            disabled={busy}
            onPress={() => void request(true)}
          />
          {activity ? (
            <>
              {activity.notice ? <Notice message={activity.notice} /> : null}
              {activity.consult ? (
                <Txt>Lihat dokter dan jadwal untuk konsultasi.</Txt>
              ) : null}
              {activity.items.map((x) => (
                <View key={x.title} style={styles.card}>
                  <Txt variant="label">{x.title}</Txt>
                  <Txt>{x.description}</Txt>
                  {x.precautions.map((p) => (
                    <Txt key={p} variant="small">
                      {p}
                    </Txt>
                  ))}
                </View>
              ))}
              {!activity.items.length ? (
                <Notice message="Belum ada aktivitas yang sesuai dari AmbatuFit." />
              ) : null}
              <Txt variant="small">{activity.disclaimer}</Txt>
            </>
          ) : null}
        </>
      ) : null}
      <Button
        secondary
        title="Pemeriksaan awal keluhan olahraga"
        onPress={() => change("check")}
      />
      {mode === "check" ? (
        <>
          <Txt color={colors.muted}>
            Saat Anda menekan kirim, keluhan akan diproses oleh AmbatuFit.
            Hindari mencantumkan nama atau kontak.
          </Txt>
          <Input
            label="Keluhan saat atau setelah latihan"
            multiline
            maxLength={1000}
            editable={!busy}
            value={complaint}
            onChangeText={(v) => {
              setComplaint(v);
              setError("");
              setResult(null);
            }}
          />
          <Button
            title="Kirim keluhan ke AmbatuFit"
            disabled={complaint.trim().length < 2 || busy}
            onPress={() => void request()}
          />
          {result ? (
            <>
              <Txt variant="heading">
                {result.urgent
                  ? "Perlu pertolongan segera"
                  : "Hasil pemeriksaan awal"}
              </Txt>
              <Notice error={result.urgent} message={result.safety} />
              <Txt>{result.summary}</Txt>
              {result.actions.map((a) => (
                <View key={a.title} style={styles.group}>
                  <Txt variant="label">{a.title}</Txt>
                  <Txt>{a.instruction}</Txt>
                </View>
              ))}
              {result.alerts.length > 0 ? (
                <Txt variant="label">Kapan perlu pertolongan segera</Txt>
              ) : null}
              {result.alerts.map((a) => (
                <Txt key={a}>{a}</Txt>
              ))}
              <Txt variant="small">{result.disclaimer}</Txt>
            </>
          ) : null}
        </>
      ) : null}
      {busy ? <Notice message="Menghubungi AmbatuFit…" /> : null}
      {error ? <Notice error message={error} /> : null}
    </View>
  );
}

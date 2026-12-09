import {duration} from "../domain/duration";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { colors } from "../theme";
import { MotionPress, Reveal } from "../components/motion";
import { Button, Chips, Notice, Screen, Txt } from "../components/ui";
import { useStore } from "../hooks/store";
import { Constraints, labels } from "../domain/workout";
import {
  describeApiError,
  generateWeek,
  generateWorkout,
  mapGeneratedPlan,
  WeeklyProgram,
  WeeklyDay,
} from "../services/ambatumove";
const names = {
  monday: "Senin",
  tuesday: "Selasa",
  wednesday: "Rabu",
  thursday: "Kamis",
  friday: "Jumat",
  saturday: "Sabtu",
  sunday: "Minggu",
};
type Saved = {
  days: string[];
  conditions: Constraints;
  split?: string;
  program: WeeklyProgram;
};
export default function Weekly() {
  const s = useStore();
  const params = useLocalSearchParams<{ preset?: string }>();
  const [split, setSplit] = useState("auto");
  const splits: Record<string, string> = {
    auto: "Otomatis",
    full: "Full body",
    upperLower: "Upper / Lower",
    ppl: "Push / Pull / Legs",
    cardio: "Kardio",
  };
  const key = "@ambatumove/weekly/" + encodeURIComponent(s.user ?? "");
  const [days, pick] = useState(["monday", "wednesday", "friday"]);
  const [schedule, show] = useState<Saved | null>(null);
  const [busy, wait] = useState(false);
  const [ready, loaded] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    void AsyncStorage.getItem(key)
      .then((raw) => {
        if (live && params.preset) {
          const pref = JSON.parse(params.preset);
          if (
            Array.isArray(pref.days) &&
            pref.days.every((d: string) => d in names)
          ) {
            pick(pref.days);
            setSplit(pref.split);
            show(null);
            return;
          }
        }
        if (live && raw) {
          const value: Saved = JSON.parse(raw);
          show(value);
          pick(value.days);
          setSplit(value.split ?? "auto");
        }
      })
      .catch(() => {
        if (live) fail("Jadwal tersimpan belum dapat dibaca.");
      })
      .finally(() => {
        if (live) loaded(true);
      });
    return () => {
      live = false;
    };
  }, [key, params.preset]);
  async function generate(save: boolean) {
    if (!days.length || busy) return;
    wait(true);
    fail("");
    try {
      const conditions = save && schedule ? schedule.conditions : s.conditions;
      const selectedSplit = conditions.goal === "cardio" ? "cardio" : split;
      if (
        (selectedSplit === "ppl" && days.length < 3) ||
        (selectedSplit === "upperLower" && days.length < 2)
      )
        throw new Error("Jumlah hari latihan belum cukup untuk split ini.");
      if (selectedSplit !== "auto") {
        const date = new Date();
        let index = 0;
        const cycle =
          selectedSplit === "ppl"
            ? ["Push", "Pull", "Legs"]
            : selectedSplit === "upperLower"
              ? ["Upper", "Lower"]
              : [splits[selectedSplit]];
        const rows: WeeklyDay[] = Array.from({ length: 7 }, () => {
          const day = Object.keys(names)[(date.getDay() + 6) % 7];
          const training = days.includes(day);
          const row = {
            date: [
              date.getFullYear(),
              String(date.getMonth() + 1).padStart(2, "0"),
              String(date.getDate()).padStart(2, "0"),
            ].join("-"),
            day,
            kind: training ? "training" : "rest",
            focus: training ? cycle[index++ % cycle.length] : "",
            session: null,
          };
          date.setDate(date.getDate() + 1);
          return row;
        });
        const next = {
          conditions,
          days,
          split: selectedSplit,
          program: {
            id: null,
            saved: save,
            schedule: save && schedule ? schedule.program.schedule : rows,
          },
        };
        if (save) await AsyncStorage.setItem(key, JSON.stringify(next));
        show(next);
        return;
      }
      const program = await s.withAuth((t) =>
        generateWeek(
          conditions,
          days,
          t,
          save,
          save ? schedule?.program.generation?.seed : undefined,
        ),
      );
      const next = { days, conditions, program };
      show(next);
      if (save) await AsyncStorage.setItem(key, JSON.stringify(next));
    } catch (e) {
      fail(describeApiError(e));
    } finally {
      wait(false);
    }
  }
  async function open(day: WeeklyDay) {
    if (!schedule || busy) return;
    wait(true);
    try {
      const focusMap: Record<string, string> = {
        Push: "push",
        Pull: "pull",
        Legs: "lower",
        Upper: "upper",
        Lower: "lower",
      };
      const plan = !day.session
        ? await s.withAuth((token) =>
            generateWorkout(
              { ...schedule.conditions, focus: focusMap[day.focus] ?? "full" },
              s.catalog,
              token,
              { save: false },
            ),
          )
        : await mapGeneratedPlan(
            { ...day.session, saved: false },
            s.catalog,
            schedule.conditions,
            "/programs/generate",
          );
      s.setPlan({ ...plan, scheduleKey: day.date + "/" + day.focus });
      router.push("/recommendation/result");
    } catch (e) {
      fail(describeApiError(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Screen
      footer={
        schedule ? (
          schedule.program.saved ? (
            <Button
              title="Kembali ke beranda"
              onPress={() => router.navigate("/")}
            />
          ) : (
            <Button
              title="Simpan jadwal"
              busy={busy}
              onPress={() => void generate(true)}
            />
          )
        ) : (
          <Button
            title="Lihat jadwal"
            busy={busy}
            disabled={!days.length || !ready}
            onPress={() => void generate(false)}
          />
        )
      }
    >
      <Txt variant="title">
        {schedule
          ? schedule.program.saved
            ? "Jadwal latihanmu"
            : "Pratinjau jadwal"
          : "Atur jadwal latihan"}
      </Txt>
      {error ? <Notice error message={error} /> : null}
      {schedule ? (
        <Reveal
          key={schedule.program.saved ? "saved" : "preview"}
          style={{ gap: 16 }}
        >
          <Txt color={colors.muted}>
            {days.length} hari latihan · {duration(60*schedule.conditions.durationMinutes)} per sesi
            {schedule.program.saved
              ? schedule.split
                ? " · Tersimpan di perangkat"
                : " · Tersimpan di akun"
              : ""}
          </Txt>
          {schedule.program.schedule.map((d) => {
            const dayName = names[d.day as keyof typeof names] ?? d.day;
            const completed = s.history.some(
              (h) =>
                h.plan.scheduleKey === d.date + "/" + d.focus &&
                h.outcome === "completed",
            );
            return d.session || d.kind === "training" ? (
              <MotionPress
                key={d.date}
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void open(d)}
                style={{
                  minHeight: 60,
                  backgroundColor: colors.surface,
                  borderRadius: 12,
                  padding: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <Txt variant="label" color={colors.primary}>
                  {dayName}
                </Txt>
                <View style={{ flex: 1 }}>
                  <Txt variant="label">
                    {labels[d.focus] ?? d.focus ?? "Workout"}
                  </Txt>
                  <Txt variant="small" color={colors.muted}>
                    {d.date}
                    {completed ? " · Selesai" : ""}
                  </Txt>
                </View>
                <Txt color={colors.muted}>›</Txt>
              </MotionPress>
            ) : (
              <View
                key={d.date}
                style={{ flexDirection: "row", gap: 12, paddingHorizontal: 12 }}
              >
                <Txt variant="small">{dayName}</Txt>
                <Txt variant="small" color={colors.muted}>
                  Istirahat
                </Txt>
              </View>
            );
          })}
          <Button
            secondary
            title="Simpan preset mingguan"
            onPress={() => {
              s.setConditions(schedule.conditions);
              router.push({
                pathname: "/presets",
                params: {
                  weekly: JSON.stringify({
                    days,
                    split: schedule.split ?? "auto",
                  }),
                },
              });
            }}
          />
          <Button
            secondary
            disabled={busy}
            title="Ubah jadwal"
            onPress={() => {
              s.setConditions(schedule.conditions);
              show(null);
            }}
          />
        </Reveal>
      ) : (
        <>
          <Txt variant="heading">Hari latihan</Txt>
          <Chips
            values={Object.keys(names)}
            names={names}
            selected={days}
            onSelect={(d) =>
              pick(
                days.includes(d) ? days.filter((v) => d !== v) : [...days, d],
              )
            }
          />
          <Txt variant="heading">Tujuan latihan</Txt>
          <Chips
            values={["general", "strength", "cardio"] as const}
            names={labels}
            selected={s.conditions.goal}
            onSelect={(goal) =>
              s.setConditions((c) => ({
                ...c,
                goal,
                focus: goal === "cardio" ? "full" : c.focus,
              }))
            }
          />
          <Button
            secondary
            title="Atur preferensi sesi"
            onPress={() =>
              router.push({
                pathname: "/recommendation/form",
                params: { mode: "weekly" },
              })
            }
          />
          <Txt variant="heading">Pembagian sesi</Txt>
          {(s.conditions.goal === "cardio"
            ? ["cardio"]
            : ["auto", "full", "upperLower", "ppl"]
          ).map((key) => (
            <MotionPress
              key={key}
              accessibilityRole="button"
              accessibilityState={{
                selected:
                  key === (s.conditions.goal === "cardio" ? "cardio" : split),
              }}
              onPress={() => setSplit(key)}
              style={{
                minHeight: 52,
                padding: 14,
                borderRadius: 12,
                borderWidth: 1,
                borderColor:
                  key === (s.conditions.goal === "cardio" ? "cardio" : split)
                    ? colors.primary
                    : colors.border,
                backgroundColor:
                  key === (s.conditions.goal === "cardio" ? "cardio" : split)
                    ? colors.primarySoft
                    : colors.surface,
              }}
            >
              <Txt variant="label">{splits[key]}</Txt>
            </MotionPress>
          ))}

          <Txt>
            {duration(60*s.conditions.durationMinutes)} per sesi ·{" "}
            {labels[s.conditions.experience]}
          </Txt>
        </>
      )}
      <Button
        secondary
        title="Tanya Coach AI"
        onPress={() => router.push("/coach")}
      />
    </Screen>
  );
}

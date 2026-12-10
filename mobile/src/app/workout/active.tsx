import {duration} from "../../domain/duration";
import { Reveal, Fill } from "../../components/motion";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Alert } from "../../components/confirm";
import { Redirect, router, usePreventRemove } from "expo-router";
import { Button, Notice, Screen, Txt, styles } from "../../components/ui";
import { ExercisePhoto } from "../../components/exercise";
import { useStore } from "../../hooks/store";
import {
  CALORIE_REFERENCE_WEIGHT_KG,
  counts,
  estimatedCalories,
  finish,
  mark,
} from "../../domain/workout";
import { colors } from "../../theme";
export default function Active() {
  const s = useStore();
  const { active, setActive } = s;
  const session = active;
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      active?.actual.findIndex((row) =>
        row.some((status) => status === "pending"),
      ) ?? 0,
    ),
  );
  const [guideFor, setGuideFor] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [restRemaining, setRestRemaining] = useState(0);
  useEffect(() => {
    if (!session?.restUntil) return;
    const update = () => {
      const remaining = Math.max(
        0,
        Math.ceil((session.restUntil! - Date.now()) / 1000),
      );
      setRestRemaining(remaining);
      if (remaining === 0 && session.restUntil)
        setActive({ ...session, restUntil: undefined });
    };
    const initialTick = setTimeout(update, 0);
    const interval = setInterval(update, 1000);
    return () => {
      clearTimeout(initialTick);
      clearInterval(interval);
    };
  }, [session, setActive]);
  const disablePrevention = usePreventRemove(
    !!session && !session.finishedAt && !leaving,
    ({ repeat }) => {
      Alert.alert(
        "Tinggalkan sesi?",
        "Sesi tetap tersimpan dan bisa dilanjutkan dari beranda. Untuk mencatat hasil parsial, pilih Akhiri sesi.",
        [
          { text: "Tetap latihan", style: "cancel" },
          {
            text: "Simpan dan keluar",
            onPress: () => {
              setLeaving(true);
              repeat();
            },
          },
        ],
      );
    },
  );
  if (session?.finishedAt) return <Redirect href="/workout/summary" />;
  if (!session)
    return (
      <Screen>
        <Notice message="Tidak ada sesi aktif." />
        <Button
          title="Kembali ke beranda"
          onPress={() => router.replace("/")}
        />
      </Screen>
    );
  const current = Math.min(index, session.plan.items.length - 1),
    item = session.plan.items[current],
    actual = session.actual[current],
    stat = counts(session),
    movementCalories = estimatedCalories(
      item,
      actual.filter((status) => status === "completed").length,
    ),
    next = actual.findIndex((v) => v === "pending");
  function finishSession() {
    Alert.alert(
      "Akhiri sesi latihan?",
      stat.completed === stat.total
        ? `Semua ${stat.total} set selesai.`
        : session!.actual.flatMap((row, i) => {
            const remaining = row.flatMap((value, j) => value === "completed" ? [] : [j + 1]);
            return remaining.length ? [`${i + 1}. ${session!.plan.items[i].exercise.name} — set ${remaining.join(", ")} belum dilakukan`] : [];
          }).join("\n"),
      [
        { text: "Lanjut latihan", style: "cancel" },
        {
          text: "Lihat hasil",
          onPress: () => {
            setLeaving(true);
            disablePrevention();
            s.setActive(finish(session!));
            router.replace("/workout/summary");
          },
        },
      ],
    );
  }
  return (
    <Screen
      footer={
        <Button
          title={
            restRemaining > 0
              ? "Istirahat sebentar"
              : next < 0
                ? "Akhiri sesi"
                : `Selesaikan set ${next + 1}`
          }
          disabled={restRemaining > 0}
          onPress={() => {
            if (next >= 0) {
              const updated = mark(session, current, next, "completed");
              const morePending = updated.actual[current].some(
                (value) => value === "pending",
              );
              s.setActive({
                ...updated,
                restUntil:
                  morePending && item.rest > 0
                    ? Date.now() + item.rest * 1000
                    : undefined,
              });
            } else finishSession();
          }}
        />
      }
    >
      <View style={styles.activeHeader}>
        <View style={styles.activeHeaderTop}>
          <View style={{ flex: 1 }}>
            <Txt variant="label" color={colors.surface}>
              {session.plan.title}
            </Txt>
            <Txt variant="small" color={colors.surface}>
              {session.plan.source === "manual"
                ? "Workout manual"
                : "Rekomendasi"}
            </Txt>
          </View>
          <Txt variant="label" color={colors.surface}>
            {current + 1}/{session.plan.items.length}
          </Txt>
        </View>
        <View style={styles.activeTrack}>
          <Fill value={stat.completed / stat.total} color={colors.accent} />
        </View>
        <Txt variant="small" color={colors.surface}>
          {session.actual.filter((row) => row.every((status) => status === "completed")).length} dari {session.plan.items.length} gerakan selesai · {stat.completed}/{stat.total} set
        </Txt>
      </View>
      <View style={styles.row}>
        {session.actual.map((row, i) => {
          const complete = row.every((value) => value === "completed");
          return (
            <Pressable key={i} accessibilityRole="button" accessibilityState={{ selected: i === current }}
              accessibilityLabel={`Gerakan ${i + 1}, ${session.plan.items[i].exercise.name}, ${complete ? "selesai" : "belum selesai"}`}
              onPress={() => setIndex(i)}
              style={{ minWidth: 48, minHeight: 48, padding: 6, alignItems: "center", justifyContent: "center",
                backgroundColor: complete ? colors.success : colors.surface, borderRadius: 10,
                borderColor: i === current ? colors.text : colors.border, borderWidth: i === current ? 2 : 1 }}>
              <Txt variant="label" color={complete ? colors.surface : colors.text}>{i + 1}</Txt>
            </Pressable>
          );
        })}
      </View>
      <Reveal key={current}>
        <Txt variant="title">{item.exercise.name}</Txt>
        <ExercisePhoto exercise={item.exercise} large />
      </Reveal>
      <View style={styles.targetPanel}>
        <View style={{ flex: 1 }}>
          <Txt variant="small" color={colors.muted}>
            Target per set
          </Txt>
          <Txt variant="heading">
            {item.exercise.timed?duration(item.target):item.target+" repetisi"}
          </Txt>
        </View>
        <View style={styles.targetDivider} />
        <View style={{ flex: 1 }}>
          <Txt variant="small" color={colors.muted}>
            Jumlah set
          </Txt>
          <Txt variant="heading">{item.sets} set</Txt>
        </View>
      </View>
      {restRemaining > 0 && (
        <View style={styles.restPanel}>
          <Txt variant="small" color={colors.muted}>
            Waktu istirahat
          </Txt>
          <Txt variant="timer">
            {String(Math.floor(restRemaining / 60)).padStart(2, "0")}:
            {String(restRemaining % 60).padStart(2, "0")}
          </Txt>
          <View style={styles.track}>
            <Fill
              value={restRemaining / Math.max(1, item.rest)}
              color={colors.primary}
            />
          </View>
          <Button
            secondary
            title="Lewati jeda"
            onPress={() => {
              setRestRemaining(0);
              s.setActive({ ...session, restUntil: undefined });
            }}
          />
        </View>
      )}
      <Txt variant="small" color={colors.muted}>
        Perkiraan lokal: ≈ {movementCalories} kcal (acuan{" "}
        {CALORIE_REFERENCE_WEIGHT_KG} kg; bukan estimasi server)
      </Txt>
      <Txt color={colors.muted}>
        Jeda {duration(item.rest)} antarset.{" "}
        {item.exercise.timed
          ? "Gunakan jam Anda, lalu konfirmasi setelah durasi selesai."
          : "Konfirmasi hanya set yang benar-benar Anda lakukan."}
      </Txt>
      {!!item.exercise.instructions.length && (
        <Button
          secondary
          title={
            guideFor === item.exercise.id ? "Tutup panduan" : "Panduan gerakan"
          }
          onPress={() =>
            setGuideFor(guideFor === item.exercise.id ? "" : item.exercise.id)
          }
        />
      )}
      {guideFor === item.exercise.id &&
        item.exercise.instructions.map((v, i) => (
          <Txt key={i}>
            {i + 1}. {v}
          </Txt>
        ))}
      <View style={styles.setList}>
        {actual.map((status, i) => (
          <View key={i} style={styles.row}>
            <Txt variant="label">Set {i + 1}</Txt>
            <Txt color={status === "completed" ? colors.success : colors.muted}>
              {status === "completed"
                ? "✓ Selesai"
                : status === "skipped"
                  ? "Dilewati"
                  : "Belum selesai"}
            </Txt>
            {status === "completed" && (
              <Button
                secondary
                title={`Batalkan set ${i + 1}`}
                onPress={() =>
                  s.setActive(mark(session, current, i, "pending"))
                }
              />
            )}
          </View>
        ))}
      </View>
      <Button
        secondary
        title="Lewati set tersisa gerakan ini"
        disabled={actual.every((x) => x !== "pending")}
        onPress={() => {
          s.setActive({
            ...session,
            actual: session.actual.map((row, i) =>
              i === current
                ? row.map((v) => (v === "pending" ? "skipped" : v))
                : row,
            ),
          });
          if (current < session.plan.items.length - 1) setIndex(current + 1);
        }}
      />
      {next >= 0 && <Button title="Akhiri sesi" onPress={finishSession} />}
      {!!s.error && <Notice error message={s.error} />}
      <Button
        secondary
        icon="chat-outline" title="Tanya Coach AI"
        onPress={() => router.push("/coach")}
      />
    </Screen>
  );
}

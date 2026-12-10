import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import {
  Button,
  Progress as ProgressBar,
  Screen,
  Txt,
  styles,
} from "../../components/ui";
import { useStore } from "../../hooks/store";
import { WorkoutHistory } from "../../components/workout-history";
import { featureStorage } from "../../services/user-features";
import { colors, space } from "../../theme";

function dayKey(date: Date) {
  return date.toDateString();
}

export default function Progress() {
  const { user, remoteHistory, history, historyLoading, historyError, refreshHistory } = useStore();
  const [weeklyGoal, setWeeklyGoal] = useState(3);
  const [now, setNow] = useState(() => new Date());
  const refresh = useRef(refreshHistory);
  useEffect(() => { refresh.current = refreshHistory; }, [refreshHistory]);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      setNow(new Date());
      if (user) void refresh.current();
      if (user)
        void featureStorage
          .weeklyGoal(user)
          .then((goal) => {
            if (live) setWeeklyGoal(goal);
          })
          .catch(() => {});
      return () => {
        live = false;
      };
    }, [user]),
  );
  const syncedStarts = new Set(remoteHistory.map(log => Date.parse(log.started_at)));
  const activity = [
    ...remoteHistory.filter(log => ["completed", "partial"].includes(log.status)).map(log => log.finished_at || log.started_at),
    ...history.filter(session => session.savedAt && !syncedStarts.has(Date.parse(session.startedAt)) &&
      session.actual.some(row => row.includes("completed"))).map(session => session.finishedAt || session.startedAt),
  ].map(value => new Date(value)).filter(date => Number.isFinite(date.getTime()));
  const trained = new Set(activity.map(dayKey));
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday);
    date.setDate(date.getDate() + i);
    return date;
  });
  const weekKeys = new Set(days.map(dayKey));
  const weekly = activity.filter(date => weekKeys.has(dayKey(date))).length;
  const cursor = new Date(now);
  if (!trained.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let runStreak = 0;
  while (trained.has(dayKey(cursor))) {
    runStreak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  const available = activity.length > 0 || (!historyError && !historyLoading);
  return (
    <Screen>
      <Txt variant="title">Progres latihan</Txt>
      <View style={styles.planCard}>
        <View style={{ gap: 4 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="small" color={colors.muted}>
              Sesi latihan minggu ini
            </Txt>
            <Txt variant="stat">
              {available ? weekly : "—"} / {weeklyGoal} sesi
            </Txt>
          </View>
        </View>
        {available && <ProgressBar
          value={weekly / weeklyGoal}
          label="Target mingguan"
        />}
        <Button
          secondary
          title="Atur target mingguan"
          onPress={() => router.push("/weekly-goal")}
        />
      </View>
      <View style={styles.formSection}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: space.md,
          }}
        >
          <Txt variant="heading">Streak latihan</Txt>
          <Txt variant="heading" color={colors.primary}>
            {available ? runStreak : "—"} hari
          </Txt>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          {days.map((day, index) => {
            const active = trained.has(dayKey(day));
            return (
              <View key={index} accessible accessibilityLabel={`${day.toLocaleDateString("id-ID", { weekday: "long" })}, ${active ? "latihan" : "belum tercatat"}`}
                style={{ flex: 1, alignItems: "center", gap: space.xs }}>
                <Txt variant="caption">{["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"][index]}</Txt>
                <View style={{ width: 30, height: 30, borderRadius: 15, justifyContent: "center", alignItems: "center",
                  backgroundColor: active ? colors.success : colors.surface, borderWidth: 1, borderColor: active ? colors.success : colors.border }}>
                  <Txt variant="small" color={active ? colors.surface : colors.text}>{day.getDate()}</Txt>
                </View>
              </View>
            );
          })}
        </View>
      </View>
      <WorkoutHistory />
    </Screen>
  );
}

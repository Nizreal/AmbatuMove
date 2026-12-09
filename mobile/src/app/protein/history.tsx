import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { colors, radius, space } from "../../theme";
import { Notice, Screen, Txt } from "../../components/ui";
import { MealTable, mealTotal } from "../../components/meal-table";
import { Meal, readDiary } from "../../services/calorie-log";
import { useStore } from "../../hooks/store";
export default function IntakeHistory() {
  const { user } = useStore();
  const [items, setItems] = useState<Meal[] | null>(null),
    [error, fail] = useState(""),
    [date, select] = useState(() => new Date().toDateString()),
    [open, toggle] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      if (user)
        void readDiary(user)
          .then((d) => {
            if (live) {
              setItems(d.entries);
              fail("");
            }
          })
          .catch(() => {
            if (live) fail("Riwayat asupan belum dapat dibaca.");
          });
      return () => {
        live = false;
      };
    }, [user]),
  );
  const days = Array.from(
    new Set([
      new Date().toDateString(),
      date,
      ...(items ?? []).map((e) => new Date(e.createdAt).toDateString()),
    ]),
  ).sort((a, b) => Date.parse(b) - Date.parse(a));
  const entries = (items ?? []).filter(
    (e) => new Date(e.createdAt).toDateString() === date,
  );
  const label = (d: string) =>
    new Date(d).toLocaleDateString("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  return (
    <Screen>
      <Txt variant="label">Tanggal konsumsi</Txt>
      <View style={styles.field}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Tanggal konsumsi, ${label(date)}`}
          accessibilityState={{ expanded: open }} style={styles.row} onPress={() => toggle(!open)}>
          <MaterialCommunityIcons name="calendar-outline" size={22} color={colors.primary} />
          <Txt variant="label" style={styles.value}>{label(date)}</Txt>
          <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={22} color={colors.muted} />
        </Pressable>
        {open && (
          <ScrollView nestedScrollEnabled style={styles.options}>
            {days.map((day) => (
              <Pressable key={day} accessibilityRole="button" accessibilityState={{ selected: day === date }}
                style={[styles.row, day === date && styles.selected]} onPress={() => { select(day); toggle(false); }}>
                <Txt style={styles.value}>{label(day)}</Txt>
                {day === date && <MaterialCommunityIcons name="check" size={20} color={colors.primary} />}
              </Pressable>
            ))}
          </ScrollView>
        )}
      </View>
      {error ? (
        <Notice error message={error} />
      ) : items ? (
        <>
          <Txt variant="stat">
            {mealTotal(entries).toLocaleString("id-ID")} kkal
          </Txt>
          <MealTable entries={entries} />
        </>
      ) : (
        <Notice message="Memuat riwayat…" />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  field: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  row: { minHeight: space.touch, paddingHorizontal: space.lg, paddingVertical: space.sm, flexDirection: "row", alignItems: "center", gap: space.md },
  value: { flex: 1 },
  options: { maxHeight: 240, borderTopWidth: 1, borderColor: colors.border },
  selected: { backgroundColor: colors.primarySoft },
});

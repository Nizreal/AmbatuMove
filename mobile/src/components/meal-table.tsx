import { Pressable, View, Image } from "react-native";
import { router } from "expo-router";
import { Txt } from "./ui";
import { colors } from "../theme";
import type { Meal } from "../services/calorie-log";
export const mealTotal = (entries: Meal[]) =>
  Math.round(entries.reduce((n, e) => n + e.kcal, 0) * 100) / 100;
function Cells({
  number,
  time,
  name,
  kcal,
}: {
  number: string;
  time: string;
  name: string;
  kcal: string;
}) {
  return (
    <>
      <Txt variant="small" style={{ width: 25 }}>
        {number}
      </Txt>
      <Txt variant="small" style={{ width: 43 }}>
        {time}
      </Txt>
      <Txt variant="label" style={{ flex: 1 }}>
        {name}
      </Txt>
      <Txt variant="small" style={{ width: 58, textAlign: "right" }}>
        {kcal}
      </Txt>
    </>
  );
}
export function MealTable({ entries }: { entries: Meal[] }) {
  const row = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 5,
    padding: 8,
  };
  if (!entries.length)
    return (
      <View style={{ alignItems: "center", padding: 16, gap: 8 }}>
        <Image
          accessible={false}
          source={require("../../assets/mascot.png")}
          resizeMode="contain"
          style={{ width: 80, height: 58 }}
        />
        <Txt>Belum ada makanan tercatat pada tanggal ini.</Txt>
      </View>
    );
  return (
    <View>
      <View style={row}>
        <Cells number="No." time="Waktu" name="Nama asupan" kcal="Kalori" />
      </View>
      {entries.map((e, i) => {
        const d = new Date(e.createdAt);
        return (
          <Pressable
            key={e.id}
            accessibilityRole="button"
            accessibilityHint="Edit atau hapus catatan"
            onPress={() =>
              router.push({ pathname: "/protein/add", params: { id: e.id } })
            }
            style={[
              row,
              { minHeight: 48, borderTopWidth: 1, borderColor: colors.border },
            ]}
          >
            <Cells
              number={String(i + 1)}
              time={
                String(d.getHours()).padStart(2, "0") +
                ":" +
                String(d.getMinutes()).padStart(2, "0")
              }
              name={e.name}
              kcal={e.kcal.toLocaleString("id-ID")}
            />
          </Pressable>
        );
      })}
      <View style={[row, { backgroundColor: colors.primarySoft }]}>
        <Cells
          number=""
          time=""
          name="Total (kkal)"
          kcal={mealTotal(entries).toLocaleString("id-ID")}
        />
      </View>
    </View>
  );
}

import { useState, useCallback, useRef } from "react";
import { router, useFocusEffect } from "expo-router";
import { View } from "react-native";
import {
  Button,
  Input,
  Notice,
  Progress,
  Screen,
  Txt,
  styles,
} from "../../components/ui";
import { useStore } from "../../hooks/store";
import { readDiary, changeDiary, Diary } from "../../services/calorie-log";
import { MealTable, mealTotal } from "../../components/meal-table";
export default function Calories() {
  const { user } = useStore();
  const [data, setData] = useState<Diary | null>(null),
    [error, fail] = useState(""),
    [target, setTarget] = useState(""),
    [editing, edit] = useState(false),
    [busy, wait] = useState(false);
  const version = useRef(0);
  const reload = useCallback(() => {
    const request = ++version.current;
    if (user)
      void readDiary(user)
        .then((d) => {
          if (request === version.current) {
            setData(d);
            fail("");
          }
        })
        .catch(() => {
          if (request === version.current) {
            setData(null);
            fail("Catatan kalori belum dapat dibaca.");
          }
        });
  }, [user]);
  useFocusEffect(
    useCallback(() => {
      reload();
      return () => {
        version.current++;
      };
    }, [reload]),
  );
  const today = new Date().toDateString();
  const entries =
    data?.entries.filter(
      (e) => new Date(e.createdAt).toDateString() === today,
    ) ?? [];
  const sum = mealTotal(entries);
  async function save() {
    if (!user || busy) return;
    const value = Number(target);
    if (!Number.isSafeInteger(value) || value <= 0) {
      fail("Masukkan target kalori dalam bilangan bulat positif.");
      return;
    }
    wait(true);
    try {
      setData(await changeDiary(user, (d) => ({ ...d, goal: value })));
      edit(false);
      fail("");
    } catch {
      fail("Target belum tersimpan.");
    } finally {
      wait(false);
    }
  }
  return (
    <Screen>
      <Txt variant="title">Kalori harian</Txt>
      {error ? <Notice error message={error} /> : null}
      {!data ? (
        error ? (
          <Button secondary title="Coba lagi" onPress={reload} />
        ) : (
          <Notice message="Memuat catatan…" />
        )
      ) : (
        <>
          <View style={styles.planCard}>
            <Txt variant="label">Asupan hari ini</Txt>
            <Txt variant="stat">{sum.toLocaleString("id-ID")} kkal</Txt>
            {data.goal && (
              <Progress
                label={"Target harian " + data.goal + " kkal"}
                value={sum / data.goal}
              />
            )}
            {data.goal !== null ? (
              <Txt variant="small">
                {sum > data.goal ? "Melebihi target" : "Sisa target"} ·{" "}
                {Math.abs(sum - data.goal).toLocaleString("id-ID")} kkal
              </Txt>
            ) : (
              <Txt variant="small">Target harian belum diatur.</Txt>
            )}
            {editing ? (
              <>
                <Input
                  label="Target harian (kkal)"
                  keyboardType="number-pad"
                  value={target}
                  onChangeText={setTarget}
                />
                <Button
                  title="Simpan target"
                  busy={busy}
                  onPress={() => void save()}
                />
                <Button secondary title="Batal" onPress={() => edit(false)} />
              </>
            ) : (
              <Button
                secondary
                title={data.goal ? "Ubah target" : "Atur target harian"}
                onPress={() => {
                  setTarget(data.goal?.toString() ?? "");
                  edit(true);
                }}
              />
            )}
          </View>
          <Button
            title="Pindai barcode"
            onPress={() => router.push("/protein/scan")}
          />
          <Button
            secondary
            title="Tambah makanan manual"
            onPress={() => router.push("/protein/add")}
          />
          <Txt variant="heading">Makanan hari ini</Txt>
          <MealTable entries={entries} />
          <Button
            secondary
            title="Riwayat asupan"
            onPress={() => router.push("/protein/history")}
          />
        </>
      )}
    </Screen>
  );
}

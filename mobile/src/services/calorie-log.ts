import AsyncStorage from "@react-native-async-storage/async-storage";
export type Meal = {
  id: string;
  name: string;
  kcal: number;
  barcode?: string;
  createdAt: string;
};
export type Diary = { goal: number | null; entries: Meal[] };
const key = (user: string) =>
  "@ambatunourish/calories/v1/" + encodeURIComponent(user.toLowerCase());
export async function readDiary(user: string): Promise<Diary> {
  const raw = await AsyncStorage.getItem(key(user));
  if (!raw) return { goal: null, entries: [] };
  const data = JSON.parse(raw);
  if (
    !data ||
    !(data.goal === null || (Number.isFinite(data.goal) && data.goal > 0)) ||
    !Array.isArray(data.entries) ||
    !data.entries.every(
      (e: Meal) =>
        e &&
        typeof e.id === "string" &&
        typeof e.name === "string" &&
        Number.isFinite(e.kcal) &&
        e.kcal >= 0 &&
        Number.isFinite(Date.parse(e.createdAt)),
    )
  )
    throw Error("Catatan kalori belum dapat dibaca.");
  return data;
}
let pending: Promise<void> = Promise.resolve();
export function changeDiary(user: string, change: (d: Diary) => Diary) {
  const operation = pending.then(async () => {
    const next = change(await readDiary(user));
    await AsyncStorage.setItem(key(user), JSON.stringify(next));
    return next;
  });
  pending = operation.then(
    () => {},
    () => {},
  );
  return operation;
}

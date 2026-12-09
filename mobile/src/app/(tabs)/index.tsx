import { Reveal, MotionPress as Pressable } from "../../components/motion";
import Icon from "@expo/vector-icons/MaterialCommunityIcons";
import { router } from "expo-router";
import { Image, View } from "react-native";
import { Button, Notice, Screen, Txt } from "../../components/ui";
import { useStore } from "../../hooks/store";
import { colors, space } from "../../theme";
import { uid } from "../../domain/workout";

type Shortcut = [string, keyof typeof Icon.glyphMap, () => void];
function Shortcuts({ title, items }: { title: string; items: Shortcut[] }) {
  return (
    <View style={{ gap: 12 }}>
      <Txt variant="heading">{title}</Txt>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {items.map(([label, icon, open]) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            onPress={open}
            containerStyle={{ width: "18%", minWidth: 48 }}
            style={{ minWidth: 48, alignItems: "center", gap: 4 }}
          >
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                backgroundColor: colors.primarySoft,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name={icon} size={22} color={colors.text} />
            </View>
            <Txt variant="small">{label}</Txt>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
export default function Home() {
  const s = useStore();
  function manual() {
    if (s.plan?.source !== "manual")
      s.setPlan({
        id: uid(),
        title: "Latihan pilihan saya",
        source: "manual",
        items: [],
        createdAt: new Date().toISOString(),
      });
    router.push("/manual/builder");
  }
  return (
    <Screen>
      <Reveal>
        <Txt variant="heading">AmbatuMove</Txt>
      </Reveal>
      <View>
        <Txt variant="title">Siap bergerak hari ini?</Txt>
        <Txt color={colors.muted}>Latihan sesuai waktu dan tujuanmu.</Txt>
      </View>
      <View
        style={{
          padding: 16,
          borderRadius: 16,
          backgroundColor: colors.secondary,
          flexDirection: "row",
          gap: 12,
          alignItems: "center",
        }}
      >
        <View style={{ flex: 1, gap: 8 }}>
          <Txt variant="small" color={colors.accent}>
            Latihan adaptif
          </Txt>
          <Txt variant="title" color={colors.surface}>
            Mulai dari kondisimu.
          </Txt>
          <Txt color={colors.surface}>Pilih tujuan, waktu, dan alat.</Txt>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/create")}
            style={({ pressed }) => ({
              minHeight: 48,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 8,
              backgroundColor: colors.accent,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Txt variant="label">Buat workout</Txt>
          </Pressable>
        </View>
        <Image
          source={require("../../../assets/figma/athlete-v2.png")}
          resizeMode="cover"
          style={{ width: "32%", height: 152, borderRadius: 12 }}
        />
      </View>
      {s.active ? (
        <Button
          title="Lanjutkan sesi aktif"
          onPress={() => router.push("/workout/active")}
        />
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/weekly")}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          padding: 12,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface,
        }}
      >
        <Icon name="clock-outline" size={22} color={colors.text} />
        <View style={{ flex: 1 }}>
          <Txt variant="label">Rencana mingguan</Txt>
          <Txt variant="small" color={colors.muted}>
            Susun split & jadwal latihan
          </Txt>
        </View>
        <Icon name="chevron-right" size={22} color={colors.text} />
      </Pressable>
      <Shortcuts
        title="Latihan & jelajahi"
        items={[
          ["Manual", "dumbbell", manual],
          ["Katalog", "magnify", () => router.push("/catalog")],
          ["Gym", "warehouse", () => router.push("/gyms")],
          ["Favorit", "heart-outline", () => router.push("/favorites")],
          ["Preset", "bookmark-outline", () => router.push("/presets")],
        ]}
      />
      <View
        style={{
          borderTopWidth: 1,
          borderColor: colors.border,
          paddingTop: space.md,
        }}
      >
        <Shortcuts
          title="Kesehatan & nutrisi"
          items={[
            ["Protein", "barcode-scan", () => router.push("/protein")],
            ["Coach AI", "chat-outline", () => router.push("/coach")],
            ["Medis", "medical-bag", () => router.push("/medical")],
          ]}
        />
      </View>
      {s.error ? (
        <>
          <Notice error message={s.error} />
          <Button
            secondary
            title="Coba simpan lagi"
            onPress={() => void s.retrySave()}
          />
        </>
      ) : null}
    </Screen>
  );
}

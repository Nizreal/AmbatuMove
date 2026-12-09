import { HealthGuidance } from "../components/health-guidance";
import { router } from "expo-router";
import { View } from "react-native";
import { Button, Screen, Txt } from "../components/ui";
import { colors, space } from "../theme";
export default function Medical() {
  return (
    <Screen
      footer={
        <Button
          title="Lihat dokter dan jadwal"
          onPress={() => router.push("/professionals")}
        />
      }
    >
      <View
        style={{
          backgroundColor: colors.primarySoft,
          padding: space.lg,
          borderRadius: 16,
          gap: space.sm,
        }}
      >
        <Txt variant="title">Butuh bantuan profesional?</Txt>
        <Txt>
          Temukan dokter atau ahli gizi di AmbatuFit. Anda dapat memeriksa
          jadwal sebelum membuka aplikasi untuk booking.
        </Txt>
      </View>
      <Txt color={colors.muted}>
        Untuk kondisi darurat, hubungi layanan darurat setempat.
      </Txt>
      <HealthGuidance />
    </Screen>
  );
}

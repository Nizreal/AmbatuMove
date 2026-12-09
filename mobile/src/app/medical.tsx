import { router } from "expo-router";
import { View } from "react-native";
import { Button, Screen, Txt } from "../components/ui";
import { colors, space } from "../theme";
export default function Medical() {
  return (
    <Screen>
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
          jadwal konsultasi yang tersedia.
        </Txt>
      </View>
      <Button
        title="Lihat dokter dan jadwal"
        onPress={() => router.push("/professionals")}
      />
      <Txt color={colors.muted}>
        Untuk melakukan pemesanan konsultasi, silakan gunakan aplikasi AmbatuFit.
      </Txt>
    </Screen>
  );
}

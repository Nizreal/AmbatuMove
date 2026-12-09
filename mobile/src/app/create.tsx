import { useState } from "react";
import { router } from "expo-router";
import { Button, Screen, Txt, OptionRow } from "../components/ui";
import { colors } from "../theme";
export default function Create() {
  const [weekly, setWeekly] = useState(false);
  return (
    <Screen
      footer={
        <Button
          title="Lanjutkan"
          onPress={() =>
            router.push(weekly ? "/weekly" : "/recommendation/form")
          }
        />
      }
    >
      <Txt variant="title">Mau latihan seperti apa?</Txt>
      <Txt color={colors.muted}>
        Pilih satu sesi sekarang atau susun jadwal untuk seminggu.
      </Txt>
      <OptionRow
        label="Satu sesi workout"
        description="Buat latihan untuk hari ini"
        selected={!weekly}
        onPress={() => setWeekly(false)}
      />
      <OptionRow
        label="Rencana mingguan"
        description="Atur hari latihan dan split otot"
        selected={weekly}
        onPress={() => setWeekly(true)}
      />
      <Button
        secondary
        title="Gunakan preset tersimpan"
        onPress={() => router.push("/presets")}
      />
    </Screen>
  );
}

import { validBarcode } from "../../services/nutrition";
import { CameraView, useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { Button, Notice, Screen, Txt, styles } from "../../components/ui";
import { colors, space } from "../../theme";

export default function ProteinBarcodeScanner() {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState("");
  const [manualCode, setManualCode] = useState("");
  if (!permission)
    return (
      <Screen>
        <Txt>Memeriksa izin kamera…</Txt>
      </Screen>
    );
  if (!permission.granted)
    return (
      <Screen>
        <Txt variant="title">Pindai barcode</Txt>
        <Notice message="Kamera hanya digunakan untuk membaca barcode produk dan tidak mengambil foto." />
        {permission.canAskAgain ? (
          <Button
            title="Izinkan kamera"
            onPress={() => void requestPermission()}
          />
        ) : (
          <Notice
            error
            message="Izin kamera dimatikan. Aktifkan izin kamera di pengaturan perangkat."
          />
        )}
        <TextInput
          accessibilityLabel="Barcode produk"
          keyboardType="number-pad"
          value={manualCode}
          onChangeText={setManualCode}
          placeholder="Masukkan 12 atau 13 angka"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
        <Button
          secondary
          title="Gunakan barcode"
          disabled={!validBarcode(manualCode.replace(/\s/g, ""))}
          onPress={() => {
            const normalized = manualCode.replace(/\s/g, "");
            if (validBarcode(normalized))
              router.replace({
                pathname: "/protein/add",
                params: { barcode: normalized },
              });
          }}
        />
      </Screen>
    );
  const applyCode = (value: string) => {
    const normalized = value.replace(/\s/g, "");
    if (!validBarcode(normalized)) return;
    router.replace({
      pathname: "/protein/add",
      params: { barcode: normalized },
    });
  };
  return (
    <Screen>
      <Txt variant="title">Pindai barcode</Txt>
      <Notice message="Arahkan barcode produk ke kamera. Setelah pemindaian, cari produk untuk menghitung kalori per porsi." />
      {!scanned && (
        <View
          style={{
            height: 360,
            overflow: "hidden",
            borderRadius: 18,
            backgroundColor: colors.text,
          }}
        >
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{
              barcodeTypes: ["ean13", "upc_a"],
            }}
            onBarcodeScanned={({ data }) => {
              if (validBarcode(data)) setScanned(data);
            }}
          />
        </View>
      )}
      {scanned && scanned !== "manual" && (
        <View style={styles.planCard}>
          <Txt variant="label">Kode terbaca</Txt>
          <Txt variant="heading">{scanned}</Txt>
          <Button title="Gunakan kode" onPress={() => applyCode(scanned)} />
          <Button
            secondary
            title="Pindai lagi"
            onPress={() => setScanned("")}
          />
        </View>
      )}
      {(scanned === "manual" || !scanned) && (
        <View style={{ gap: space.sm }}>
          {scanned === "manual" && (
            <Txt variant="label">Masukkan angka barcode</Txt>
          )}
          {scanned === "manual" && (
            <TextInput
              accessibilityLabel="Barcode produk"
              keyboardType="number-pad"
              value={manualCode}
              onChangeText={setManualCode}
              placeholder="12 atau 13 angka"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
          )}
          {scanned === "manual" && (
            <Button
              title="Gunakan barcode"
              disabled={!validBarcode(manualCode.replace(/\s/g, ""))}
              onPress={() => applyCode(manualCode)}
            />
          )}
          {!scanned && (
            <Button
              secondary
              title="Masukkan barcode manual"
              onPress={() => setScanned("manual")}
            />
          )}
        </View>
      )}
      <Button secondary title="Kembali" onPress={() => router.back()} />
    </Screen>
  );
}

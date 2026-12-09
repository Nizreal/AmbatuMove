import { MotionProvider, useReducedMotionSetting } from "../components/motion";
import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ActivityIndicator, Platform, View } from "react-native";
import { useFonts } from "expo-font";
import { Provider, useStore } from "../hooks/store";
import { Button, Notice, Screen } from "../components/ui";
import { colors, type } from "../theme";
function Navigation() {
  const s = useStore();
  const reduceMotion = useReducedMotionSetting();
  if (!s.ready)
    return (
      <Screen>
        {s.error ? (
          <>
            <Notice error message={s.error} />
            <Button title="Muat ulang" onPress={() => void s.reload()} />
          </>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </Screen>
    );
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          animation: reduceMotion ? "none" : "slide_from_right",
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerTitleStyle: type.header,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Protected guard={!s.user}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={!!s.user}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="recommendation/form"
            options={{ title: "Rekomendasi workout" }}
          />
          <Stack.Screen
            name="recommendation/result"
            options={{ title: "Rencana untuk Anda" }}
          />
          <Stack.Screen
            name="manual/builder"
            options={{ title: "Susun latihan" }}
          />
          <Stack.Screen
            name="catalog"
            options={{ title: "Katalog gerakan", presentation: "modal" }}
          />
          <Stack.Screen
            name="exercise/[id]"
            options={{ title: "Panduan gerakan" }}
          />
          <Stack.Screen
            name="workout/active"
            options={{ title: "Latihan berlangsung", gestureEnabled: false }}
          />
          <Stack.Screen
            name="workout/summary"
            options={{ title: "Hasil latihan", headerBackVisible: false }}
          />
          <Stack.Screen
            name="history/[id]"
            options={{ title: "Detail latihan" }}
          />
          <Stack.Screen name="gyms" options={{ title: "Direktori gym" }} />
          <Stack.Screen name="gym/[id]" options={{ title: "Detail gym" }} />
          <Stack.Screen
            name="favorites"
            options={{ title: "Gerakan favorit" }}
          />
          <Stack.Screen
            name="presets"
            options={{ title: "Preferensi tersimpan" }}
          />
          <Stack.Screen
            name="weekly-goal"
            options={{ title: "Target mingguan" }}
          />
          <Stack.Screen name="coach" options={{ title: "Coach latihan" }} />
          <Stack.Screen name="history/index" options={{ title: "Riwayat" }} />
          <Stack.Screen name="explore" options={{ title: "Jelajahi" }} />
          <Stack.Screen name="weekly" options={{ title: "Rencana mingguan" }} />
          <Stack.Screen name="create" options={{ title: "Buat workout" }} />
          <Stack.Screen name="medical" options={{ title: "Bantuan medis" }} />
          <Stack.Screen name="wellness" options={{ title: "Kesehatan" }} />
          <Stack.Screen
            name="protein/index"
            options={{ title: "Kalori harian" }}
          />
          <Stack.Screen name="protein/history" options={{title:"Riwayat asupan"}}/>
          <Stack.Screen name="protein/add" options={{title:"Catat makanan"}}/>
          <Stack.Screen
            name="protein/scan"
            options={{ title: "Pindai barcode" }}
          />
          <Stack.Screen
            name="professionals"
            options={{ title: "Bantuan profesional" }}
          />
        </Stack.Protected>
      </Stack>
    </>
  );
}
export default function Layout() {
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const icon =
      document.querySelector<HTMLLinkElement>('link[rel~="icon"]') ??
      document.createElement("link");
    icon.rel = "icon";
    icon.type = "image/png";
    icon.href = "/favicon-teal-v2.png";
    if (!icon.isConnected) document.head.appendChild(icon);
  }, []);
  const [fontsLoaded, fontError] = useFonts({
    BarlowSemiCondensed_600SemiBold: require("@expo-google-fonts/barlow-semi-condensed/600SemiBold/BarlowSemiCondensed_600SemiBold.ttf"),
    BarlowSemiCondensed_700Bold: require("@expo-google-fonts/barlow-semi-condensed/700Bold/BarlowSemiCondensed_700Bold.ttf"),
    PlusJakartaSans_400Regular: require("@expo-google-fonts/plus-jakarta-sans/400Regular/PlusJakartaSans_400Regular.ttf"),
    PlusJakartaSans_500Medium: require("@expo-google-fonts/plus-jakarta-sans/500Medium/PlusJakartaSans_500Medium.ttf"),
    PlusJakartaSans_600SemiBold: require("@expo-google-fonts/plus-jakarta-sans/600SemiBold/PlusJakartaSans_600SemiBold.ttf"),
  });
  return (
    <SafeAreaProvider>
      <MotionProvider>
        <Provider>
          {fontsLoaded || fontError ? (
            <Navigation />
          ) : (
            <View
              style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.background,
              }}
            >
              <ActivityIndicator color={colors.primary} />
            </View>
          )}
        </Provider>
      </MotionProvider>
    </SafeAreaProvider>
  );
}

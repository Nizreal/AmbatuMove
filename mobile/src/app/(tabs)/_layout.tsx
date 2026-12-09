import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated from "react-native-reanimated";
import { useReducedMotionSetting, motion } from "../../components/motion";
import { Tabs } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { colors, type } from "../../theme";
function TabIcon({
  name,
  focused,
  color,
}: {
  name: keyof typeof MaterialCommunityIcons.glyphMap;
  focused: boolean;
  color: string;
}) {
  const reduced = useReducedMotionSetting();
  return (
    <Animated.View
      style={{
        width: 52,
        height: 32,
        borderRadius: 16,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: focused ? colors.primarySoft : "transparent",
        transitionProperty: "backgroundColor",
        transitionDuration: reduced ? 0 : motion.progress,
      }}
    >
      <MaterialCommunityIcons name={name} color={color} size={22} />
    </Animated.View>
  );
}
export default function Layout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        tabBarStyle: {
          height: 84 + insets.bottom,
          paddingTop: 8,
          backgroundColor: colors.surface,
        },
        tabBarLabelStyle: type.navigation,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "AmbatuMove",
          tabBarLabel: "Beranda",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="home-outline"
              color={typeof color === "string" ? color : colors.primary}
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="progress"
        options={{
          title: "Progres",
          tabBarLabel: "Progres",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="chart-line"
              color={typeof color === "string" ? color : colors.primary}
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profil",
          tabBarLabel: "Profil",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="account-outline"
              color={typeof color === "string" ? color : colors.primary}
              focused={focused}
            />
          ),
        }}
      />
    </Tabs>
  );
}

import {
  createContext,
  PropsWithChildren,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  PressableProps,
  StyleProp,
  ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

export const motion = { press: 100, progress: 200, enter: 220 };
const Reduced = createContext(true);
export function MotionProvider({ children }: PropsWithChildren) {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    if (
      Platform.OS === "web" &&
      typeof window !== "undefined" &&
      window.matchMedia
    ) {
      const media = window.matchMedia("(prefers-reduced-motion: reduce)");
      const change = () => setReduced(media.matches);
      change();
      media.addEventListener("change", change);
      return () => media.removeEventListener("change", change);
    }
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (live) setReduced(value);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduced,
    );
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return <Reduced.Provider value={reduced}>{children}</Reduced.Provider>;
}
export const useReducedMotionSetting = () => useContext(Reduced);
export function Reveal({
  children,
  direction = 0,
  delay = 0,
  style,
}: PropsWithChildren<{
  direction?: number;
  delay?: number;
  style?: StyleProp<ViewStyle>;
}>) {
  const reduced = useReducedMotionSetting();
  return (
    <Animated.View
      style={[
        style,
        !reduced && {
          animationName: {
            from: { opacity: 0, transform: [{ translateX: direction * 14 }] },
            to: { opacity: 1, transform: [{ translateX: 0 }] },
          },
          animationDuration: motion.enter,
          animationDelay: delay,
          animationFillMode: "backwards",
          animationTimingFunction: "ease-out",
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

export function MotionPress({
  style,
  onPressIn,
  onPressOut,
  containerStyle,
  tint,
  ...props
}: PressableProps & { containerStyle?: StyleProp<ViewStyle>; tint?: string }) {
  const scale = useSharedValue(1);
  const reduced = useReducedMotionSetting();
  const feedback = useAnimatedStyle(() => ({
    transform: [{ scale: reduced ? 1 : scale.value }],
  }));
  return (
    <Animated.View
      style={[
        { flexShrink: 1, maxWidth: "100%" },
        containerStyle,
        tint
          ? {
              backgroundColor: tint,
              transitionProperty: "backgroundColor",
              transitionDuration: reduced ? 0 : motion.press,
            }
          : undefined,
        feedback,
      ]}
    >
      <Pressable
        {...props}
        onPressIn={(e) => {
          scale.set(withTiming(0.98, { duration: motion.press }));
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          scale.set(withTiming(1, { duration: motion.press }));
          onPressOut?.(e);
        }}
        style={style}
      />
    </Animated.View>
  );
}
export function Fill({ value, color }: { value: number; color: string }) {
  const fraction = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const progress = useSharedValue(fraction);
  const reduced = useReducedMotionSetting();
  useEffect(() => {
    progress.value = withTiming(fraction, {
      duration: reduced ? 0 : motion.progress,
      easing: Easing.out(Easing.quad),
      reduceMotion: ReduceMotion.System,
    });
  }, [fraction, progress, reduced]);
  const bar = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  return (
    <Animated.View
      style={[
        { height: "100%", borderRadius: 99, backgroundColor: color },
        bar,
      ]}
    />
  );
}

import { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { useAppTheme } from '@/src/theme/use-theme';

/** Cỡ khung 4 chấm, theo token của antd (web): dotSizeSM / dotSize / dotSizeLG. */
const HOLDER = { small: 14, default: 20, large: 32 } as const;
/** Mỗi chấm sáng dần rồi mờ lại so le nhau 0,4 giây, như `antSpinMove` của antd. */
const DOT_DELAYS = [0, 400, 800, 1200] as const;
/** Vị trí 4 chấm theo thứ tự nháy: trên trái → trên phải → dưới phải → dưới trái. */
const DOT_CORNERS: ViewStyle[] = [
  { top: 0, left: 0 },
  { top: 0, right: 0 },
  { bottom: 0, right: 0 },
  { bottom: 0, left: 0 },
];

function Dot({ size, color, corner, opacity }: { size: number; color: string; corner: ViewStyle; opacity: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      style={[styles.dot, corner, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style]}
    />
  );
}

/**
 * Biểu tượng đang tải 4 chấm xoay — cùng kiểu `Spin` của antd trên bản web, thay cho ActivityIndicator của hệ điều
 * hành để app và web đồng bộ. Khung xoay 45° → 405° mỗi 1,2 giây; mỗi chấm nhỏ 75%, mờ 0,3 ↔ rõ 1 trong 1 giây.
 * `small` (14) cho chấm nằm trong nút / dòng chữ, `default` (20) đứng riêng, `large` (32) trong toast.
 */
export function Spinner({
  size = 'default',
  color,
  style,
}: {
  size?: keyof typeof HOLDER;
  /** mặc định màu thương hiệu, như colorPrimary của antd bên web */
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useAppTheme();
  const holder = HOLDER[size];
  // (holder - marginXXS / 2) / 2 với marginXXS = 4, như dot-item-size của antd
  const dot = (holder - 2) / 2;
  const tint = color ?? theme.brand_primary;

  const rotation = useSharedValue(0);
  const o1 = useSharedValue(0.3);
  const o2 = useSharedValue(0.3);
  const o3 = useSharedValue(0.3);
  const o4 = useSharedValue(0.3);
  const opacities = [o1, o2, o3, o4];

  useEffect(() => {
    const dots = [o1, o2, o3, o4];
    rotation.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.linear }), -1, false);
    dots.forEach((o, i) => {
      o.value = withDelay(
        DOT_DELAYS[i],
        withRepeat(withTiming(1, { duration: 1000, easing: Easing.linear }), -1, true),
      );
    });
    return () => {
      cancelAnimation(rotation);
      dots.forEach((o) => cancelAnimation(o));
    };
  }, [rotation, o1, o2, o3, o4]);

  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${45 + rotation.value * 360}deg` }] }));

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityState={{ busy: true }}
      // alignSelf center: đứng riêng thì nằm giữa như ActivityIndicator, trong hàng ngang thì canh giữa theo chiều dọc
      style={[styles.holder, { width: holder, height: holder }, style]}>
      <Animated.View style={[{ width: holder, height: holder }, spin]}>
        {DOT_CORNERS.map((corner, i) => (
          <Dot key={i} size={dot} color={tint} corner={corner} opacity={opacities[i]} />
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  holder: { alignSelf: 'center' },
  dot: { position: 'absolute', transform: [{ scale: 0.75 }] },
});

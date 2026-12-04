import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BackHandler,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Portal } from '@ant-design/react-native';

import { fontFamily } from '@/src/theme/typography';
import { Btn } from './button';
import { useBackdropCapture } from './glass/backdrop-snapshot';
import { GlassLayer } from './glass/glass-layer';
import type { GlassBackdrop, WindowRect } from './glass/types';
import { Icon, type IconName } from './icon';
import { Txt } from './txt';
import { useKeyboardHeight } from './use-keyboard';

type ModalAction = {
  text: string;
  onPress: () => void;
  primary?: boolean;
  /** Nút không viền (hành động phụ). */
  plain?: boolean;
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
};

/** Độ nhoè của nền kính (dp trên màn hình / px blur trên web). */
const GLASS_BLUR = 26;
/** Lớp trắng phủ trên nền đã blur — tăng để đục hơn/dễ đọc hơn, giảm để trong hơn. */
const GLASS_VEIL = 'rgba(255,255,255,0.78)';
const GLASS_BORDER = 'rgba(255,255,255,0.7)';
/** Lớp tối phủ phần màn hình phía sau (không blur). */
const BACKDROP = 'rgba(0,0,0,0.3)';
const ENTER_MS = 220;
const EXIT_MS = 160;

/**
 * Modal dựng trên antd `Portal` — khung dialog kiểu kính mờ, nền phía sau chỉ phủ tối nhẹ.
 *
 * Kính mờ: lúc mở, chụp màn hình phía sau MỘT lần rồi blur ảnh tĩnh đó trong khung
 * (xem `glass/`). Web dùng CSS `backdrop-filter`.
 *
 * Vẫn render qua portal của antd `Provider` như trước, nên nội dung modal nằm ngoài các provider
 * bọc bên trong `Provider` (vd. `StoreProvider`) — component con không được gọi `useStore()`.
 */
export function AppModal({
  visible,
  title,
  icon,
  titleLeading,
  subtitle,
  onClose,
  onExited,
  children,
  actions,
  maxWidth = 460,
}: {
  visible: boolean;
  title: string;
  icon?: IconName;
  /** Nội dung nằm bên trái tiêu đề (vd. ảnh món); có thì tiêu đề căn trái và bỏ `icon`. */
  titleLeading?: ReactNode;
  /**
   * Dòng phụ dưới tiêu đề; chỉ hiện khi có `titleLeading`. Chuỗi (vd. mô tả món) hiện chữ nhỏ mờ; truyền
   * phần tử để tự dựng (vd. badge trạng thái đơn).
   */
  subtitle?: ReactNode;
  onClose: () => void;
  /**
   * Gọi khi hiệu ứng đóng chạy xong và modal đã gỡ khỏi cây. Muốn mở modal khác ngay sau modal này thì
   * mở ở đây (đừng đoán bằng setTimeout): modal mới chụp màn hình làm nền kính lúc mở, chụp khi modal cũ
   * còn đang gỡ dễ lỗi/quá giờ → modal mới mất blur, nhìn xuyên ra sau.
   */
  onExited?: () => void;
  children: ReactNode;
  actions?: ModalAction[];
  maxWidth?: number;
}) {
  const { width } = useWindowDimensions();
  const dialogWidth = Math.min(maxWidth, width - 48);
  const capture = useBackdropCapture();
  const keyboardHeight = useKeyboardHeight();

  // Giữ modal trong cây thêm một nhịp sau khi `visible` = false để chạy hiệu ứng đóng.
  const [mounted, setMounted] = useState(false);
  const mountedRef = useRef(false);
  mountedRef.current = mounted;
  const [backdrop, setBackdrop] = useState<GlassBackdrop | null>(null);
  const [frame, setFrame] = useState<Pick<WindowRect, 'x' | 'y'> | null>(null);
  const wrapperRef = useRef<View>(null);
  const progress = useSharedValue(0);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  // Mở: chụp màn hình phía sau TRƯỚC khi dialog xuất hiện (nếu không ảnh chụp sẽ dính chính dialog).
  // Mở lại khi đang chạy hiệu ứng đóng thì giữ ảnh cũ.
  useEffect(() => {
    if (!visible || mountedRef.current) return;
    let cancelled = false;
    capture().then((shot) => {
      if (cancelled) return;
      setBackdrop(shot);
      setMounted(true);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, capture]);

  useEffect(() => {
    if (!mounted) return;
    if (visible) {
      progress.value = withTiming(1, { duration: ENTER_MS, easing: Easing.out(Easing.cubic) });
      return;
    }
    progress.value = withTiming(0, { duration: EXIT_MS, easing: Easing.in(Easing.quad) });
    const timer = setTimeout(() => {
      setMounted(false);
      onExitedRef.current?.();
    }, EXIT_MS);
    return () => clearTimeout(timer);
  }, [visible, mounted, progress]);

  // Đóng hẳn → bỏ ảnh chụp cũ (lần mở sau chụp lại màn hình mới).
  useEffect(() => {
    if (mounted) return;
    setBackdrop(null);
    setFrame(null);
  }, [mounted]);

  // Nút back Android: listener đăng ký sau chạy trước → modal chồng trên cùng đóng trước.
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  // Vị trí khung trên màn hình = vị trí lớp phủ + layout của khung (chưa tính scale của hiệu ứng mở).
  const onDialogLayout = (e: LayoutChangeEvent) => {
    const { x, y } = e.nativeEvent.layout;
    wrapperRef.current?.measureInWindow((wx, wy) => setFrame({ x: wx + x, y: wy + y }));
  };

  const fadeStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const dialogStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: 0.96 + progress.value * 0.04 }],
  }));

  if (!mounted) return null;

  return (
    <Portal>
      <View ref={wrapperRef} style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, fadeStyle]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        {/* Chừa chỗ cho bàn phím: khung căn giữa phần màn hình còn lại, và co lại (ScrollView bên
            trong cuộn được) nếu không đủ cao. Không dùng KeyboardAvoidingView vì Android edge-to-edge. */}
        <View style={[styles.center, { paddingBottom: keyboardHeight + 16 }]} pointerEvents="box-none">
          <Animated.View onLayout={onDialogLayout} style={[styles.dialog, { width: dialogWidth }, dialogStyle]}>
            <GlassLayer frame={frame} backdrop={backdrop} blur={GLASS_BLUR} veil={GLASS_VEIL} />
            <View style={styles.body}>
              {titleLeading ? (
                // vd. ảnh món bên trái, tên bên phải (căn trái thay vì căn giữa)
                <View style={styles.titleRow}>
                  {titleLeading}
                  <View style={styles.titleText}>
                    <Txt variant="h2" style={styles.titleBeside}>
                      {title}
                    </Txt>
                    {typeof subtitle === 'string' ? (
                      subtitle ? (
                        <Txt variant="caption" muted numberOfLines={3}>
                          {subtitle}
                        </Txt>
                      ) : null
                    ) : (
                      subtitle
                    )}
                  </View>
                </View>
              ) : (
                <>
                  {icon ? (
                    <View style={styles.icon}>
                      <Icon name={icon} size={32} />
                    </View>
                  ) : null}
                  <Txt variant="h2" style={styles.title}>
                    {title}
                  </Txt>
                </>
              )}
              <View style={styles.content}>{children}</View>
              {actions && actions.length > 0 ? (
                <View style={styles.actions}>
                  {actions.map((a) => (
                    <Btn
                      key={a.text}
                      label={a.text}
                      icon={a.icon}
                      onPress={a.onPress}
                      disabled={a.disabled}
                      loading={a.loading}
                      variant={a.primary ? 'primary' : a.plain ? 'plain' : 'ghost'}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          </Animated.View>
        </View>
      </View>
    </Portal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: BACKDROP },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 16 },
  dialog: {
    maxHeight: '100%',
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: GLASS_BORDER,
  },
  // flexShrink để khi bàn phím mở, phần nội dung (ScrollView) co lại thay vì tràn khỏi khung.
  body: { flexShrink: 1, paddingTop: 20, paddingHorizontal: 20, paddingBottom: 20 },
  icon: { alignItems: 'center', marginBottom: 10 },
  title: { marginBottom: 12, textAlign: 'center', fontFamily: fontFamily.semibold },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  // tiêu đề cạnh ảnh (tên món / combo): to hơn h2 để nổi hơn tên thành phần bên dưới
  titleText: { flex: 1, gap: 2 },
  titleBeside: { fontFamily: fontFamily.bold, fontSize: 24, lineHeight: 30 },
  content: { flexShrink: 1, gap: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 18 },
});

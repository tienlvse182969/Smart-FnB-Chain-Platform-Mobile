import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useAppTheme } from '@/src/theme/use-theme';
import { Icon, type IconName } from './icon';
import { Txt } from './txt';

const TILE = 36;
const PAD = 16;
const GAP = 12;
/** Đường kẻ giữa hai dòng thụt vào bằng chỗ ô icon, như danh sách cài đặt của iOS/Android. */
const DIVIDER_INSET = PAD + TILE + GAP;

/**
 * Nhóm cài đặt: tiêu đề nhỏ viết hoa + một khối bo góc chứa các dòng, tự kẻ vạch mảnh giữa các dòng.
 * Con `null`/`false` bị bỏ qua nên truyền thẳng `{cond ? <Row/> : null}` được.
 */
export function SettingsSection({
  title,
  footer,
  children,
}: {
  title?: string;
  /** Ghi chú nhỏ dưới khối. */
  footer?: string;
  children: ReactNode;
}) {
  const theme = useAppTheme();

  return (
    <View style={styles.section}>
      {title ? (
        <Txt variant="caption" muted style={styles.sectionTitle}>
          {title}
        </Txt>
      ) : null}
      <View style={[styles.group, { backgroundColor: theme.fill_base, borderColor: theme.border_color_thin }]}>
        <SettingsGroup>{children}</SettingsGroup>
      </View>
      {footer ? (
        <Txt variant="tiny" muted style={styles.sectionFooter}>
          {footer}
        </Txt>
      ) : null}
    </View>
  );
}

/**
 * Các dòng liền nhau có kẻ vạch ở giữa, không có khung — để một component trả về nhiều dòng
 * (vd. máy in: thiết bị + kiểu in + nút) rồi đặt chung khối với dòng khác trong `SettingsSection`.
 */
export function SettingsGroup({ children }: { children: ReactNode }) {
  const theme = useAppTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <>
      {rows.map((row, index) => (
        <Fragment key={row.key ?? index}>
          {index > 0 ? <View style={[styles.divider, { backgroundColor: theme.border_color_thin }]} /> : null}
          {row}
        </Fragment>
      ))}
    </>
  );
}

/**
 * Một dòng cài đặt: ô icon bên trái, tiêu đề + mô tả, điều khiển bên phải (`trailing`).
 * `children` hiện dưới tiêu đề, thẳng hàng với chữ (vd. thanh chọn, nút, ghi chú).
 * Có `onPress` thì cả dòng bấm được và tự thêm mũi tên ">" bên phải (khi không truyền `trailing`).
 * Ô icon nền màu chủ đạo của chuỗi (`brand_primary`, Brand Manager đặt), icon màu `brand_on_primary`
 * (tự đổi đen/trắng theo màu chủ đạo cho đủ tương phản). `tileColor` thay nền cho trạng thái báo lỗi.
 */
export function SettingsRow({
  icon,
  tileColor,
  title,
  subtitle,
  subtitleColor,
  trailing,
  children,
  style,
  onPress,
  disabled,
}: {
  icon?: IconName;
  /** nền ô icon thay cho màu chủ đạo (vd. đỏ khi mất kết nối) — icon trên đó màu trắng */
  tileColor?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  subtitleColor?: string;
  trailing?: ReactNode;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  disabled?: boolean;
}) {
  const theme = useAppTheme();
  const end = trailing ?? (onPress ? <Icon name="chevronRight" size={18} color={theme.color_text_caption} /> : null);
  const content = (
    <>
      <View style={styles.rowHead}>
        {icon ? (
          <View style={[styles.tile, { backgroundColor: tileColor ?? theme.brand_primary }]}>
            <Icon name={icon} size={18} color={tileColor ? '#FFFFFF' : theme.brand_on_primary} />
          </View>
        ) : null}
        <View style={styles.rowText}>
          {typeof title === 'string' ? (
            <Txt variant="bodyStrong" numberOfLines={1}>
              {title}
            </Txt>
          ) : (
            title
          )}
          {subtitle ? (
            typeof subtitle === 'string' ? (
              <Txt variant="tiny" muted={!subtitleColor} color={subtitleColor}>
                {subtitle}
              </Txt>
            ) : (
              subtitle
            )
          ) : null}
        </View>
        {end ? <View style={styles.trailing}>{end}</View> : null}
      </View>
      {children ? <View style={[styles.rowBody, icon ? styles.rowBodyIndented : null]}>{children}</View> : null}
    </>
  );

  if (!onPress) return <View style={[styles.row, style]}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: theme.fill_tap },
        disabled && styles.disabled,
        style,
      ]}>
      {content}
    </Pressable>
  );
}

/** Dòng chỉ chứa nút hành động, canh phải — đặt cuối một nhóm. */
export function SettingsActions({ children }: { children: ReactNode }) {
  return <View style={styles.actions}>{children}</View>;
}

const styles = StyleSheet.create({
  section: { marginTop: 16 },
  sectionTitle: { textTransform: 'uppercase', letterSpacing: 0.8, marginLeft: 4, marginBottom: 8 },
  sectionFooter: { marginTop: 8, marginHorizontal: 4 },
  group: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: DIVIDER_INSET },
  row: { paddingHorizontal: PAD, paddingVertical: 14, gap: 12 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: GAP },
  tile: { width: TILE, height: TILE, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },
  trailing: { flexShrink: 0, alignItems: 'flex-end' },
  rowBody: { gap: 8 },
  disabled: { opacity: 0.5 },
  rowBodyIndented: { marginLeft: TILE + GAP },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: PAD,
    paddingVertical: 12,
  },
});

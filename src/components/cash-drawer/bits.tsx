import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { NumberBox } from '@/src/components/number-box';
import { Icon, type IconName } from '@/src/components/ui/icon';
import { Txt } from '@/src/components/ui/txt';
import { clockAt, formatVnd, relativeDateTimeAt } from '@/src/data/format';
import { movementSign, type CashMovement } from '@/src/data/cash-drawer';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';

/** Đỏ duy nhất của theme đen trắng — cùng mã với nhãn lỗi in/hoàn tiền (`status-badge`). */
export const DANGER = '#C0392B';

/** Khối nền trắng bo góc, viền mảnh — cùng kiểu dòng đơn ở Lịch sử đơn. */
export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useAppTheme();
  return (
    <View style={[styles.panel, { backgroundColor: theme.fill_base, borderColor: theme.border_color_thin }, style]}>
      {children}
    </View>
  );
}

/** Nhãn trạng thái kiểu `status-badge`: phân biệt bằng nền/viền/icon, chỉ dùng đỏ cho việc cần xử lý. */
export function CashTag({
  label,
  icon,
  variant = 'outline',
}: {
  label: string;
  icon?: IconName;
  variant?: 'solid' | 'outline' | 'muted' | 'danger';
}) {
  const theme = useAppTheme();
  const solid = variant === 'solid';
  const fg = solid ? theme.brand_on_primary : variant === 'danger' ? DANGER : theme.color_text_base;
  return (
    <View
      style={[
        styles.tag,
        {
          backgroundColor: solid ? theme.brand_primary : 'transparent',
          borderColor: variant === 'danger' ? DANGER : theme.border_color_base,
          opacity: variant === 'muted' ? 0.6 : 1,
        },
      ]}>
      {icon ? <Icon name={icon} size={11} color={fg} /> : null}
      <Txt variant="tiny" color={fg} numberOfLines={1} textBreakStrategy="simple">
        {label}
      </Txt>
    </View>
  );
}

/** "+125.000₫" / "−40.000₫" theo chiều tiền vào/ra két. */
export const signedVnd = (amount: number) => `${amount < 0 ? '−' : '+'}${formatVnd(Math.abs(amount))}`;

/** Một dòng nhãn — số tiền, dùng trong bảng tổng kỳ và kết quả chốt két. */
export function AmountLine({
  label,
  value,
  strong,
  color,
}: {
  label: string;
  value: string;
  strong?: boolean;
  color?: string;
}) {
  return (
    <View style={styles.amountLine}>
      <Txt variant={strong ? 'bodyStrong' : 'body'} muted={!strong} style={styles.amountLabel}>
        {label}
      </Txt>
      <Txt variant={strong ? 'title' : 'bodyStrong'} color={color} style={strong ? styles.amountStrong : undefined}>
        {value}
      </Txt>
    </View>
  );
}

/** Tên hiển thị của một giao dịch: "Thu đơn #042", "Chi ra · Mua đá"… */
export function useMovementTitle() {
  const { t } = useTranslation();
  return (m: CashMovement) => {
    if (m.kind === 'SALE' || m.kind === 'REFUND') {
      // Mã đơn (orderCode); thiếu mã thì mới dùng số thứ tự đơn.
      const number = m.orderCode ?? String(m.callNumber ?? 0).padStart(3, '0');
      return t(`cashDrawer.kind.${m.kind}`, { number });
    }
    const base = t(`cashDrawer.kind.${m.kind}`);
    return m.reason ? `${base} · ${t(`cashDrawer.reason.${m.reason}`)}` : base;
  };
}

export function MovementRow({
  movement,
  showDate,
  last,
  onPress,
}: {
  movement: CashMovement;
  showDate?: boolean;
  last?: boolean;
  /** có thì dòng bấm được (vd. mở chi tiết đơn của dòng thu đơn) */
  onPress?: () => void;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const title = useMovementTitle();
  const signed = movementSign(movement.kind) * movement.amount;
  const icon: IconName =
    movement.kind === 'SALE' ? 'receipt' : movement.kind === 'REFUND' ? 'refund' : movement.kind === 'CASH_IN' ? 'cashIn' : 'cashOut';
  const incoming = signed >= 0;
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [
        styles.row,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border_color_thin },
        pressed && styles.rowPressed,
      ]}>
      {/* thu đơn: ô số đơn như lịch sử đơn; các dòng khác: icon tròn, cùng bề ngang để tên giao dịch thẳng hàng */}
      <View style={styles.rowLead}>
        {movement.kind === 'SALE' && movement.callNumber != null ? (
          <NumberBox label={t('baristaQueue.orderLabel')} value={String(movement.callNumber).padStart(3, '0')} compact />
        ) : (
          <View style={[styles.rowIcon, { backgroundColor: incoming ? theme.brand_primary : theme.fill_grey }]}>
            <Icon name={icon} size={16} color={incoming ? theme.brand_on_primary : theme.color_text_base} />
          </View>
        )}
      </View>
      <View style={styles.rowInfo}>
        <Txt variant="bodyStrong" numberOfLines={1}>
          {title(movement)}
        </Txt>
        <Txt variant="caption" muted numberOfLines={1}>
          {showDate ? relativeDateTimeAt(movement.at) : clockAt(movement.at)}
          {movement.note ? ` · ${t('cashDrawer.notePrefix', { note: movement.note })}` : ''}
        </Txt>
      </View>
      <View style={styles.rowSide}>
        <Txt
          variant="bodyStrong"
          muted={!incoming}
          style={[styles.rowAmount, movement.pendingApproval && styles.rowAmountPending]}>
          {signedVnd(signed)}
        </Txt>
        {movement.pendingApproval ? <CashTag label={t('cashDrawer.pending')} icon="timer" /> : null}
      </View>
      {onPress ? <Icon name="chevronRight" size={16} color={theme.color_text_caption} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 16 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  amountLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, paddingVertical: 3 },
  amountLabel: { flexShrink: 1 },
  amountStrong: { fontFamily: fontFamily.bold },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  rowPressed: { opacity: 0.6 },
  rowLead: { minWidth: 40, alignItems: 'center' },
  rowIcon: { width: 36, height: 36, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  rowInfo: { flex: 1, gap: 2 },
  rowSide: { alignItems: 'flex-end', gap: 4 },
  rowAmount: { fontFamily: fontFamily.bold, fontSize: 15 },
  // khoản chờ duyệt chưa tính vào két → chữ nhạt
  rowAmountPending: { opacity: 0.45 },
});

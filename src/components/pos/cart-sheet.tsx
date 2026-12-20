import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { cartLineView, LINE_TEXT_INSET, OrderLineView } from '@/src/components/pos/order-line-view';
import { AppModal } from '@/src/components/ui/app-modal';
import { Btn } from '@/src/components/ui/button';
import { Icon, IconButton } from '@/src/components/ui/icon';
import { Stepper } from '@/src/components/ui/stepper';
import { Txt } from '@/src/components/ui/txt';
import { formatVnd } from '@/src/data/format';
import type { CartLine } from '@/src/data/store';
import { useCustomerDisplay } from '@/src/stations/customer-display-context';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';

const DANGER = '#C0392B';

/** Khoảng cách từ thanh giỏ nổi tới hai cạnh bên của lưới món. */
export const CART_BAR_INSET = 12;
/** Khoảng cách tới đáy, hẹp hơn hai bên để thanh nằm thấp, đỡ che lưới món. */
const CART_BAR_BOTTOM = 6;

/**
 * Thanh giỏ hàng nổi trên lưới món (CS-01): số món + tổng tiền và nút Xem giỏ hàng (thanh toán nằm trong
 * hộp giỏ hàng để thu ngân kiểm tra đơn trước).
 * Bo 4 góc, đổ bóng, cách hai bên `CART_BAR_INSET`, cách đáy `CART_BAR_BOTTOM`; lưới món cuộn bên dưới nên cần chừa `onHeight`
 * ở cuối danh sách. Màn hình khách mất kết nối thì hiện cảnh báo đỏ (BR-47) — chạm để mở hộp ghép lại.
 */
export function CartBar({
  count,
  total,
  onOpen,
  onHeight,
}: {
  count: number;
  total: number;
  onOpen: () => void;
  /** chiều cao thanh + khoảng cách đáy — phần lưới món bị che */
  onHeight?: (height: number) => void;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const { link, openPairing } = useCustomerDisplay();
  const empty = count === 0;

  // thêm món → số món nảy nhẹ để thu ngân biết đã vào giỏ
  const bump = useSharedValue(1);
  const lastCount = useRef(count);
  useEffect(() => {
    if (count > lastCount.current) bump.value = withSequence(withTiming(1.25, { duration: 110 }), withTiming(1, { duration: 160 }));
    lastCount.current = count;
  }, [count, bump]);
  const bumpStyle = useAnimatedStyle(() => ({ transform: [{ scale: bump.value }] }));

  return (
    <View
      style={styles.floatWrap}
      pointerEvents="box-none"
      onLayout={(e) => onHeight?.(e.nativeEvent.layout.height + CART_BAR_BOTTOM)}>
      <View style={[styles.bar, { backgroundColor: theme.fill_base, borderColor: theme.border_color_thin }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('pos.viewCart')}
          disabled={empty}
          onPress={onOpen}
          style={({ pressed }) => [styles.summary, pressed && styles.pressed]}>
          <View style={[styles.bagIcon, { borderColor: theme.border_color_base }]}>
            <Icon name="pos" size={20} color={empty ? theme.color_text_caption : theme.color_text_base} />
            {!empty ? (
              <Animated.View style={[styles.badge, { backgroundColor: theme.brand_primary }, bumpStyle]}>
                <Txt variant="tiny" color={theme.brand_on_primary} style={styles.badgeText}>
                  {count > 99 ? '99+' : count}
                </Txt>
              </Animated.View>
            ) : null}
          </View>
          <View style={styles.summaryText}>
            <Txt variant="caption" muted numberOfLines={1}>
              {empty ? t('pos.emptyCartTitle') : t('pos.cartCount', { count })}
            </Txt>
            <Txt style={[styles.total, empty && { color: theme.color_text_caption }]} numberOfLines={1}>
              {formatVnd(total)}
            </Txt>
          </View>
        </Pressable>
  
        {link.status === 'disconnected' ? (
          <Pressable
            accessibilityRole="button"
            onPress={openPairing}
            style={({ pressed }) => [styles.displayWarn, { borderColor: DANGER }, pressed && styles.pressed]}>
            <Icon name="cast" size={15} color={DANGER} />
            <Txt variant="label" color={DANGER} numberOfLines={1} style={styles.displayWarnText}>
              {t('pos.displayDisconnected')}
            </Txt>
          </Pressable>
        ) : null}
  
        {/* không có nút Thanh toán ở đây: thu ngân phải mở giỏ kiểm tra lại rồi mới thanh toán trong hộp giỏ hàng */}
        <View style={styles.actions}>
          <Btn label={t('pos.viewCart')} icon="list" disabled={empty} onPress={onOpen} />
        </View>
      </View>
    </View>
  );
}

/**
 * Hộp xem giỏ hàng: mỗi món một khối (ảnh, tên, giá, tuỳ chọn kèm tên nhóm); combo liệt kê từng món con
 * kèm ảnh. Chỉnh số lượng, sửa, xoá từng món, xoá cả đơn và thanh toán ngay tại đây.
 *
 * Render qua portal của AppModal nên KHÔNG gọi `useStore()` bên trong — mọi dữ liệu đi qua props.
 */
export function CartDialog({
  visible,
  cart,
  imageById,
  count,
  total,
  checkingOut,
  onClose,
  onExited,
  onQty,
  onEdit,
  onRemove,
  onClear,
  onCheckout,
}: {
  visible: boolean;
  cart: CartLine[];
  imageById: Map<string, string>;
  count: number;
  total: number;
  checkingOut: boolean;
  onClose: () => void;
  /** hộp đã đóng hẳn — lúc này mới mở hộp khác (dialog sửa món, thanh toán) để giữ được nền kính mờ */
  onExited?: () => void;
  onQty: (key: string, qty: number) => void;
  onEdit: (line: CartLine) => void;
  onRemove: (key: string) => void;
  onClear: () => void;
  onCheckout: () => void;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();

  return (
    <AppModal
      visible={visible}
      icon="pos"
      title={`${t('pos.cartTitle')} · ${t('pos.cartCount', { count })}`}
      onClose={onClose}
      onExited={onExited}
      maxWidth={720}
      actions={[
        { text: t('pos.clearCartConfirm'), icon: 'remove', plain: true, onPress: onClear },
        { text: t('pos.addMore'), onPress: onClose },
        {
          // tổng tiền đã hiện ngay phía trên nút
          text: t('pos.checkoutBtn'),
          icon: 'payment',
          primary: true,
          loading: checkingOut,
          disabled: !cart.length,
          onPress: onCheckout,
        },
      ]}>
      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {cart.map((l) => (
          <OrderLineView
            key={l.key}
            line={cartLineView(l, (id) => imageById.get(id))}
            onPress={() => onEdit(l)}
            accessibilityLabel={`${t('pos.editLine')}: ${l.name}`}
            footer={
              <View style={styles.lineFoot}>
                <Stepper value={l.qty} size="sm" onChange={(q) => onQty(l.key, q)} />
                <View style={styles.lineActions}>
                  <IconButton name="edit" size={16} onPress={() => onEdit(l)} />
                  <IconButton name="remove" size={16} onPress={() => onRemove(l.key)} />
                </View>
              </View>
            }
          />
        ))}
      </ScrollView>
      <View style={[styles.totalRow, { borderTopColor: theme.border_color_base }]}>
        <Txt variant="title" muted>
          {t('pos.totalLabel')}
        </Txt>
        <Txt style={styles.dialogTotal}>{formatVnd(total)}</Txt>
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  // nổi trên lưới món, không chạm cạnh trái/phải/dưới
  floatWrap: { position: 'absolute', left: CART_BAR_INSET, right: CART_BAR_INSET, bottom: CART_BAR_BOTTOM },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    boxShadow: '0px 6px 24px rgba(0, 0, 0, 0.16)',
  },
  summary: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 },
  pressed: { opacity: 0.55 },
  bagIcon: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: -7,
    right: -9,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: fontFamily.bold, fontSize: 12, lineHeight: 15 },
  summaryText: { flexShrink: 1, gap: 1 },
  total: { fontFamily: fontFamily.bold, fontSize: 20, lineHeight: 26 },
  displayWarn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  displayWarnText: { flexShrink: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // co lại khi giỏ dài để tổng tiền và các nút luôn nằm trong khung
  list: { flexGrow: 0, flexShrink: 1 },
  listContent: { paddingBottom: 4 },
  lineFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: LINE_TEXT_INSET },
  lineActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: 1,
  },
  dialogTotal: { fontFamily: fontFamily.bold, fontSize: 22, lineHeight: 28 },
});

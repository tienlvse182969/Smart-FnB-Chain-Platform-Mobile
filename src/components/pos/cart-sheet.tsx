import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { DialogItemImage } from '@/src/components/pos/item-options-dialog';
import { AppModal } from '@/src/components/ui/app-modal';
import { Btn } from '@/src/components/ui/button';
import { Icon, IconButton } from '@/src/components/ui/icon';
import { Stepper } from '@/src/components/ui/stepper';
import { Txt } from '@/src/components/ui/txt';
import { formatVnd } from '@/src/data/format';
import { extraLabel, optionLabel, sizeOf } from '@/src/data/order-utils';
import type { CartComboComponent, CartLine } from '@/src/data/store';
import { SIZE_GROUP_ID, type OrderOption, type SelectedExtra } from '@/src/data/types';
import { useCustomerDisplay } from '@/src/stations/customer-display-context';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';

const DANGER = '#C0392B';

/**
 * Tuỳ chọn (kèm tên nhóm, trừ size) rồi topping, mỗi cái một dòng gạch đầu dòng: "Đường: Ít", "Thêm Pudding".
 * Size (nhóm có mã SIZE) hiện thành khung cạnh tên món — giống màn hình khách.
 */
const optionLines = (options: OrderOption[], extras: SelectedExtra[] = []) => [
  ...options.filter((o) => o.groupId !== SIZE_GROUP_ID).map(optionLabel),
  ...extras.map(extraLabel),
];

/** Danh sách tuỳ chọn, mỗi dòng một gạch đầu dòng. */
function OptionBullets({ lines }: { lines: string[] }) {
  if (!lines.length) return null;
  return (
    <View>
      {lines.map((line, i) => (
        <View key={`${i}:${line}`} style={styles.bulletRow}>
          <Txt variant="caption" muted>
            •
          </Txt>
          <Txt variant="caption" muted style={styles.bulletText}>
            {line}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** Món con trong combo đã gộp: cùng món + cùng tuỳ chọn + cùng topping thì hiện một dòng "2× …". */
type ComboPart = {
  key: string;
  menuItemId: string;
  name: string;
  quantity: number;
  size?: string;
  details: string[];
};

/** Chữ trong khung size, kèm tên nhóm: "Kích cỡ M" (giống màn hình khách). */
const sizeBadgeText = (options: OrderOption[]) => {
  const size = sizeOf(options);
  if (!size) return undefined;
  return size.groupLabel ? `${size.groupLabel} ${size.label}` : size.label;
};

/** Khung size cạnh tên món, vd. [Kích cỡ M] — chỉ có khi món thuộc nhóm tuỳ chọn mã SIZE. */
function SizeBadge({ label, small }: { label: string; small?: boolean }) {
  const theme = useAppTheme();
  return (
    <View style={[styles.sizeBadge, small && styles.sizeBadgeSmall, { borderColor: theme.border_color_base }]}>
      <Txt variant={small ? 'label' : 'bodyStrong'} style={styles.strong}>
        {label}
      </Txt>
    </View>
  );
}

function mergeComboParts(components: CartComboComponent[]): ComboPart[] {
  const parts = new Map<string, ComboPart>();
  for (const c of components) {
    const key = [
      c.menuItemId,
      c.options.map((o) => o.choiceId).sort().join(','),
      c.extras.map((e) => `${e.extraId}x${e.qty}`).sort().join(','),
    ].join('|');
    const found = parts.get(key);
    if (found) found.quantity += c.quantity;
    else
      parts.set(key, {
        key,
        menuItemId: c.menuItemId,
        name: c.itemName,
        quantity: c.quantity,
        size: sizeBadgeText(c.options),
        details: optionLines(c.options, c.extras),
      });
  }
  return [...parts.values()];
}

/** Khoảng cách từ thanh giỏ nổi tới các cạnh của lưới món. */
export const CART_BAR_INSET = 12;

/**
 * Thanh giỏ hàng nổi trên lưới món (CS-01): số món + tổng tiền và nút Xem giỏ hàng (thanh toán nằm trong
 * hộp giỏ hàng để thu ngân kiểm tra đơn trước).
 * Bo 4 góc, đổ bóng, cách các cạnh `CART_BAR_INSET`; lưới món cuộn bên dưới nên cần chừa `onHeight`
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
      onLayout={(e) => onHeight?.(e.nativeEvent.layout.height + CART_BAR_INSET)}>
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
            <Icon name="displayOff" size={15} color={DANGER} />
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
          <View key={l.key} style={[styles.line, { borderBottomColor: theme.border_color_thin }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('pos.editLine')}: ${l.name}`}
              onPress={() => onEdit(l)}
              style={({ pressed }) => [styles.lineMain, pressed && styles.pressed]}>
              <DialogItemImage uri={imageById.get(l.menuItemId)} size={56} />
              <View style={styles.lineText}>
                <View style={styles.titleRow}>
                  <View style={styles.nameRow}>
                    <Txt variant="title" numberOfLines={2} style={[styles.lineName, styles.strong]}>
                      {l.name}
                    </Txt>
                    {!l.combo && sizeBadgeText(l.options) ? <SizeBadge label={sizeBadgeText(l.options)!} /> : null}
                  </View>
                  <Txt variant="title" style={styles.strong}>
                    {formatVnd(l.unitPrice * l.qty)}
                  </Txt>
                </View>
                {l.combo ? (
                  <View style={[styles.parts, { borderLeftColor: theme.border_color_base }]}>
                    {mergeComboParts(l.combo.components).map((p) => (
                      <View key={p.key} style={styles.part}>
                        <DialogItemImage uri={imageById.get(p.menuItemId)} size={40} />
                        <View style={styles.partText}>
                          <View style={styles.nameRow}>
                            <Txt variant="bodyStrong" numberOfLines={1} style={styles.lineName}>
                              {p.quantity > 1 ? `${p.quantity}× ` : ''}
                              {p.name}
                            </Txt>
                            {p.size ? <SizeBadge label={p.size} small /> : null}
                          </View>
                          <OptionBullets lines={p.details} />
                        </View>
                      </View>
                    ))}
                  </View>
                ) : (
                  <OptionBullets lines={optionLines(l.options, l.extras)} />
                )}
                {l.note ? (
                  <Txt variant="caption" muted style={styles.note}>
                    “{l.note}”
                  </Txt>
                ) : null}
                {l.qty > 1 ? (
                  <Txt variant="caption" muted>
                    {l.qty} × {formatVnd(l.unitPrice)}
                  </Txt>
                ) : null}
              </View>
            </Pressable>
            <View style={styles.lineFoot}>
              <Stepper value={l.qty} size="sm" onChange={(q) => onQty(l.key, q)} />
              <View style={styles.lineActions}>
                <IconButton name="edit" size={16} onPress={() => onEdit(l)} />
                <IconButton name="remove" size={16} onPress={() => onRemove(l.key)} />
              </View>
            </View>
          </View>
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
  floatWrap: { position: 'absolute', left: CART_BAR_INSET, right: CART_BAR_INSET, bottom: CART_BAR_INSET },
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
  line: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  lineMain: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  lineText: { flex: 1, gap: 4 },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  lineName: { flexShrink: 1 },
  nameRow: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  sizeBadge: { borderWidth: 1.5, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 1 },
  sizeBadgeSmall: { borderWidth: 1, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 0 },
  strong: { fontFamily: fontFamily.bold },
  note: { fontStyle: 'italic' },
  // vạch dọc bên trái gom các món con của combo — giống màn hình khách
  parts: { gap: 8, marginTop: 4, paddingLeft: 12, borderLeftWidth: 2 },
  // nhiều dòng tuỳ chọn → món con cao hơn ảnh, neo ảnh lên đầu
  part: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  partText: { flex: 1, gap: 1 },
  bulletRow: { flexDirection: 'row', gap: 6 },
  bulletText: { flex: 1 },
  lineFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 68 },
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

import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { DialogItemImage } from '@/src/components/pos/item-options-dialog';
import { Txt } from '@/src/components/ui/txt';
import { formatVnd } from '@/src/data/format';
import { mapOptions } from '@/src/services/barista-api';
import { extraLabel, optionLabel, sizeOf } from '@/src/data/order-utils';
import type { CartComboComponent, CartLine } from '@/src/data/store';
import { SIZE_GROUP_ID, type HistoryOrder, type OrderOption, type SelectedExtra } from '@/src/data/types';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';

/** Một món con trong combo đã gộp: cùng món + cùng tuỳ chọn + cùng topping thì hiện một dòng "2× …". */
export type LineViewPart = {
  key: string;
  name: string;
  image?: string;
  /** số phần của món này trong MỘT combo */
  qty: number;
  size?: string;
  details: string[];
};

/** Dữ liệu hiển thị một dòng món — dùng chung cho giỏ hàng và chi tiết đơn trong lịch sử. */
export type LineView = {
  key: string;
  name: string;
  image?: string;
  size?: string;
  details: string[];
  /** có khi dòng là combo */
  parts?: LineViewPart[];
  note?: string;
  qty: number;
  unitPrice: number;
  /** dòng đã huỷ / đã hoàn tiền — làm mờ và gạch tên */
  cancelled?: boolean;
};

/** Chữ trong khung size, kèm tên nhóm: "Kích cỡ M" (giống màn hình khách). */
const sizeBadgeText = (options: OrderOption[]) => {
  const size = sizeOf(options);
  if (!size) return undefined;
  return size.groupLabel ? `${size.groupLabel} ${size.label}` : size.label;
};

/** Topping trong lịch sử đơn được chụp sẵn dạng "+Pudding ×2" → "Thêm Pudding ×2" như trong giỏ. */
const isExtraOption = (o: OrderOption) => o.groupId === 'extra' || o.label.startsWith('+');

/**
 * Tuỳ chọn (kèm tên nhóm, trừ size) rồi topping, mỗi cái một dòng gạch đầu dòng: "Đường: Ít", "Thêm Pudding".
 * Size (nhóm có mã SIZE) hiện thành khung cạnh tên món — giống màn hình khách.
 */
const optionLines = (options: OrderOption[], extras: SelectedExtra[] = []) => [
  ...options.filter((o) => o.groupId !== SIZE_GROUP_ID && !isExtraOption(o)).map(optionLabel),
  ...options.filter(isExtraOption).map((o) => `Thêm ${o.label.replace(/^\+/, '')}`),
  ...extras.map(extraLabel),
];

function mergeParts(parts: LineViewPart[]): LineViewPart[] {
  const merged = new Map<string, LineViewPart>();
  for (const p of parts) {
    const found = merged.get(p.key);
    if (found) found.qty += p.qty;
    else merged.set(p.key, { ...p });
  }
  return [...merged.values()];
}

/**
 * Ghi chú của cả combo: app gửi kèm món con đầu tiên (để pha chế thấy), dòng combo cha không có. Lấy ghi chú của dòng cha
 * nếu có, không thì gộp ghi chú (khác nhau) của các món con.
 */
const comboNote = (own: string | null | undefined, children: (string | null | undefined)[]) =>
  own?.trim() || [...new Set(children.map((n) => n?.trim()).filter(Boolean))].join('; ') || undefined;

const partKey = (menuItemId: string, options: OrderOption[], extras: string[] = []) =>
  [menuItemId, options.map((o) => o.choiceId || o.label).sort().join(','), [...extras].sort().join(',')].join('|');

/** Dòng giỏ hàng → dữ liệu hiển thị. */
export function cartLineView(line: CartLine, imageOf: (id: string) => string | undefined): LineView {
  return {
    key: line.key,
    name: line.name,
    image: imageOf(line.menuItemId),
    size: line.combo ? undefined : sizeBadgeText(line.options),
    details: line.combo ? [] : optionLines(line.options, line.extras),
    parts: line.combo
      ? mergeParts(
          line.combo.components.map((c: CartComboComponent) => ({
            key: partKey(c.menuItemId, c.options, c.extras.map((e) => `${e.extraId}x${e.qty}`)),
            name: c.itemName,
            image: imageOf(c.menuItemId),
            qty: c.quantity,
            size: sizeBadgeText(c.options),
            details: optionLines(c.options, c.extras),
          })),
        )
      : undefined,
    note: line.note,
    qty: line.qty,
    unitPrice: line.unitPrice,
  };
}

/**
 * Các dòng của một đơn trong lịch sử → dữ liệu hiển thị. Món con của combo là dòng riêng có `parentId`, số lượng
 * tính cho cả dòng combo (vd. 2 combo × 1 ly = 2) nên chia lại theo số combo để hiện giống giỏ hàng.
 */
export function historyLineViews(order: HistoryOrder, imageOf: (id: string) => string | undefined): LineView[] {
  const children = new Map<string, HistoryOrder['lines']>();
  for (const l of order.lines) {
    if (!l.parentId) continue;
    children.set(l.parentId, [...(children.get(l.parentId) ?? []), l]);
  }
  return order.lines
    .filter((l) => !l.parentId)
    .map((l) => {
      const kids = children.get(l.id) ?? [];
      const perCombo = (qty: number) => (l.qty > 0 && qty % l.qty === 0 ? qty / l.qty : qty);
      return {
        key: l.id,
        name: l.name,
        image: imageOf(l.comboId ?? l.menuItemId),
        size: kids.length ? undefined : sizeBadgeText(l.options),
        details: kids.length ? [] : optionLines(l.options),
        parts: kids.length
          ? mergeParts(
              kids.map((c) => ({
                key: partKey(c.menuItemId, c.options),
                name: c.name,
                image: imageOf(c.menuItemId),
                qty: perCombo(c.qty),
                size: sizeBadgeText(c.options),
                details: optionLines(c.options),
              })),
            )
          : undefined,
        note: kids.length ? comboNote(l.note, kids.map((c) => c.note)) : l.note,
        qty: l.qty,
        unitPrice: l.unitPrice,
        cancelled: l.status === 'Huỷ',
      };
    });
}

/** Một dòng món trên bill (`OrderReceipt.items`): món con của combo là dòng riêng có `parentId`. */
export type ReceiptLineSource = {
  id: string;
  itemName: string;
  quantity: number;
  unitPrice: string | number;
  selectedOptions: unknown;
  specialInstructions: string | null;
  parentId?: string | null;
  lineType?: string | null;
};

/**
 * Các dòng món trên bill → dữ liệu hiển thị giống giỏ hàng (bill không in ảnh). Bố cục này phải khớp bảng món của bill
 * PDF ở backend (`receipt-pdf.service.ts` → `itemsTable`).
 */
export function receiptLineViews(items: ReceiptLineSource[]): LineView[] {
  const children = new Map<string, ReceiptLineSource[]>();
  for (const i of items) {
    if (!i.parentId) continue;
    children.set(i.parentId, [...(children.get(i.parentId) ?? []), i]);
  }
  return items
    .filter((i) => !i.parentId)
    .map((i) => {
      const kids = children.get(i.id) ?? [];
      const combo = kids.length > 0 || i.lineType === 'COMBO';
      const options = combo ? [] : mapOptions(i.selectedOptions);
      const perCombo = (qty: number) => (i.quantity > 0 && qty % i.quantity === 0 ? qty / i.quantity : qty);
      return {
        key: i.id,
        name: i.itemName,
        size: sizeBadgeText(options),
        details: optionLines(options),
        parts: kids.length
          ? mergeParts(
              kids.map((c) => {
                const childOptions = mapOptions(c.selectedOptions);
                return {
                  key: partKey(c.itemName, childOptions),
                  name: c.itemName,
                  qty: perCombo(c.quantity),
                  size: sizeBadgeText(childOptions),
                  details: optionLines(childOptions),
                };
              }),
            )
          : undefined,
        note: kids.length
          ? comboNote(i.specialInstructions, kids.map((c) => c.specialInstructions))
          : (i.specialInstructions ?? undefined),
        qty: i.quantity,
        unitPrice: Number(i.unitPrice),
      };
    });
}

/** Danh sách tuỳ chọn, mỗi dòng một gạch đầu dòng (ghi chú cũng là một dòng: "Ghi chú: Ít ngọt", giống bill). */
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

/** Khung size cạnh tên món, vd. [Kích cỡ M] — chỉ có khi món thuộc nhóm tuỳ chọn mã SIZE. */
export function SizeBadge({ label, small }: { label: string; small?: boolean }) {
  const theme = useAppTheme();
  return (
    <View style={[styles.sizeBadge, small && styles.sizeBadgeSmall, { borderColor: theme.border_color_base }]}>
      <Txt variant={small ? 'label' : 'bodyStrong'} style={styles.strong}>
        {label}
      </Txt>
    </View>
  );
}

/**
 * Một dòng món: ảnh, tên + khung size, thành tiền bên phải; combo liệt kê món con kèm ảnh, có vạch dọc gom nhóm;
 * ghi chú; "2 × 35.000đ" khi nhiều hơn một phần. `footer` cho phần thao tác riêng (vd. bộ tăng giảm trong giỏ).
 */
export function OrderLineView({
  line,
  onPress,
  accessibilityLabel,
  footer,
  last,
}: {
  line: LineView;
  onPress?: () => void;
  accessibilityLabel?: string;
  /** phần dưới dòng món (vd. bộ tăng giảm trong giỏ, nhãn đã hoàn tiền) — không bị làm mờ theo dòng đã huỷ */
  footer?: ReactNode;
  /** dòng cuối danh sách: bỏ đường kẻ dưới */
  last?: boolean;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const main = (
    <>
      <DialogItemImage uri={line.image} size={56} />
      <View style={styles.lineText}>
        <View style={styles.titleRow}>
          <View style={styles.nameRow}>
            <Txt
              variant="title"
              numberOfLines={2}
              style={[styles.lineName, styles.strong, line.cancelled && styles.struck]}>
              {line.name}
            </Txt>
            {line.size ? <SizeBadge label={line.size} /> : null}
          </View>
          <Txt variant="title" style={[styles.strong, line.cancelled && styles.struck]}>
            {formatVnd(line.unitPrice * line.qty)}
          </Txt>
        </View>
        {line.parts ? (
          <View style={[styles.parts, { borderLeftColor: theme.border_color_base }]}>
            {line.parts.map((p) => (
              <View key={p.key} style={styles.part}>
                <DialogItemImage uri={p.image} size={40} />
                <View style={styles.partText}>
                  <View style={styles.nameRow}>
                    <Txt variant="bodyStrong" numberOfLines={1} style={styles.lineName}>
                      {p.qty > 1 ? `${p.qty}× ` : ''}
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
          <OptionBullets lines={line.details} />
        )}
        {line.note ? <OptionBullets lines={[t('orders.noteLine', { note: line.note })]} /> : null}
        {line.qty > 1 ? (
          <Txt variant="caption" muted>
            {line.qty} × {formatVnd(line.unitPrice)}
          </Txt>
        ) : null}
      </View>
    </>
  );
  return (
    <View
      style={[
        styles.line,
        { borderBottomColor: theme.border_color_thin },
        last && styles.lineLast,
      ]}>
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          onPress={onPress}
          style={({ pressed }) => [styles.lineMain, line.cancelled && styles.cancelled, pressed && styles.pressed]}>
          {main}
        </Pressable>
      ) : (
        <View style={[styles.lineMain, line.cancelled && styles.cancelled]}>{main}</View>
      )}
      {footer}
    </View>
  );
}

/** Thụt lề phần thao tác dưới dòng món cho thẳng với chữ (bỏ qua cột ảnh 56 + khoảng cách 12). */
export const LINE_TEXT_INSET = 68;

const styles = StyleSheet.create({
  line: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  lineLast: { borderBottomWidth: 0 },
  cancelled: { opacity: 0.5 },
  lineMain: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  pressed: { opacity: 0.55 },
  lineText: { flex: 1, gap: 4 },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  lineName: { flexShrink: 1 },
  struck: { textDecorationLine: 'line-through' },
  nameRow: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  sizeBadge: { borderWidth: 1.5, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 1 },
  sizeBadgeSmall: { borderWidth: 1, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 0 },
  strong: { fontFamily: fontFamily.bold },
  // vạch dọc bên trái gom các món con của combo — giống màn hình khách
  parts: { gap: 8, marginTop: 4, paddingLeft: 12, borderLeftWidth: 2 },
  // nhiều dòng tuỳ chọn → món con cao hơn ảnh, neo ảnh lên đầu
  part: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  partText: { flex: 1, gap: 1 },
  bulletRow: { flexDirection: 'row', gap: 6 },
  bulletText: { flex: 1 },
});

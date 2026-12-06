import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { formatVnd } from '@/src/data/format';
import {
  defaultSelection,
  extrasTotal,
  optionsFromSelection,
  selectionErrors,
  optionLabel,
  type OptionSelection,
} from '@/src/data/order-utils';
import { useStore, type CartComboComponent } from '@/src/data/store';
import {
  SIZE_GROUP_ID,
  type MenuCombo,
  type MenuComboComponent,
  type MenuItem,
  type OrderOption,
} from '@/src/data/types';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { AppModal } from '../ui/app-modal';
import { Field } from '../ui/field';
import { Icon } from '../ui/icon';
import { Stepper } from '../ui/stepper';
import { Txt } from '../ui/txt';
import { useScrollToEndOnKeyboard } from '../ui/use-keyboard';
import {
  DialogItemImage,
  ExtrasPicker,
  extraSelectionFrom,
  extrasFromSelection,
  extrasInvalid,
  OptionColumns,
  OptionGroupsPicker,
  OptionRow,
  optionStyles,
  selectionFromOptions,
  type ExtraSelection,
  WIDE_MIN_WINDOW,
} from './item-options-dialog';

export type ComboDraft = {
  qty: number;
  note: string;
  unitPrice: number;
  components: CartComboComponent[];
};

type ComponentState = {
  menuItemId: string;
  options: OptionSelection;
  extras: ExtraSelection;
};

const sameCode = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();
/** Mã nhóm để khớp quy tắc combo; nhóm thiếu `code` thì dùng `id`. */
const groupCode = (g: MenuItem['options'][number]) => g.code ?? g.id;

/**
 * Bỏ khỏi món các nhóm tuỳ chọn có quy tắc trong combo, để thu ngân không chọn được và không tính giá của chúng:
 * - "Luôn dùng" (FIXED): lựa chọn cố định đã gồm trong giá combo, backend tự gắn vào đơn.
 * - "Không cho chọn" (BLOCKED): backend từ chối đơn nếu có lựa chọn của nhóm này.
 * Backend cũ chưa gửi `optionRules` thì chỉ còn `fixedSizeCode`: ẩn nhóm Size như trước.
 */
const itemForComponent = (item: MenuItem, component: MenuComboComponent): MenuItem => {
  const rules = component.optionRules ?? [];
  const ruled = (g: MenuItem['options'][number]) =>
    rules.some((r) => sameCode(r.groupCode, groupCode(g))) ||
    (!!component.fixedSizeCode && g.id === SIZE_GROUP_ID);
  return item.options.some(ruled) ? { ...item, options: item.options.filter((g) => !ruled(g)) } : item;
};

/**
 * Lựa chọn "luôn dùng" của thành phần trên món đang chọn (vd. Kích cỡ M), giá cộng thêm 0 vì đã gồm trong giá combo.
 * Đưa vào tuỳ chọn của dòng giỏ để thu ngân và khách thấy; backend nhận đúng mã này và cũng tính 0đ.
 */
const fixedOptionsFor = (item: MenuItem, component: MenuComboComponent): OrderOption[] => {
  const rules = component.optionRules ?? [];
  const fixed: { group: MenuItem['options'][number]; code: string }[] = rules.length
    ? rules.flatMap((r) => {
        if (r.mode !== 'FIXED') return [];
        const group = item.options.find((g) => sameCode(groupCode(g), r.groupCode));
        return group ? [{ group, code: r.optionCode }] : [];
      })
    : component.fixedSizeCode
      ? item.options.filter((g) => g.id === SIZE_GROUP_ID).map((group) => ({ group, code: component.fixedSizeCode! }))
      : [];
  return fixed.flatMap(({ group, code }) => {
    // `code` của lựa chọn khớp đúng như backend (so sánh phân biệt hoa thường); lựa chọn thiếu `code` thì so theo tên
    const choice = group.choices.find((c) => (c.code ?? c.label) === code);
    return choice
      ? [{ groupId: group.id, groupLabel: group.label, choiceId: choice.id, label: choice.label, priceDelta: 0, isDefault: !!choice.isDefault }]
      : [];
  });
};

/** Chữ hiện dưới tên thành phần, vd. "Kích cỡ: M · Đá: Ít đá"; rỗng khi thành phần không có lựa chọn cố định. */
const fixedLabel = (item: MenuItem | undefined, component: MenuComboComponent) =>
  item ? fixedOptionsFor(item, component).map(optionLabel).join(' · ') : '';

function initialChoice(component: MenuComboComponent) {
  return (
    component.choices.find((c) => c.isDefault && c.available) ??
    component.choices.find((c) => c.available) ??
    component.choices[0]
  );
}

/**
 * Chọn combo: mỗi thành phần chọn một món (thành phần cố định chỉ có một món), rồi chọn tuỳ chọn
 * và topping cho món đó. Giá = giá combo + (phụ thu + tuỳ chọn + topping) × số ly của thành phần.
 */
export function ComboOptionsDialog({
  visible,
  combo,
  onDismiss,
  onConfirm,
  initial,
}: {
  visible: boolean;
  combo: MenuCombo | null;
  onDismiss: () => void;
  onConfirm: (draft: ComboDraft) => void;
  /** Có khi sửa lại một dòng combo đã có trong giỏ: mở với lựa chọn cũ, nút đổi thành "Cập nhật". */
  initial?: Omit<ComboDraft, 'unitPrice'> | null;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { state, isOptionAvailable } = useStore();
  const menuById = useMemo(() => new Map(state.menu.map((m) => [m.id, m])), [state.menu]);
  // màn rộng (tablet ngang): dialog rộng hơn, mỗi thành phần chia 2 cột như dialog chọn món
  const wide = useWindowDimensions().width >= WIDE_MIN_WINDOW;
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [parts, setParts] = useState<Record<string, ComponentState>>({});
  const scrollRef = useRef<ScrollView>(null);
  const noteFocus = useScrollToEndOnKeyboard(scrollRef);

  const stateFor = (component: MenuComboComponent, menuItemId: string): ComponentState => {
    const item = menuById.get(menuItemId);
    return {
      menuItemId,
      options: item ? defaultSelection(itemForComponent(item, component)) : {},
      extras: {},
    };
  };

  useEffect(() => {
    if (!visible || !combo) return;
    setQty(initial?.qty ?? 1);
    setNote(initial?.note ?? '');
    setParts(
      Object.fromEntries(
        combo.components.map((c) => {
          // sửa dòng trong giỏ: lấy lại món + tuỳ chọn + topping đã chọn nếu món đó vẫn thuộc thành phần
          const saved = initial?.components.find((x) => x.componentId === c.id);
          const savedItem = saved ? menuById.get(saved.menuItemId) : undefined;
          if (saved && savedItem && c.choices.some((x) => x.menuItemId === saved.menuItemId)) {
            const item = itemForComponent(savedItem, c);
            return [
              c.id,
              {
                menuItemId: saved.menuItemId,
                options: selectionFromOptions(item, saved.options),
                extras: extraSelectionFrom(saved.extras),
              },
            ];
          }
          return [c.id, stateFor(c, initialChoice(c)?.menuItemId ?? '')];
        }),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, combo?.id, initial]);

  const { unitPrice, components, valid } = useMemo(() => {
    if (!combo) return { unitPrice: 0, components: [] as CartComboComponent[], valid: false };
    let price = combo.price;
    let ok = true;
    const out: CartComboComponent[] = [];
    for (const c of combo.components) {
      const part = parts[c.id];
      const choice = c.choices.find((x) => x.menuItemId === part?.menuItemId);
      const base = choice ? menuById.get(choice.menuItemId) : undefined;
      if (!part || !choice || !base || !choice.available) {
        ok = false;
        continue;
      }
      const item = itemForComponent(base, c);
      // lựa chọn "luôn dùng" của combo đứng trước (giá 0), rồi tới lựa chọn thu ngân chọn
      const options = [...fixedOptionsFor(base, c), ...optionsFromSelection(item, part.options)];
      const extras = extrasFromSelection(item, part.extras);
      if (selectionErrors(item, part.options, isOptionAvailable).length || extrasInvalid(item, part.extras)) ok = false;
      const deltas = options.reduce((s, o) => s + o.priceDelta, 0) + extrasTotal(extras);
      price += (choice.surcharge + deltas) * c.quantity;
      out.push({
        componentId: c.id,
        componentName: c.name,
        quantity: c.quantity,
        menuItemId: choice.menuItemId,
        itemName: choice.name,
        options,
        extras,
      });
    }
    return { unitPrice: price, components: out, valid: ok && out.length === combo.components.length };
  }, [combo, parts, menuById, isOptionAvailable]);

  if (!combo) return null;

  const update = (componentId: string, patch: Partial<ComponentState>) =>
    setParts((prev) => ({ ...prev, [componentId]: { ...prev[componentId], ...patch } }));

  return (
    <AppModal
      visible={visible}
      title={combo.name}
      titleLeading={<DialogItemImage uri={combo.image} />}
      subtitle={combo.description}
      onClose={onDismiss}
      maxWidth={wide ? 860 : 460}
      actions={[
        { text: t('common.cancel'), onPress: onDismiss },
        {
          text: t(initial ? 'itemOptionsDialog.updateBtn' : 'itemOptionsDialog.addBtn', {
            total: formatVnd(unitPrice * qty),
          }),
          onPress: () => onConfirm({ qty, note: note.trim(), unitPrice, components }),
          primary: true,
          disabled: !valid,
        },
      ]}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={optionStyles.body}
        keyboardShouldPersistTaps="handled">
        {combo.components.map((c) => {
          const part = parts[c.id];
          const base = part ? menuById.get(part.menuItemId) : undefined;
          const item = base ? itemForComponent(base, c) : undefined;
          const qtySuffix = c.quantity > 1 ? ` ×${c.quantity}` : '';
          const choiceList =
            c.type === 'CHOICE' ? (
              <View style={optionStyles.group}>
                {c.choices.map((x) => (
                  <OptionRow
                    key={x.menuItemId}
                    label={x.surcharge ? `${x.name}  (+${formatVnd(x.surcharge)})` : x.name}
                    checked={part?.menuItemId === x.menuItemId}
                    multiple={false}
                    disabled={!x.available || !menuById.has(x.menuItemId)}
                    soldOutLabel={t('itemOptionsDialog.soldOut')}
                    onPress={() => setParts((prev) => ({ ...prev, [c.id]: stateFor(c, x.menuItemId) }))}
                  />
                ))}
              </View>
            ) : null;
          return (
            // nền đặc (không trong suốt) để card nổi rõ trên lớp kính mờ của hộp thoại
            <View
              key={c.id}
              style={[styles.component, { backgroundColor: theme.fill_base, borderColor: theme.border_color_thin }]}>
              {/* ảnh của món đang chọn cho thành phần này (đổi theo lựa chọn); chưa có ảnh thì khung rỗng */}
              <DialogItemImage uri={base?.image} size={56} />
              <View style={styles.componentBody}>
                {/* thành phần được chọn món: tên thành phần; món cố định: tên món (tên thành phần thường trùng
                    tên món → không lặp 2 dòng) */}
                <Txt variant="h2" style={styles.componentName}>
                  {c.type === 'CHOICE' ? c.name : (c.choices[0]?.name ?? c.name)}
                  {qtySuffix}
                </Txt>
                {fixedLabel(base, c) ? (
                  // nhóm "luôn dùng" bị ẩn khỏi danh sách chọn: ghi rõ combo đã chọn sẵn gì để thu ngân báo khách
                  <View style={styles.fixedRow}>
                    <Icon name="lock" size={13} color={theme.color_text_caption} />
                    <Txt variant="caption" muted style={styles.fixedText}>
                      {t('itemOptionsDialog.fixedInCombo', { options: fixedLabel(base, c) })}
                    </Txt>
                  </View>
                ) : null}
                {wide && item && part ? (
                  // màn rộng: danh sách món đứng đầu cột trái, các nhóm tuỳ chọn + topping chia vào 2 cột
                  <OptionColumns
                    item={item}
                    selected={part.options}
                    onChange={(options) => update(c.id, { options })}
                    isOptionAvailable={isOptionAvailable}
                    extraSel={part.extras}
                    onExtrasChange={(extras) => update(c.id, { extras })}
                    leading={choiceList ? { key: 'choices', weight: c.choices.length, node: choiceList } : undefined}
                  />
                ) : (
                  choiceList
                )}
                {!wide && item && part ? (
                  <>
                    <OptionGroupsPicker
                      item={item}
                      selected={part.options}
                      onChange={(options) => update(c.id, { options })}
                      isOptionAvailable={isOptionAvailable}
                    />
                    <ExtrasPicker item={item} selected={part.extras} onChange={(extras) => update(c.id, { extras })} />
                  </>
                ) : null}
              </View>
            </View>
          );
        })}

        <View style={optionStyles.qtyRow}>
          <Txt variant="bodyStrong">{t('itemOptionsDialog.qtyLabel')}</Txt>
          <Stepper value={qty} onChange={setQty} />
        </View>

        <Field
          label={t('itemOptionsDialog.noteLabel')}
          placeholder={t('itemOptionsDialog.notePlaceholder')}
          value={note}
          onChangeText={setNote}
          onFocus={noteFocus.onFocus}
          onBlur={noteFocus.onBlur}
        />
      </ScrollView>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 520 },
  component: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    // lề trong rộng hơn để nội dung không sát mép card
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 12,
  },
  // cao tối thiểu bằng ảnh, căn giữa: thành phần cố định chỉ một dòng tên thì nằm giữa cạnh ảnh
  componentBody: { flex: 1, gap: 4, minHeight: 56, justifyContent: 'center' },
  // tên thành phần / món cố định to và đậm hơn các tuỳ chọn bên dưới
  componentName: { fontFamily: fontFamily.semibold },
  fixedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fixedText: { flexShrink: 1 },
});

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { formatVnd } from '@/src/data/format';
import {
  defaultSelection,
  extrasTotal,
  optionsFromSelection,
  selectionErrors,
  type OptionSelection,
} from '@/src/data/order-utils';
import { useStore, type CartComboComponent } from '@/src/data/store';
import {
  type MenuCombo,
  type MenuComboComponent,
  type MenuItem,
  type MenuOptionGroup,
  type OrderOption,
} from '@/src/data/types';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { AppModal } from '../ui/app-modal';
import { Field } from '../ui/field';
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

const ruleFor = (group: MenuOptionGroup, component: MenuComboComponent) => {
  const code = (group.code ?? group.id).toUpperCase();
  return component.optionRules.find((r) => r.groupCode.toUpperCase() === code);
};

/** Nhóm có quy tắc (cố định / không áp dụng) không hiện để chọn; nhóm còn lại khách tự chọn như món lẻ. */
const itemForComponent = (item: MenuItem, component: MenuComboComponent): MenuItem =>
  component.optionRules.length ? { ...item, options: item.options.filter((g) => !ruleFor(g, component)) } : item;

/** Lựa chọn cố định của combo: hiện trên dòng giỏ hàng, giá 0 vì đã gồm trong giá combo. Backend tự gán và kiểm lại. */
function fixedOptions(item: MenuItem, component: MenuComboComponent): OrderOption[] {
  return item.options.flatMap((g) => {
    const rule = ruleFor(g, component);
    if (rule?.mode !== 'FIXED') return [];
    const choice = g.choices.find((c) => (c.code ?? c.label) === rule.optionCode);
    return choice
      ? [{ groupId: g.id, groupLabel: g.label, choiceId: choice.id, label: choice.label, priceDelta: 0, isDefault: true }]
      : [];
  });
}

/** Mô tả quy tắc cố định để thu ngân thấy, vd. "Size: L". */
const fixedLabel = (item: MenuItem, component: MenuComboComponent) =>
  fixedOptions(item, component).map((o) => `${o.groupLabel}: ${o.label}`).join(' · ');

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
      const options = [...fixedOptions(base, c), ...optionsFromSelection(item, part.options)];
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
            <View key={c.id} style={[styles.component, { borderColor: theme.border_color_thin }]}>
              {/* ảnh của món đang chọn cho thành phần này (đổi theo lựa chọn); chưa có ảnh thì khung rỗng */}
              <DialogItemImage uri={base?.image} size={56} />
              <View style={styles.componentBody}>
                {/* thành phần được chọn món: tên thành phần; món cố định: tên món (tên thành phần thường trùng
                    tên món → không lặp 2 dòng) */}
                <Txt variant="h2" style={styles.componentName}>
                  {c.type === 'CHOICE' ? c.name : (c.choices[0]?.name ?? c.name)}
                  {qtySuffix}
                </Txt>
                {base && fixedLabel(base, c) ? (
                  <Txt variant="caption" muted>
                    {t('comboOptionsDialog.fixed', { value: fixedLabel(base, c) })}
                  </Txt>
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
    padding: 10,
    gap: 12,
  },
  // cao tối thiểu bằng ảnh, căn giữa: thành phần cố định chỉ một dòng tên thì nằm giữa cạnh ảnh
  componentBody: { flex: 1, gap: 4, minHeight: 56, justifyContent: 'center' },
  // tên thành phần / món cố định to và đậm hơn các tuỳ chọn bên dưới
  componentName: { fontFamily: fontFamily.semibold },
});

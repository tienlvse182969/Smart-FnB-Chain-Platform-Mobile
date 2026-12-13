import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { toast } from '@/src/components/ui/toast';
import { formatVnd } from '@/src/data/format';
import type { HistoryOrder, OrderLine } from '@/src/data/types';
import {
  cachedMenuImage,
  createCashRefund,
  requestCashRefundApproval,
  REFUND_NOTE_MAX_LENGTH,
  REFUND_NOTE_MIN_LENGTH,
  REFUND_REASON_CODES,
  type CashRefundResult,
  type RefundReasonCode,
} from '@/src/services/cashier-api';
import { useStation } from '@/src/stations/station-context';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { AppModal } from '../ui/app-modal';
import { Btn } from '../ui/button';
import { Field } from '../ui/field';
import { Icon } from '../ui/icon';
import { Pill } from '../ui/pill';
import { Segmented } from '../ui/segmented';
import { Txt } from '../ui/txt';
import { historyLineViews, OrderLineView } from './order-line-view';

type Scope = 'all' | 'items';

/** Màn đủ rộng thì chia 2 cột (món | lý do + nút); hẹp hơn thì xếp chồng. */
const TWO_COLUMN_MIN_WIDTH = 820;

/** Dòng còn hoàn được: chưa huỷ và là dòng gốc (combo phải hoàn cả combo). */
export function refundableLines(order: HistoryOrder) {
  return order.lines.filter((line) => line.status !== 'Huỷ' && !line.parentId);
}

/**
 * Backend lưu lý do hoàn dạng `MÃ` hoặc `MÃ: ghi chú` (vd. `OUT_OF_STOCK: hết đào`); đổi mã sang nhãn hiển thị.
 * Lý do huỷ khác (không mở đầu bằng mã hoàn tiền) giữ nguyên.
 */
export function formatRefundReason(reason: string, t: (key: string) => string) {
  const [code, ...rest] = reason.split(': ');
  if (!(REFUND_REASON_CODES as readonly string[]).includes(code)) return reason;
  const note = rest.join(': ').trim();
  return note ? `${t(`refund.reason.${code}`)} · ${note}` : t(`refund.reason.${code}`);
}

function lineAmount(line: OrderLine) {
  return line.lineTotal ?? line.unitPrice * line.qty;
}

/**
 * Thu ngân trả lại tiền mặt cho khách rồi xác nhận trên app (đơn thanh toán hôm nay của chi nhánh): hoàn cả đơn hoặc
 * từng món, ví dụ khi pha chế báo hết nguyên liệu hay làm sai món. Backend ghi nhận hoàn tiền ngay, huỷ món và trừ
 * doanh thu; thao tác không hoàn tác được.
 *
 * Bố cục 2 cột: trái là danh sách món của đơn (cùng kiểu giỏ hàng, tick chọn món khi hoàn từng món); phải là lý do,
 * ghi chú, số tiền trả khách và nút Huỷ / Xác nhận.
 */
export function RefundDialog({
  order,
  visible,
  onClose,
  onRefunded,
  onRequested,
  requiresApproval,
}: {
  order: HistoryOrder;
  visible: boolean;
  onClose: () => void;
  onRefunded: (result: CashRefundResult) => void;
  onRequested: () => void;
  requiresApproval: boolean;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const { selectedStation } = useStation();
  const wide = width >= TWO_COLUMN_MIN_WIDTH;
  const lines = useMemo(() => refundableLines(order), [order]);
  const lineViews = useMemo(() => historyLineViews(order, cachedMenuImage), [order]);
  const refundableIds = useMemo(() => new Set(lines.map((line) => line.id)), [lines]);
  const [scope, setScope] = useState<Scope>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState<RefundReasonCode | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setScope('all');
    setSelected(new Set());
    setReason(null);
    setNote('');
  }, [visible, order.id]);

  const balance = Math.max(0, order.total - (order.refundedAmount ?? 0));
  const amount =
    scope === 'all'
      ? balance
      : Math.min(
          balance,
          lines.filter((line) => selected.has(line.id)).reduce((sum, line) => sum + lineAmount(line), 0),
        );
  const noteValid = reason !== 'OTHER' || note.trim().length >= REFUND_NOTE_MIN_LENGTH;
  const valid = reason !== null && noteValid && amount > 0 && (scope === 'all' || selected.size > 0);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async () => {
    if (!valid || !reason || submitting) return;
    setSubmitting(true);
    try {
      const input = {
        reasonCode: reason,
        note: note.trim() || undefined,
        orderItemIds: scope === 'items' ? [...selected] : undefined,
      };
      if (requiresApproval) {
        await requestCashRefundApproval(order.id, input);
        toast.success(t('refund.requested'), 2, undefined, false);
        onRequested();
      } else {
        const result = await createCashRefund(order.id, { ...input, stationId: selectedStation?.id });
        onRefunded(result);
      }
    } catch (failure) {
      toast.fail(failure instanceof Error ? failure.message : t('refund.failed'), 3, undefined, false);
    } finally {
      setSubmitting(false);
    }
  };

  // Cột trái: phạm vi hoàn + danh sách món của đơn. "Chọn món" thì món còn hoàn được có ô tick bên trái;
  // món đã huỷ / đã hoàn trước đó vẫn hiện (mờ, gạch tên) nhưng không chọn được.
  const items = lineViews.map((view, i) => {
    const last = i === lineViews.length - 1;
    if (scope === 'all' || !refundableIds.has(view.key)) {
      return <OrderLineView key={view.key} line={view} last={last} />;
    }
    const checked = selected.has(view.key);
    return (
      <Pressable
        key={view.key}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={view.name}
        onPress={() => toggle(view.key)}
        style={({ pressed }) => [styles.pickRow, pressed && styles.pressed]}>
        <View
          style={[
            styles.checkbox,
            {
              borderColor: checked ? theme.brand_primary : theme.border_color_base,
              backgroundColor: checked ? theme.brand_primary : 'transparent',
            },
          ]}>
          {checked ? <Icon name="check" size={14} color={theme.brand_on_primary} /> : null}
        </View>
        <View style={styles.flex}>
          <OrderLineView line={view} last={last} />
        </View>
      </Pressable>
    );
  });

  const scopePicker = (
    <View style={styles.section}>
      <Txt variant="label" muted>
        {t('refund.scopeLabel')}
      </Txt>
      <Segmented<Scope>
        value={scope}
        onChange={setScope}
        options={[
          { value: 'all', label: t('refund.scopeAll') },
          { value: 'items', label: t('refund.scopeItems') },
        ]}
      />
      {scope === 'all' ? (
        <Txt variant="caption" muted>
          {t('refund.scopeAllHint', { count: lines.length })}
        </Txt>
      ) : null}
    </View>
  );

  // Cột phải: lý do + ghi chú.
  const reasonFields = (
    <>
      <View style={styles.section}>
        <Txt variant="label" muted>
          {t('refund.reasonLabel')}
        </Txt>
        <View style={styles.reasons}>
          {REFUND_REASON_CODES.map((code) => (
            <Pill
              key={code}
              label={t(`refund.reason.${code}`)}
              selected={reason === code}
              onPress={() => setReason(code)}
            />
          ))}
        </View>
      </View>

      <Field
        label={reason === 'OTHER' ? t('refund.noteRequired') : t('refund.noteOptional')}
        placeholder={t('refund.notePlaceholder')}
        value={note}
        onChangeText={setNote}
        maxLength={REFUND_NOTE_MAX_LENGTH}
      />
      {reason === 'OTHER' && !noteValid ? (
        <Txt variant="tiny" color={theme.brand_error}>
          {t('refund.noteTooShort', { min: REFUND_NOTE_MIN_LENGTH })}
        </Txt>
      ) : null}
    </>
  );

  // Cột phải, đáy: số tiền trả khách, lưu ý và nút Huỷ / Xác nhận.
  const footer = (
    <View style={styles.footer}>
      <View style={[styles.amountBox, { borderColor: theme.border_color_base }]}>
        <Txt variant="title" style={styles.amountLabel}>
          {requiresApproval ? t('refund.requestAmountLabel') : t('refund.amountLabel')}
        </Txt>
        <Txt variant="title" style={styles.amountValue}>
          {formatVnd(amount)}
        </Txt>
      </View>
      <Txt variant="tiny" muted>
        {t(requiresApproval ? 'refund.requestNote' : 'refund.irreversibleNote')}
      </Txt>
      <View style={styles.actions}>
        <Btn label={t('common.cancel')} variant="ghost" onPress={onClose} disabled={submitting} style={styles.cancel} />
        <Btn
          label={requiresApproval ? t('refund.requestApproval') : t('refund.confirm', { amount: formatVnd(amount) })}
          onPress={submit}
          disabled={!valid || submitting}
          loading={submitting}
          style={styles.confirm}
        />
      </View>
    </View>
  );

  return (
    <AppModal
      visible={visible}
      titleLeading={
        // khung icon cùng cỡ ô số ĐƠN của modal chi tiết đơn
        <View style={[styles.iconBox, { borderColor: theme.border_color_base }]}>
          <Icon name="refund" size={28} />
        </View>
      }
      subtitle={t('orders.orderCode', { code: order.orderCode })}
      title={t('refund.open')}
      onClose={submitting ? () => {} : onClose}
      maxWidth={wide ? 980 : 520}>
      {wide ? (
        <View style={styles.columns}>
          <View style={styles.itemsColumn}>
            {scopePicker}
            <ScrollView style={styles.flex}>{items}</ScrollView>
          </View>
          <View style={[styles.formColumn, { borderLeftColor: theme.border_color_base }]}>
            <ScrollView style={styles.flex} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
              {reasonFields}
            </ScrollView>
            {footer}
          </View>
        </View>
      ) : (
        // màn hẹp: xếp chồng món → lý do → nút, cuộn chung
        <ScrollView style={styles.narrowScroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {scopePicker}
          <View>{items}</View>
          {reasonFields}
          {footer}
        </ScrollView>
      )}
    </AppModal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  iconBox: { width: 64, height: 56, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  narrowScroll: { maxHeight: 560 },
  // chiều cao cố định để 2 cột cuộn riêng; flexShrink cho khung co lại khi bàn phím mở
  columns: { flexDirection: 'row', gap: 20, height: 540, flexShrink: 1 },
  itemsColumn: { flex: 3, gap: 8 },
  formColumn: { flex: 2, gap: 12, paddingLeft: 20, borderLeftWidth: StyleSheet.hairlineWidth },
  body: { gap: 12 },
  section: { gap: 6 },
  pickRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  pressed: { opacity: 0.6 },
  // ô tick ngang giữa ảnh món (dòng món: paddingVertical 12, ảnh 56)
  checkbox: {
    width: 24,
    height: 24,
    marginTop: 28,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  footer: { gap: 8 },
  amountBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderStyle: 'dashed',
    paddingTop: 10,
  },
  // số tiền trả khách là thông tin chính của cột phải → to và đậm hơn chữ thường
  amountLabel: { fontFamily: fontFamily.bold, fontSize: 18, lineHeight: 24 },
  amountValue: { fontFamily: fontFamily.black, fontSize: 24, lineHeight: 30 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  cancel: { flex: 1 },
  confirm: { flex: 2 },
});

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppModal } from '@/src/components/ui/app-modal';
import { Field } from '@/src/components/ui/field';
import { Pill } from '@/src/components/ui/pill';
import { Segmented } from '@/src/components/ui/segmented';
import { Txt } from '@/src/components/ui/txt';
import type { CashReason } from '@/src/data/cash-drawer';
import { formatVnd } from '@/src/data/format';
import { DANGER } from './bits';

export type MovementDraft = { kind: 'CASH_IN' | 'CASH_OUT'; amount: number; reason: CashReason; note: string };

/** Lý do thu ngân được chọn; rút cất két sắt / nộp về / nhân viên bù là việc của quản lý nên không có ở đây. */
const REASONS: Record<MovementDraft['kind'], CashReason[]> = {
  CASH_OUT: ['OPERATING', 'BACKFILL', 'OTHER'],
  CASH_IN: ['CHANGE_FLOAT', 'BACKFILL', 'OTHER'],
};

const QUICK_AMOUNTS = [20_000, 50_000, 100_000, 200_000];

const digitsOnly = (raw: string) => Number(raw.replace(/\D/g, '').slice(0, 10)) || 0;

/**
 * Nạp tiền vào két / chi tiền từ két ngoài đơn. Khoản chi vượt hạn mức của thu ngân không tính vào két ngay
 * mà chờ quản lý duyệt trên web.
 */
export function MovementDialog({
  visible,
  initialKind,
  spendLimit,
  submitting,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  initialKind: MovementDraft['kind'];
  spendLimit: number;
  submitting?: boolean;
  onClose: () => void;
  onSubmit: (draft: MovementDraft) => void;
}) {
  const { t } = useTranslation();
  const [kind, setKind] = useState(initialKind);
  const [amount, setAmount] = useState(0);
  const [reason, setReason] = useState<CashReason>(REASONS[initialKind][0]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setKind(initialKind);
    setAmount(0);
    setReason(REASONS[initialKind][0]);
    setNote('');
    setError(null);
  }, [visible, initialKind]);

  const changeKind = (next: MovementDraft['kind']) => {
    setKind(next);
    setReason(REASONS[next][0]);
  };

  const overLimit = kind === 'CASH_OUT' && amount > spendLimit;

  const submit = () => {
    if (amount <= 0) return setError(t('cashDrawer.amountRequired'));
    if (note.trim().length < 3) return setError(t('cashDrawer.noteRequired'));
    onSubmit({ kind, amount, reason, note: note.trim() });
  };

  return (
    <AppModal
      visible={visible}
      title={t(kind === 'CASH_IN' ? 'cashDrawer.movementTitleIn' : 'cashDrawer.movementTitleOut')}
      icon={kind === 'CASH_IN' ? 'cashIn' : 'cashOut'}
      onClose={onClose}
      maxWidth={480}
      actions={[
        { text: t('common.cancel'), onPress: onClose },
        {
          text: t(overLimit ? 'cashDrawer.sendApproval' : 'cashDrawer.save'),
          icon: overLimit ? 'send' : 'check',
          primary: true,
          loading: submitting,
          disabled: submitting,
          onPress: submit,
        },
      ]}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        <Segmented<MovementDraft['kind']>
          value={kind}
          onChange={changeKind}
          options={[
            { value: 'CASH_OUT', label: t('cashDrawer.cashOut') },
            { value: 'CASH_IN', label: t('cashDrawer.cashIn') },
          ]}
        />
        <Field
          label={t('cashDrawer.amount')}
          value={amount ? amount.toLocaleString('vi-VN') : ''}
          onChangeText={(raw) => {
            setAmount(digitsOnly(raw));
            setError(null);
          }}
          keyboardType="number-pad"
          placeholder="0"
          right={<Txt muted>₫</Txt>}
        />
        <View style={styles.chips}>
          {QUICK_AMOUNTS.map((value) => (
            <Pill
              key={value}
              label={formatVnd(value)}
              selected={amount === value}
              onPress={() => {
                setAmount(value);
                setError(null);
              }}
            />
          ))}
        </View>
        <View style={styles.group}>
          <Txt variant="label" muted>
            {t('cashDrawer.reasonLabel')}
          </Txt>
          <Segmented<CashReason>
            value={reason}
            onChange={setReason}
            style={styles.wrap}
            options={REASONS[kind].map((value) => ({ value, label: t(`cashDrawer.reason.${value}`) }))}
          />
        </View>
        <Field
          label={t('cashDrawer.note')}
          value={note}
          onChangeText={(value) => {
            setNote(value);
            setError(null);
          }}
          placeholder={t(kind === 'CASH_IN' ? 'cashDrawer.notePlaceholderIn' : 'cashDrawer.notePlaceholderOut')}
          maxLength={200}
        />
        {overLimit ? (
          <Txt variant="caption">{t('cashDrawer.overLimit', { limit: formatVnd(spendLimit) })}</Txt>
        ) : null}
        {error ? (
          <Txt variant="caption" color={DANGER}>
            {error}
          </Txt>
        ) : null}
      </ScrollView>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  group: { gap: 6 },
  wrap: { flexWrap: 'wrap' },
});

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { AppModal } from '@/src/components/ui/app-modal';
import { Field } from '@/src/components/ui/field';
import { Icon, IconButton } from '@/src/components/ui/icon';
import { Pill } from '@/src/components/ui/pill';
import { Txt } from '@/src/components/ui/txt';
import { DENOMINATIONS, type CashDrawerPolicy, type DrawerCount } from '@/src/data/cash-drawer';
import { formatVnd } from '@/src/data/format';
import { closeCashDrawerCount, countCashDrawer } from '@/src/services/cash-drawer-api';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { AmountLine, DANGER, signedVnd } from './bits';
import { useDrawerSlipPrint } from './use-drawer-slip-print';

type Step = 'count' | 'recount' | 'result' | 'keep' | 'done';

const digitsOnly = (raw: string, max = 10) => Number(raw.replace(/\D/g, '').slice(0, max)) || 0;

const emptyCounts = () => Object.fromEntries(DENOMINATIONS.map((d) => [d, 0])) as Record<number, number>;

/**
 * Chốt két tại quầy: đếm theo mệnh giá → (đếm mù) BE chỉ báo "chưa khớp" và cho đếm lại 1 lần → xem chênh lệch
 * → chọn số để lại trong két, phần còn lại nộp về cho quản lý → in phiếu.
 * BE so số đếm với số dự kiến, nên app không cần (và không được biết) số dự kiến trước khi đếm.
 * Đếm xong mà đóng hộp thoại thì lần chốt vẫn mở; `resumeCount` cho phép làm tiếp bước để lại.
 */
export function CloseDrawerDialog({
  visible,
  stationId,
  stationName,
  policy,
  defaultKeep,
  recountPending,
  resumeCount,
  periodStartedAt,
  receiptOrderId,
  onClose,
  onChanged,
}: {
  visible: boolean;
  stationId: string;
  stationName: string;
  policy: CashDrawerPolicy;
  defaultKeep: number;
  recountPending: boolean;
  resumeCount: DrawerCount | null;
  /** đầu kỳ đang chốt, in trên phiếu */
  periodStartedAt?: string | null;
  /** một đơn trong kỳ để lấy đầu phiếu quán (tên, logo, địa chỉ, SĐT) giống bill */
  receiptOrderId?: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const slipPrint = useDrawerSlipPrint();
  const { printing, clearError: clearPrintError } = slipPrint;
  const [step, setStep] = useState<Step>('count');
  const [counts, setCounts] = useState<Record<number, number>>(emptyCounts);
  const [secondAttempt, setSecondAttempt] = useState(false);
  const [result, setResult] = useState<DrawerCount | null>(null);
  const [kept, setKept] = useState(0);
  const [explanation, setExplanation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** số tờ từng mệnh giá của lần đếm được chấp nhận (BE không trả lại nên chỉ có khi vừa đếm trong hộp thoại này) */
  const [countedNotes, setCountedNotes] = useState<Record<number, number> | null>(null);
  // chốt xong màn két tải lại sang kỳ mới → giữ thông tin kỳ vừa chốt từ lúc mở hộp thoại để in
  const period = useRef<{ startedAt?: string | null; orderId?: string | null }>({});

  useEffect(() => {
    if (!visible) return;
    period.current = { startedAt: periodStartedAt, orderId: receiptOrderId };
    setCountedNotes(null);
    clearPrintError();
    setCounts(emptyCounts());
    setExplanation('');
    setError(null);
    setSecondAttempt(recountPending);
    setResult(resumeCount);
    setKept(resumeCount ? Math.min(defaultKeep, resumeCount.counted) : 0);
    setStep(resumeCount ? 'result' : 'count');
    // chỉ đặt lại khi mở hộp thoại; dữ liệu màn hình tải lại sau mỗi bước không được làm mất bước đang làm
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const total = useMemo(() => DENOMINATIONS.reduce((sum, d) => sum + d * (counts[d] ?? 0), 0), [counts]);
  const counted = result?.counted ?? 0;
  const expected = result?.expected ?? 0;
  const variance = result?.variance ?? 0;
  const attempts = result?.attempts ?? [];
  const withinAuto = Math.abs(variance) <= policy.autoAcceptVariance;
  const handover = Math.max(0, counted - kept);
  const done = step === 'done';
  const failMessage = (failure: unknown) => (failure instanceof Error ? failure.message : t('cashDrawer.saveFailed'));

  const setCount = (denomination: number, value: number) => {
    setCounts((prev) => ({ ...prev, [denomination]: Math.max(0, Math.min(9999, value)) }));
    setError(null);
  };

  const confirmCount = async () => {
    if (total <= 0) return setError(t('cashDrawer.countRequired'));
    if (busy) return;
    setBusy(true);
    try {
      const outcome = await countCashDrawer({ stationId, amount: total, denominations: counts });
      onChanged();
      // lần 1 lệch vượt ngưỡng → bắt đếm lại; BE không nói thừa hay thiếu, không lộ số dự kiến
      if (outcome.result === 'RECOUNT_REQUIRED') {
        setSecondAttempt(true);
        setCounts(emptyCounts());
        return setStep('recount');
      }
      setResult(outcome.count);
      setCountedNotes(counts);
      setKept(Math.min(defaultKeep, outcome.count.counted));
      setStep('result');
    } catch (failure) {
      setError(failMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!result || busy) return;
    if (kept > counted) return setError(t('cashDrawer.keepTooMuch'));
    setBusy(true);
    try {
      const closed = await closeCashDrawerCount(result.id, kept, withinAuto ? undefined : explanation);
      setResult(closed);
      setStep('done');
      onChanged();
    } catch (failure) {
      setError(failMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  /** In phiếu chốt két dựng trên app, cùng bố cục bill; lỗi máy in hiện hộp thoại lỗi in có nút thử lại. */
  const printSlip = () => {
    if (!result) return;
    void slipPrint.print({
      count: result,
      stationName,
      denominations: countedNotes,
      periodStartedAt: period.current.startedAt,
      receiptOrderId: period.current.orderId,
    });
  };

  const stepIndex = step === 'count' || step === 'recount' ? 0 : step === 'result' ? 1 : 2;
  const stepLabels = [t('cashDrawer.stepCount'), t('cashDrawer.stepResult'), t('cashDrawer.stepKeep')];

  const actions =
    step === 'count'
      ? [
          { text: t('common.cancel'), onPress: onClose },
          { text: t('cashDrawer.confirmCount'), icon: 'check' as const, primary: true, loading: busy, disabled: busy, onPress: () => void confirmCount() },
        ]
      : step === 'recount'
        ? [{ text: t('cashDrawer.recount'), icon: 'refresh' as const, primary: true, onPress: () => setStep('count') }]
        : step === 'result'
          ? [{ text: t('cashDrawer.next'), primary: true, onPress: () => setStep('keep') }]
          : step === 'keep'
            ? [
                { text: t('common.back'), onPress: () => setStep('result') },
                { text: t('cashDrawer.finish'), icon: 'lock' as const, primary: true, loading: busy, disabled: busy, onPress: () => void finish() },
              ]
            : [
                {
                  text: t('cashDrawer.print'),
                  icon: 'print' as const,
                  loading: printing,
                  disabled: printing,
                  onPress: printSlip,
                },
                { text: t('common.close'), primary: true, onPress: onClose },
              ];

  return (
    <>
    <AppModal
      visible={visible}
      title={done ? t('cashDrawer.doneTitle') : t('cashDrawer.closeTitle', { station: stationName })}
      icon={done ? 'done' : 'lock'}
      // đang đếm dở mà chạm ra ngoài thì không đóng, tránh mất số đã nhập
      onClose={(step === 'count' && total > 0) || busy || printing ? () => undefined : onClose}
      maxWidth={560}
      actions={actions}>
      {!done ? (
        <View style={styles.steps}>
          {stepLabels.map((label, i) => (
            <View key={label} style={styles.stepItem}>
              <View
                style={[
                  styles.stepDot,
                  { borderColor: theme.border_color_base },
                  i <= stepIndex && { backgroundColor: theme.brand_primary },
                ]}>
                <Txt variant="tiny" color={i <= stepIndex ? theme.brand_on_primary : theme.color_text_base}>
                  {i + 1}
                </Txt>
              </View>
              <Txt variant={i === stepIndex ? 'label' : 'caption'} muted={i !== stepIndex}>
                {label}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}

      <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={styles.body}>
        {step === 'count' ? (
          <>
            <Txt variant="caption" muted>
              {secondAttempt ? t('cashDrawer.attempt2') : t('cashDrawer.countHint')}
            </Txt>
            {policy.blindCount ? (
              <View style={[styles.notice, { borderColor: theme.border_color_thin }]}>
                <Icon name="hide" size={16} />
                <Txt variant="caption" style={styles.flex}>
                  {t('cashDrawer.blindHint')}
                </Txt>
              </View>
            ) : null}
            <View style={[styles.table, { borderColor: theme.border_color_thin }]}>
              {DENOMINATIONS.map((d) => (
                <View key={d} style={[styles.denomRow, { borderBottomColor: theme.border_color_thin }]}>
                  <Txt variant="bodyStrong" style={styles.denomLabel}>
                    {formatVnd(d)}
                  </Txt>
                  <IconButton name="minus" size={16} variant="outlined" onPress={() => setCount(d, (counts[d] ?? 0) - 1)} />
                  <TextInput
                    value={counts[d] ? String(counts[d]) : ''}
                    onChangeText={(raw) => setCount(d, digitsOnly(raw, 4))}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor={theme.color_text_placeholder}
                    accessibilityLabel={t('cashDrawer.sheetsOf', { amount: formatVnd(d) })}
                    style={[
                      styles.countInput,
                      { borderColor: theme.border_color_base, color: theme.color_text_base, backgroundColor: theme.fill_base },
                    ]}
                  />
                  <IconButton name="plus" size={16} variant="outlined" onPress={() => setCount(d, (counts[d] ?? 0) + 1)} />
                  <Txt variant="body" muted style={styles.subtotal} numberOfLines={1}>
                    {counts[d] ? formatVnd(d * counts[d]) : '—'}
                  </Txt>
                </View>
              ))}
            </View>
          </>
        ) : null}

        {step === 'recount' ? (
          <View style={styles.center}>
            <Icon name="refresh" size={32} />
            <Txt variant="title">{t('cashDrawer.recountTitle')}</Txt>
            <Txt variant="body" muted style={styles.centerText}>
              {t('cashDrawer.recountHint')}
            </Txt>
          </View>
        ) : null}

        {step === 'result' ? (
          <>
            <View style={styles.tiles}>
              <ResultTile label={t('cashDrawer.expected')} value={formatVnd(expected)} />
              <ResultTile label={t('cashDrawer.counted')} value={formatVnd(counted)} />
              <ResultTile
                label={t('cashDrawer.varianceLabel')}
                value={variance === 0 ? t('cashDrawer.variance.match') : signedVnd(variance)}
                danger={!withinAuto}
              />
            </View>
            {attempts.length > 1 ? (
              <Txt variant="caption" muted>
                {attempts.map((a) => t('cashDrawer.attemptLine', { n: a.attempt, amount: formatVnd(a.amount) })).join(' · ')}
              </Txt>
            ) : null}
            <Txt variant="body">
              {variance === 0
                ? t('cashDrawer.matchNote')
                : withinAuto
                  ? t('cashDrawer.autoAccepted', { amount: formatVnd(policy.autoAcceptVariance) })
                  : t('cashDrawer.needExplain')}
            </Txt>
            {!withinAuto ? (
              <Field
                label={t('cashDrawer.explanationOptional')}
                value={explanation}
                onChangeText={setExplanation}
                placeholder={t('cashDrawer.explainPlaceholder')}
                maxLength={300}
              />
            ) : null}
          </>
        ) : null}

        {step === 'keep' ? (
          <>
            <AmountLine label={t('cashDrawer.counted')} value={formatVnd(counted)} />
            <Field
              label={t('cashDrawer.keepLabel')}
              value={kept ? kept.toLocaleString('vi-VN') : ''}
              onChangeText={(raw) => {
                setKept(digitsOnly(raw));
                setError(null);
              }}
              keyboardType="number-pad"
              placeholder="0"
              right={<Txt muted>₫</Txt>}
            />
            <View style={styles.chips}>
              <Pill label={t('cashDrawer.keepNone')} selected={kept === 0} onPress={() => setKept(0)} />
              <Pill label={t('cashDrawer.keepAll')} selected={kept === counted} onPress={() => setKept(counted)} />
            </View>
            <View style={[styles.handover, { borderColor: theme.border_color_base }]}>
              <AmountLine label={t('cashDrawer.handoverLabel')} value={formatVnd(handover)} strong />
              <Txt variant="caption" muted>
                {t('cashDrawer.handoverHint')}
              </Txt>
            </View>
          </>
        ) : null}

        {done ? (
          <View style={styles.center}>
            <Txt variant="body" style={styles.centerText}>
              {handover > 0 ? t('cashDrawer.doneHint', { amount: formatVnd(handover) }) : t('cashDrawer.doneNoHandover')}
            </Txt>
            <Txt variant="caption" muted style={styles.centerText}>
              {t('cashDrawer.nextPeriod', { amount: formatVnd(kept) })}
            </Txt>
          </View>
        ) : null}

        {error ? (
          <Txt variant="caption" color={DANGER}>
            {error}
          </Txt>
        ) : null}
      </ScrollView>

      {/* tổng đếm được ghim dưới danh sách mệnh giá, không cuộn theo */}
      {step === 'count' ? (
        <View style={[styles.totalBar, { borderTopColor: theme.border_color_thin }]}>
          <AmountLine label={t('cashDrawer.total')} value={formatVnd(total)} strong />
        </View>
      ) : null}
    </AppModal>
    {slipPrint.errorDialog}
    </>
  );
}

function ResultTile({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  const theme = useAppTheme();
  return (
    <View style={[styles.tile, { borderColor: danger ? DANGER : theme.border_color_thin, backgroundColor: theme.fill_base }]}>
      <Txt variant="caption" muted>
        {label}
      </Txt>
      <Txt variant="title" color={danger ? DANGER : undefined} style={styles.tileValue} numberOfLines={1}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  steps: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 4 },
  stepItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { flexShrink: 1 },
  body: { gap: 12, paddingBottom: 4 },
  totalBar: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 8, borderWidth: 1 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 12 },
  denomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  denomLabel: { width: 92 },
  countInput: {
    width: 64,
    height: 38,
    borderWidth: 1,
    borderRadius: 8,
    textAlign: 'center',
    fontFamily: fontFamily.medium,
    fontSize: 16,
    paddingVertical: 0,
  },
  subtotal: { flex: 1, textAlign: 'right' },
  center: { alignItems: 'center', gap: 8, paddingVertical: 12 },
  centerText: { textAlign: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: 140, borderWidth: 1, borderRadius: 8, padding: 12, gap: 2 },
  tileValue: { fontFamily: fontFamily.bold, fontSize: 18, lineHeight: 24 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  handover: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 2 },
});

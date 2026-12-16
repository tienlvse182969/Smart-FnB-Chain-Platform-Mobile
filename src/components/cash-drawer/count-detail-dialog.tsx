import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { AppModal } from '@/src/components/ui/app-modal';
import { Icon } from '@/src/components/ui/icon';
import { Txt } from '@/src/components/ui/txt';
import type { DrawerCount } from '@/src/data/cash-drawer';
import { dateTimeAt, formatVnd } from '@/src/data/format';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { CashTag, DANGER, signedVnd } from './bits';
import { useDrawerSlipPrint } from './use-drawer-slip-print';

/**
 * Chi tiết một lần chốt két cho thu ngân: số đếm, để lại / nộp về, giải trình và kết quả xử lý chênh lệch.
 * Chỉ xem, kèm nút in lại phiếu chốt két. Kết quả xử lý chỉ có với lần do chính thu ngân chốt (backend không gửi cho người khác).
 */
export function CountDetailDialog({
  count,
  stationName,
  receiptOrderId,
  onClose,
}: {
  count: DrawerCount | null;
  /** quầy của két, in trên phiếu chốt két */
  stationName: string;
  /** một đơn của quầy để lấy đầu phiếu quán giống bill */
  receiptOrderId?: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const slipPrint = useDrawerSlipPrint();
  // giữ nội dung lúc modal đang chạy hiệu ứng đóng
  const [shown, setShown] = useState<DrawerCount | null>(count);
  useEffect(() => {
    if (count) setShown(count);
  }, [count]);

  const c = count ?? shown;
  const resolved = c?.varianceStatus === 'RESOLVED';
  const owesCash = !!c && c.countedBySelf && c.resolution === 'STAFF_COMPENSATION' && c.variance < 0;

  return (
    <>
    <AppModal
      visible={!!count}
      title={t('cashDrawer.countDetail.title')}
      // ô icon két bên trái tiêu đề, trạng thái ngay dưới: cùng kiểu modal chi tiết đơn
      titleLeading={
        <View style={[styles.leading, { borderColor: theme.border_color_base }]}>
          <Icon name="vault" size={26} />
        </View>
      }
      subtitle={
        c ? (
          <View style={styles.badges}>
            <CountStatusTag count={c} />
          </View>
        ) : null
      }
      onClose={onClose}
      actions={[
        // in lại phiếu chốt két: BE không lưu số tờ từng mệnh giá nên phiếu bỏ bảng mệnh giá; đã xử lý thì kèm kết quả
        {
          text: t('cashDrawer.print'),
          icon: 'print' as const,
          loading: slipPrint.printing,
          disabled: slipPrint.printing || !c,
          onPress: () => {
            if (c) void slipPrint.print({ count: c, stationName, denominations: null, receiptOrderId });
          },
        },
        { text: t('common.close'), primary: true, onPress: onClose },
      ]}>
      {c ? (
        <View style={styles.body}>
          <View style={styles.hero}>
            <Txt variant="caption" muted>
              {t('cashDrawer.varianceLabel')}
            </Txt>
            <Txt style={[styles.amount, c.variance < 0 && { color: DANGER }]}>
              {c.variance === 0 ? t('cashDrawer.variance.match') : signedVnd(c.variance)}
            </Txt>
          </View>

          <Section>
            <Line label={t('cashDrawer.countDetail.countedAt')}>{dateTimeAt(c.countedAt)}</Line>
            <Line label={t('cashDrawer.countDetail.countedBy')}>{c.countedBy ?? '—'}</Line>
            <Line label={t('cashDrawer.countDetail.counted')}>{formatVnd(c.counted)}</Line>
            <Line label={t('cashDrawer.countDetail.expected')}>{formatVnd(c.expected)}</Line>
            {c.attempts.length > 1 ? (
              <Line label={t('cashDrawer.countDetail.attempts')}>
                {c.attempts.map((a) => t('cashDrawer.attemptLine', { n: a.attempt, amount: formatVnd(a.amount) })).join(' · ')}
              </Line>
            ) : null}
          </Section>

          {c.closed ? (
            <Section>
              <Line label={t('cashDrawer.keepLabel')}>{formatVnd(c.kept ?? 0)}</Line>
              <Line label={t('cashDrawer.handoverLabel')}>{formatVnd(c.handover ?? 0)}</Line>
              {(c.handover ?? 0) > 0 ? (
                <Line label={t('cashDrawer.countDetail.handoverStatus')}>
                  {c.handoverReceived
                    ? t('cashDrawer.countDetail.handoverReceived', {
                        amount: formatVnd(c.handoverReceivedAmount ?? c.handover ?? 0),
                      })
                    : t('cashDrawer.handoverPending')}
                </Line>
              ) : null}
            </Section>
          ) : (
            <Txt variant="caption" muted>
              {t('cashDrawer.countDetail.notClosedHint')}
            </Txt>
          )}

          {c.explanation ? (
            <Section>
              <Line label={t('cashDrawer.countDetail.explanation')} multiline>
                {c.explanation}
              </Line>
            </Section>
          ) : null}

          {resolved && c.countedBySelf && c.resolution ? (
            <Section title={t('cashDrawer.countDetail.resolutionTitle')}>
              <Line label={t('cashDrawer.countDetail.resolution')}>{t(`cashDrawer.resolution.${c.resolution}`)}</Line>
              <Line label={t('cashDrawer.countDetail.resolvedBy')}>
                {[c.resolvedBy ?? '—', c.resolvedByBrandManager ? t('cashDrawer.role.OWNER') : null].filter(Boolean).join(' · ')}
              </Line>
              {c.resolvedAt ? <Line label={t('cashDrawer.countDetail.resolvedAt')}>{dateTimeAt(c.resolvedAt)}</Line> : null}
              {c.resolutionNote ? (
                <Line label={t('cashDrawer.countDetail.resolutionNote')} multiline>
                  {c.resolutionNote}
                </Line>
              ) : null}
              {owesCash ? (
                <View style={[styles.owe, { borderColor: theme.border_color_base }]}>
                  <Txt variant="bodyStrong">
                    {t('cashDrawer.countDetail.compensateHint', { amount: formatVnd(Math.abs(c.variance)) })}
                  </Txt>
                </View>
              ) : null}
            </Section>
          ) : resolved && !c.countedBySelf ? (
            <Txt variant="caption" muted>
              {t('cashDrawer.countDetail.othersHidden')}
            </Txt>
          ) : null}
        </View>
      ) : null}
    </AppModal>
    {slipPrint.errorDialog}
    </>
  );
}

/** Chip trạng thái của một lần chốt: dùng chung cho dòng danh sách và modal chi tiết. */
export function CountStatusTag({ count }: { count: DrawerCount }) {
  const { t } = useTranslation();
  if (!count.closed) return <CashTag label={t('cashDrawer.notClosed')} icon="timer" />;
  if (count.varianceStatus === 'RESOLVED' && count.countedBySelf && count.resolution) {
    const label = t(`cashDrawer.resolutionChip.${count.resolution}`);
    // Thu ngân phải bù tiền: chip nổi, icon tờ tiền đi ra để không bị bỏ sót
    if (count.resolution === 'STAFF_COMPENSATION') return <CashTag label={label} icon="cashOut" variant="solid" />;
    // Quản lý không chấp nhận giải trình: chip đỏ, icon x
    if (count.resolution === 'REJECT') return <CashTag label={label} icon="close" variant="danger" />;
    return <CashTag label={label} icon="check" variant="muted" />;
  }
  if ((count.handover ?? 0) > 0 && !count.handoverReceived)
    return <CashTag label={t('cashDrawer.handoverPending')} icon="timer" />;
  return <CashTag label={t(`cashDrawer.status.${count.varianceStatus}`)} variant="muted" />;
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  const theme = useAppTheme();
  return (
    <View style={[styles.section, { borderColor: theme.border_color_thin }]}>
      {title ? (
        <Txt variant="caption" muted style={styles.sectionTitle}>
          {title}
        </Txt>
      ) : null}
      {children}
    </View>
  );
}

function Line({ label, children, multiline }: { label: string; children: ReactNode; multiline?: boolean }) {
  return (
    <View style={[styles.line, multiline && styles.lineTop]}>
      <Txt variant="caption" muted>
        {label}
      </Txt>
      <Txt variant="bodyStrong" style={styles.lineValue} numberOfLines={multiline ? undefined : 2}>
        {children}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14 },
  leading: { width: 56, height: 56, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badges: { flexDirection: 'row', marginTop: 4 },
  hero: { alignItems: 'center', gap: 6, paddingVertical: 4 },
  amount: { fontFamily: fontFamily.bold, fontSize: 32, lineHeight: 40 },
  section: { gap: 10, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  sectionTitle: { textTransform: 'uppercase', letterSpacing: 0.5 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  lineTop: { alignItems: 'flex-start' },
  lineValue: { flexShrink: 1, textAlign: 'right' },
  owe: { borderWidth: 1, borderRadius: 10, padding: 12 },
});

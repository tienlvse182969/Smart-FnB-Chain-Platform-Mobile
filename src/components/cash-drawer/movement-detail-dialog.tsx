import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { AppModal } from '@/src/components/ui/app-modal';
import { Txt } from '@/src/components/ui/txt';
import { movementSign, type CashMovement } from '@/src/data/cash-drawer';
import { dateTimeAt } from '@/src/data/format';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { CashTag, signedVnd } from './bits';

/** Duyệt cách lúc gửi hơn mức này mới coi là có bước chờ duyệt (khoản quản lý tự ghi được duyệt ngay lúc tạo). */
const REVIEW_GAP_MS = 2_000;

/** Chi tiết một khoản nạp / chi: bao nhiêu, vì sao, ai ghi, đã duyệt chưa. Chỉ xem, sổ két không sửa được. */
export function MovementDetailDialog({ movement, onClose }: { movement: CashMovement | null; onClose: () => void }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  // giữ nội dung lúc modal đang chạy hiệu ứng đóng
  const [shown, setShown] = useState<CashMovement | null>(movement);
  useEffect(() => {
    if (movement) setShown(movement);
  }, [movement]);

  const m = movement ?? shown;
  const pending = !!m?.pendingApproval;
  const reviewed =
    !pending &&
    !!m?.reviewedAt &&
    !!m.requestedAt &&
    new Date(m.reviewedAt).getTime() - new Date(m.requestedAt).getTime() > REVIEW_GAP_MS;
  const roleLabel = m?.actorRole ? t(`cashDrawer.role.${m.actorRole}`, { defaultValue: m.actorRole }) : null;

  return (
    <AppModal
      visible={!!movement}
      title={m ? t(`cashDrawer.kind.${m.kind}`) : ''}
      icon={m?.kind === 'CASH_IN' ? 'cashIn' : 'cashOut'}
      onClose={onClose}
      actions={[{ text: t('common.close'), primary: true, onPress: onClose }]}>
      {m ? (
        <View style={styles.body}>
          <View style={styles.hero}>
            <Txt style={[styles.amount, pending && { color: theme.color_text_caption }]}>
              {signedVnd(movementSign(m.kind) * m.amount)}
            </Txt>
            <CashTag
              label={t(pending ? 'cashDrawer.pending' : reviewed ? 'cashDrawer.detail.approved' : 'cashDrawer.detail.recorded')}
              icon={pending ? 'timer' : 'check'}
              variant={pending ? 'outline' : 'muted'}
            />
          </View>

          <View style={[styles.section, { borderColor: theme.border_color_thin }]}>
            {m.reason ? <Line label={t('cashDrawer.detail.reason')}>{t(`cashDrawer.reason.${m.reason}`)}</Line> : null}
            {m.note ? <Line label={t('cashDrawer.detail.note')} multiline>{m.note}</Line> : null}
            <Line label={t('cashDrawer.detail.by')}>
              {[m.actorName ?? '—', roleLabel].filter(Boolean).join(' · ')}
            </Line>
            <Line label={t('cashDrawer.detail.at')}>{dateTimeAt(pending && m.requestedAt ? m.requestedAt : m.at)}</Line>
          </View>

          {pending ? (
            <Txt variant="caption" muted>
              {t('cashDrawer.detail.pendingHint')}
            </Txt>
          ) : reviewed ? (
            <View style={[styles.section, { borderColor: theme.border_color_thin }]}>
              <Txt variant="caption" muted style={styles.sectionTitle}>
                {t('cashDrawer.detail.approval')}
              </Txt>
              {m.requestedAt ? <Line label={t('cashDrawer.detail.requestedAt')}>{dateTimeAt(m.requestedAt)}</Line> : null}
              {m.reviewedAt ? <Line label={t('cashDrawer.detail.reviewedAt')}>{dateTimeAt(m.reviewedAt)}</Line> : null}
              {m.reviewedByName ? <Line label={t('cashDrawer.detail.reviewedBy')}>{m.reviewedByName}</Line> : null}
              {m.reviewNote ? (
                <Line label={t('cashDrawer.detail.reviewNote')} multiline>
                  {m.reviewNote}
                </Line>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </AppModal>
  );
}

function Line({ label, children, multiline }: { label: string; children: ReactNode; multiline?: boolean }) {
  return (
    <View style={[styles.line, multiline && styles.lineTop]}>
      <Txt variant="caption" muted>
        {label}
      </Txt>
      <Txt variant="bodyStrong" style={styles.lineValue} numberOfLines={multiline ? undefined : 1}>
        {children}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14 },
  hero: { alignItems: 'center', gap: 8, paddingVertical: 4 },
  amount: { fontFamily: fontFamily.bold, fontSize: 32, lineHeight: 40 },
  section: { gap: 10, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  sectionTitle: { textTransform: 'uppercase', letterSpacing: 0.5 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  // ghi chú dài: vẫn nằm bên phải, xuống dòng và canh đầu dòng với nhãn
  lineTop: { alignItems: 'flex-start' },
  lineValue: { flexShrink: 1, textAlign: 'right' },
});

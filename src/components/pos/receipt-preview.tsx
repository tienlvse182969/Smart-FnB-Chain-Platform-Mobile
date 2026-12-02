import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { useBrand } from '@/src/branding/branding-context';
import { clockAt, formatVnd } from '@/src/data/format';
import type { HistoryOrder, Order } from '@/src/data/types';
import type { OrderReceipt, ReceiptFooter } from '@/src/services/cashier-api';
import { paymentMethodKey } from '@/src/i18n/labels';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { Txt } from '../ui/txt';
import { POWERED_BY } from '@/src/services/printer/receipt-layout';
import { PLATFORM_RECEIPT_LOGO } from './print-sheets';

/**
 * Xem trước hoá đơn một phiếu in sau thanh toán (CS-04, BR-21): số bàn ở đầu, wifi, QR đánh giá và lời nhắn
 * do Store Manager cấu hình ở cuối (BM-08). Có logo và tên chuỗi như mục 10.3.
 */
export function ReceiptPreview({
  order,
  branchName: branch,
  tableNumber,
  footer,
  payment,
}: {
  order: Order | HistoryOrder;
  /** tên chi nhánh thật (từ receipt API); chưa có thì ẩn dòng chi nhánh */
  branchName?: string;
  /** số bàn in ở đầu phiếu (thay cho số gọi) */
  tableNumber?: number | null;
  /** wifi, QR đánh giá, lời nhắn cuối phiếu do Store Manager cấu hình (từ receipt API) */
  footer?: ReceiptFooter | null;
  /** tiền khách đưa / tiền thừa của lần thu tiền mặt (từ receipt API), giống dòng trên bản in */
  payment?: Pick<OrderReceipt['payment'] & {}, 'tenderedAmount' | 'changeAmount'> | null;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const brand = useBrand();
  const tendered = payment?.tenderedAmount != null ? Number(payment.tenderedAmount) : null;
  const change = payment?.changeAmount != null ? Number(payment.changeAmount) : 0;

  return (
    <View style={[styles.wrap, { backgroundColor: theme.fill_base, borderColor: theme.border_color_thin }]}>
      {/* logo của quán (nhận diện chuỗi) trên tên quán; chưa có logo thì dùng logo mặc định, giống bản in */}
      <Image
        source={brand.logo ? { uri: brand.logo } : PLATFORM_RECEIPT_LOGO}
        style={styles.logo}
        resizeMode="contain"
      />
      {brand.displayName ? (
        <Txt variant="bodyStrong" style={styles.center}>
          {brand.displayName}
        </Txt>
      ) : null}
      {branch ? (
        <Txt variant="caption" muted style={styles.center}>
          {branch}
        </Txt>
      ) : null}
      <Txt variant="caption" muted style={styles.center}>
        {t('orders.orderCode', { code: order.orderCode })}
        {order.paidAt ? ` · ${clockAt(order.paidAt)}` : ''}
      </Txt>
      {tableNumber != null ? (
        <View style={styles.table}>
          <Txt variant="caption" muted>
            {t('receipt.tableNumber')}
          </Txt>
          <Txt style={styles.bigNumber}>{tableNumber}</Txt>
        </View>
      ) : null}

      <View style={[styles.divider, { borderColor: theme.border_color_base }]} />

      {order.lines.map((l) => (
        <View key={l.id} style={styles.line}>
          <View style={styles.lineHead}>
            <Txt variant="bodyStrong" style={styles.lineName} numberOfLines={2}>
              {l.qty} × {l.name}
              {l.sizeLabel ? ` (${l.sizeLabel})` : ''}
            </Txt>
            <Txt variant="bodyStrong">{formatVnd(l.unitPrice * l.qty)}</Txt>
          </View>
          {l.options.filter((o) => o.groupId !== 'size').length || l.note ? (
            <Txt variant="caption" muted>
              {[
                ...l.options.filter((o) => o.groupId !== 'size').map((o) => o.label),
                l.note ? `“${l.note}”` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Txt>
          ) : null}
        </View>
      ))}

      <View style={[styles.divider, { borderColor: theme.border_color_base }]} />

      <View style={styles.totalRow}>
        <Txt variant="title">{t('orders.total')}</Txt>
        <Txt variant="title">{formatVnd(order.total)}</Txt>
      </View>
      {order.payment ? (
        <>
          <View style={styles.totalRow}>
            <Txt variant="caption" muted>
              {t('orders.method')}
            </Txt>
            <Txt variant="caption">{t(paymentMethodKey[order.payment.method])}</Txt>
          </View>
        </>
      ) : null}
      {tendered !== null && change > 0 ? (
        <>
          <View style={styles.totalRow}>
            <Txt variant="caption" muted>
              {t('receipt.tendered')}
            </Txt>
            <Txt variant="caption">{formatVnd(tendered)}</Txt>
          </View>
          <View style={styles.totalRow}>
            <Txt variant="bodyStrong">{t('receipt.change')}</Txt>
            <Txt variant="bodyStrong">{formatVnd(change)}</Txt>
          </View>
        </>
      ) : null}

      {footer?.wifiName || footer?.wifiPassword ? (
        <>
          <View style={[styles.divider, { borderColor: theme.border_color_base }]} />
          <Txt variant="caption" style={[styles.center, styles.strong]}>
            {t('receipt.wifi')}
          </Txt>
          {footer.wifiName ? (
            <Txt variant="caption" style={styles.center}>
              {t('receipt.wifiName', { name: footer.wifiName })}
            </Txt>
          ) : null}
          {footer.wifiPassword ? (
            <Txt variant="caption" style={styles.center}>
              {t('receipt.wifiPassword', { password: footer.wifiPassword })}
            </Txt>
          ) : null}
        </>
      ) : null}
      {footer?.reviewUrl ? (
        <>
          <View style={[styles.divider, { borderColor: theme.border_color_base }]} />
          <View style={styles.qr}>
            <QRCode value={footer.reviewUrl} size={116} />
            <Txt variant="tiny" muted style={styles.center}>
              {t('receipt.scanToReview')}
            </Txt>
          </View>
        </>
      ) : null}
      <View style={[styles.divider, { borderColor: theme.border_color_base }]} />
      <Txt variant="caption" muted style={styles.center}>
        {footer?.note ?? t('receipt.thanks')}
      </Txt>
      <Txt variant="tiny" muted style={styles.center}>
        {POWERED_BY}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, padding: 16, gap: 4 },
  logo: { width: 120, height: 48, alignSelf: 'center' },
  center: { textAlign: 'center' },
  divider: { borderTopWidth: 1, borderStyle: 'dashed', marginVertical: 8 },
  line: { gap: 2, marginBottom: 6 },
  lineHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  lineName: { flexShrink: 1 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between' },
  strong: { fontFamily: fontFamily.bold },
  table: { alignItems: 'center', marginTop: 6 },
  bigNumber: { fontFamily: fontFamily.black, fontSize: 44, lineHeight: 52 },
  qr: { alignItems: 'center', gap: 6 },
});

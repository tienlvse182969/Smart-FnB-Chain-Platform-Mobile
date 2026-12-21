import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, PixelRatio, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Spinner } from '@/src/components/ui/spinner';

import { getPosPrinter, type PdfPage } from '@/modules/pos-printer';
import { toast } from '@/src/components/ui/toast';
import { clockAt, formatVnd } from '@/src/data/format';
import type { OrderRefundRef } from '@/src/data/types';
import {
  getReceiptDocument,
  getRefundDocument,
  retryReceiptDocument,
  retryRefundDocument,
  type ReceiptDocument,
} from '@/src/services/cashier-api';
import { currentReceiptLocale, type ReceiptLocale } from '@/src/services/printer/receipt-labels';
import { useAppTheme } from '@/src/theme/use-theme';
import { AppModal } from '../ui/app-modal';
import { Btn } from '../ui/button';
import { Segmented } from '../ui/segmented';
import { Txt } from '../ui/txt';

const isAbsoluteUrl = (url: string) => /^https?:\/\//i.test(url);

type PdfDoc = Pick<ReceiptDocument, 'status' | 'downloadUrl' | 'errorMessage'>;

/** Bề rộng tối đa của modal hoá đơn / phiếu hoàn — khổ giấy nhiệt hẹp nên không cần rộng. */
const PDF_DIALOG_MAX_WIDTH = 520;

type PdfView =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'pending' }
  | { kind: 'failed'; message?: string }
  | { kind: 'disabled' }
  | { kind: 'local' }
  /** bản app chưa có hàm vẽ PDF (build cũ) → chỉ mở được bằng trình duyệt */
  | { kind: 'external'; url: string }
  | { kind: 'pages'; pages: PdfPage[] };

/**
 * Nội dung modal xem PDF bất biến do backend lưu (bill thanh toán hoặc phiếu hoàn tiền): tải PDF, vẽ từng trang thành
 * ảnh (module native `PosPrinter.renderPdf`) và hiện ngay trong modal. Mobile không tự dựng PDF khác để tránh lệch
 * snapshot. `fetchDoc` / `retryDoc` phải giữ nguyên tham chiếu (useCallback): đổi tham chiếu là tải lại.
 */
function PdfPages({
  active,
  fetchDoc,
  retryDoc,
  loadingText,
  maxHeight,
}: {
  active: boolean;
  fetchDoc: () => Promise<PdfDoc>;
  retryDoc: () => Promise<PdfDoc>;
  loadingText: string;
  /** Chiều cao tối đa vùng cuộn trang PDF; mặc định 62% màn hình. */
  maxHeight?: number;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [view, setView] = useState<PdfView>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  // bề rộng vùng hiện trang PDF = bề rộng modal trừ lề 20 mỗi bên (xem AppModal)
  const pageWidth = Math.min(PDF_DIALOG_MAX_WIDTH, windowWidth - 48) - 40;

  const show = useCallback(
    async (doc: PdfDoc) => {
      if (doc.status === 'PENDING') return setView({ kind: 'pending' });
      if (doc.status === 'FAILED') return setView({ kind: 'failed', message: doc.errorMessage ?? undefined });
      if (doc.status === 'DISABLED') return setView({ kind: 'disabled' });
      if (!doc.downloadUrl) return setView({ kind: 'pending' });
      // kho local của backend cần JWT, không tải trực tiếp được
      if (!isAbsoluteUrl(doc.downloadUrl)) return setView({ kind: 'local' });
      const printer = getPosPrinter();
      if (!printer?.renderPdf) return setView({ kind: 'external', url: doc.downloadUrl });
      const pages = await printer.renderPdf(doc.downloadUrl, PixelRatio.getPixelSizeForLayoutSize(pageWidth));
      setView({ kind: 'pages', pages });
    },
    [pageWidth],
  );

  const load = useCallback(
    async (fetcher: () => Promise<PdfDoc>) => {
      setView({ kind: 'loading' });
      try {
        // presigned URL chỉ sống 10 phút nên lấy lại mỗi lần mở
        await show(await fetcher());
      } catch (failure) {
        setView({ kind: 'error', message: failure instanceof Error ? failure.message : t('orders.pdf.loadError') });
      }
    },
    [show, t],
  );

  useEffect(() => {
    if (active) void load(fetchDoc);
  }, [active, fetchDoc, load]);

  const openExternal = async (url: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch (failure) {
      toast.fail(failure instanceof Error ? failure.message : t('orders.pdf.loadError'), 3, undefined, false);
    } finally {
      setBusy(false);
    }
  };

  switch (view.kind) {
    case 'loading':
      return (
        <View style={styles.center}>
          <Spinner color={theme.brand_primary} />
          <Txt variant="caption" muted>
            {loadingText}
          </Txt>
        </View>
      );
    case 'error':
      return (
        <View style={styles.center}>
          <Txt variant="caption" color={theme.brand_error}>
            {view.message}
          </Txt>
          <Btn label={t('common.retry')} size="sm" variant="ghost" onPress={() => void load(fetchDoc)} />
        </View>
      );
    case 'pending':
      return (
        <View style={styles.center}>
          <Txt variant="caption" muted>
            {t('orders.pdf.generating')}
          </Txt>
          <Btn label={t('orders.pdf.refresh')} icon="refresh" size="sm" variant="ghost" onPress={() => void load(fetchDoc)} />
        </View>
      );
    case 'failed':
      return (
        <View style={styles.center}>
          <Txt variant="caption" color={theme.brand_error}>
            {t('orders.pdf.failed')}
            {view.message ? `: ${view.message}` : ''}
          </Txt>
          <Btn label={t('orders.pdf.retry')} icon="refresh" size="sm" variant="ghost" onPress={() => void load(retryDoc)} />
        </View>
      );
    case 'disabled':
      return (
        <View style={styles.center}>
          <Txt variant="caption" muted>
            {t('orders.pdf.disabled')}
          </Txt>
        </View>
      );
    case 'local':
      return (
        <View style={styles.center}>
          <Txt variant="caption" muted>
            {t('orders.pdf.localStorageHint')}
          </Txt>
        </View>
      );
    case 'external':
      return (
        <View style={styles.center}>
          <Txt variant="caption" muted>
            {t('orders.pdf.needsUpdate')}
          </Txt>
          <Btn label={t('orders.pdf.openExternal')} icon="receipt" variant="ghost" loading={busy} onPress={() => void openExternal(view.url)} />
        </View>
      );
    case 'pages':
      return (
        <ScrollView
          style={{ maxHeight: maxHeight ?? windowHeight * 0.62 }}
          contentContainerStyle={styles.pages}
          // nằm trong vùng cuộn khác (màn thanh toán thành công) vẫn cuộn riêng được trên Android
          nestedScrollEnabled>
          {view.pages.map((page) => (
            // Image của React Native (không dùng expo-image) để giữ blur của AppModal — xem DialogItemImage
            <Image
              key={page.uri}
              source={{ uri: page.uri }}
              style={[styles.page, { width: pageWidth, aspectRatio: page.width / page.height, borderColor: theme.border_color_thin }]}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
          ))}
        </ScrollView>
      );
  }
}

/**
 * Chọn ngôn ngữ bill trước khi in (vd. khách nước ngoài cần bản tiếng Anh) mà không phải đổi ngôn ngữ cả app. Mỗi lần mở
 * modal quay về ngôn ngữ app; đổi ngôn ngữ thì PDF tải lại đúng bản đó để xem trước, nút in in đúng bản đang xem.
 */
function usePrintLocale(visible: boolean) {
  const [locale, setLocale] = useState<ReceiptLocale>(currentReceiptLocale);
  useEffect(() => {
    if (visible) setLocale(currentReceiptLocale());
  }, [visible]);
  return [locale, setLocale] as const;
}

function LanguagePicker({
  value,
  onChange,
  disabled,
}: {
  value: ReceiptLocale;
  onChange: (locale: ReceiptLocale) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.languageRow}>
      <Txt variant="caption" muted>
        {t('orders.pdf.language')}
      </Txt>
      <Segmented<ReceiptLocale>
        value={value}
        options={[
          { value: 'vi', label: t('account.language.vi') },
          { value: 'en', label: t('account.language.en') },
        ]}
        onChange={(next) => {
          if (!disabled) onChange(next);
        }}
      />
    </View>
  );
}

/**
 * PDF bill backend đã lưu, hiện ngay tại chỗ (không có modal riêng) — dùng ở màn thanh toán thành công để thu ngân / khách
 * xem đúng bản bill vừa in, theo ngôn ngữ đã chọn cạnh ô số bàn.
 */
export function ReceiptPdfPreview({
  orderId,
  locale,
  active = true,
  maxHeight,
}: {
  orderId: string;
  locale: ReceiptLocale;
  active?: boolean;
  maxHeight?: number;
}) {
  const { t } = useTranslation();
  const fetchDoc = useCallback(() => getReceiptDocument(orderId, locale), [orderId, locale]);
  const retryDoc = useCallback(() => retryReceiptDocument(orderId, locale), [orderId, locale]);
  return (
    <PdfPages
      active={active}
      fetchDoc={fetchDoc}
      retryDoc={retryDoc}
      loadingText={t('orders.pdf.loading')}
      maxHeight={maxHeight}
    />
  );
}

/**
 * Modal xem hoá đơn: hiện PDF bill backend đã lưu ngay trong modal, theo ngôn ngữ chọn ở đầu modal; nút "In hoá đơn" ở
 * chân modal gửi lệnh in lại đúng bản đó tới máy in của quầy (`onPrint`).
 */
export function ReceiptPdfDialog({
  visible,
  orderId,
  orderCode,
  printing,
  onPrint,
  onClose,
}: {
  visible: boolean;
  orderId: string;
  orderCode: string;
  printing: boolean;
  onPrint: (locale: ReceiptLocale) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [locale, setLocale] = usePrintLocale(visible);
  const fetchDoc = useCallback(() => getReceiptDocument(orderId, locale), [orderId, locale]);
  const retryDoc = useCallback(() => retryReceiptDocument(orderId, locale), [orderId, locale]);

  return (
    <AppModal
      visible={visible}
      icon="receipt"
      title={t('orders.pdf.invoiceTitle', { code: orderCode })}
      onClose={printing ? () => {} : onClose}
      maxWidth={PDF_DIALOG_MAX_WIDTH}
      actions={[
        { text: t('common.close'), onPress: onClose, disabled: printing },
        {
          text: t('orders.pdf.print'),
          icon: 'print',
          onPress: () => onPrint(locale),
          primary: true,
          loading: printing,
          disabled: printing,
        },
      ]}>
      <View style={styles.refundBody}>
        <LanguagePicker value={locale} onChange={setLocale} disabled={printing} />
        <PdfPages active={visible} fetchDoc={fetchDoc} retryDoc={retryDoc} loadingText={t('orders.pdf.loading')} />
      </View>
    </AppModal>
  );
}

/**
 * Modal xem phiếu hoàn tiền, cùng kiểu modal hoá đơn: hiện PDF phiếu hoàn backend đã lưu, nút "In lại phiếu hoàn" ở
 * chân modal (`onPrint`). Đơn hoàn nhiều lượt thì chọn lượt ở đầu modal, mặc định lượt mới nhất.
 */
export function RefundPdfDialog({
  visible,
  orderId,
  orderCode,
  refunds,
  printing,
  onPrint,
  onClose,
}: {
  visible: boolean;
  orderId: string;
  orderCode: string;
  /** cũ trước mới sau */
  refunds: OrderRefundRef[];
  printing: boolean;
  onPrint: (refundId: string, locale: ReceiptLocale) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [locale, setLocale] = usePrintLocale(visible);
  const latestId = refunds[refunds.length - 1]?.id;
  const [selectedId, setSelectedId] = useState(latestId);

  // mỗi lần mở modal quay về lượt hoàn mới nhất
  useEffect(() => {
    if (visible) setSelectedId(latestId);
  }, [visible, latestId]);

  const refund = refunds.find((r) => r.id === selectedId) ?? refunds[refunds.length - 1];
  const refundId = refund?.id ?? '';
  const fetchDoc = useCallback(() => getRefundDocument(orderId, refundId, locale), [orderId, refundId, locale]);
  const retryDoc = useCallback(() => retryRefundDocument(orderId, refundId, locale), [orderId, refundId, locale]);
  const meta = refund
    ? [refund.amount !== undefined ? formatVnd(refund.amount) : null, refund.at ? clockAt(refund.at) : null]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <AppModal
      visible={visible}
      icon="orders"
      title={t('refund.pdf.dialogTitle', { code: orderCode })}
      onClose={printing ? () => {} : onClose}
      maxWidth={PDF_DIALOG_MAX_WIDTH}
      actions={[
        { text: t('common.close'), onPress: onClose, disabled: printing },
        {
          text: t('refund.pdf.reprint'),
          icon: 'print',
          onPress: () => onPrint(refundId, locale),
          primary: true,
          loading: printing,
          disabled: printing || !refund,
        },
      ]}>
      <View style={styles.refundBody}>
        <LanguagePicker value={locale} onChange={setLocale} disabled={printing} />
        {refunds.length > 1 ? (
          <Segmented
            value={refundId}
            options={refunds.map((r, index) => ({ value: r.id, label: t('refund.pdf.index', { index: index + 1 }) }))}
            onChange={setSelectedId}
            style={styles.refundTabs}
          />
        ) : null}
        {meta ? (
          <Txt variant="caption" muted style={styles.refundMeta}>
            {meta}
          </Txt>
        ) : null}
        {refund ? (
          <PdfPages active={visible} fetchDoc={fetchDoc} retryDoc={retryDoc} loadingText={t('refund.pdf.loading')} />
        ) : null}
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 32, minHeight: 160 },
  pages: { gap: 12, alignItems: 'center' },
  page: { backgroundColor: '#FFFFFF', borderWidth: StyleSheet.hairlineWidth },
  refundBody: { gap: 10 },
  languageRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 10 },
  refundTabs: { flexWrap: 'wrap', justifyContent: 'center' },
  refundMeta: { textAlign: 'center' },
});

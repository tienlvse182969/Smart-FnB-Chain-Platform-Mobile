import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Image, PixelRatio, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { getPosPrinter, type PdfPage } from '@/modules/pos-printer';
import { toast } from '@/src/components/ui/toast';
import {
  getReceiptDocument,
  getRefundDocument,
  retryReceiptDocument,
  retryRefundDocument,
  type ReceiptDocument,
} from '@/src/services/cashier-api';
import { useAppTheme } from '@/src/theme/use-theme';
import { AppModal } from '../ui/app-modal';
import { Btn } from '../ui/button';
import { Txt } from '../ui/txt';

const isAbsoluteUrl = (url: string) => /^https?:\/\//i.test(url);

type PdfDoc = Pick<ReceiptDocument, 'status' | 'downloadUrl' | 'errorMessage'>;

/**
 * Khung hiển thị một PDF bất biến do backend lưu (bill thanh toán hoặc phiếu hoàn tiền). Mobile chỉ hiển thị trạng
 * thái và mở URL backend trả về; không tự dựng PDF khác để tránh lệch snapshot.
 */
function PdfDocumentSection({
  title,
  subtitle,
  fetchDoc,
  retryDoc,
  children,
}: {
  title: string;
  subtitle?: string;
  fetchDoc: () => Promise<PdfDoc>;
  retryDoc: () => Promise<PdfDoc>;
  /** Thao tác thêm hiển thị dưới nút xem (vd. in lại phiếu hoàn). */
  children?: ReactNode;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDoc(await fetchDoc());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('orders.pdf.loadError'));
    } finally {
      setLoading(false);
    }
  }, [fetchDoc, t]);

  useEffect(() => {
    setDoc(null);
    void load();
  }, [load]);

  const open = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // presigned URL chỉ sống 10 phút nên lấy lại ngay lúc mở
      const fresh = await fetchDoc();
      setDoc(fresh);
      if (fresh.status !== 'READY' || !fresh.downloadUrl) return;
      if (!isAbsoluteUrl(fresh.downloadUrl)) {
        // kho local của backend cần JWT, trình duyệt không gửi được
        toast.info(t('orders.pdf.localStorageHint'), 3, undefined, false);
        return;
      }
      await WebBrowser.openBrowserAsync(fresh.downloadUrl);
    } catch (failure) {
      toast.fail(failure instanceof Error ? failure.message : t('orders.pdf.loadError'), 3, undefined, false);
    } finally {
      setBusy(false);
    }
  };

  const retry = async () => {
    if (busy) return;
    setBusy(true);
    try {
      setDoc(await retryDoc());
    } catch (failure) {
      toast.fail(failure instanceof Error ? failure.message : t('orders.pdf.loadError'), 3, undefined, false);
    } finally {
      setBusy(false);
    }
  };

  let content;
  if (loading && !doc) {
    content = <ActivityIndicator color={theme.brand_primary} />;
  } else if (error && !doc) {
    content = (
      <>
        <Txt variant="caption" color={theme.brand_error}>
          {error}
        </Txt>
        <Btn label={t('common.retry')} size="sm" variant="ghost" onPress={() => void load()} />
      </>
    );
  } else if (doc?.status === 'READY') {
    content = (
      <Btn label={t('orders.pdf.view')} icon="receipt" block variant="ghost" loading={busy} onPress={() => void open()} />
    );
  } else if (doc?.status === 'FAILED') {
    content = (
      <>
        <Txt variant="caption" color={theme.brand_error}>
          {t('orders.pdf.failed')}
          {doc.errorMessage ? `: ${doc.errorMessage}` : ''}
        </Txt>
        <Btn label={t('orders.pdf.retry')} icon="refresh" size="sm" variant="ghost" loading={busy} onPress={() => void retry()} />
      </>
    );
  } else if (doc?.status === 'PENDING') {
    content = (
      <>
        <Txt variant="caption" muted>
          {t('orders.pdf.generating')}
        </Txt>
        <Btn label={t('orders.pdf.refresh')} icon="refresh" size="sm" variant="ghost" onPress={() => void load()} />
      </>
    );
  } else if (doc?.status === 'DISABLED') {
    content = (
      <Txt variant="caption" muted>
        {t('orders.pdf.disabled')}
      </Txt>
    );
  }

  return (
    <View style={[styles.box, { borderColor: theme.border_color_thin }]}>
      <Txt variant="bodyStrong">{title}</Txt>
      {subtitle ? (
        <Txt variant="caption" muted>
          {subtitle}
        </Txt>
      ) : null}
      {content}
      {children}
    </View>
  );
}

/** Bề rộng tối đa của modal hoá đơn — hoá đơn là khổ giấy nhiệt hẹp nên không cần rộng. */
const INVOICE_MAX_WIDTH = 520;

type InvoiceView =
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
 * Modal xem hoá đơn: tải PDF bill backend đã lưu, vẽ từng trang thành ảnh (module native `PosPrinter.renderPdf`) và
 * hiện ngay trong modal; nút "In hoá đơn" ở chân modal gửi lệnh in lại tới máy in của quầy (`onPrint`).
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
  onPrint: () => void;
  onClose: () => void;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [view, setView] = useState<InvoiceView>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  // bề rộng vùng hiện trang PDF = bề rộng modal trừ lề 20 mỗi bên (xem AppModal)
  const pageWidth = Math.min(INVOICE_MAX_WIDTH, windowWidth - 48) - 40;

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
    if (visible) void load(() => getReceiptDocument(orderId));
  }, [visible, orderId, load]);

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

  let content: ReactNode;
  switch (view.kind) {
    case 'loading':
      content = (
        <View style={styles.center}>
          <ActivityIndicator color={theme.brand_primary} />
          <Txt variant="caption" muted>
            {t('orders.pdf.loading')}
          </Txt>
        </View>
      );
      break;
    case 'error':
      content = (
        <View style={styles.center}>
          <Txt variant="caption" color={theme.brand_error}>
            {view.message}
          </Txt>
          <Btn label={t('common.retry')} size="sm" variant="ghost" onPress={() => void load(() => getReceiptDocument(orderId))} />
        </View>
      );
      break;
    case 'pending':
      content = (
        <View style={styles.center}>
          <Txt variant="caption" muted>
            {t('orders.pdf.generating')}
          </Txt>
          <Btn label={t('orders.pdf.refresh')} icon="refresh" size="sm" variant="ghost" onPress={() => void load(() => getReceiptDocument(orderId))} />
        </View>
      );
      break;
    case 'failed':
      content = (
        <View style={styles.center}>
          <Txt variant="caption" color={theme.brand_error}>
            {t('orders.pdf.failed')}
            {view.message ? `: ${view.message}` : ''}
          </Txt>
          <Btn label={t('orders.pdf.retry')} icon="refresh" size="sm" variant="ghost" onPress={() => void load(() => retryReceiptDocument(orderId))} />
        </View>
      );
      break;
    case 'disabled':
      content = (
        <View style={styles.center}>
          <Txt variant="caption" muted>
            {t('orders.pdf.disabled')}
          </Txt>
        </View>
      );
      break;
    case 'local':
      content = (
        <View style={styles.center}>
          <Txt variant="caption" muted>
            {t('orders.pdf.localStorageHint')}
          </Txt>
        </View>
      );
      break;
    case 'external':
      content = (
        <View style={styles.center}>
          <Txt variant="caption" muted>
            {t('orders.pdf.needsUpdate')}
          </Txt>
          <Btn label={t('orders.pdf.openExternal')} icon="receipt" variant="ghost" loading={busy} onPress={() => void openExternal(view.url)} />
        </View>
      );
      break;
    case 'pages':
      content = (
        <ScrollView style={{ maxHeight: windowHeight * 0.62 }} contentContainerStyle={styles.pages}>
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
      break;
  }

  return (
    <AppModal
      visible={visible}
      icon="receipt"
      title={t('orders.pdf.invoiceTitle', { code: orderCode })}
      onClose={printing ? () => {} : onClose}
      maxWidth={INVOICE_MAX_WIDTH}
      actions={[
        { text: t('common.close'), onPress: onClose, disabled: printing },
        { text: t('orders.pdf.print'), icon: 'print', onPress: onPrint, primary: true, loading: printing, disabled: printing },
      ]}>
      {content}
    </AppModal>
  );
}

/** PDF phiếu hoàn tiền của một lượt hoàn (backend lưu sau khi thu ngân xác nhận đã trả tiền). */
export function RefundPdfSection({
  orderId,
  refundId,
  subtitle,
  children,
}: {
  orderId: string;
  refundId: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const fetchDoc = useCallback(() => getRefundDocument(orderId, refundId), [orderId, refundId]);
  const retryDoc = useCallback(() => retryRefundDocument(orderId, refundId), [orderId, refundId]);
  return (
    <PdfDocumentSection title={t('refund.pdf.title')} subtitle={subtitle} fetchDoc={fetchDoc} retryDoc={retryDoc}>
      {children}
    </PdfDocumentSection>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 32, minHeight: 160 },
  pages: { gap: 12, alignItems: 'center' },
  page: { backgroundColor: '#FFFFFF', borderWidth: StyleSheet.hairlineWidth },
});

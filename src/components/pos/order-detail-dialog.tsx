import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Spinner } from '@/src/components/ui/spinner';

import { useAuth } from '@/src/auth/auth-context';
import { toast } from '@/src/components/ui/toast';
import { dateTimeAt, formatVnd } from '@/src/data/format';
import type { HistoryOrder, OrderRefundRef } from '@/src/data/types';
import {
  cachedMenuImage,
  completeApprovedCashRefund,
  getOrderReceipt,
  listPrintJobs,
  loadOrderRefunds,
  recordRefundSlipPrint,
  reprintOrder,
  type CashRefundResult,
  type OrderReceipt,
  type RefundApprovalRequest,
} from '@/src/services/cashier-api';
import { toPrintFailure, type PrintFailure } from '@/src/services/printer/printer-core';
import { printReceipt, printRefundSlip, type RefundSlipPrintJob } from '@/src/services/printer/print-service';
import type { ReceiptLocale } from '@/src/services/printer/receipt-labels';
import { paymentMethodKey } from '@/src/i18n/labels';
import { useStation } from '@/src/stations/station-context';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { NumberBox } from '../number-box';
import { OrderStatusBadge, RefundBadge } from '../status-badge';
import { historyLineViews, LINE_TEXT_INSET, OrderLineView } from './order-line-view';
import { PagerPanel } from './pager-panel';
import { AppModal } from '../ui/app-modal';
import { Btn } from '../ui/button';
import { Txt } from '../ui/txt';
import { PrintErrorDialog } from './print-error-dialog';
import { ReceiptPdfDialog, RefundPdfDialog } from './receipt-pdf-section';
import { formatRefundReason, RefundDialog, refundableLines } from './refund-dialog';

/** Lượt in lại đã được backend ghi nhận nhưng chưa in được; giữ để "Thử lại" không tạo thêm lượt in lại mới. */
type PendingReprint = {
  receipt: Awaited<ReturnType<typeof reprintOrder>>;
  jobIds?: string[];
  /** Ngôn ngữ chọn trong modal xem hoá đơn; "Thử lại" in lại đúng ngôn ngữ đó. */
  locale?: ReceiptLocale;
};

/**
 * Lượt hoàn vừa tạo trên máy này, theo đơn: lịch sử đơn của thu ngân có thể không trả kèm refund nên giữ lại để mở
 * lại chi tiết đơn vẫn thấy được PDF phiếu hoàn.
 */
const recentRefunds = new Map<string, OrderRefundRef[]>();

/** Gộp các nguồn id lượt hoàn, bỏ trùng (giữ bản có nhiều thông tin hơn), cũ trước mới sau. */
function mergeRefunds(...sources: (OrderRefundRef[] | undefined)[]): OrderRefundRef[] {
  const byId = new Map<string, OrderRefundRef>();
  for (const source of sources) {
    for (const refund of source ?? []) {
      const known = byId.get(refund.id);
      byId.set(refund.id, {
        id: refund.id,
        amount: known?.amount ?? refund.amount,
        at: known?.at ?? refund.at,
      });
    }
  }
  return [...byId.values()].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));
}

/**
 * Chi tiết một đơn trong lịch sử (CS-05): xem lại bill, in lại kèm lý do — backend ghi nhận mỗi lần in lại (BR-21) —
 * và hoàn tiền mặt cho đơn đã thanh toán hôm nay (cả đơn hoặc từng món).
 */
export function OrderDetailDialog({
  order,
  onClose,
  onRefunded,
  onPagerChanged,
  approvalRequest,
  knownRefunds,
  readOnly,
  onShowInList,
}: {
  order: HistoryOrder | null;
  onClose: () => void;
  /** Gọi sau khi backend ghi nhận hoàn tiền để màn hình tải lại danh sách đơn. */
  onRefunded?: () => void;
  /** Gọi sau khi gán / đổi / gỡ / ghi nhận gọi máy báo rung để màn hình tải lại danh sách đơn. */
  onPagerChanged?: () => void;
  approvalRequest?: RefundApprovalRequest | null;
  /** Lượt hoàn đã biết từ nguồn khác (vd. yêu cầu duyệt hoàn tiền đã hoàn tất). */
  knownRefunds?: OrderRefundRef[];
  /** Chỉ xem (vd. mở từ màn két tiền): không hoàn tiền, không gán số bàn. */
  readOnly?: boolean;
  /** Chỉ xem: nút thay cho "Hoàn tiền", mở đơn này trong lịch sử đơn. */
  onShowInList?: () => void;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { user } = useAuth();
  const { selectedStation } = useStation();
  const orderId = order?.id;
  const paid = order?.callNumber !== undefined;
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printFailure, setPrintFailure] = useState<PrintFailure | null>(null);
  const [pendingReprint, setPendingReprint] = useState<PendingReprint | null>(null);
  const [refundOpen, setRefundOpen] = useState(false);
  const [confirmPayout, setConfirmPayout] = useState(false);
  const [completingPayout, setCompletingPayout] = useState(false);
  const [pendingRefundPrint, setPendingRefundPrint] = useState<RefundSlipPrintJob | null>(null);
  const [detailRefunds, setDetailRefunds] = useState<OrderRefundRef[]>([]);
  const [sessionRefunds, setSessionRefunds] = useState<OrderRefundRef[]>([]);
  const [refundSlipOpen, setRefundSlipOpen] = useState(false);
  /** Trạng thái tải lượt hoàn của đơn từ backend: đang tải thì nút phiếu hoàn hiện vòng quay, không ẩn đi. */
  const [refundsStatus, setRefundsStatus] = useState<'idle' | 'loading' | 'error' | 'done'>('idle');
  const [refundsReload, setRefundsReload] = useState(0);
  const refundedAmount = order?.refundedAmount;

  useEffect(() => {
    setReceipt(null);
    setInvoiceOpen(false);
    setPrintFailure(null);
    setPendingReprint(null);
    setPendingRefundPrint(null);
    setRefundOpen(false);
    setConfirmPayout(false);
    setRefundSlipOpen(false);
    setSessionRefunds(orderId ? recentRefunds.get(orderId) ?? [] : []);
    if (!orderId || !paid) return;
    let active = true;
    getOrderReceipt(orderId)
      .then((result) => {
        if (active) setReceipt(result);
      })
      .catch(() => {
        // bill vẫn xem được từ dữ liệu danh sách; chỉ thiếu tên thu ngân / chi nhánh
      });
    return () => {
      active = false;
    };
  }, [orderId, paid]);

  // id lượt hoàn để lấy PDF phiếu hoàn: chi tiết đơn có thể trả kèm `refunds` dù lịch sử không có
  useEffect(() => {
    setDetailRefunds([]);
    if (!orderId || !refundedAmount) {
      setRefundsStatus('idle');
      return;
    }
    let active = true;
    setRefundsStatus('loading');
    loadOrderRefunds(orderId)
      .then((refunds) => {
        if (!active) return;
        setDetailRefunds(refunds);
        setRefundsStatus('done');
      })
      .catch(() => {
        // vẫn còn id từ lịch sử / yêu cầu duyệt / lượt hoàn vừa tạo; thiếu hết thì cho thử lại
        if (active) setRefundsStatus('error');
      });
    return () => {
      active = false;
    };
  }, [orderId, refundedAmount, refundsReload]);

  const refunds = useMemo(
    () => mergeRefunds(order?.refunds, detailRefunds, knownRefunds, sessionRefunds),
    [order?.refunds, detailRefunds, knownRefunds, sessionRefunds],
  );

  if (!order) return null;

  const lineViews = historyLineViews(order, cachedMenuImage);
  // tiền khách đưa / tiền thừa của lần thu tiền mặt (từ receipt API)
  const tendered = receipt?.payment?.tenderedAmount != null ? Number(receipt.payment.tenderedAmount) : null;
  const change = receipt?.payment?.changeAmount != null ? Number(receipt.payment.changeAmount) : 0;


  /** Gửi lệnh in; lỗi (chưa kết nối, hết/kẹt giấy…) hiện modal để thu ngân xử lý rồi thử lại. */
  const runReprint = async (job: PendingReprint) => {
    setPrinting(true);
    try {
      // kết quả in thật được báo về từng PrintJob backend vừa tạo cho lượt in lại
      await printReceipt(job.receipt, selectedStation, job.jobIds, job.locale);
      setPendingReprint(null);
      const jobs = await listPrintJobs(job.receipt.orderId).catch(() => null);
      const count = jobs ? jobs.filter((j) => j.type === 'RECEIPT' && j.isReprint).length : 1;
      toast.success(t('orders.reprinted', { count }), 1.5, undefined, false);
    } catch (failure) {
      setPendingReprint(job);
      setPrintFailure(toPrintFailure(failure));
    } finally {
      setPrinting(false);
    }
  };

  const submitReprint = async (locale: ReceiptLocale) => {
    if (printing) return;
    setPrinting(true);
    let reprinted: PendingReprint['receipt'];
    try {
      // Backend ghi nhận lượt in lại (ai in, lúc nào — BR-21) rồi trả receipt; máy POS mới là nơi gửi lệnh tới máy in.
      // Không còn hỏi lý do: chỉ thu ngân xem được lý do và màn hình đó đã bỏ.
      reprinted = await reprintOrder(order.id);
    } catch (failure) {
      toast.fail(failure instanceof Error ? failure.message : t('orders.reprintFailed'), 3, undefined, false);
      setPrinting(false);
      return;
    }
    await runReprint({ receipt: reprinted, jobIds: reprinted.printJobs?.map((job) => job.id), locale });
  };

  const cashierName = receipt?.cashier ?? order.cashierName;
  const paidAt = order.paidAt ?? order.payment?.paidAt;
  const businessDay = (value: string | Date) => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(value));
  const requiresApproval = !!paidAt && businessDay(paidAt) !== businessDay(new Date());
  const hasOpenRequest = approvalRequest?.status === 'PENDING' || approvalRequest?.status === 'APPROVED';
  const canRefund = paid && order.status !== 'Đã huỷ' && refundableLines(order).length > 0 && !hasOpenRequest;

  /**
   * In phiếu hoàn tiền từ PDF backend đã lưu; lỗi máy in không ảnh hưởng lượt hoàn đã được ghi nhận. "Thử lại" dùng
   * lại đúng lượt in (`printLogId`) nên không tạo thêm lượt in lại mới.
   */
  const runRefundPrint = async (job: RefundSlipPrintJob, reprinted = false) => {
    setPrinting(true);
    try {
      await printRefundSlip(job, selectedStation);
      setPendingRefundPrint(null);
      toast.success(t(reprinted ? 'refund.pdf.reprinted' : 'refund.slipPrinted'), 1.5, undefined, false);
    } catch (failure) {
      setPendingRefundPrint(job);
      setPrintFailure(toPrintFailure(failure));
    } finally {
      setPrinting(false);
    }
  };

  /** Phần đầu phiếu chữ dự phòng; người hoàn là thu ngân đang đăng nhập, có thể khác người đã thu tiền đơn. */
  const refundSlipHeader = (): RefundSlipPrintJob['header'] => ({
    sellerName: receipt?.seller.name,
    branchName: receipt?.seller.branchName,
    cashier: user?.employee ? `${user.employee.firstName} ${user.employee.lastName}`.trim() || null : null,
  });

  const handleRefunded = async (result: CashRefundResult) => {
    setRefundOpen(false);
    toast.success(t('refund.success', { amount: formatVnd(Number(result.refund.amount)) }), 2, undefined, false);
    const created: OrderRefundRef = {
      id: result.refund.id,
      amount: Number(result.refund.amount),
      at: result.refund.completedAt ?? result.refund.requestedAt,
    };
    const remembered = mergeRefunds(recentRefunds.get(order.id), [created]);
    recentRefunds.set(order.id, remembered);
    setSessionRefunds(remembered);
    onRefunded?.();
    // lượt in đầu ngay sau khi hoàn; ghi nhận lỗi vẫn in để khách có phiếu ký nhận
    const printLog = await recordRefundSlipPrint(order.id, result.refund.id, { isReprint: false }).catch((reason) => {
      console.warn('Không ghi nhận được lượt in phiếu hoàn:', reason);
      return null;
    });
    void runRefundPrint({
      orderId: order.id,
      refundId: result.refund.id,
      header: refundSlipHeader(),
      printLogId: printLog?.id,
    });
  };

  /**
   * In lại phiếu hoàn: backend ghi nhận lượt in lại (ai in, lúc nào — BR-53) rồi mới in từ PDF đã lưu. Không hỏi lý do,
   * giống in lại hoá đơn.
   */
  const submitRefundReprint = async (refundId: string, locale: ReceiptLocale) => {
    if (printing) return;
    setPrinting(true);
    let printLogId: string;
    try {
      printLogId = (await recordRefundSlipPrint(order.id, refundId, { isReprint: true })).id;
    } catch (failure) {
      toast.fail(failure instanceof Error ? failure.message : t('orders.reprintFailed'), 3, undefined, false);
      setPrinting(false);
      return;
    }
    await runRefundPrint({ orderId: order.id, refundId, header: refundSlipHeader(), printLogId, locale }, true);
  };

  const confirmApprovedPayout = async () => {
    if (!approvalRequest || completingPayout) return;
    setCompletingPayout(true);
    try {
      const result = await completeApprovedCashRefund(approvalRequest.id, selectedStation?.id);
      setConfirmPayout(false);
      void handleRefunded(result);
    } catch (failure) {
      toast.fail(failure instanceof Error ? failure.message : t('refund.failed'), 3, undefined, false);
    } finally {
      setCompletingPayout(false);
    }
  };

  return (
    <>
    <PrintErrorDialog
      failure={printFailure}
      onClose={() => {
        setPrintFailure(null);
        setPendingReprint(null);
        setPendingRefundPrint(null);
      }}
      onRetry={
        pendingReprint
          ? () => {
              setPrintFailure(null);
              void runReprint(pendingReprint);
            }
          : pendingRefundPrint
            ? () => {
                setPrintFailure(null);
                void runRefundPrint(pendingRefundPrint);
              }
            : undefined
      }
    />
    <RefundDialog
      order={order}
      visible={refundOpen}
      onClose={() => setRefundOpen(false)}
      onRefunded={handleRefunded}
      requiresApproval={requiresApproval}
      onRequested={() => { setRefundOpen(false); onRefunded?.(); }}
    />
    {paid ? (
      <ReceiptPdfDialog
        visible={invoiceOpen}
        orderId={order.id}
        orderCode={order.orderCode}
        printing={printing}
        onPrint={(locale) => void submitReprint(locale)}
        onClose={() => setInvoiceOpen(false)}
      />
    ) : null}
    {refunds.length ? (
      <RefundPdfDialog
        visible={refundSlipOpen}
        orderId={order.id}
        orderCode={order.orderCode}
        refunds={refunds}
        printing={printing}
        onPrint={(refundId, locale) => void submitRefundReprint(refundId, locale)}
        onClose={() => setRefundSlipOpen(false)}
      />
    ) : null}
    <AppModal
      visible={confirmPayout}
      title={t('refund.payoutTitle')}
      onClose={() => { if (!completingPayout) setConfirmPayout(false); }}
      maxWidth={440}
      actions={[
        { text: t('common.cancel'), onPress: () => setConfirmPayout(false), disabled: completingPayout },
        {
          text: t('refund.confirmPayout'),
          onPress: () => void confirmApprovedPayout(),
          primary: true,
          disabled: completingPayout,
          loading: completingPayout,
        },
      ]}>
      <Txt variant="body">{t('refund.payoutWarning', { amount: formatVnd(Number(approvalRequest?.amount ?? 0)) })}</Txt>
    </AppModal>
    <AppModal
      visible={!refundOpen && !confirmPayout && !invoiceOpen && !refundSlipOpen}
      title={t('orders.detailTitle', { code: order.orderCode })}
      // ô "ĐƠN" bên trái mã đơn, giống ảnh món cạnh tên món trong hộp chọn tuỳ chọn
      titleLeading={
        <NumberBox
          label={t('baristaQueue.orderLabel')}
          value={
            order.callNumber !== undefined
              ? String(order.callNumber)
              : order.status === 'Đã huỷ'
                ? t('status.order.cancelled')
                : '—'
          }
          valueStyle={
            order.callNumber === undefined && order.status === 'Đã huỷ'
              ? [styles.cancelledNumber, { color: theme.brand_error }]
              : undefined
          }
        />
      }
      // badge trạng thái (Đã thanh toán / Đã hoàn tiền…) ngay dưới mã đơn
      subtitle={
        <View style={styles.badges}>
          <OrderStatusBadge status={order.status} />
        </View>
      }
      onClose={onClose}
      maxWidth={720}
      actions={[{ text: t('common.close'), onPress: onClose }]}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* thời điểm thanh toán + thu ngân ngay đầu chi tiết đơn (badge trạng thái nằm dưới tiêu đề) */}
        {paidAt || cashierName ? (
          <View style={styles.statusMeta}>
            {paidAt ? <Txt variant="caption">{t('orders.paidTime', { time: dateTimeAt(paidAt) })}</Txt> : null}
            {cashierName ? (
              <Txt variant="caption" muted>
                {t('orders.cashier')}: {cashierName}
              </Txt>
            ) : null}
          </View>
        ) : null}

        {/* đơn đã hoàn tiền thì lý do hiện dưới từng món đã hoàn (danh sách món bên dưới) */}
        {order.status === 'Đã huỷ' && order.cancelledReason && !order.refundedAmount ? (
          <Txt variant="caption" muted>
            {t('orders.cancelledReason', { reason: formatRefundReason(order.cancelledReason, t) })}
          </Txt>
        ) : null}

        {readOnly ? null : (
          <PagerPanel
            orderId={order.id}
            pagerNumber={order.pagerNumber}
            pagerNotifiedAt={order.pagerNotifiedAt}
            editable={!!order.pagerEligible}
            ready={order.status === 'Sẵn sàng'}
            onChanged={() => onPagerChanged?.()}
          />
        )}

        {/* danh sách món cùng bố cục với giỏ hàng (ảnh, khung size, tuỳ chọn gạch đầu dòng, món con của combo);
            hoá đơn thật xem ở mục PDF bên dưới */}
        <View>
          {lineViews.map((line, index) => {
            // món đã hoàn tiền: nhãn "Đã hoàn …" + lý do nằm ngay dưới món đó (không làm mờ theo dòng đã huỷ)
            const source = order.lines.find((l) => l.id === line.key);
            const refunded = !!order.refundedAmount && !!source && source.status === 'Huỷ';
            const reason = source?.cancelledReason ?? (order.status === 'Đã huỷ' ? order.cancelledReason : undefined);
            return (
              <OrderLineView
                key={line.key}
                line={line}
                last={index === lineViews.length - 1}
                footer={
                  refunded && source ? (
                    <View style={styles.lineRefund}>
                      <RefundBadge amount={source.lineTotal ?? source.unitPrice * source.qty} />
                      {reason ? (
                        <Txt variant="caption" muted style={styles.lineRefundReason}>
                          {t('refund.reasonLabel')}: {formatRefundReason(reason, t)}
                        </Txt>
                      ) : null}
                    </View>
                  ) : undefined
                }
              />
            );
          })}
          <View style={[styles.summary, { borderTopColor: theme.border_color_base }]}>
            <View style={styles.summaryRow}>
              <Txt variant="title" muted>{t('orders.total')}</Txt>
              <Txt style={styles.total}>{formatVnd(order.total)}</Txt>
            </View>
            {order.payment ? (
              <View style={styles.summaryRow}>
                <Txt variant="caption" muted>{t('orders.method')}</Txt>
                <Txt variant="caption">{t(paymentMethodKey[order.payment.method])}</Txt>
              </View>
            ) : null}
            {tendered !== null && change > 0 ? (
              <>
                <View style={styles.summaryRow}>
                  <Txt variant="caption" muted>{t('receipt.tendered')}</Txt>
                  <Txt variant="caption">{formatVnd(tendered)}</Txt>
                </View>
                <View style={styles.summaryRow}>
                  <Txt variant="caption" muted>{t('receipt.change')}</Txt>
                  <Txt variant="caption">{formatVnd(change)}</Txt>
                </View>
              </>
            ) : null}
          </View>
        </View>

        {paid ? (
          <>
            {/* in phiếu hoàn tự động / in lại từ hộp thoại lỗi: không có nút nào đang quay nên báo riêng */}
            {printing && !invoiceOpen && !refundSlipOpen ? (
              <View style={styles.printingRow}>
                <Spinner size="small" color={theme.brand_primary} />
                <Txt variant="caption" muted>{t('orders.printing')}</Txt>
              </View>
            ) : null}
            {approvalRequest?.status === 'PENDING' ? (
              <Txt variant="caption" muted>{t('refund.pendingApproval')}</Txt>
            ) : null}
            {approvalRequest?.status === 'REJECTED' ? (
              <Txt variant="caption" color={theme.brand_error}>{t('refund.rejected', { note: approvalRequest.reviewNote || '—' })}</Txt>
            ) : null}
            {approvalRequest?.status === 'APPROVED' && !readOnly ? (
              <Btn
                label={t('refund.confirmPayout')}
                icon="refund"
                block
                disabled={printing || completingPayout}
                onPress={() => setConfirmPayout(true)}
              />
            ) : null}
            <View style={styles.actionRow}>
              {/* hoá đơn: mở modal xem PDF backend đã lưu, nút in nằm trong modal */}
              <Btn
                label={t('orders.pdf.viewInvoice')}
                icon="receipt"
                variant="ghost"
                style={styles.actionBtn}
                onPress={() => setInvoiceOpen(true)}
              />
              {/* phiếu hoàn: cùng kiểu hoá đơn — modal xem PDF đã lưu, nút in lại nằm trong modal.
                  Lượt hoàn còn đang tải từ backend thì nút hiện vòng quay (không ẩn); tải lỗi thì cho tải lại. */}
              {refunds.length || refundsStatus === 'loading' ? (
                <Btn
                  label={t('refund.pdf.view')}
                  icon="orders"
                  variant="ghost"
                  style={styles.actionBtn}
                  loading={!refunds.length}
                  disabled={!refunds.length}
                  onPress={() => setRefundSlipOpen(true)}
                />
              ) : refundsStatus === 'error' ? (
                <Btn
                  label={t('refund.pdf.reload')}
                  icon="refresh"
                  variant="ghost"
                  style={styles.actionBtn}
                  onPress={() => setRefundsReload((n) => n + 1)}
                />
              ) : null}
              {readOnly && onShowInList ? (
                <Btn
                  label={t('orders.showInList')}
                  icon="orders"
                  variant="ghost"
                  style={styles.actionBtn}
                  onPress={onShowInList}
                />
              ) : null}
              {canRefund && !readOnly ? (
                <Btn
                  label={t('refund.open')}
                  icon="refund"
                  variant="ghost"
                  style={styles.actionBtn}
                  disabled={printing}
                  onPress={() => setRefundOpen(true)}
                />
              ) : null}
            </View>
            {/* đơn đã hoàn tiền nhưng backend không có lượt hoàn nào: báo thay vì để trống */}
            {refundsStatus === 'done' && !refunds.length ? (
              <Txt variant="caption" muted style={styles.note}>{t('refund.pdf.notFound')}</Txt>
            ) : null}
            <Txt variant="tiny" muted style={styles.note}>{t('refund.refundPolicyNote')}</Txt>
          </>
        ) : null}
      </ScrollView>
    </AppModal>
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 620 },
  body: { gap: 12 },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  statusMeta: { gap: 1 },
  // tối đa 3 nút (hoá đơn / phiếu hoàn / hoàn tiền hoặc xem trong danh sách) trên một hàng. Mỗi nút rộng ít nhất bằng
  // icon + nhãn rồi giãn chia phần thừa; không đủ chỗ thì xuống dòng. Chia đều (`flex: 1`) làm nhãn dài tràn ra hai
  // bên nút và che mất icon.
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  actionBtn: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', minWidth: 180 },
  note: { textAlign: 'center' },
  printingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  // nhãn đã hoàn + lý do dưới món đã hoàn, thụt vào thẳng với tên món (bỏ qua cột ảnh)
  lineRefund: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingLeft: LINE_TEXT_INSET },
  lineRefundReason: { flexShrink: 1 },
  summary: { gap: 4, paddingTop: 12, borderTopWidth: 1 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  total: { fontFamily: fontFamily.bold, fontSize: 22, lineHeight: 28 },
  cancelledNumber: { fontFamily: fontFamily.bold, fontSize: 13, lineHeight: 26 },
});

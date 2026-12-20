import { toast } from '@/src/components/ui/toast';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import QRCode from 'react-native-qrcode-svg';

import { formatVnd } from '@/src/data/format';
import {
  cancelPayosPayment,
  cancelUnpaidOrder,
  collectCash,
  createPayosPayment,
  getCounterOrder,
  recheckPayosPayment,
  type CounterOrder,
  type PayosPayment,
} from '@/src/services/cashier-api';
import {
  PrinterNotConfiguredError,
  toPrintFailure,
  type PrintFailure,
} from '@/src/services/printer/printer-core';
import { printOrderReceipt } from '@/src/services/printer/print-service';
import { currentReceiptLocale, type ReceiptLocale } from '@/src/services/printer/receipt-labels';
import { assignPager, PAGER_MAX, pagerErrorMessage, parsePagerNumber } from '@/src/services/pager-api';
import { checkCashChange } from '@/src/services/cash-drawer-api';
import { useStation } from '@/src/stations/station-context';
import { fontFamily } from '@/src/theme/typography';
import { Icon } from '@/src/components/ui/icon';
import { AppModal } from '@/src/components/ui/app-modal';
import { Btn } from '@/src/components/ui/button';
import { Field } from '@/src/components/ui/field';
import { Txt } from '@/src/components/ui/txt';
import { Segmented } from '@/src/components/ui/segmented';
import { PagerPanel } from './pager-panel';
import { ReceiptPdfPreview } from './receipt-pdf-section';
import { PrintErrorDialog } from './print-error-dialog';
import {
  type DisplaySnapshot,
  updateCustomerDisplay,
} from '@/src/services/customer-display-realtime';
import { useAuth } from '@/src/auth/auth-context';
import {
  clearPendingPayosCheckout,
  loadPendingPayosCheckout,
  savePendingPayosCheckout,
} from '@/src/services/pending-payment-storage';

type PaymentTab = 'cash' | 'qr';
type PrintState = 'idle' | 'printing' | 'done' | 'failed' | 'unconfigured' | 'skipped';

/** Vùng xem PDF bill ở màn thành công: đủ thấy phần đầu bill, cuộn riêng để xem hết mà không đẩy mất nút "Đơn mới". */
const BILL_PREVIEW_MAX_HEIGHT = 420;

/** Gợi ý tiền khách đưa lớn hơn mức này bị ẩn (tránh gợi ý vô lý như 45.000.000). */
const MAX_SUGGESTED_TENDER = 10_000_000;

export function ServerCheckoutDialog({
  order,
  cartSnapshot,
  onClose,
}: {
  order: CounterOrder | null;
  cartSnapshot: DisplaySnapshot;
  onClose: (paid: boolean) => void;
}) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const { selectedStation } = useStation();
  const [tendered, setTendered] = useState('');
  const [paidOrder, setPaidOrder] = useState<CounterOrder | null>(null);
  /** Tiền thừa trả khách của lần thu tiền mặt vừa xong (0 = không có / thanh toán QR). */
  const [paidChange, setPaidChange] = useState(0);
  const [tab, setTab] = useState<PaymentTab>('cash');
  const [qrPayment, setQrPayment] = useState<PayosPayment | null>(null);
  /** Thao tác đang gửi lên server — tách theo loại để spinner chỉ hiện trên đúng nút đã bấm. */
  const [busy, setBusy] = useState<'cash' | 'qr' | 'cancel' | 'switch' | null>(null);
  const submitting = busy !== null;
  const [printState, setPrintState] = useState<PrintState>('idle');
  const [printError, setPrintError] = useState<string | null>(null);
  /** Lỗi in đang chờ thu ngân xác nhận trong modal; tách khỏi `printState` để đóng modal vẫn còn nút "In lại". */
  const [printFailure, setPrintFailure] = useState<PrintFailure | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const [recheckError, setRecheckError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  /** Xác nhận khi đang có QR chờ thanh toán: đổi sang tiền mặt hoặc thoát (hủy đơn). */
  const [confirming, setConfirming] = useState<'cash' | 'dismiss' | null>(null);
  /** Ô số bàn nhập trước khi in hoá đơn. */
  const [tableInput, setTableInput] = useState('');
  const [tableError, setTableError] = useState<string | null>(null);
  const [assigningTable, setAssigningTable] = useState(false);
  /** Ngôn ngữ bill chọn cạnh ô số bàn (vd. khách nước ngoài cần bản tiếng Anh); mặc định ngôn ngữ app. */
  const [printLocale, setPrintLocale] = useState<ReceiptLocale>(currentReceiptLocale);
  const recheckRunning = useRef(false);
  /** PrintJob backend tạo khi thu tiền mặt; nhánh PayOS không có nên tự tìm theo đơn. */
  const printJobIds = useRef<string[] | undefined>(undefined);
  /** Mã lần in hiện tại; "Bỏ qua in" đổi mã để kết quả của lần in đang treo không ghi đè trạng thái nữa. */
  const printRun = useRef(0);

  useEffect(() => {
    setPaidOrder(null);
    setPaidChange(0);
    printJobIds.current = undefined;
    setTab('cash');
    setQrPayment(null);
    setTendered(order ? String(Number(order.totalAmount)) : '');
    setPrintState('idle');
    setPrintError(null);
    setPrintFailure(null);
    setRechecking(false);
    setRecheckError(null);
    setLastCheckedAt(null);
    setConfirming(null);
    setTableInput(order?.pagerNumber != null ? String(order.pagerNumber) : '');
    setTableError(null);
    setAssigningTable(false);
    setPrintLocale(currentReceiptLocale());
    if (!order || !user || !selectedStation) return;
    if (order.paymentStatus === 'PAID') {
      setPaidOrder(order);
      void clearPendingPayosCheckout(user.id, selectedStation.branchId);
      return;
    }
    let active = true;
    void loadPendingPayosCheckout(user.id, selectedStation.branchId).then((pending) => {
      if (!active || pending?.order.id !== order.id || pending.stationId !== selectedStation.id) return;
      setTab('qr');
      setQrPayment(pending.payment);
    });
    return () => { active = false; };
  }, [order, selectedStation, user]);

  // In không chặn thanh toán (BR-21): lỗi chỉ hiện trạng thái và cho in lại.
  const printBill = useCallback(
    async (orderId: string) => {
      const run = ++printRun.current;
      setPrintState('printing');
      setPrintError(null);
      try {
        await printOrderReceipt(orderId, selectedStation, printJobIds.current, printLocale);
        if (run !== printRun.current) return;
        setPrintState('done');
        // mask=false để toast không chặn thu ngân bấm "Đơn mới"
        toast.success(t('checkout.printed'), 1.5, undefined, false);
      } catch (failure) {
        if (run !== printRun.current) return;
        setPrintFailure(toPrintFailure(failure));
        if (failure instanceof PrinterNotConfiguredError) {
          setPrintState('unconfigured');
        } else {
          setPrintState('failed');
          setPrintError(failure instanceof Error ? failure.message : t('checkout.printFailedFallback'));
        }
      }
    },
    [selectedStation, t, printLocale],
  );

  /**
   * Không tự in khi vừa thanh toán: thu ngân nhập số bàn rồi mới bấm in để số bàn lên hoá đơn. Số bàn mới hoặc
   * khác số đang gán thì gán trước (lỗi trùng bàn… hiện ngay dưới ô, chưa in); `skipTable` in không kèm số bàn.
   */
  const assignTableAndPrint = async (skipTable: boolean) => {
    if (!paidOrder || assigningTable || printState === 'printing') return;
    let number: number | null = null;
    if (!skipTable) {
      number = parsePagerNumber(tableInput);
      if (number === null) {
        setTableError(t('pager.errors.range'));
        return;
      }
    }
    setTableError(null);
    if (number !== null && number !== paidOrder.pagerNumber) {
      setAssigningTable(true);
      try {
        const update = await assignPager(paidOrder.id, number);
        setPaidOrder((prev) =>
          prev && prev.id === update.id
            ? { ...prev, pagerNumber: update.pagerNumber, pagerNotifiedAt: update.pagerNotifiedAt }
            : prev,
        );
      } catch (reason) {
        setTableError(pagerErrorMessage(reason, t, number));
        return;
      } finally {
        setAssigningTable(false);
      }
    }
    await printBill(paidOrder.id);
  };

  /** Bỏ qua lần in đang chờ: sang màn thanh toán thành công (số bàn + "Đơn mới"), lần in treo chạy nền không ảnh hưởng nữa. */
  const skipPrint = () => {
    printRun.current += 1;
    setPrintState('skipped');
    setPrintError(null);
    setPrintFailure(null);
  };

  useEffect(() => {
    if (!order || !selectedStation) return;
    void updateCustomerDisplay(selectedStation.id, {
      ...cartSnapshot,
      state: 'PAYMENT_PENDING',
      orderCode: order.orderCode,
    });
  }, [cartSnapshot, order, selectedStation]);

  const acceptPaidOrder = useCallback(async (latest: CounterOrder) => {
    setPaidOrder(latest);
    setRecheckError(null);
    if (user && selectedStation) {
      await clearPendingPayosCheckout(user.id, selectedStation.branchId).catch(() => undefined);
    }
    if (selectedStation) {
      void updateCustomerDisplay(selectedStation.id, {
        ...cartSnapshot,
        state: 'PAID',
        orderCode: latest.orderCode,
        callNumber: latest.callNumber ?? undefined,
        paymentMethod: 'PAYOS',
      });
    }
  }, [cartSnapshot, selectedStation, user]);

  const checkPayos = useCallback(async (manual = false) => {
    if (!order || !qrPayment || paidOrder || recheckRunning.current) return;
    recheckRunning.current = true;
    setRechecking(true);
    if (manual) setRecheckError(null);
    try {
      const result = await recheckPayosPayment(qrPayment.id);
      setLastCheckedAt(new Date());
      const latest = result.order ?? await getCounterOrder(order.id);
      if (result.status === 'SUCCESS' || latest.paymentStatus === 'PAID') {
        await acceptPaidOrder(latest);
        return;
      }
      if (latest.status === 'CANCELLED') {
        if (user && selectedStation) {
          await clearPendingPayosCheckout(user.id, selectedStation.branchId);
        }
        toast.info(t('checkout.qrInvalid'), 3, undefined, false);
        onClose(false);
        return;
      }
      if (result.status === 'AMOUNT_MISMATCH' || result.status === 'REQUIRES_ATTENTION') {
        setRecheckError(t('checkout.needsManager'));
      } else if (result.status === 'EXPIRED' || result.status === 'FAILED') {
        setRecheckError(t('checkout.qrExpiredRecreate'));
      } else {
        setRecheckError(null);
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : t('checkout.recheckFailed');
      setRecheckError(message);
      if (manual) toast.fail(message, 3, undefined, false);
    } finally {
      recheckRunning.current = false;
      setRechecking(false);
    }
  }, [acceptPaidOrder, onClose, order, paidOrder, qrPayment, selectedStation, t, user]);

  useEffect(() => {
    if (!order || !qrPayment || paidOrder) return;
    const poll = setInterval(() => {
      void getCounterOrder(order.id)
        .then((latest) => {
          if (latest.paymentStatus === 'PAID') {
            void acceptPaidOrder(latest);
          }
          else if (latest.status === 'CANCELLED') {
            if (user && selectedStation) {
              void clearPendingPayosCheckout(user.id, selectedStation.branchId);
            }
            toast.info(t('checkout.qrExpiredKeepCart'), 3, undefined, false);
            if (selectedStation) void updateCustomerDisplay(selectedStation.id, cartSnapshot);
            onClose(false);
          }
        })
        .catch(() => undefined);
    }, 2_000);
    return () => clearInterval(poll);
  }, [acceptPaidOrder, cartSnapshot, onClose, order, paidOrder, qrPayment, selectedStation, t, user]);

  useEffect(() => {
    if (!order || !qrPayment || paidOrder) return;
    const first = setTimeout(() => void checkPayos(), 4_000);
    const timer = setInterval(() => void checkPayos(), 10_000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkPayos();
    });
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      appState.remove();
    };
  }, [checkPayos, order, paidOrder, qrPayment]);

  const total = Number(order?.totalAmount ?? 0);
  const tenderedAmount = Number(tendered.replace(/[^0-9]/g, ''));
  const change = useMemo(() => Math.max(0, tenderedAmount - total), [tenderedAmount, total]);
  // Gợi ý nhập nhanh: gõ 45 → 45.000 / 450.000 / 4.500.000 (chỉ khi số gõ vào nhỏ hơn 1.000).
  const tenderedSuggestions = useMemo(() => {
    if (tenderedAmount <= 0 || tenderedAmount >= 1000) return [];
    return [1_000, 10_000, 100_000]
      .map((m) => tenderedAmount * m)
      .filter((v) => v <= MAX_SUGGESTED_TENDER);
  }, [tenderedAmount]);

  // Két có đủ tiền thối không: đợi thu ngân ngừng gõ rồi mới hỏi BE. Chỉ cảnh báo, không chặn thu tiền.
  const stationId = selectedStation?.id ?? null;
  const [changeCheck, setChangeCheck] = useState<{ stationId: string; amount: number; short: boolean } | null>(null);
  useEffect(() => {
    if (tab !== 'cash' || !stationId || change <= 0 || paidOrder) return;
    let alive = true;
    const timer = setTimeout(() => {
      checkCashChange(stationId, change)
        .then((result) => {
          if (alive) setChangeCheck({ stationId, amount: change, short: result.enough === false });
        })
        // Lỗi mạng hay quầy chưa có két: bỏ qua, không cản thu tiền.
        .catch(() => undefined);
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [tab, stationId, change, paidOrder]);
  const changeShort =
    tab === 'cash' && changeCheck?.short === true && changeCheck.amount === change && changeCheck.stationId === stationId;

  if (!order) return null;

  /** Chưa in xong lần đầu: hiện ô số bàn và các nút in. */
  const showPrintStep = printState === 'idle' || printState === 'printing';

  /**
   * Thoát modal. Đang có QR chờ thì hỏi lại trước và hủy đơn (QR còn sống có thể bị quét);
   * chưa tạo QR thì chỉ đóng để sửa đơn, không hủy đơn trên server.
   */
  const dismiss = async () => {
    if (submitting) return;
    if (!paidOrder && qrPayment) {
      setConfirming('dismiss');
      return;
    }
    if (!paidOrder && selectedStation) void updateCustomerDisplay(selectedStation.id, cartSnapshot);
    onClose(!!paidOrder);
  };

  const cancelOrderAndClose = async () => {
    if (submitting) return;
    setConfirming(null);
    if (!paidOrder) {
      setBusy('cancel');
      try {
        await cancelUnpaidOrder(order.id, 'Thu ngân quay lại sửa đơn');
        if (user && selectedStation) {
          await clearPendingPayosCheckout(user.id, selectedStation.branchId);
        }
        if (selectedStation) void updateCustomerDisplay(selectedStation.id, cartSnapshot);
      } catch (reason) {
        toast.fail(reason instanceof Error ? reason.message : t('checkout.cancelFailed'), 2, undefined, false);
        setBusy(null);
        return;
      }
      setBusy(null);
    }
    onClose(!!paidOrder);
  };

  const confirmCash = async () => {
    if (!selectedStation || tenderedAmount < total || submitting) return;
    setBusy('cash');
    try {
      const result = await collectCash(order.id, selectedStation.id, tenderedAmount);
      // job in backend tạo khi thu tiền; dùng lại khi thu ngân bấm in sau khi nhập số bàn
      printJobIds.current = result.printJobs?.map((job) => job.id);
      setPaidChange(Math.max(0, tenderedAmount - total));
      setPaidOrder(result.order);
      void updateCustomerDisplay(selectedStation.id, {
        ...cartSnapshot,
        state: 'PAID',
        orderCode: result.order.orderCode,
        callNumber: result.order.callNumber ?? undefined,
        paymentMethod: 'CASH',
      });
    } catch (reason) {
      toast.fail(reason instanceof Error ? reason.message : t('checkout.cashFailed'), 3, undefined, false);
    } finally {
      setBusy(null);
    }
  };

  const showQr = async () => {
    if (!selectedStation || submitting || qrPayment) return;
    setBusy('qr');
    try {
      const payment = await createPayosPayment(order.id, selectedStation.id);
      setQrPayment(payment);
      setRecheckError(null);
      if (user) {
        await savePendingPayosCheckout({
          userId: user.id,
          branchId: selectedStation.branchId,
          stationId: selectedStation.id,
          order,
          payment,
          savedAt: new Date().toISOString(),
        });
      }
      if (payment.qrCode) {
        void updateCustomerDisplay(selectedStation.id, {
          ...cartSnapshot,
          state: 'PAYMENT_QR',
          orderCode: order.orderCode,
          paymentMethod: 'PAYOS',
          qrCode: payment.qrCode,
          qrExpiresAt: payment.expiresAt ?? undefined,
        });
      }
    } catch (reason) {
      toast.fail(reason instanceof Error ? reason.message : t('checkout.qrCreateFailed'), 3, undefined, false);
    } finally {
      setBusy(null);
    }
  };

  const changeTab = (next: PaymentTab) => {
    if (qrPayment && next === 'cash') {
      setConfirming('cash');
      return;
    }
    setTab(next);
  };

  /** Khách đổi ý: hủy QR PayOS đang chờ (không hủy đơn) rồi chuyển sang thu tiền mặt. */
  const switchToCash = async () => {
    if (!qrPayment || submitting) return;
    setBusy('switch');
    try {
      await cancelPayosPayment(qrPayment.id, 'Khách đổi sang tiền mặt');
    } catch (reason) {
      // QR có thể vừa được thanh toán: đối chiếu lại với PayOS để không thu tiền hai lần.
      setConfirming(null);
      setBusy(null);
      toast.fail(reason instanceof Error ? reason.message : t('checkout.qrCancelFailed'), 3, undefined, false);
      void checkPayos(true);
      return;
    }
    setQrPayment(null);
    setRecheckError(null);
    setLastCheckedAt(null);
    setTab('cash');
    setConfirming(null);
    if (user && selectedStation) {
      await clearPendingPayosCheckout(user.id, selectedStation.branchId).catch(() => undefined);
    }
    if (selectedStation) {
      void updateCustomerDisplay(selectedStation.id, {
        ...cartSnapshot,
        state: 'PAYMENT_PENDING',
        orderCode: order.orderCode,
      });
    }
    setBusy(null);
  };

  return (
    <>
    <PrintErrorDialog
      failure={printFailure}
      orderPaid
      onClose={() => setPrintFailure(null)}
      onRetry={
        paidOrder
          ? () => {
              setPrintFailure(null);
              void printBill(paidOrder.id);
            }
          : undefined
      }
    />
    <AppModal
      visible
      title={paidOrder ? t('checkout.paidTitle') : t('checkout.payTitle', { code: order.orderCode })}
      icon={paidOrder ? 'done' : 'cash'}
      onClose={() => void dismiss()}
      maxWidth={520}
      actions={
        paidOrder
          ? [
              // cùng hàng với "Đơn mới"; ẩn đi sau khi đã in (lúc đó chỉ còn "In lại" khi lỗi)
              ...(showPrintStep
                ? [
                    printState === 'printing'
                      ? {
                          // đang in: máy in treo/chậm thì thu ngân thoát ngay, không bắt khách chờ
                          text: t('checkout.skipPrint'),
                          plain: true,
                          onPress: skipPrint,
                        }
                      : {
                          text: t('checkout.printNoTable'),
                          plain: true,
                          onPress: () => void assignTableAndPrint(true),
                          disabled: assigningTable,
                        },
                    {
                      text: t('checkout.printBill'),
                      icon: 'print' as const,
                      primary: true,
                      onPress: () => void assignTableAndPrint(false),
                      loading: assigningTable || printState === 'printing',
                      disabled: !tableInput || assigningTable || printState === 'printing',
                    },
                  ]
                : []),
              // mọi giao dịch đều in hoá đơn (BR-15): "Đơn mới" chỉ xuất hiện sau khi đã bấm in
              ...(showPrintStep
                ? []
                : [{ text: t('checkout.newOrder'), onPress: () => void dismiss(), primary: true }]),
            ]
          : undefined
      }>
      {paidOrder ? (
        // ScrollView để khi bàn phím mở (ô số bàn) nội dung cuộn được thay vì tràn đè lên nút "Đơn mới"
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.success}
          keyboardShouldPersistTaps="handled">
          <Txt variant="body">{t('checkout.sentToBar')}</Txt>
          {paidChange > 0 ? (
            <View style={styles.changeBox}>
              <Txt variant="caption" muted>{t('checkout.changeDue')}</Txt>
              <Txt style={styles.changeAmount}>{formatVnd(paidChange)}</Txt>
            </View>
          ) : null}
          {showPrintStep ? (
            <View style={styles.tableStep}>
              <Txt variant="bodyStrong">{t('checkout.tableLabel')}</Txt>
              <Txt variant="caption" muted>
                {t('checkout.tableHint')}
              </Txt>
              <Field
                value={tableInput}
                onChangeText={(value) => {
                  setTableInput(value.replace(/[^0-9]/g, '').slice(0, String(PAGER_MAX).length));
                  setTableError(null);
                }}
                placeholder={t('pager.placeholder')}
                keyboardType="number-pad"
                maxLength={3}
                autoFocus
                onSubmitEditing={() => void assignTableAndPrint(false)}
                accessibilityLabel={t('pager.label')}
              />
              {tableError ? <Txt variant="caption" color="#C0392B">{tableError}</Txt> : null}
              <View style={styles.languageRow}>
                <Txt variant="caption" muted>
                  {t('orders.pdf.language')}
                </Txt>
                <Segmented<ReceiptLocale>
                  value={printLocale}
                  options={[
                    { value: 'vi', label: t('account.language.vi') },
                    { value: 'en', label: t('account.language.en') },
                  ]}
                  onChange={(next) => {
                    if (printState !== 'printing') setPrintLocale(next);
                  }}
                />
              </View>
            </View>
          ) : (
            <PagerPanel
              orderId={paidOrder.id}
              pagerNumber={paidOrder.pagerNumber}
              pagerNotifiedAt={paidOrder.pagerNotifiedAt}
              onChanged={(update) =>
                setPaidOrder((prev) =>
                  prev && prev.id === update.id
                    ? { ...prev, pagerNumber: update.pagerNumber, pagerNotifiedAt: update.pagerNotifiedAt }
                    : prev,
                )
              }
            />
          )}
          {printState === 'printing' ? <Txt variant="caption" muted>{t('checkout.printing')}</Txt> : null}
          {printState === 'done' ? <Txt variant="caption" muted>{t('checkout.printDone')}</Txt> : null}
          {printState === 'skipped' ? <Txt variant="caption" muted>{t('checkout.printSkipped')}</Txt> : null}
          {printState === 'unconfigured' ? (
            <Txt variant="caption" muted>{t('checkout.printerUnset')}</Txt>
          ) : null}
          {printState === 'failed' ? (
            <>
              <Txt variant="caption" color="#C0392B" style={styles.printError}>
                {t('checkout.printFailedNote', { error: printError ?? '' }).trim()}
              </Txt>
              <Btn label={t('checkout.reprint')} icon="print" variant="ghost" onPress={() => void printBill(paidOrder.id)} />
            </>
          ) : null}
          {/* đã qua bước số bàn: hiện đúng PDF bill backend lưu (như "Xem hoá đơn thanh toán" ở lịch sử đơn), theo
              ngôn ngữ đã chọn; số bàn đã gán trước khi in nên có trên bản lưu */}
          {showPrintStep ? null : (
            <View style={styles.billPreview}>
              <ReceiptPdfPreview orderId={paidOrder.id} locale={printLocale} maxHeight={BILL_PREVIEW_MAX_HEIGHT} />
            </View>
          )}
        </ScrollView>
      ) : (
        <View style={styles.body}>
          <View style={styles.totalBox}>
            <Txt variant="caption" muted>{t('checkout.totalCaps')}</Txt>
            <Txt style={styles.total}>{formatVnd(total)}</Txt>
          </View>
          {/* chọn phương thức nằm giữa, dưới tổng tiền; icon tiền mặt / QR nằm ở đây thay vì trên nút xác nhận */}
          <Segmented<PaymentTab>
            value={tab}
            onChange={changeTab}
            style={styles.methodSwitch}
            options={[
              { value: 'cash', label: t('checkout.tabCash'), icon: 'cash' },
              { value: 'qr', label: t('checkout.tabQr'), icon: 'qr' },
            ]}
          />
          {tab === 'cash' ? (
            <>
              <Field
                label={t('checkout.tendered')}
                // `tendered` chỉ giữ chữ số; hiển thị có dấu chấm ngăn cách hàng nghìn (45.000).
                value={tendered ? tenderedAmount.toLocaleString('vi-VN') : ''}
                onChangeText={(text) => setTendered(text.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                clearable
                suffix="₫"
              />
              {tenderedSuggestions.length > 0 ? (
                <View style={styles.suggestions}>
                  {tenderedSuggestions.map((value) => (
                    <Pressable
                      key={value}
                      accessibilityRole="button"
                      accessibilityLabel={t('checkout.suggestTender', { amount: formatVnd(value) })}
                      // onPressIn: chọn ngay khi chạm, không đợi nhả tay.
                      onPressIn={() => setTendered(String(value))}
                      style={({ pressed }) => [styles.suggestion, pressed && styles.suggestionPressed]}>
                      <Txt variant="bodyStrong">{value.toLocaleString('vi-VN')}</Txt>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              <View style={styles.row}>
                <Txt muted>{t('checkout.change')}</Txt>
                <Txt variant="bodyStrong">{formatVnd(change)}</Txt>
              </View>
              {changeShort ? (
                <View style={styles.changeWarn}>
                  <Txt variant="bodyStrong" color="#C0392B">
                    {t('checkout.changeShort', { amount: formatVnd(change) })}
                  </Txt>
                  <Txt variant="caption" muted>
                    {t('checkout.changeShortHint')}
                  </Txt>
                  <Btn
                    label={t('checkout.useQrInstead')}
                    icon="qr"
                    size="sm"
                    variant="ghost"
                    onPress={() => changeTab('qr')}
                    style={styles.changeWarnAction}
                  />
                </View>
              ) : null}
              {tenderedAmount < total ? <Txt color="#C0392B">{t('checkout.notEnough')}</Txt> : null}
            </>
          ) : qrPayment?.qrCode ? (
            <View style={styles.qrArea}>
              <View style={styles.qrFrame}><QRCode value={qrPayment.qrCode} size={210} /></View>
              <Txt variant="caption" muted>{t('checkout.waitingPayos')}</Txt>
              {lastCheckedAt ? (
                <Txt variant="caption" muted>
                  {t('checkout.lastChecked', { time: lastCheckedAt.toLocaleTimeString('vi-VN') })}
                </Txt>
              ) : null}
              {recheckError ? <Txt variant="caption" color="#C0392B">{recheckError}</Txt> : null}
              <Btn
                label={t('checkout.recheck')}
                icon="refresh"
                variant="ghost"
                loading={rechecking}
                disabled={rechecking}
                onPress={() => void checkPayos(true)}
              />
            </View>
          ) : qrPayment ? null : (
            // chưa tạo mã: khung QR trống ở giữa, đúng chỗ mã sẽ hiện sau khi bấm "Tạo mã QR"
            <View style={styles.qrArea}>
              <View style={styles.qrFrame}>
                <View style={styles.qrPlaceholder}>
                  <Icon name="qr" size={72} color="#BFBFBF" />
                </View>
              </View>
            </View>
          )}
          {/* "Quay lại sửa đơn" bên trái, nút chính (thu tiền mặt / tạo mã QR) bên phải, cùng một hàng */}
          <View style={styles.actions}>
            <Btn
              label={t('checkout.backToEdit')}
              variant="ghost"
              loading={busy === 'cancel'}
              disabled={submitting}
              onPress={() => void dismiss()}
              style={styles.actionBtn}
            />
            {tab === 'cash' ? (
              <Btn
                label={t('checkout.confirmCashReceived')}
                loading={busy === 'cash'}
                disabled={tenderedAmount < total || submitting}
                onPress={() => void confirmCash()}
                style={styles.actionBtn}
              />
            ) : !qrPayment?.qrCode ? (
              <Btn
                label={t('checkout.startQr')}
                loading={busy === 'qr'}
                disabled={submitting}
                onPress={() => void showQr()}
                style={styles.actionBtn}
              />
            ) : null}
          </View>
        </View>
      )}
    </AppModal>
    <AppModal
      visible={confirming !== null && !paidOrder}
      title={confirming === 'cash' ? t('checkout.confirmSwitchTitle') : t('checkout.confirmCancelTitle')}
      icon={confirming === 'cash' ? 'cash' : undefined}
      onClose={() => setConfirming(null)}
      maxWidth={420}
      actions={[
        { text: t('checkout.keepQr'), onPress: () => setConfirming(null), disabled: submitting },
        confirming === 'cash'
          ? {
              text: t('checkout.cancelQrUseCash'),
              onPress: () => void switchToCash(),
              primary: true,
              disabled: submitting,
              loading: busy === 'switch',
            }
          : {
              text: t('checkout.cancelOrder'),
              onPress: () => void cancelOrderAndClose(),
              primary: true,
              disabled: submitting,
              loading: busy === 'cancel',
            },
      ]}>
      <Txt variant="body" style={styles.confirmText}>
        {confirming === 'cash'
          ? t('checkout.confirmSwitchBody')
          : t('checkout.confirmCancelBody')}
      </Txt>
    </AppModal>
    </>
  );
}

const styles = StyleSheet.create({
  body: { gap: 16 },
  totalBox: { alignItems: 'center', gap: 4 },
  methodSwitch: { alignSelf: 'center' },
  total: { fontFamily: fontFamily.black, fontSize: 36, lineHeight: 44 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  changeBox: { alignItems: 'center', gap: 2 },
  changeAmount: { fontFamily: fontFamily.black, fontSize: 32, lineHeight: 40 },
  suggestions: { flexDirection: 'row', gap: 8 },
  suggestion: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D9D9D9',
    backgroundColor: '#FFF',
  },
  suggestionPressed: { backgroundColor: '#EEE' },
  changeWarn: { gap: 4, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#C0392B', backgroundColor: '#FDF2F1' },
  changeWarnAction: { alignSelf: 'flex-start', marginTop: 4 },
  qrArea: { alignItems: 'center', gap: 10 },
  actions: { flexDirection: 'row', gap: 10 },
  actionBtn: { flex: 1 },
  qrFrame: { padding: 12, borderRadius: 8, backgroundColor: '#FFF' },
  // cùng cỡ với mã QR (210) để khung không nhảy khi mã hiện ra
  qrPlaceholder: {
    width: 210,
    height: 210,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#D9D9D9',
  },
  scroll: { maxHeight: 620 },
  success: { alignItems: 'center', gap: 10, paddingVertical: 12 },
  billPreview: { alignSelf: 'stretch', alignItems: 'center' },
  tableStep: { alignSelf: 'stretch', gap: 8 },
  languageRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  printError: { textAlign: 'center' },
  confirmText: { textAlign: 'center' },
});

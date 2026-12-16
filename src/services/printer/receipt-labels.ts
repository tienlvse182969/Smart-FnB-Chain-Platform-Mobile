import i18n from 'i18next';

import type { LineView } from '@/src/components/pos/order-line-view';

/**
 * Chữ cố định trên bill / phiếu hoàn theo ngôn ngữ app ("vi" | "en") — cùng bộ chữ với `receipt-labels.ts` của backend
 * (bill PDF), sửa bên này thì sửa cả bên đó. Chỉ nhãn được dịch; dữ liệu của quán (tên món, tuỳ chọn, tên chi nhánh,
 * địa chỉ, lời nhắn cuối phiếu, ghi chú) giữ nguyên. Tiền ghi kiểu "55.000 ₫" ở cả hai ngôn ngữ.
 */
export type ReceiptLocale = 'vi' | 'en';

/** Ngôn ngữ bill = ngôn ngữ app đang dùng; gửi kèm `?locale=` khi xem / in PDF để backend trả đúng bản. */
export function currentReceiptLocale(): ReceiptLocale {
  return i18n.language?.startsWith('en') ? 'en' : 'vi';
}

const vi = {
  billTitle: 'HÓA ĐƠN',
  tableNumber: 'SỐ BÀN',
  orderCode: 'Mã đơn',
  time: 'Thời gian',
  station: 'Quầy thu ngân',
  cashier: 'Thu ngân',
  item: 'Món',
  amount: 'Thành tiền (₫)',
  total: 'TỔNG CỘNG',
  payment: 'Thanh toán',
  tendered: 'Tiền khách đưa',
  change: 'Tiền thừa',
  wifiName: 'Tên',
  wifiPassword: 'Mật khẩu',
  wifiQr: 'Quét để vào Wi-Fi',
  reviewQr: 'Quét để đánh giá quán',
  billNotice: 'Phiếu thanh toán nội bộ – không phải hóa đơn điện tử.',
  thanks: 'Cảm ơn quý khách!',
  phone: 'ĐT',
  note: 'Ghi chú',
  extra: 'Thêm',
  refundTitle: 'PHIẾU HOÀN TIỀN',
  refundFull: 'Hoàn toàn bộ đơn',
  refundPartial: 'Hoàn một phần',
  refundCode: 'Mã phiếu',
  callNumber: 'Số gọi',
  paidAt: 'Thanh toán lúc',
  refundedBy: 'Người hoàn',
  refundAmount: 'Tiền hoàn (₫)',
  refundTotal: 'TỔNG HOÀN',
  refundMethod: 'Hình thức hoàn',
  paidWith: 'Khách đã trả bằng',
  collected: 'Tổng đã thu',
  reason: 'Lý do',
  signature: 'Khách ký nhận',
  refundNotice: 'Phiếu hoàn tiền nội bộ – không phải hóa đơn điện tử.',
  refundCashNotice: 'Hoàn bằng tiền mặt tại quầy; bill gốc giữ nguyên.',
  cash: 'Tiền mặt',
  qrTransfer: 'Chuyển khoản QR',
  reasons: {
    CHANGE_OF_MIND: 'Khách đổi ý',
    WRONG_ITEM: 'Món sai',
    OUT_OF_STOCK: 'Hết món',
    LONG_WAIT: 'Chờ quá lâu',
    OTHER: 'Khác',
  } as Record<string, string>,
  /** Phiếu chốt két (chỉ dựng trên app, không có bản PDF ở backend). */
  drawer: {
    title: 'PHIẾU CHỐT KÉT',
    code: 'Mã phiếu',
    countedAt: 'Thời gian chốt',
    countedBy: 'Người chốt',
    periodFrom: 'Đầu kỳ',
    printedAt: 'In lúc',
    denomination: 'Mệnh giá',
    quantity: 'SL',
    amount: 'Thành tiền (₫)',
    countTotal: 'TỔNG ĐẾM',
    expected: 'Dự kiến trong két',
    counted: 'Thực đếm',
    variance: 'Chênh lệch',
    match: 'Khớp',
    attempt: 'Lần đếm',
    kept: 'Để lại trong két',
    handover: 'Nộp về quản lý',
    handling: 'Xử lý chênh lệch',
    statusMatch: 'Khớp, không có chênh lệch',
    statusAuto: 'Lệch trong ngưỡng, tự chấp nhận',
    status: {
      OK: 'Khớp',
      NEEDS_EXPLANATION: 'Chờ giải trình',
      EXPLAINED: 'Đã giải trình, chờ quản lý xử lý',
      RESOLVED: 'Đã xử lý',
    } as Record<string, string>,
    resolution: {
      BACKFILL: 'Duyệt ghi bù',
      STAFF_COMPENSATION: 'Thu ngân bù tiền',
      ACCEPT_LOSS: 'Chấp nhận hao hụt',
      REJECT: 'Không chấp nhận giải trình',
    } as Record<string, string>,
    explanation: 'Giải trình',
    resolvedBy: 'Người xử lý',
    resolutionNote: 'Ghi chú xử lý',
    cashierSign: 'Thu ngân ký',
    managerSign: 'Quản lý ký nhận',
    notice: 'Phiếu chốt két nội bộ – không phải hóa đơn điện tử.',
  },
};

export type ReceiptLabels = typeof vi;

const en: ReceiptLabels = {
  billTitle: 'RECEIPT',
  tableNumber: 'TABLE NO.',
  orderCode: 'Order',
  time: 'Time',
  station: 'Station',
  cashier: 'Cashier',
  item: 'Item',
  amount: 'Amount (₫)',
  total: 'TOTAL',
  payment: 'Payment',
  tendered: 'Cash received',
  change: 'Change',
  wifiName: 'Network',
  wifiPassword: 'Password',
  wifiQr: 'Scan to join Wi-Fi',
  reviewQr: 'Scan to review us',
  billNotice: 'Internal payment slip – not an e-invoice.',
  thanks: 'Thank you!',
  phone: 'Tel',
  note: 'Note',
  extra: 'Add',
  refundTitle: 'REFUND SLIP',
  refundFull: 'Full refund',
  refundPartial: 'Partial refund',
  refundCode: 'Slip',
  callNumber: 'Call no.',
  paidAt: 'Paid at',
  refundedBy: 'Refunded by',
  refundAmount: 'Refund (₫)',
  refundTotal: 'TOTAL REFUND',
  refundMethod: 'Refund method',
  paidWith: 'Paid with',
  collected: 'Total collected',
  reason: 'Reason',
  signature: 'Customer signature',
  refundNotice: 'Internal refund slip – not an e-invoice.',
  refundCashNotice: 'Refunded in cash at the counter; the original bill stands.',
  cash: 'Cash',
  qrTransfer: 'QR transfer',
  reasons: {
    CHANGE_OF_MIND: 'Changed mind',
    WRONG_ITEM: 'Wrong item',
    OUT_OF_STOCK: 'Sold out',
    LONG_WAIT: 'Waited too long',
    OTHER: 'Other',
  },
  drawer: {
    title: 'CASH DRAWER CLOSING',
    code: 'Slip',
    countedAt: 'Closed at',
    countedBy: 'Closed by',
    periodFrom: 'Period from',
    printedAt: 'Printed at',
    denomination: 'Note',
    quantity: 'Qty',
    amount: 'Amount (₫)',
    countTotal: 'TOTAL COUNTED',
    expected: 'Expected in drawer',
    counted: 'Counted',
    variance: 'Variance',
    match: 'Balanced',
    attempt: 'Count',
    kept: 'Kept in drawer',
    handover: 'Handed to manager',
    handling: 'Variance handling',
    statusMatch: 'Balanced, no variance',
    statusAuto: 'Within tolerance, auto-accepted',
    status: {
      OK: 'Balanced',
      NEEDS_EXPLANATION: 'Awaiting explanation',
      EXPLAINED: 'Explained, awaiting manager review',
      RESOLVED: 'Resolved',
    },
    resolution: {
      BACKFILL: 'Backfill approved',
      STAFF_COMPENSATION: 'Cashier pays back',
      ACCEPT_LOSS: 'Loss accepted',
      REJECT: 'Explanation rejected',
    },
    explanation: 'Explanation',
    resolvedBy: 'Resolved by',
    resolutionNote: 'Resolution note',
    cashierSign: 'Cashier signature',
    managerSign: 'Manager signature',
    notice: 'Internal drawer closing slip – not an e-invoice.',
  },
};

export function receiptLabels(locale: ReceiptLocale = currentReceiptLocale()): ReceiptLabels {
  return locale === 'en' ? en : vi;
}

/**
 * Dòng topping của giỏ hàng ghi sẵn "Thêm Pudding" → đổi chữ "Thêm" theo ngôn ngữ bill ("Add Pudding"), như bill PDF.
 * Các dòng khác (tên nhóm, tuỳ chọn) là dữ liệu của quán nên giữ nguyên.
 */
export function localizeLineView(view: LineView, t: ReceiptLabels): LineView {
  if (t.extra === 'Thêm') return view;
  const swap = (details: string[]) => details.map((d) => d.replace(/^Thêm /, `${t.extra} `));
  return {
    ...view,
    details: swap(view.details),
    parts: view.parts?.map((part) => ({ ...part, details: swap(part.details) })),
  };
}

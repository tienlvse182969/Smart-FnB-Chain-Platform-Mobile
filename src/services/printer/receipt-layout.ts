import { receiptLineViews, type LineView } from '@/src/components/pos/order-line-view';
import {
  EMPTY_RECEIPT_FOOTER,
  type CashRefundReceipt,
  type OrderReceipt,
  type ReceiptFooter,
} from '@/src/services/cashier-api';
import { slipCode, slipDenominationRows, slipHandling, type CashDrawerSlip } from './cash-drawer-slip';
import { EscPos, wrap } from './escpos';
import { branchLabel, methodLabel, money, receiptTime, wifiQrPayload } from './format';
import { currentReceiptLocale, localizeLineView, receiptLabels, type ReceiptLabels, type ReceiptLocale } from './receipt-labels';

/** Khổ giấy 58mm: font A cho 32 ký tự mỗi dòng. */
const WIDTH = 32;

/** Dòng cuối của mọi bill (cùng câu với bill PDF của backend); 29 ký tự nên vừa một dòng 58mm. */
export const POWERED_BY = 'Powered by Smart F&B Platform';

/** Đầu phiếu (tên quán to, chi nhánh, địa chỉ, SĐT) — chung cho bill và phiếu hoàn, như `header` của bill PDF. */
function sellerHeader(
  p: EscPos,
  seller: { name?: string | null; branchName?: string | null; address?: string | null; phone?: string | null },
  locale: ReceiptLocale,
) {
  p.align('center');
  if (seller.name) {
    p.bold(true).size(2, 1);
    for (const line of wrap(seller.name, WIDTH / 2)) p.line(line);
    p.size(1).bold(false);
  }
  if (seller.branchName) for (const line of wrap(branchLabel(seller.branchName, locale), WIDTH)) p.line(line);
  if (seller.address) for (const line of wrap(seller.address, WIDTH)) p.line(line);
  if (seller.phone) p.line(`${receiptLabels(locale).phone}: ${seller.phone}`);
}

function bill(p: EscPos, receipt: OrderReceipt, locale: ReceiptLocale) {
  const t = receiptLabels(locale);
  sellerHeader(p, receipt.seller, locale);

  // từ đây xuống cuối phiếu theo đúng thứ tự và chữ của bill PDF (`receipt-pdf.service.ts` → `render`)
  p.divider().bold(true).line(t.billTitle).bold(false);
  if (receipt.tableNumber != null) {
    p.line(t.tableNumber).bold(true).size(4).line(String(receipt.tableNumber)).size(1).bold(false);
  }
  p.align('left');
  for (const line of wrap(`${t.orderCode}: ${receipt.orderCode}`, WIDTH)) p.line(line);
  p.line(`${t.time}: ${receiptTime(receipt.paidAt, locale)}`);
  if (receipt.station) for (const line of wrap(`${t.station}: ${receipt.station}`, WIDTH)) p.line(line);
  if (receipt.cashier) for (const line of wrap(`${t.cashier}: ${receipt.cashier}`, WIDTH)) p.line(line);
  p.divider();

  p.bold(true).row(t.item, t.amount).bold(false).divider();
  const lines = receiptLineViews(receipt.items).map((line) => localizeLineView(line, t));
  lines.forEach((line, index) => {
    itemLines(p, line, t);
    if (index < lines.length - 1) p.divider('.');
  });

  p.divider();
  p.bold(true).size(1, 2).row(t.total, money(receipt.totalAmount, VND)).size(1).bold(false);
  if (receipt.payment) {
    p.row(t.payment, methodLabel(receipt.payment.method, locale));
    if (receipt.payment.tenderedAmount) p.row(t.tendered, money(receipt.payment.tenderedAmount, VND));
    if (receipt.payment.changeAmount) p.row(t.change, money(receipt.payment.changeAmount, VND));
  }
  footer(p, receipt.footer ?? EMPTY_RECEIPT_FOOTER, t);
  p.feed(3).cut();
}

/** Tiền có đơn vị (tổng, thanh toán) như bill PDF: "277.000 d"; tiền từng món chỉ ghi số, đơn vị ở tiêu đề cột. */
const VND = ' ₫';

/**
 * Một món theo kiểu bill PDF / giỏ hàng, bằng chữ: số phần + tên + [size] ("2x Tra dao [Kich co M]"; 1 phần thì chỉ tên)
 * và thành tiền cùng hàng; tuỳ chọn / topping gạch đầu dòng; món con của combo sau vạch "|"; ghi chú là dòng gạch đầu
 * dòng "- Ghi chu: It ngot".
 */
function itemLines(p: EscPos, line: LineView, t: ReceiptLabels, amountValue = line.unitPrice * line.qty) {
  const amount = money(amountValue, '');
  const name = `${line.qty > 1 ? `${line.qty}x ` : ''}${line.name}`;
  const title = line.size ? `${name} [${line.size}]` : name;
  const [first, ...rest] = wrap(title, WIDTH - amount.length - 1);
  p.bold(true).row(first, amount);
  for (const text of rest) p.line(text);
  p.bold(false);
  const bullets = (details: string[], prefix: string) => {
    for (const detail of details) {
      wrap(detail, WIDTH - prefix.length - 2).forEach((text, i) => p.line(`${prefix}${i === 0 ? '- ' : '  '}${text}`));
    }
  };
  if (line.parts) {
    for (const part of line.parts) {
      const name = `${part.qty > 1 ? `${part.qty}x ` : ''}${part.name}${part.size ? ` [${part.size}]` : ''}`;
      for (const text of wrap(name, WIDTH - 2)) p.line(`| ${text}`);
      bullets(part.details, '|   ');
    }
  } else {
    bullets(line.details, ' ');
  }
  if (line.note) bullets([`${t.note}: ${line.note}`], ' ');
}

/**
 * Phần Store Manager tuỳ biến (BM-08): wifi (chữ + mã QR kết nối), QR đánh giá quán, lời nhắn cuối phiếu.
 * Máy in chế độ chữ tự vẽ QR từ từng byte ASCII nên không ghép 2 mã cạnh nhau được (xếp chồng), và tên Wi-Fi có dấu sẽ
 * làm mã sai → khi đó chỉ in chữ, không in mã Wi-Fi.
 */
function footer(p: EscPos, info: ReceiptFooter, t: ReceiptLabels) {
  p.divider().align('center');
  if (info.wifiName || info.wifiPassword) {
    p.bold(true).line('WIFI').bold(false);
    if (info.wifiName) for (const line of wrap(`${t.wifiName}: ${info.wifiName}`, WIDTH)) p.line(line);
    // mật khẩu ngắt cứng theo cột (không ngắt ở khoảng trắng) để in đúng từng ký tự
    if (info.wifiPassword) for (const line of chunk(`${t.wifiPassword}: ${info.wifiPassword}`, WIDTH)) p.line(line);
    const wifi = wifiQrPayload(info.wifiName, info.wifiPassword);
    if (wifi && /^[\x20-\x7e]*$/.test(wifi)) p.feed(1).qr(wifi).feed(1).line(t.wifiQr);
    p.divider();
  }
  if (info.reviewUrl) {
    p.qr(info.reviewUrl).feed(1).line(t.reviewQr).divider();
  }
  for (const line of wrap(t.billNotice, WIDTH)) p.line(line);
  for (const line of wrap(info.note ?? t.thanks, WIDTH)) p.line(line);
  p.feed(1).line(POWERED_BY);
}

function chunk(text: string, width: number) {
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += width) lines.push(text.slice(i, i + width));
  return lines;
}

/** Một phiếu duy nhất (bill có số bàn, wifi, QR đánh giá) bằng chữ ASCII không dấu, theo ngôn ngữ app. */
export function buildReceiptPayload(receipt: OrderReceipt, locale?: ReceiptLocale) {
  const p = new EscPos(WIDTH).init();
  bill(p, receipt, locale ?? currentReceiptLocale());
  return p.toBinaryString();
}

/** Thông tin quán in ở đầu phiếu hoàn; lấy từ receipt của đơn, thiếu thì chỉ có tên chi nhánh. */
export type RefundSlipHeader = {
  sellerName?: string | null;
  branchName?: string | null;
  cashier?: string | null;
};

/**
 * Phiếu hoàn tiền mặt bằng chữ ASCII không dấu, khách ký nhận để quầy đối soát két cuối ca. Theo đúng thứ tự và chữ
 * của PDF phiếu hoàn (`refund-pdf.service.ts` → `ReceiptPdfService.renderRefundSlip`), tức cũng là bố cục bill chữ
 * ở trên. `receipt` (bill của đơn) cho địa chỉ quán, chi tiết món (size, tuỳ chọn, món con combo) và tổng đã thu;
 * không tải được thì phiếu vẫn in, chỉ thiếu các phần đó. Chế độ chữ không có "Đã hoàn luỹ kế" / "Người duyệt"
 * (chỉ PDF có).
 */
export function buildRefundPayload(
  refund: CashRefundReceipt,
  header: RefundSlipHeader,
  receipt?: OrderReceipt | null,
  requestedLocale?: ReceiptLocale,
) {
  const locale = requestedLocale ?? currentReceiptLocale();
  const t = receiptLabels(locale);
  const p = new EscPos(WIDTH).init();
  sellerHeader(p, receipt?.seller ?? { name: header.sellerName, branchName: header.branchName }, locale);

  p.divider().bold(true).line(t.refundTitle).bold(false);
  if (receipt) {
    // như PDF: toàn bộ đơn khi đã hoàn hết tiền đã thu
    p.line(Number(refund.amount) >= Number(receipt.totalAmount) ? t.refundFull : t.refundPartial);
  }
  p.align('left');
  for (const line of wrap(`${t.orderCode}: ${refund.order.orderCode}`, WIDTH)) p.line(line);
  p.line(`${t.refundCode}: ${refund.id.slice(0, 8).toUpperCase()}`);
  if (refund.order.callNumber !== null) p.line(`${t.callNumber}: ${String(refund.order.callNumber).padStart(3, '0')}`);
  p.line(`${t.time}: ${receiptTime(refund.completedAt ?? refund.requestedAt, locale)}`);
  if (receipt?.paidAt) p.line(`${t.paidAt}: ${receiptTime(receipt.paidAt, locale)}`);
  if (header.cashier) for (const line of wrap(`${t.refundedBy}: ${header.cashier}`, WIDTH)) p.line(line);
  p.divider();

  p.bold(true).row(t.item, t.refundAmount).bold(false).divider();
  const views = new Map(
    receipt ? receiptLineViews(receipt.items).map((view) => [view.key, localizeLineView(view, t)]) : [],
  );
  refund.items.forEach((item, index) => {
    const view = views.get(item.orderItemId);
    const line: LineView = view
      ? { ...view, qty: item.quantity }
      : { key: item.id, name: item.orderItem.itemName, details: [], qty: item.quantity, unitPrice: 0 };
    itemLines(p, line, t, Number(item.refundAmount));
    if (index < refund.items.length - 1) p.divider('.');
  });

  p.divider();
  p.bold(true).size(1, 2).row(t.refundTotal, money(refund.amount, VND)).size(1).bold(false);
  p.row(t.refundMethod, t.cash);
  p.row(t.paidWith, refund.payment.method === 'CASH' ? t.cash : 'QR (PayOS)');
  if (receipt) p.row(t.collected, money(receipt.totalAmount, VND));
  p.divider();

  const label = t.reasons[refund.reasonCode ?? 'OTHER'] ?? t.reasons.OTHER;
  const note = refund.reason.includes(': ') ? refund.reason.slice(refund.reason.indexOf(': ') + 2).trim() : '';
  for (const line of wrap(`${t.reason}: ${note ? `${label} - ${note}` : label}`, WIDTH)) p.line(line);
  p.feed(1).align('center').line(t.signature).feed(3).line('.'.repeat(24)).divider();
  for (const line of wrap(t.refundNotice, WIDTH)) p.line(line);
  for (const line of wrap(t.refundCashNotice, WIDTH)) p.line(line);
  p.feed(1).line(POWERED_BY).feed(3).cut();
  return p.toBinaryString();
}

/** Chênh lệch có dấu: "+50.000 ₫" / "-20.000 ₫"; bằng 0 thì "Khớp". */
export function signedMoney(value: number, match: string) {
  if (value === 0) return match;
  return `${value > 0 ? '+' : ''}${money(value, VND)}`;
}

/**
 * Phiếu chốt két bằng chữ ASCII không dấu — bản dự phòng khi máy in ở chế độ chữ hoặc không dựng được ảnh. Cùng đầu
 * phiếu, khổ giấy và đường kẻ với bill / phiếu hoàn chữ ở trên; thứ tự giống `CashDrawerSheet` (bản ảnh).
 */
export function buildCashDrawerPayload(slip: CashDrawerSlip, requestedLocale?: ReceiptLocale) {
  const locale = requestedLocale ?? currentReceiptLocale();
  const t = receiptLabels(locale);
  const d = t.drawer;
  const { count } = slip;
  const p = new EscPos(WIDTH).init();
  sellerHeader(p, slip.seller, locale);

  p.divider().bold(true).line(d.title).bold(false);
  p.align('left');
  p.line(`${d.code}: ${slipCode(count)}`);
  for (const line of wrap(`${t.station}: ${slip.stationName}`, WIDTH)) p.line(line);
  if (count.countedBy) for (const line of wrap(`${d.countedBy}: ${count.countedBy}`, WIDTH)) p.line(line);
  if (slip.periodStartedAt) p.line(`${d.periodFrom}: ${receiptTime(slip.periodStartedAt, locale)}`);
  p.line(`${d.countedAt}: ${receiptTime(count.countedAt, locale)}`);
  p.divider();

  const rows = slipDenominationRows(slip.denominations);
  if (rows.length) {
    p.bold(true).row(`${d.denomination} x ${d.quantity}`, d.amount).bold(false).divider();
    for (const row of rows) p.row(`${money(row.value, '')} x ${row.quantity}`, money(row.value * row.quantity, ''));
    p.divider();
  }
  p.bold(true).size(1, 2).row(d.countTotal, money(count.counted, VND)).size(1).bold(false);
  p.row(d.expected, money(count.expected, VND));
  p.row(d.variance, signedMoney(count.variance, d.match));
  if (count.attempts.length > 1) {
    for (const attempt of count.attempts) p.row(`${d.attempt} ${attempt.attempt}`, money(attempt.amount, VND));
  }
  if (count.closed) {
    p.divider();
    p.row(d.kept, money(count.kept ?? 0, VND));
    p.bold(true).row(d.handover, money(count.handover ?? 0, VND)).bold(false);
  }

  p.divider().bold(true).line(d.handling).bold(false);
  for (const line of wrap(slipHandling(count, locale), WIDTH)) p.line(line);
  if (count.explanation) for (const line of wrap(`${d.explanation}: ${count.explanation}`, WIDTH)) p.line(line);
  if (count.varianceStatus === 'RESOLVED' && count.resolvedBy) {
    for (const line of wrap(`${d.resolvedBy}: ${count.resolvedBy}`, WIDTH)) p.line(line);
  }
  if (count.varianceStatus === 'RESOLVED' && count.resolutionNote) {
    for (const line of wrap(`${d.resolutionNote}: ${count.resolutionNote}`, WIDTH)) p.line(line);
  }
  p.divider();

  // khổ 58mm chữ không đủ rộng cho hai ô ký cạnh nhau như bản ảnh → xếp chồng
  p.align('center');
  for (const sign of [d.cashierSign, d.managerSign]) p.feed(1).line(sign).feed(3).line('.'.repeat(24));
  p.divider();
  p.line(`${d.printedAt}: ${receiptTime(slip.printedAt, locale)}`);
  for (const line of wrap(d.notice, WIDTH)) p.line(line);
  p.feed(1).line(POWERED_BY).feed(3).cut();
  return p.toBinaryString();
}

/** Phiếu in thử chế độ chữ: chỉ ASCII không dấu. */
export function buildTestPayload() {
  return new EscPos(WIDTH)
    .init()
    .align('center')
    .bold(true)
    .line('IN THỬ MÁY IN')
    .bold(false)
    .divider()
    .line('Chế độ chữ không dấu')
    .line('Cà phê sữa đá - Trà đào cam sả')
    .feed(3)
    .cut()
    .toBinaryString();
}

import { mapOptions } from '@/src/services/barista-api';
import {
  EMPTY_RECEIPT_FOOTER,
  type CashRefundReceipt,
  type OrderReceipt,
  type ReceiptFooter,
  type RefundReasonCode,
} from '@/src/services/cashier-api';
import { EscPos, wrap } from './escpos';
import { dateTime, methodLabel, money } from './format';

/** Khổ giấy 58mm: font A cho 32 ký tự mỗi dòng. */
const WIDTH = 32;

/** Dòng cuối của mọi bill (cùng câu với bill PDF của backend); 29 ký tự nên vừa một dòng 58mm. */
export const POWERED_BY = 'Powered by Smart F&B Platform';

function bill(p: EscPos, receipt: OrderReceipt) {
  p.align('center').bold(true).size(2, 1);
  for (const line of wrap(receipt.seller.name, WIDTH / 2)) p.line(line);
  p.size(1).bold(false);
  p.line(receipt.seller.branchName);
  if (receipt.seller.address) for (const line of wrap(receipt.seller.address, WIDTH)) p.line(line);
  if (receipt.seller.phone) p.line(`ĐT: ${receipt.seller.phone}`);

  p.divider().bold(true).line('HÓA ĐƠN').bold(false);
  if (receipt.tableNumber != null) {
    p.line('SỐ BÀN').bold(true).size(4).line(String(receipt.tableNumber)).size(1).bold(false);
  }
  p.align('left');
  p.row('Mã đơn', receipt.orderCode);
  p.row('Thời gian', dateTime(receipt.paidAt));
  if (receipt.cashier) p.row('Thu ngân', receipt.cashier);
  p.divider();

  for (const item of receipt.items) {
    const amount = money(Number(item.unitPrice) * item.quantity);
    const [first, ...rest] = wrap(`${item.quantity} x ${item.itemName}`, WIDTH - amount.length - 1);
    p.row(first, amount);
    for (const line of rest) p.line(line);
    const options = mapOptions(item.selectedOptions).map((option) => option.label);
    const extras = [...options, item.specialInstructions ? `"${item.specialInstructions}"` : null]
      .filter(Boolean)
      .join(', ');
    if (extras) for (const line of wrap(extras, WIDTH - 2)) p.line(`  ${line}`);
  }

  p.divider();
  p.bold(true).size(1, 2).row('TỔNG', money(receipt.totalAmount)).size(1).bold(false);
  if (receipt.payment) {
    p.row('Thanh toán', methodLabel(receipt.payment.method));
    if (receipt.payment.tenderedAmount !== null) p.row('Tiền khách đưa', money(receipt.payment.tenderedAmount));
    if (receipt.payment.changeAmount !== null) p.row('Tiền thừa', money(receipt.payment.changeAmount));
  }
  footer(p, receipt.footer ?? EMPTY_RECEIPT_FOOTER);
  p.feed(3).cut();
}

/** Phần Store Manager tuỳ biến (BM-08): wifi, QR đánh giá quán, lời nhắn cuối phiếu. */
function footer(p: EscPos, info: ReceiptFooter) {
  p.divider().align('center');
  if (info.wifiName || info.wifiPassword) {
    p.bold(true).line('WIFI').bold(false);
    if (info.wifiName) for (const line of wrap(`Tên: ${info.wifiName}`, WIDTH)) p.line(line);
    // mật khẩu ngắt cứng theo cột (không ngắt ở khoảng trắng) để in đúng từng ký tự
    if (info.wifiPassword) for (const line of chunk(`Mật khẩu: ${info.wifiPassword}`, WIDTH)) p.line(line);
    p.divider();
  }
  if (info.reviewUrl) {
    p.qr(info.reviewUrl).feed(1).line('Quét mã để đánh giá quán').divider();
  }
  for (const line of wrap(info.note ?? 'Cảm ơn quý khách!', WIDTH)) p.line(line);
  p.feed(1).line(POWERED_BY);
}

function chunk(text: string, width: number) {
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += width) lines.push(text.slice(i, i + width));
  return lines;
}

/** Một phiếu duy nhất (bill có số bàn, wifi, QR đánh giá) bằng chữ ASCII không dấu. */
export function buildReceiptPayload(receipt: OrderReceipt) {
  const p = new EscPos(WIDTH).init();
  bill(p, receipt);
  return p.toBinaryString();
}

/** Thông tin quán in ở đầu phiếu hoàn; lấy từ receipt của đơn, thiếu thì chỉ có tên chi nhánh. */
export type RefundSlipHeader = {
  sellerName?: string | null;
  branchName?: string | null;
  cashier?: string | null;
};

/** Bill in bằng tiếng Việt cố định (như hoá đơn), không theo ngôn ngữ giao diện. */
const REFUND_REASON_LABEL: Record<RefundReasonCode, string> = {
  OUT_OF_STOCK: 'Hết nguyên liệu',
  WRONG_ITEM: 'Sai món',
  LONG_WAIT: 'Chờ quá lâu',
  CHANGE_OF_MIND: 'Khách đổi ý',
  OTHER: 'Khác',
};

/** Phiếu hoàn tiền mặt (chữ ASCII không dấu): khách ký nhận để quầy đối soát két cuối ca. */
export function buildRefundPayload(refund: CashRefundReceipt, header: RefundSlipHeader) {
  const p = new EscPos(WIDTH).init().align('center');
  if (header.sellerName) {
    p.bold(true).size(2, 1);
    for (const line of wrap(header.sellerName, WIDTH / 2)) p.line(line);
    p.size(1).bold(false);
  }
  if (header.branchName) p.line(header.branchName);

  p.divider().bold(true).line('PHIẾU HOÀN TIỀN').bold(false).align('left');
  p.row('Mã đơn', refund.order.orderCode);
  if (refund.order.callNumber !== null) p.row('Số gọi', String(refund.order.callNumber).padStart(3, '0'));
  p.row('Thời gian', dateTime(refund.completedAt ?? refund.requestedAt));
  if (header.cashier) p.row('Thu ngân', header.cashier);
  p.row('Lý do', refund.reasonCode ? REFUND_REASON_LABEL[refund.reasonCode] : 'Khác');
  const note = refund.reason.includes(': ') ? refund.reason.slice(refund.reason.indexOf(': ') + 2) : '';
  if (note) for (const line of wrap(note, WIDTH - 2)) p.line(`  ${line}`);
  p.divider();

  for (const item of refund.items) {
    const amount = money(item.refundAmount);
    const [first, ...rest] = wrap(`${item.quantity} x ${item.orderItem.itemName}`, WIDTH - amount.length - 1);
    p.row(first, amount);
    for (const line of rest) p.line(line);
  }

  p.divider();
  p.bold(true).size(1, 2).row('TIỀN HOÀN', money(refund.amount)).size(1).bold(false);
  p.row('Hình thức', 'Tiền mặt');
  p.feed(2).align('center').line('Khách hàng ký nhận').feed(3).line('.'.repeat(20)).feed(3).cut();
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

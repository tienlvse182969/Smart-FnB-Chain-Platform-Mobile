import { receiptLineViews, type LineView } from '@/src/components/pos/order-line-view';
import {
  EMPTY_RECEIPT_FOOTER,
  type CashRefundReceipt,
  type OrderReceipt,
  type ReceiptFooter,
  type RefundReasonCode,
} from '@/src/services/cashier-api';
import { EscPos, wrap } from './escpos';
import { dateTime, methodLabel, money, receiptTime, wifiQrPayload } from './format';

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

  // từ đây xuống cuối phiếu theo đúng thứ tự và chữ của bill PDF (`receipt-pdf.service.ts` → `render`)
  p.divider().bold(true).line('HÓA ĐƠN').bold(false);
  if (receipt.tableNumber != null) {
    p.line('SỐ BÀN').bold(true).size(4).line(String(receipt.tableNumber)).size(1).bold(false);
  }
  p.align('left');
  for (const line of wrap(`Mã đơn: ${receipt.orderCode}`, WIDTH)) p.line(line);
  p.line(`Thời gian: ${receiptTime(receipt.paidAt)}`);
  if (receipt.cashier) for (const line of wrap(`Thu ngân: ${receipt.cashier}`, WIDTH)) p.line(line);
  p.divider();

  p.bold(true).row('Món', 'Thành tiền (₫)').bold(false).divider();
  const lines = receiptLineViews(receipt.items);
  lines.forEach((line, index) => {
    itemLines(p, line);
    if (index < lines.length - 1) p.divider('.');
  });

  p.divider();
  p.bold(true).size(1, 2).row('TỔNG CỘNG', money(receipt.totalAmount, VND)).size(1).bold(false);
  if (receipt.payment) {
    p.row('Thanh toán', methodLabel(receipt.payment.method));
    if (receipt.payment.tenderedAmount) p.row('Tiền khách đưa', money(receipt.payment.tenderedAmount, VND));
    if (receipt.payment.changeAmount) p.row('Tiền thừa', money(receipt.payment.changeAmount, VND));
  }
  footer(p, receipt.footer ?? EMPTY_RECEIPT_FOOTER);
  p.feed(3).cut();
}

/** Tiền có đơn vị (tổng, thanh toán) như bill PDF: "277.000 d"; tiền từng món chỉ ghi số, đơn vị ở tiêu đề cột. */
const VND = ' ₫';

/**
 * Một món theo kiểu bill PDF / giỏ hàng, bằng chữ: số phần + tên + [size] ("2x Tra dao [Kich co M]"; 1 phần thì chỉ tên)
 * và thành tiền cùng hàng; tuỳ chọn / topping gạch đầu dòng; món con của combo sau vạch "|"; ghi chú là dòng gạch đầu
 * dòng "- Ghi chu: It ngot".
 */
function itemLines(p: EscPos, line: LineView) {
  const amount = money(line.unitPrice * line.qty, '');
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
  if (line.note) bullets([`Ghi chú: ${line.note}`], ' ');
}

/**
 * Phần Store Manager tuỳ biến (BM-08): wifi (chữ + mã QR kết nối), QR đánh giá quán, lời nhắn cuối phiếu.
 * Máy in chế độ chữ tự vẽ QR từ từng byte ASCII nên không ghép 2 mã cạnh nhau được (xếp chồng), và tên Wi-Fi có dấu sẽ
 * làm mã sai → khi đó chỉ in chữ, không in mã Wi-Fi.
 */
function footer(p: EscPos, info: ReceiptFooter) {
  p.divider().align('center');
  if (info.wifiName || info.wifiPassword) {
    p.bold(true).line('WIFI').bold(false);
    if (info.wifiName) for (const line of wrap(`Tên: ${info.wifiName}`, WIDTH)) p.line(line);
    // mật khẩu ngắt cứng theo cột (không ngắt ở khoảng trắng) để in đúng từng ký tự
    if (info.wifiPassword) for (const line of chunk(`Mật khẩu: ${info.wifiPassword}`, WIDTH)) p.line(line);
    const wifi = wifiQrPayload(info.wifiName, info.wifiPassword);
    if (wifi && /^[\x20-\x7e]*$/.test(wifi)) p.feed(1).qr(wifi).feed(1).line('Quét để vào Wi-Fi');
    p.divider();
  }
  if (info.reviewUrl) {
    p.qr(info.reviewUrl).feed(1).line('Quét để đánh giá quán').divider();
  }
  for (const line of wrap('Phiếu thanh toán nội bộ - không phải hóa đơn điện tử.', WIDTH)) p.line(line);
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

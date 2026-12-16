import type { DrawerCount } from '@/src/data/cash-drawer';
import { getProfile } from '@/src/services/auth-api';
import { getOrderReceipt, type OrderReceipt } from '@/src/services/cashier-api';
import { receiptLabels, type ReceiptLocale } from './receipt-labels';

/**
 * Dữ liệu một phiếu chốt két, dựng hoàn toàn trên app (không có PDF ở backend). Bố cục ăn theo bill / phiếu hoàn:
 * cùng đầu phiếu quán, chữ, khổ giấy và đường kẻ (`CashDrawerSheet` khi in ảnh, `buildCashDrawerPayload` khi in chữ).
 */
export type CashDrawerSlip = {
  seller: OrderReceipt['seller'];
  stationName: string;
  count: DrawerCount;
  /** số tờ từng mệnh giá của lần đếm vừa nhập; null khi không còn (vd. mở lại lần chốt đang dở) */
  denominations: Record<number, number> | null;
  /** đầu kỳ đối soát vừa chốt */
  periodStartedAt?: string | null;
  printedAt: string;
};

/**
 * Đầu phiếu quán (tên, logo, chi nhánh, địa chỉ, SĐT) giống hệt bill: lấy `seller` từ bill của một đơn trong kỳ — chỉ
 * đọc, không tạo PDF. Không có đơn nào hoặc tải lỗi thì dùng nhận diện chuỗi + chi nhánh của tài khoản (thiếu địa chỉ).
 */
export async function loadSlipSeller(
  orderId: string | null | undefined,
  fallback: { name: string; logoUrl?: string | null },
): Promise<OrderReceipt['seller']> {
  if (orderId) {
    try {
      return (await getOrderReceipt(orderId)).seller;
    } catch (failure) {
      console.warn('Không lấy được thông tin quán từ bill, in đầu phiếu rút gọn:', failure);
    }
  }
  const branchName = await getProfile()
    .then((profile) => profile.branchName ?? '')
    .catch(() => '');
  return { name: fallback.name, logoUrl: fallback.logoUrl ?? null, branchName, address: null, phone: null };
}

/** Các dòng mệnh giá có tờ, lớn tới nhỏ. */
export function slipDenominationRows(denominations: Record<number, number> | null) {
  return Object.entries(denominations ?? {})
    .map(([value, quantity]) => ({ value: Number(value), quantity }))
    .filter((row) => row.quantity > 0)
    .sort((a, b) => b.value - a.value);
}

/** Mã phiếu ngắn như phiếu hoàn: 8 ký tự đầu của id lần chốt. */
export const slipCode = (count: DrawerCount) => count.id.slice(0, 8).toUpperCase();

/** Câu "Xử lý chênh lệch" theo trạng thái lần chốt; kết quả xử lý của quản lý chỉ có khi đã xử lý. */
export function slipHandling(count: DrawerCount, locale: ReceiptLocale) {
  const t = receiptLabels(locale).drawer;
  if (count.varianceStatus === 'RESOLVED' && count.resolution) return t.resolution[count.resolution] ?? t.status.RESOLVED;
  if (count.varianceStatus === 'OK') return count.variance === 0 ? t.statusMatch : t.statusAuto;
  return t.status[count.varianceStatus] ?? count.varianceStatus;
}

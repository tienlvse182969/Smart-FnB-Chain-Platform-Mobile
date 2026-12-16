import { Image } from 'react-native';

import { CashDrawerSheet } from '@/src/components/pos/cash-drawer-sheet';
import { BillSheet, TestSheet } from '@/src/components/pos/print-sheets';
import { renderToPrintImages } from '@/src/components/pos/receipt-print-host';
import { absoluteLogoUrl } from '@/src/services/branding-api';
import type { OrderReceipt } from '@/src/services/cashier-api';
import type { CashDrawerSlip } from './cash-drawer-slip';
import type { ReceiptLocale } from './receipt-labels';

/** Chờ tải logo tối đa chừng này rồi vẫn in (logo chưa về thì phiếu chỉ thiếu logo). */
const LOGO_PREFETCH_MS = 3_000;

const logoSize = (uri: string) =>
  new Promise<{ width: number; height: number }>((resolve, reject) =>
    Image.getSize(uri, (width, height) => resolve({ width, height }), reject),
  );

/**
 * Tải trước logo của quán vào bộ nhớ đệm ảnh để lúc chụp phiếu logo đã vẽ xong, và trả về tỉ lệ rộng / cao để chọn bố
 * cục đầu bill (logo dọc bên trái / logo ngang trên cùng). Quá giờ hoặc lỗi → `undefined` (bill để logo trên cùng).
 */
async function prefetchLogo(logoUrl: string | null | undefined): Promise<number | undefined> {
  const uri = absoluteLogoUrl(logoUrl);
  if (!uri) return undefined;
  const load = async () => {
    await Image.prefetch(uri).catch(() => false);
    const { width, height } = await logoSize(uri);
    return width > 0 && height > 0 ? width / height : undefined;
  };
  return Promise.race([
    load().catch(() => undefined),
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), LOGO_PREFETCH_MS)),
  ]);
}

/** Hoá đơn một phiếu duy nhất (logo quán, số bàn, wifi, QR đánh giá) thành ảnh PNG (base64) để in. */
export async function renderReceiptImages(receipt: OrderReceipt, locale?: ReceiptLocale) {
  const logoRatio = await prefetchLogo(receipt.seller.logoUrl);
  return renderToPrintImages([<BillSheet key="bill" receipt={receipt} logoRatio={logoRatio} locale={locale} />]);
}

export function renderTestImages() {
  return renderToPrintImages([<TestSheet key="test" />]);
}

/** Phiếu chốt két (dựng hoàn toàn trên app) thành ảnh PNG để in; cùng đầu phiếu và logo như bill. */
export async function renderCashDrawerImages(slip: CashDrawerSlip, locale?: ReceiptLocale) {
  const logoRatio = await prefetchLogo(slip.seller.logoUrl);
  return renderToPrintImages([<CashDrawerSheet key="drawer" slip={slip} logoRatio={logoRatio} locale={locale} />]);
}

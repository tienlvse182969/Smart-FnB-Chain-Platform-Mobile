import { Image } from 'react-native';

import { BillSheet, TestSheet } from '@/src/components/pos/print-sheets';
import { renderToPrintImages } from '@/src/components/pos/receipt-print-host';
import { absoluteLogoUrl } from '@/src/services/branding-api';
import type { OrderReceipt } from '@/src/services/cashier-api';

/** Chờ tải logo tối đa chừng này rồi vẫn in (logo chưa về thì phiếu chỉ thiếu logo). */
const LOGO_PREFETCH_MS = 3_000;

/** Tải trước logo của quán vào bộ nhớ đệm ảnh để lúc chụp phiếu logo đã vẽ xong. */
async function prefetchLogo(logoUrl: string | null | undefined) {
  const uri = absoluteLogoUrl(logoUrl);
  if (!uri) return;
  await Promise.race([
    Image.prefetch(uri).catch(() => false),
    new Promise((resolve) => setTimeout(resolve, LOGO_PREFETCH_MS)),
  ]);
}

/** Hoá đơn một phiếu duy nhất (logo quán, số bàn, wifi, QR đánh giá) thành ảnh PNG (base64) để in. */
export async function renderReceiptImages(receipt: OrderReceipt) {
  await prefetchLogo(receipt.seller.logoUrl);
  return renderToPrintImages([<BillSheet key="bill" receipt={receipt} />]);
}

export function renderTestImages() {
  return renderToPrintImages([<TestSheet key="test" />]);
}

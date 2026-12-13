import i18n from '@/src/i18n';

import { serverNow } from './server-clock';

export const formatVnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')}₫`;

export function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const abs = Math.abs(diffMs);
  const mins = Math.round(abs / 60_000);
  if (mins < 1) return diffMs >= 0 ? i18n.t('format.justNow') : i18n.t('format.rightNow');
  const label =
    mins < 60
      ? i18n.t('format.minutesShort', { count: mins })
      : i18n.t('format.hoursShort', { count: Math.round(mins / 60) });
  return diffMs >= 0 ? i18n.t('format.ago', { label }) : i18n.t('format.in', { label });
}

export function clockAt(iso: string): string {
  const locale = i18n.language === 'en' ? 'en-US' : 'vi-VN';
  return new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

/** Ngày + giờ, vd. "03/12/2026 10:32" — dùng khi cần biết đơn thuộc ngày nào (lịch sử đơn nhiều ngày). */
export function dateTimeAt(iso: string): string {
  const locale = i18n.language === 'en' ? 'en-US' : 'vi-VN';
  const date = new Date(iso).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
  return `${date} ${clockAt(iso)}`;
}

/** Như `dateTimeAt` nhưng hôm nay / hôm qua ghi bằng chữ, vd. "Hôm nay 10:32" — dùng trong danh sách cho gọn. */
export function relativeDateTimeAt(iso: string): string {
  const at = new Date(iso);
  const now = new Date();
  const day = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  if (day === today) return `${i18n.t('orders.dayToday')} ${clockAt(iso)}`;
  if (day === yesterday) return `${i18n.t('orders.dayYesterday')} ${clockAt(iso)}`;
  return dateTimeAt(iso);
}

/** Thời gian đã trôi qua từ `iso`; mặc định tính theo giờ server (xem server-clock), không theo đồng hồ máy. */
export function durationSince(iso: string, now: number = serverNow()): string {
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0
    ? i18n.t('format.hoursMinutesShort', { h, m })
    : i18n.t('format.minutesShort', { count: m });
}

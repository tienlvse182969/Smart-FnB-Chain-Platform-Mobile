import { receiptLabels, type ReceiptLocale } from './receipt-labels';

/** `unit` là 'd' cho chữ ASCII không dấu, 'đ' cho bill dạng ảnh. */
export function money(value: string | number, unit = 'd') {
  return `${String(Math.round(Number(value))).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${unit}`;
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

export function dateTime(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Giờ in trên bill giống bill PDF của backend: tiếng Việt (`toLocaleString('vi-VN')`) "22:15:50 4/12/2026", tiếng Anh
 * (`toLocaleString('en-GB')`) "04/12/2026, 22:15:50".
 */
export function receiptTime(iso: string | null, locale: ReceiptLocale = 'vi') {
  if (!iso) return '';
  const d = new Date(iso);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return locale === 'en'
    ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${time}`
    : `${time} ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

/**
 * Nội dung mã QR Wi-Fi (định dạng chuẩn `WIFI:T:…;S:…;P:…;;`): điện thoại quét bằng camera là hiện nút kết nối, như tự
 * chọn mạng rồi nhập mật khẩu. Có mật khẩu thì `T:WPA` (dùng chung cho WPA/WPA2/WPA3 cá nhân), không có thì `T:nopass`
 * — thiếu `T` nhiều máy hiểu là mạng không mật khẩu và kết nối hỏng. Các ký tự \ ; , : " phải thêm \ phía trước.
 * Không có tên Wi-Fi thì không có mã. Giống `wifiQrPayload` của bill PDF (backend) và web.
 */
export function wifiQrPayload(name: string | null | undefined, password: string | null | undefined): string | null {
  const ssid = name?.trim();
  if (!ssid) return null;
  const escape = (value: string) => value.replace(/[\\;,:"]/g, (char) => `\\${char}`);
  const secret = password?.trim();
  return secret ? `WIFI:T:WPA;S:${escape(ssid)};P:${escape(secret)};;` : `WIFI:T:nopass;S:${escape(ssid)};;`;
}

/**
 * Tên chi nhánh in ở đầu bill / phiếu hoàn. Tiếng Việt: "Chi nhánh Smart F&B Nguyễn Huệ" (tên đã bắt đầu bằng
 * "Chi nhánh" thì giữ nguyên). Tiếng Anh: "Smart F&B Nguyễn Huệ Branch" (bỏ "Chi nhánh" ở đầu nếu có; tên đã kết thúc
 * bằng "Branch" thì giữ nguyên). Giống `branchLabel` của bill PDF backend (`receipt-labels.ts`).
 */
export function branchLabel(name: string | null | undefined, locale: ReceiptLocale = 'vi') {
  const value = name?.trim().normalize('NFC') ?? '';
  if (!value) return '';
  const prefixed = /^chi nhánh(\s|$)/i;
  if (locale === 'en') {
    const bare = value.replace(prefixed, '').trim();
    if (!bare) return 'Branch';
    return /(^|\s)branch$/i.test(bare) ? bare : `${bare} Branch`;
  }
  return prefixed.test(value) ? value : `Chi nhánh ${value}`;
}

export function methodLabel(method: string, locale: ReceiptLocale = 'vi') {
  const t = receiptLabels(locale);
  return method === 'CASH' ? t.cash : t.qrTransfer;
}

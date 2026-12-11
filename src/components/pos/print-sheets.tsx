import { Image, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { receiptLineViews, type LineView } from '@/src/components/pos/order-line-view';
import { absoluteLogoUrl } from '@/src/services/branding-api';
import { EMPTY_RECEIPT_FOOTER, type OrderReceipt, type ReceiptFooter } from '@/src/services/cashier-api';
import { branchLabel, methodLabel, money, receiptTime, wifiQrPayload } from '@/src/services/printer/format';
import { PRINT_WIDTH_DOTS } from '@/src/services/printer/raster';
import {
  currentReceiptLocale,
  localizeLineView,
  receiptLabels,
  type ReceiptLabels,
  type ReceiptLocale,
} from '@/src/services/printer/receipt-labels';
import { POWERED_BY } from '@/src/services/printer/receipt-layout';
import { fontFamily } from '@/src/theme/typography';

/**
 * Các phiếu dựng thành ảnh để in ra máy in nhiệt (không tương tác, không theme sáng/tối).
 * Máy chỉ in đen/trắng nên chỉ dùng màu đen, chữ từ Medium trở lên và cỡ ≥ 18 để nét không bị mất.
 * Mỗi phiếu rộng đúng `PRINT_WIDTH_DOTS` điểm để khớp 1:1 với đầu in.
 */
/**
 * Logo mặc định in khi chuỗi chưa đặt logo riêng. PHẢI là cùng ảnh với `assets/invoice/logo.png` của bill PDF ở backend —
 * đổi logo bên đó thì chép đè file này.
 */
export const PLATFORM_RECEIPT_LOGO = require('@/assets/logo/receipt-logo.png');

/** Tỉ lệ rộng / cao của logo mặc định (đọc từ ảnh đóng gói, không cần tải). */
const PLATFORM_LOGO_RATIO = (() => {
  const { width, height } = Image.resolveAssetSource(PLATFORM_RECEIPT_LOGO);
  return width > 0 && height > 0 ? width / height : undefined;
})();

/**
 * Đầu bill giống bill PDF của backend (`receipt-pdf.service.ts` → `header`) — sửa bố cục bên này thì sửa cả bên đó:
 * logo dọc / vuông nằm bên trái, thông tin quán canh trái bên phải; logo ngang (rộng > 1,6 lần cao) vẫn để trên cùng,
 * chữ canh giữa bên dưới.
 */
const WIDE_LOGO_RATIO = 1.6;
/** Khung logo bên trái (điểm in) — tương ứng khung 48 × 64pt trên trang PDF rộng 164pt. */
const LOGO_SIDE = { width: 110, height: 150 } as const;

const INK = '#000000';
const PAPER = '#FFFFFF';
/** Tiền có đơn vị (tổng, thanh toán) như bill PDF: "277.000 ₫"; tiền từng món chỉ ghi số, đơn vị ở tiêu đề cột. */
const VND = ' ₫';
const amount = (value: number) => money(value, '');

function Dash() {
  return (
    <Text numberOfLines={1} ellipsizeMode="clip" style={[styles.text, styles.dash]}>
      {'- '.repeat(60)}
    </Text>
  );
}

function Pair({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <View style={styles.pair}>
      <Text style={[styles.text, big && styles.total, styles.grow]}>{label}</Text>
      <Text style={[styles.text, big && styles.total]}>{value}</Text>
    </View>
  );
}

/** Khung size cạnh tên món, vd. [Kích cỡ M] — như giỏ hàng. */
function SizeBox({ label }: { label: string }) {
  return (
    <View style={styles.sizeBox}>
      <Text numberOfLines={1} textBreakStrategy="simple" style={[styles.text, styles.small, styles.strong]}>
        {label}
      </Text>
    </View>
  );
}

function Bullets({ lines }: { lines: string[] }) {
  return lines.map((line, i) => (
    <View key={`${i}:${line}`} style={styles.bulletRow}>
      <Text style={[styles.text, styles.small]}>•</Text>
      <Text style={[styles.text, styles.small, styles.grow]}>{line}</Text>
    </View>
  ));
}

/**
 * Một dòng món theo kiểu giỏ hàng / màn hình khách / chi tiết đơn (không ảnh): số phần + tên đậm ("2× Trà đào"; 1 phần
 * thì chỉ tên) + khung size, thành tiền bên phải; tuỳ chọn và topping gạch đầu dòng; combo liệt kê món con sau vạch dọc;
 * ghi chú là dòng gạch đầu dòng "• Ghi chú: Ít ngọt".
 * Giống bảng món của bill PDF ở backend (`receipt-pdf.service.ts` → `itemsTable`).
 */
function ItemLine({ line, last, t }: { line: LineView; last: boolean; t: ReceiptLabels }) {
  return (
    <View style={[styles.item, !last && styles.itemDivider]}>
      <View style={styles.pair}>
        <View style={styles.nameRow}>
          <Text style={[styles.text, styles.strong, styles.shrink]}>
            {line.qty > 1 ? `${line.qty}× ` : ''}
            {line.name}
          </Text>
          {line.size ? <SizeBox label={line.size} /> : null}
        </View>
        <Text style={[styles.text, styles.strong]}>{amount(line.unitPrice * line.qty)}</Text>
      </View>
      {line.parts ? (
        <View style={styles.parts}>
          {line.parts.map((p) => (
            <View key={p.key}>
              <View style={styles.nameRow}>
                <Text style={[styles.text, styles.strong, styles.shrink]}>
                  {p.qty > 1 ? `${p.qty}× ` : ''}
                  {p.name}
                </Text>
                {p.size ? <SizeBox label={p.size} /> : null}
              </View>
              <Bullets lines={p.details} />
            </View>
          ))}
        </View>
      ) : (
        <Bullets lines={line.details} />
      )}
      {line.note ? <Bullets lines={[`${t.note}: ${line.note}`]} /> : null}
    </View>
  );
}

/**
 * Logo + tên quán, chi nhánh, địa chỉ, SĐT — cùng bố cục với đầu bill PDF (xem `WIDE_LOGO_RATIO`). Quán chưa có logo
 * riêng thì in logo mặc định của nền tảng. `logoRatio` là tỉ lệ rộng / cao của logo riêng (đọc lúc tải trước); không biết
 * tỉ lệ thì để logo trên cùng như logo ngang.
 */
function SellerHeader({
  seller,
  logoRatio,
  locale,
}: {
  seller: OrderReceipt['seller'];
  logoRatio?: number;
  locale: ReceiptLocale;
}) {
  const phone = receiptLabels(locale).phone;
  const custom = absoluteLogoUrl(seller.logoUrl);
  const source = custom ? { uri: custom } : PLATFORM_RECEIPT_LOGO;
  const ratio = custom ? logoRatio : PLATFORM_LOGO_RATIO;

  if (ratio !== undefined && ratio <= WIDE_LOGO_RATIO) {
    const width = Math.min(LOGO_SIDE.width, LOGO_SIDE.height * ratio);
    return (
      <View style={styles.sideHeader}>
        <View style={styles.sideLogo}>
          <Image source={source} style={{ width, height: width / ratio }} resizeMode="contain" />
        </View>
        <View style={styles.grow}>
          <Text style={[styles.text, styles.title]}>{seller.name}</Text>
          <Text style={styles.text}>{branchLabel(seller.branchName, locale)}</Text>
          {seller.address ? <Text style={[styles.text, styles.small]}>{seller.address}</Text> : null}
          {seller.phone ? <Text style={[styles.text, styles.small]}>{phone}: {seller.phone}</Text> : null}
        </View>
      </View>
    );
  }

  return (
    <>
      <Image source={source} style={styles.logo} resizeMode="contain" />
      <Text style={[styles.text, styles.title, styles.center]}>{seller.name}</Text>
      <Text style={[styles.text, styles.center]}>{branchLabel(seller.branchName, locale)}</Text>
      {seller.address ? <Text style={[styles.text, styles.small, styles.center]}>{seller.address}</Text> : null}
      {seller.phone ? <Text style={[styles.text, styles.small, styles.center]}>{phone}: {seller.phone}</Text> : null}
    </>
  );
}

/** Bill dựng trên app khi chưa có ảnh từ PDF của backend; chữ cố định theo ngôn ngữ app như bill PDF. */
export function BillSheet({
  receipt,
  logoRatio,
  locale: requestedLocale,
}: {
  receipt: OrderReceipt;
  logoRatio?: number;
  locale?: ReceiptLocale;
}) {
  const locale = requestedLocale ?? currentReceiptLocale();
  const { seller, payment } = receipt;
  const t = receiptLabels(locale);
  const lines = receiptLineViews(receipt.items).map((line) => localizeLineView(line, t));
  return (
    <View style={styles.sheet}>
      <SellerHeader seller={seller} logoRatio={logoRatio} locale={locale} />

      <Dash />
      {/* từ đây xuống cuối phiếu theo đúng thứ tự, chữ và cách ghi tiền của bill PDF (`receipt-pdf.service.ts` → `render`) */}
      <Text style={[styles.text, styles.title, styles.center]}>{t.billTitle}</Text>
      {receipt.tableNumber != null ? (
        <>
          <Text style={[styles.text, styles.center]}>{t.tableNumber}</Text>
          <Text style={styles.bigNumber}>{receipt.tableNumber}</Text>
        </>
      ) : null}
      <Text style={styles.text}>
        {t.orderCode}: {receipt.orderCode}
      </Text>
      <Text style={styles.text}>
        {t.time}: {receiptTime(receipt.paidAt, locale)}
      </Text>
      {receipt.station ? (
        <Text style={styles.text}>
          {t.station}: {receipt.station}
        </Text>
      ) : null}
      {receipt.cashier ? (
        <Text style={styles.text}>
          {t.cashier}: {receipt.cashier}
        </Text>
      ) : null}
      <Dash />

      <View style={[styles.pair, styles.tableHead]}>
        <Text style={[styles.text, styles.strong]}>{t.item}</Text>
        <Text style={[styles.text, styles.strong]}>{t.amount}</Text>
      </View>

      {lines.map((line, i) => (
        <ItemLine key={line.key} line={line} last={i === lines.length - 1} t={t} />
      ))}

      <Dash />
      <Pair label={t.total} value={money(receipt.totalAmount, VND)} big />
      {payment ? (
        <>
          <Pair label={t.payment} value={methodLabel(payment.method, locale)} />
          {payment.tenderedAmount ? <Pair label={t.tendered} value={money(payment.tenderedAmount, VND)} /> : null}
          {payment.changeAmount ? <Pair label={t.change} value={money(payment.changeAmount, VND)} /> : null}
        </>
      ) : null}
      <SheetFooter footer={receipt.footer ?? EMPTY_RECEIPT_FOOTER} t={t} />
    </View>
  );
}

/** Phần Store Manager tuỳ biến (BM-08): wifi, QR đánh giá quán, lời nhắn cuối phiếu. */
function SheetFooter({ footer, t }: { footer: ReceiptFooter; t: ReceiptLabels }) {
  const wifi = wifiQrPayload(footer.wifiName, footer.wifiPassword);
  // mã Wi-Fi + mã đánh giá: có cả hai thì đặt cạnh nhau như bill PDF (`receipt-pdf.service.ts` → `qrCodes`)
  const codes = [
    ...(wifi ? [{ key: 'wifi', value: wifi, label: t.wifiQr }] : []),
    ...(footer.reviewUrl ? [{ key: 'review', value: footer.reviewUrl, label: t.reviewQr }] : []),
  ];
  return (
    <>
      {footer.wifiName || footer.wifiPassword ? (
        <>
          <Dash />
          <Text style={[styles.text, styles.strong, styles.center]}>WIFI</Text>
          {footer.wifiName ? (
            <Text style={[styles.text, styles.center]}>
              {t.wifiName}: {footer.wifiName}
            </Text>
          ) : null}
          {footer.wifiPassword ? (
            <Text style={[styles.text, styles.center]}>
              {t.wifiPassword}: {footer.wifiPassword}
            </Text>
          ) : null}
        </>
      ) : null}
      {codes.length ? (
        <>
          <Dash />
          <View style={styles.qrRow}>
            {codes.map((code) => (
              <View key={code.key} style={styles.qr}>
                <QRCode
                  value={code.value}
                  size={codes.length > 1 ? 160 : 190}
                  color={INK}
                  backgroundColor={PAPER}
                />
                <Text style={[styles.text, styles.small, styles.center]}>{code.label}</Text>
              </View>
            ))}
          </View>
        </>
      ) : null}
      <Dash />
      <Text style={[styles.text, styles.small, styles.center]}>{t.billNotice}</Text>
      <Text style={[styles.text, styles.center]}>{footer.note ?? t.thanks}</Text>
      {/* dòng cuối của mọi bill, như bill PDF của backend */}
      <Text style={[styles.text, styles.small, styles.center, styles.gapTop]}>{POWERED_BY}</Text>
    </>
  );
}

/** Phiếu in thử: chữ tiếng Việt ở các độ đậm + khung rộng đúng 384 điểm để xem đầu in có cắt mép không. */
export function TestSheet() {
  return (
    <View style={styles.sheet}>
      <Text style={[styles.text, styles.title, styles.center]}>IN THỬ MÁY IN</Text>
      <View style={styles.ruler}>
        <Text style={[styles.text, styles.small, styles.center]}>Khung này rộng {PRINT_WIDTH_DOTS} điểm</Text>
        <Text style={[styles.text, styles.small, styles.center]}>Thấy đủ 4 cạnh là đầu in đủ rộng</Text>
      </View>
      <Text style={[styles.text, styles.gapTop]}>Cà phê sữa đá - Trà đào cam sả</Text>
      <Text style={[styles.text, styles.strong]}>Bạc xỉu, Cà phê muối, Sinh tố bơ</Text>
      <Text style={[styles.text, styles.small]}>Ấ Ắ Ằ Ẳ Ẵ Ặ Ế Ề Ể Ễ Ệ Ố Ồ Ổ Ỗ Ộ</Text>
      <Text style={[styles.text, styles.small]}>Ớ Ờ Ở Ỡ Ợ Ứ Ừ Ử Ữ Ự Ỳ Ỷ Ỹ Ỵ Đ</Text>
      <Text style={styles.text}>0123456789  45.000đ  1.250.000đ</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { width: PRINT_WIDTH_DOTS, backgroundColor: PAPER, paddingHorizontal: 8, paddingVertical: 10 },
  text: { color: INK, fontFamily: fontFamily.medium, fontSize: 20, lineHeight: 26 },
  strong: { fontFamily: fontFamily.bold },
  small: { fontSize: 18, lineHeight: 24 },
  title: { fontFamily: fontFamily.bold, fontSize: 26, lineHeight: 32 },
  total: { fontFamily: fontFamily.bold, fontSize: 28, lineHeight: 34 },
  center: { textAlign: 'center' },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  gapTop: { marginTop: 8 },
  dash: { fontSize: 18, lineHeight: 24 },
  pair: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  tableHead: { paddingBottom: 4, borderBottomWidth: 2, borderBottomColor: INK },
  item: { paddingVertical: 6, gap: 2 },
  itemDivider: { borderBottomWidth: 1, borderBottomColor: INK },
  nameRow: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 },
  sizeBox: { borderWidth: 2, borderColor: INK, borderRadius: 6, paddingHorizontal: 6 },
  bulletRow: { flexDirection: 'row', gap: 6 },
  // vạch dọc gom các món con của combo — như giỏ hàng
  parts: { gap: 4, marginTop: 2, paddingLeft: 10, borderLeftWidth: 3, borderLeftColor: INK },
  logo: { width: 200, height: 80, alignSelf: 'center' },
  sideHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sideLogo: { width: LOGO_SIDE.width, alignItems: 'center' },
  bigNumber: {
    color: INK,
    fontFamily: fontFamily.black,
    fontSize: 110,
    lineHeight: 124,
    textAlign: 'center',
  },
  qrRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 10 },
  qr: { flex: 1, alignItems: 'center', gap: 6 },
  // bù lề của `sheet` để khung chạm hai mép, rộng đúng PRINT_WIDTH_DOTS điểm
  ruler: { borderWidth: 2, borderColor: INK, paddingVertical: 6, marginTop: 8, marginHorizontal: -8 },
});

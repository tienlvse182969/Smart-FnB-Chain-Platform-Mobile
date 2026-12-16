import { Image, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';

import { PLATFORM_RECEIPT_LOGO } from '@/src/components/pos/print-sheets';
import { absoluteLogoUrl } from '@/src/services/branding-api';
import type { OrderReceipt } from '@/src/services/cashier-api';
import {
  slipCode,
  slipDenominationRows,
  slipHandling,
  type CashDrawerSlip,
} from '@/src/services/printer/cash-drawer-slip';
import { branchLabel, money, receiptTime } from '@/src/services/printer/format';
import { PRINT_WIDTH_DOTS } from '@/src/services/printer/raster';
import { currentReceiptLocale, receiptLabels, type ReceiptLocale } from '@/src/services/printer/receipt-labels';
import { POWERED_BY, signedMoney } from '@/src/services/printer/receipt-layout';
import { fontFamily } from '@/src/theme/typography';

/**
 * Phiếu chốt két dạng ảnh, vẽ theo đúng số đo của bill / phiếu hoàn PDF ở backend (`receipt-pdf.service.ts` →
 * `render`, `renderRefundSlip`), vì khi in ảnh hai phiếu đó là ảnh render từ PDF. Mọi kích thước ghi bằng pt của trang
 * PDF rộng 164pt rồi quy đổi sang điểm in (`PRINT_WIDTH_DOTS`). Backend không có PDF cho phiếu này nên chỉ dựng ở app.
 */
const PT = PRINT_WIDTH_DOTS / 164;
const pt = (value: number) => value * PT;
/** PDFKit xuống dòng theo (ascent 928 + descent 244) / 1000 của font HarmonyOS Sans. */
const LINE_HEIGHT = 1.172;
const lineHeight = (size: number) => size * LINE_HEIGHT;

const INK = '#000000';
const PAPER = '#FFFFFF';
/** Đường kẻ của PDF: `rule` / `thinRule` màu #999, vạch giữa các dòng món #ccc. */
const RULE = '#999999';
const RULE_LIGHT = '#cccccc';
const VND = ' ₫';

/** Lề trang PDF (10pt) → vùng in rộng 144pt như bill. */
const MARGIN = 10;
/** Đầu phiếu logo dọc bên trái: khung 48 × 64pt, cách cột chữ 6pt; logo ngang: khung 144 × 44pt. */
const LOGO_SIDE = { width: 48, height: 64, gap: 6 } as const;
const LOGO_BOX = { width: 144, height: 44 } as const;
const WIDE_LOGO_RATIO = 1.6;
/** Bảng mệnh giá theo khung bảng món của PDF: cột trái 96pt, cột tiền canh phải. */
const COLUMNS = { denomination: 52, quantity: 40 } as const;

const font = (size: number, bold = false) => ({
  color: INK,
  fontFamily: bold ? fontFamily.bold : fontFamily.regular,
  fontSize: pt(size),
  lineHeight: pt(lineHeight(size)),
});

/** Tỉ lệ logo mặc định đọc lúc cần (không gọi ở đầu file để bản web không lỗi khi nạp module). */
function platformLogoRatio() {
  if (typeof Image.resolveAssetSource !== 'function') return undefined;
  const { width, height } = Image.resolveAssetSource(PLATFORM_RECEIPT_LOGO);
  return width > 0 && height > 0 ? width / height : undefined;
}

/** `rule()` của PDF: xuống 0,4 dòng, vạch 1pt #999, xuống 0,4 dòng (theo cỡ chữ đang dùng). */
function Rule({ size = 8 }: { size?: number }) {
  const space = pt(0.4 * lineHeight(size) - 0.5);
  return <View style={{ height: pt(1), backgroundColor: RULE, marginTop: space, marginBottom: space }} />;
}

/** `thinRule()` của PDF: xuống 0,15 dòng, vạch 0,5pt, xuống 0,25 dòng (chữ 8pt của bảng). */
function ThinRule({ color = RULE }: { color?: string }) {
  return (
    <View
      style={{
        height: pt(0.5),
        backgroundColor: color,
        marginTop: pt(0.15 * lineHeight(8) - 0.25),
        marginBottom: pt(0.25 * lineHeight(8) - 0.25),
      }}
    />
  );
}

/** `pair()` của PDF: nhãn trái (tối đa 86pt), giá trị canh phải từ x 60pt. */
function Pair({ label, value, size = 8, bold }: { label: string; value: string; size?: number; bold?: boolean }) {
  return (
    <View style={styles.pair}>
      <Text style={[font(size, bold), styles.pairLabel]}>{label}</Text>
      <Text style={[font(size, bold), styles.pairValue]}>{value}</Text>
    </View>
  );
}

/** Logo in ở đầu phiếu và tỉ lệ rộng / cao của nó (logo riêng của chuỗi, không có thì logo mặc định). */
function headerLogo(seller: OrderReceipt['seller'], logoRatio?: number) {
  const custom = absoluteLogoUrl(seller.logoUrl);
  const source: ImageSourcePropType = custom ? { uri: custom } : PLATFORM_RECEIPT_LOGO;
  return { source, ratio: custom ? logoRatio : platformLogoRatio() };
}

/** Cỡ chữ dòng cuối của đầu phiếu — `rule()` ngay sau đó xuống dòng theo cỡ này. */
function headerLastSize(seller: OrderReceipt['seller'], logoRatio?: number) {
  const { ratio } = headerLogo(seller, logoRatio);
  const side = ratio !== undefined && ratio <= WIDE_LOGO_RATIO;
  return side && (seller.address || seller.phone) ? 7 : side && !seller.branchName ? 11 : 8;
}

/** Đầu phiếu như `header` / `sideHeader` của PDF. */
function Header({
  seller,
  logoRatio,
  locale,
}: {
  seller: OrderReceipt['seller'];
  logoRatio?: number;
  locale: ReceiptLocale;
}) {
  const phone = seller.phone ? `${receiptLabels(locale).phone}: ${seller.phone}` : null;
  const branch = seller.branchName ? branchLabel(seller.branchName, locale) : null;
  const { source, ratio } = headerLogo(seller, logoRatio);

  if (ratio !== undefined && ratio <= WIDE_LOGO_RATIO) {
    // vừa khung 48 × 64pt, giữ tỉ lệ
    const width = Math.min(LOGO_SIDE.width, LOGO_SIDE.height * ratio);
    const lines = [
      seller.name ? { text: seller.name, size: 11, bold: true } : null,
      branch ? { text: branch, size: 8 } : null,
      seller.address ? { text: seller.address, size: 7 } : null,
      phone ? { text: phone, size: 7 } : null,
    ].filter((line) => line !== null);
    return (
      <View style={styles.sideHeader}>
        <View style={styles.sideLogo}>
          <Image source={source} style={{ width: pt(width), height: pt(width / ratio) }} resizeMode="contain" />
        </View>
        <View style={styles.sideText}>
          {lines.map((line, i) => (
            <Text key={line.text} style={[font(line.size, line.bold), i > 0 && styles.lineGap]}>
              {line.text}
            </Text>
          ))}
        </View>
      </View>
    );
  }

  return (
    <>
      <Image source={source} style={styles.wideLogo} resizeMode="contain" />
      {seller.name ? <Text style={[font(12, true), styles.center]}>{seller.name}</Text> : null}
      {branch ? <Text style={[font(8), styles.center]}>{branch}</Text> : null}
      {seller.address ? <Text style={[font(8), styles.center]}>{seller.address}</Text> : null}
      {phone ? <Text style={[font(8), styles.center]}>{phone}</Text> : null}
    </>
  );
}

/**
 * Phiếu chốt két: đầu phiếu, tiêu đề + khối thông tin, bảng mệnh giá (kiểu bảng món), các dòng tổng nhãn trái / số
 * phải, xử lý chênh lệch (chỗ "Lý do" của phiếu hoàn), hai ô ký, chân phiếu nội bộ + Powered by. Bản chữ tương ứng là
 * `buildCashDrawerPayload`.
 */
export function CashDrawerSheet({
  slip,
  logoRatio,
  locale: requestedLocale,
}: {
  slip: CashDrawerSlip;
  logoRatio?: number;
  locale?: ReceiptLocale;
}) {
  const locale = requestedLocale ?? currentReceiptLocale();
  const t = receiptLabels(locale);
  const d = t.drawer;
  const { count } = slip;
  const rows = slipDenominationRows(slip.denominations);
  const resolved = count.varianceStatus === 'RESOLVED';
  const info = [
    `${d.code}: ${slipCode(count)}`,
    `${t.station}: ${slip.stationName}`,
    count.countedBy ? `${d.countedBy}: ${count.countedBy}` : null,
    slip.periodStartedAt ? `${d.periodFrom}: ${receiptTime(slip.periodStartedAt, locale)}` : null,
    `${d.countedAt}: ${receiptTime(count.countedAt, locale)}`,
  ].filter((line): line is string => line !== null);
  const handling = [
    `${d.handling}: ${slipHandling(count, locale)}`,
    count.explanation ? `${d.explanation}: ${count.explanation}` : null,
    resolved && count.resolvedBy ? `${d.resolvedBy}: ${count.resolvedBy}` : null,
    resolved && count.resolutionNote ? `${d.resolutionNote}: ${count.resolutionNote}` : null,
  ].filter((line): line is string => line !== null);

  return (
    <View style={styles.sheet}>
      <Header seller={slip.seller} logoRatio={logoRatio} locale={locale} />
      <Rule size={headerLastSize(slip.seller, logoRatio)} />

      <Text style={[font(11, true), styles.center]}>{d.title}</Text>
      {info.map((line) => (
        <Text key={line} style={font(8)}>
          {line}
        </Text>
      ))}
      <Rule />

      {rows.length ? (
        <>
          <View style={[styles.row, styles.tableHead]}>
            <Text style={[font(8, true), styles.denomination]}>{d.denomination}</Text>
            <Text style={[font(8, true), styles.quantity]}>{d.quantity}</Text>
            <Text style={[font(8, true), styles.amount]}>{d.amount}</Text>
          </View>
          <ThinRule />
          {rows.map((row, i) => (
            <View key={row.value}>
              <View style={[styles.row, styles.tableRow]}>
                <Text style={[font(8, true), styles.denomination]}>{money(row.value, '')}</Text>
                <Text style={[font(8), styles.quantity]}>× {row.quantity}</Text>
                <Text style={[font(8, true), styles.amount]}>{money(row.value * row.quantity, '')}</Text>
              </View>
              {i < rows.length - 1 ? <ThinRule color={RULE_LIGHT} /> : null}
            </View>
          ))}
          <Rule />
        </>
      ) : null}

      <Pair label={d.countTotal} value={money(count.counted, VND)} size={10} bold />
      <Pair label={d.expected} value={money(count.expected, VND)} />
      <Pair label={d.variance} value={signedMoney(count.variance, d.match)} />
      {count.attempts.length > 1
        ? count.attempts.map((attempt) => (
            <Pair key={attempt.attempt} label={`${d.attempt} ${attempt.attempt}`} value={money(attempt.amount, VND)} />
          ))
        : null}
      {count.closed ? (
        <>
          <Rule />
          <Pair label={d.kept} value={money(count.kept ?? 0, VND)} />
          <Pair label={d.handover} value={money(count.handover ?? 0, VND)} bold />
        </>
      ) : null}
      <Rule />

      {handling.map((line) => (
        <Text key={line} style={font(8)}>
          {line}
        </Text>
      ))}
      {/* như chỗ "Khách ký nhận" của phiếu hoàn: xuống 0,8 dòng, nhãn, xuống 1,6 dòng, hàng chấm */}
      <View style={styles.signRow}>
        {[d.cashierSign, d.managerSign].map((label) => (
          <View key={label} style={styles.signBox}>
            <Text style={[font(8), styles.center]}>{label}</Text>
            <Text style={[font(8), styles.center, styles.signDots]}>{'.'.repeat(26)}</Text>
          </View>
        ))}
      </View>
      <Rule />

      <Text style={[font(7), styles.center]}>
        {d.printedAt}: {receiptTime(slip.printedAt, locale)}
      </Text>
      <Text style={[font(7), styles.center]}>{d.notice}</Text>
      <Text style={[font(6), styles.center, styles.poweredBy]}>{POWERED_BY}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { width: PRINT_WIDTH_DOTS, backgroundColor: PAPER, paddingHorizontal: pt(MARGIN), paddingVertical: pt(MARGIN) },
  center: { textAlign: 'center' },
  sideHeader: { flexDirection: 'row', alignItems: 'center', gap: pt(LOGO_SIDE.gap), marginBottom: pt(2) },
  sideLogo: { width: pt(LOGO_SIDE.width), alignItems: 'center' },
  sideText: { flex: 1 },
  lineGap: { marginTop: pt(1) },
  wideLogo: { width: pt(LOGO_BOX.width), height: pt(LOGO_BOX.height), alignSelf: 'center', marginBottom: pt(4) },
  pair: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  pairLabel: { maxWidth: pt(86) },
  pairValue: { maxWidth: pt(94), textAlign: 'right', flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  // tiêu đề bảng cao max(dòng chữ, 10pt) + 1pt như `itemsTable`
  tableHead: { minHeight: pt(11) },
  // mỗi dòng món của PDF cộng thêm 2pt phía dưới
  tableRow: { paddingBottom: pt(2) },
  denomination: { width: pt(COLUMNS.denomination) },
  quantity: { width: pt(COLUMNS.quantity) },
  amount: { flex: 1, textAlign: 'right' },
  signRow: { flexDirection: 'row', gap: pt(6), marginTop: pt(0.8 * lineHeight(8)) },
  signBox: { flex: 1 },
  signDots: { marginTop: pt(1.6 * lineHeight(8)) },
  poweredBy: { marginTop: pt(0.5 * lineHeight(7)) },
});

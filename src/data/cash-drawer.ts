/**
 * Két tiền mặt theo quầy (đề xuất "Theo dõi két tiền mặt" trên Notion): két gắn với `PosStation`, không gắn với ca.
 * Giữa hai lần chốt két là một kỳ đối soát; số dư tính liên tục, không reset khi qua ngày mới.
 *
 * Kiểu dữ liệu màn hình dùng; `cash-drawer-api` đổi dữ liệu BE (số tiền dạng chuỗi Decimal) sang các kiểu này.
 */

export type CashMovementKind =
  /** thu tiền mặt khi chốt đơn */
  | 'SALE'
  /** hoàn tiền mặt cho khách */
  | 'REFUND'
  /** nạp thêm tiền ngoài đơn */
  | 'CASH_IN'
  /** chi ra ngoài đơn */
  | 'CASH_OUT';

/** Loại lý do của khoản nạp/chi ngoài đơn. */
export type CashReason = 'OPERATING' | 'SAFE_DROP' | 'CHANGE_FLOAT' | 'BACKFILL' | 'OTHER';

export type CashMovement = {
  id: string;
  kind: CashMovementKind;
  amount: number;
  at: string;
  actorName: string | null;
  /** đơn của dòng thu / hoàn tiền, để mở chi tiết đơn */
  orderId?: string | null;
  orderCode?: string | null;
  callNumber?: number | null;
  reason?: CashReason | null;
  note?: string | null;
  /** khoản chi vượt hạn mức của thu ngân phải chờ quản lý duyệt mới tính vào két */
  pendingApproval?: boolean;
  /** chỉ có ở dòng nạp / chi: vai trò người ghi (CASHIER, MANAGER…) */
  actorRole?: string | null;
  /** lúc ghi / gửi yêu cầu; khác `at` khi khoản chi phải chờ duyệt */
  requestedAt?: string | null;
  reviewedByName?: string | null;
  reviewNote?: string | null;
  reviewedAt?: string | null;
};

export type CountAttempt = { attempt: number; amount: number; at: string };

export type VarianceStatus =
  /** khớp hoặc lệch dưới ngưỡng tự chấp nhận */
  | 'OK'
  /** lệch vượt ngưỡng, chưa có giải trình */
  | 'NEEDS_EXPLANATION'
  /** đã gửi giải trình, chờ quản lý xử lý */
  | 'EXPLAINED'
  | 'RESOLVED';

/** Cách Store Manager / Brand Manager xử lý chênh lệch của một lần chốt. */
export type CountResolution = 'BACKFILL' | 'STAFF_COMPENSATION' | 'ACCEPT_LOSS' | 'REJECT';

export type DrawerCount = {
  id: string;
  countedAt: string;
  countedBy: string | null;
  /** lần chốt do chính thu ngân đang đăng nhập chốt; lần của người khác không có giải trình / kết quả xử lý */
  countedBySelf: boolean;
  expected: number;
  counted: number;
  variance: number;
  attempts: CountAttempt[];
  /** null khi thu ngân chưa chọn số để lại (lần chốt chưa hoàn tất) */
  kept: number | null;
  handover: number | null;
  closed: boolean;
  /** quản lý đã xác nhận nhận tiền nộp về */
  handoverReceived: boolean;
  varianceStatus: VarianceStatus;
  /** số quản lý xác nhận đã nhận (null khi chưa nhận) */
  handoverReceivedAmount: number | null;
  handoverReceivedAt: string | null;
  explanation?: string | null;
  resolution: CountResolution | null;
  resolutionNote?: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  /** Brand Manager xử lý (lần chốt do Store Manager tự đứng quầy) */
  resolvedByBrandManager: boolean;
};

/** Chính sách do Brand Manager / Store Manager đặt (xem Notion: Phân quyền). */
export type CashDrawerPolicy = {
  /** đếm mù: thu ngân không thấy số dự kiến trước khi xác nhận số đếm */
  blindCount: boolean;
  /** mức để lại mặc định trong két khi chốt */
  defaultKeep: number;
  /** hạn mức một khoản chi thu ngân tự ghi; vượt thì chờ quản lý duyệt */
  cashierSpendLimit: number;
  /** lệch trong khoảng ± này thì tự chấp nhận */
  autoAcceptVariance: number;
  /** lệch vượt khoảng ± này ở lần đếm 1 thì bắt đếm lại */
  recountThreshold: number;
  /** dự kiến trong két dưới mức này thì báo sắp hết tiền lẻ */
  minChangeFloat: number;
};

export type DrawerTotals = { cashSales: number; cashRefunds: number; cashIn: number; cashOut: number; expected: number };

export type CashDrawerState = {
  stationName: string;
  periodStartedAt: string;
  /** tiền để lại trong két ở lần chốt trước = tiền đầu kỳ */
  openingAmount: number;
  defaultKeep: number;
  /** null khi bật đếm mù: thu ngân không thấy số dự kiến trước khi chốt két */
  expected: number | null;
  totals: DrawerTotals | null;
  activityCount: number;
  /** dự kiến trong két dưới mức tiền lẻ tối thiểu (chỉ là cờ, không lộ số dư khi đếm mù) */
  lowFloat: boolean;
  movements: CashMovement[];
  counts: DrawerCount[];
  policy: CashDrawerPolicy;
  /** lần đếm thứ nhất đã lệch quá ngưỡng, lần tới là lần đếm lại */
  recountPending: boolean;
  /** lần chốt đã đếm xong nhưng chưa chọn số để lại */
  openCount: DrawerCount | null;
};

/** Mệnh giá tiền Việt Nam thu ngân hay gặp, lớn tới nhỏ. */
export const DENOMINATIONS = [500_000, 200_000, 100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000] as const;

/** Dấu của khoản tiền đối với két: thu đơn và nạp thêm là +, hoàn và chi ra là −. */
export const movementSign = (kind: CashMovementKind) => (kind === 'SALE' || kind === 'CASH_IN' ? 1 : -1);

/**
 * Đặc tả v8.1 — chuỗi F&B gọi món và trả tiền trước tại quầy.
 * Giá trị nghiệp vụ là literal tiếng Việt (so sánh xuyên suốt store); UI dịch qua map trong
 * `src/i18n/labels.ts`.
 */

/** Actor dùng app này: Cashier (POS trước quầy) và Barista (màn hình pha chế). */
export type StaffRole = 'Thu ngân' | 'Pha chế';

export type Staff = {
  id: string;
  name: string;
  role: StaffRole;
};

/** Nhóm tuỳ chọn có id này là Size — cùng món + cùng size mới gom được thành một mẻ (mục 8.3). */
export const SIZE_GROUP_ID = 'size';

export type MenuOptionChoice = {
  id: string;
  /** mã lựa chọn (vd. `M`): khớp quy tắc "luôn dùng" của combo */
  code?: string;
  label: string;
  /** giá cộng thêm, ≥ 0 (mục 12.2) */
  priceDelta: number;
  isDefault?: boolean;
  /** Cờ kinh doanh cấp chuỗi do Owner quản lý. */
  chainAvailable?: boolean;
  /** Cờ còn bán hôm nay tại chi nhánh do Manager/Barista quản lý. */
  branchAvailable?: boolean;
  available?: boolean;
};

/** BR-14: bắt buộc hay không, số chọn tối thiểu, số chọn tối đa. */
export type MenuOptionGroup = {
  id: string;
  /** mã nhóm (vd. `SIZE`, `DUONG`): khớp quy tắc tuỳ chọn của combo */
  code?: string;
  label: string;
  required: boolean;
  min: number;
  max: number;
  choices: MenuOptionChoice[];
};

/** Topping gắn với món: giá cộng thêm tính theo từng phần, mỗi loại tối đa `maxQuantity` phần/ly. */
export type MenuExtra = {
  id: string;
  label: string;
  price: number;
  maxQuantity: number;
  available: boolean;
};

/** Topping đã chọn cho một ly (số lượng tính theo ly, không theo dòng). */
export type SelectedExtra = {
  extraId: string;
  label: string;
  price: number;
  qty: number;
};

export type MenuComboChoice = {
  menuItemId: string;
  name: string;
  /** phụ thu khi chọn món này thay cho món mặc định */
  surcharge: number;
  isDefault: boolean;
  available: boolean;
};

export type ComboOptionRule = { groupCode: string; mode: 'FIXED' | 'BLOCKED'; optionCode?: string | null };

export type MenuComboComponent = {
  id: string;
  name: string;
  type: 'FIXED' | 'CHOICE';
  /** số ly/phần của thành phần trong một combo */
  quantity: number;
  /** combo cố định size (vd. luôn size M): ẩn nhóm Size khi chọn món. Trường cũ, giữ cho backend chưa gửi `optionRules`. */
  fixedSizeCode: string | null;
  /**
   * Quy tắc tuỳ chọn của thành phần (khớp theo mã nhóm): FIXED = combo luôn dùng `optionCode`, đã gồm trong giá combo;
   * BLOCKED = không cho chọn nhóm này. Nhóm có quy tắc bị ẩn khỏi dialog chọn combo; backend tự gắn lựa chọn cố định vào đơn.
   */
  optionRules: ComboOptionRule[];
  choices: MenuComboChoice[];
};

export type MenuCombo = {
  id: string;
  name: string;
  description?: string;
  price: number;
  image: string;
  available: boolean;
  components: MenuComboComponent[];
};

export type MenuItem = {
  id: string;
  name: string;
  /** mô tả món do Owner nhập; hiện dưới tên món trong hộp chọn tuỳ chọn */
  description?: string;
  categoryId: string;
  price: number;
  /** Topping bán kèm món (rỗng nếu món không có topping). */
  extras?: MenuExtra[];
  /** Tổng số phần topping tối đa cho một ly. */
  maxExtras?: number;
  /** Món có bán được thực tế trên POS sau khi gộp mọi điều kiện. */
  available: boolean;
  /** Cờ kinh doanh cấp chuỗi do Owner quản lý. */
  chainAvailable?: boolean;
  /** Món có được gán cho chi nhánh hay không. */
  branchEnabled?: boolean;
  /** Cờ còn bán hôm nay do Manager/Barista quản lý. */
  branchAvailable?: boolean;
  /** Số suất còn lại; null nghĩa là không giới hạn. */
  remainingPortions?: number | null;
  unavailableReason?:
    | 'CHAIN_DISABLED'
    | 'NOT_ASSIGNED_TO_BRANCH'
    | 'BRANCH_SOLD_OUT'
    | 'NO_REMAINING_PORTIONS'
    | null;
  /** ảnh minh hoạ món, hiển thị trên card ở POS */
  image: string;
  options: MenuOptionGroup[];
  /** false = món pha/làm riêng từng phần (sinh tố xay, bánh mì kẹp…), mỗi dòng là một mẻ (mục 8.3) */
  batchable: boolean;
  /** Thời điểm tạo món (ISO, `menu_items.created_at`); dùng để gắn badge "Mới". */
  createdAt?: string;
};

export type MenuCategory = {
  id: string;
  label: string;
  /** Barista lọc theo đồ uống / đồ ăn (BA-01) */
  kind: 'drink' | 'food';
};

/** Tuỳ chọn đã chọn, chụp lại lúc chốt đơn (BR-15). */
export type OrderOption = {
  groupId: string;
  groupLabel: string;
  choiceId: string;
  label: string;
  priceDelta: number;
  /** true = tuỳ chọn mặc định — màn hình pha chế chỉ in đậm tuỳ chọn khác mặc định (mục 12.4) */
  isDefault: boolean;
};

export type LineStatus = 'Chờ pha' | 'Đang pha' | 'Xong' | 'Hết món' | 'Huỷ';

export type OrderLine = {
  id: string;
  menuItemId: string;
  /** giá và tên chụp lúc bán, không tham chiếu ngược sang bảng món (BR-15) */
  name: string;
  categoryId: string;
  batchable: boolean;
  /** tuỳ chọn thuộc nhóm Size, dùng làm khoá gom món */
  sizeChoiceId?: string;
  sizeLabel?: string;
  qty: number;
  /** giá một ly đã gồm giá cộng thêm của mọi tuỳ chọn */
  unitPrice: number;
  options: OrderOption[];
  note?: string;
  status: LineStatus;
  /** Dòng con của combo; chỉ hoàn tiền được cả combo (dòng gốc), không hoàn lẻ món con. */
  parentId?: string;
  /** Combo của dòng gốc (dòng combo không có `menuItemId`) — để tra ảnh combo. */
  comboId?: string;
  /** Thành tiền của dòng do backend chốt (đã trừ giảm giá), dùng để tính tiền hoàn. */
  lineTotal?: number;
  /** Lý do huỷ dòng (vd. khi thu ngân hoàn tiền món này). */
  cancelledReason?: string;
  /** mẻ mà dòng này thuộc về sau khi bấm Bắt đầu mẻ */
  batchId?: string;
  startedAt?: string;
};

export type OrderStatus =
  | 'Chờ thanh toán'
  | 'Đã thanh toán'
  | 'Đang pha'
  | 'Sẵn sàng'
  | 'Hoàn tất'
  | 'Đã huỷ';

export type PaymentMethod = 'Tiền mặt' | 'Chuyển khoản QR';

/** Kết quả in bill + phiếu số (CS-04). In lỗi không chặn thanh toán, không chặn đơn xuống pha chế (BR-21). */
export type PrintStatus = 'Đã in' | 'In thất bại';

export type Payment = {
  method: PaymentMethod;
  amount: number;
  /** QR: chuỗi QR (từ PayOS khi có backend) và thời điểm hết hạn tuyệt đối (BR-26) */
  qrCode?: string;
  qrExpiresAt?: string;
  paidAt?: string;
  /** thu ngân đã thu tiền mặt / thao tác */
  collectedBy?: string;
};

export type Order = {
  id: string;
  /** mã đơn số nguyên, dùng làm orderCode gửi PayOS */
  orderCode: number;
  /** số gọi — chỉ có sau khi thanh toán, duy nhất trong ngày (BR-22) */
  callNumber?: number;
  lines: OrderLine[];
  total: number;
  status: OrderStatus;
  payment?: Payment;
  createdAt: string;
  paidAt?: string;
  readyAt?: string;
  cancelledReason?: string;
  cashierName: string;
  /** chỉ có sau khi thanh toán */
  printStatus?: PrintStatus;
  reprintCount: number;
};

/** Đơn lấy từ backend cho lịch sử trong ngày — mã đơn là chuỗi (`CTR-<ms>-<hex>`) thay vì số của đơn mock. */
export type HistoryOrder = Omit<Order, 'orderCode'> & {
  orderCode: string;
  /**
   * Tiền mặt đã hoàn cho khách. Lịch sử của thu ngân không trả về refund nên suy ra từ dữ liệu đơn: đơn đã trả rồi
   * huỷ thì hoàn cả đơn, còn lại là tổng thành tiền các dòng gốc đã huỷ.
   */
  refundedAmount?: number;
  /** Các lượt hoàn tiền đã hoàn tất (mỗi lượt có một PDF phiếu hoàn trên backend), nếu backend trả kèm. */
  refunds?: OrderRefundRef[];
  /** Số máy báo rung đang gán cho đơn (1–999). */
  pagerNumber?: number;
  /** Lúc nhân viên ghi nhận đã gọi máy báo rung. */
  pagerNotifiedAt?: string;
  /** Đơn đã thanh toán và chưa hoàn tất (SUBMITTED / PREPARING / READY) → được gán / đổi / gỡ máy báo rung. */
  pagerEligible?: boolean;
};

/** Tham chiếu một lượt hoàn tiền của đơn — đủ để lấy PDF phiếu hoàn đã lưu trên backend. */
export type OrderRefundRef = { id: string; amount?: number; at?: string };

/** Một dòng món trong mẻ, kèm số gọi để pha chế biết ly nào của đơn nào. */
export type BatchEntry = {
  orderId: string;
  callNumber: number;
  /** số bàn khách đã gán cho đơn — thẻ mẻ hiện số này thay số gọi khi có */
  tableNumber?: number;
  paidAt: string;
  line: OrderLine;
};

/** Mẻ pha chế — kết quả thuật toán gom món ở `src/data/batching.ts`. */
export type Batch = {
  key: string;
  menuItemId: string;
  name: string;
  categoryId: string;
  sizeLabel?: string;
  /** 'waiting' = chưa bấm Bắt đầu mẻ; 'started' = mẻ đã khoá */
  state: 'waiting' | 'started';
  entries: BatchEntry[];
  /** tổng số ly (cộng qty các dòng) */
  cupCount: number;
  oldestPaidAt: string;
};

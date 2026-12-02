/**
 * Độ lệch giữa đồng hồ thiết bị và đồng hồ server, để các bộ đếm "Chờ x phút" không phụ thuộc giờ
 * cài trên tablet. Backend gửi giờ server (epoch ms) trong header `X-Server-Time` của các API màn pha
 * chế; chưa nhận được lần nào thì độ lệch = 0, tức dùng đúng giờ thiết bị như trước.
 */
let offsetMs = 0;

/** Ghi nhận giờ server từ header của một phản hồi vừa nhận. Giá trị không hợp lệ thì bỏ qua. */
export function syncServerClock(serverTimeHeader: unknown) {
  const serverMs = Number(serverTimeHeader);
  if (!Number.isFinite(serverMs) || serverMs <= 0) return;
  // Giờ server đóng dấu lúc gửi phản hồi; độ trễ mạng (thường < 1 giây) không đáng kể với bộ đếm theo phút.
  offsetMs = serverMs - Date.now();
}

/** Giờ hiện tại theo server (epoch ms), đã bù độ lệch đồng hồ thiết bị. */
export function serverNow() {
  return Date.now() + offsetMs;
}

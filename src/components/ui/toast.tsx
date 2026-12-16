import { Toast } from '@ant-design/react-native';
import { ActivityIndicator, Text } from 'react-native';

import { Icons } from '@/src/components/ui/icon';
import { fontFamily } from '@/src/theme/typography';

// Toast của antd mặc định dùng font-icon riêng; ở đây thay bằng icon lucide + HarmonyOS Sans cho đồng bộ với app.
type Kind = 'success' | 'fail' | 'info';

const KIND_ICON = {
  success: Icons.done,
  fail: Icons.clear,
  info: Icons.info,
} as const;

function show(kind: Kind) {
  return (content: string, duration?: number, onClose?: () => void, mask?: boolean) => {
    const Cmp = KIND_ICON[kind];
    return Toast.info(
      {
        content: (
          <Text style={{ color: '#fff', fontFamily: fontFamily.medium, fontSize: 14, textAlign: 'center' }}>
            {content}
          </Text>
        ),
        icon: <Cmp size={36} color="#fff" strokeWidth={2} />,
      },
      duration,
      onClose,
      mask,
    );
  };
}

/**
 * Toast đen giữa màn hình kèm vòng quay, không tự tắt và chặn chạm (mask) cho tới khi gọi
 * `toast.remove(key)` — dùng khi chờ máy chủ xử lý (vd. chốt đơn trước khi mở hộp thanh toán).
 */
function loading(content: string) {
  return Toast.info(
    {
      content: (
        <Text style={{ color: '#fff', fontFamily: fontFamily.medium, fontSize: 14, textAlign: 'center' }}>
          {content}
        </Text>
      ),
      icon: <ActivityIndicator size="large" color="#fff" />,
    },
    0,
    undefined,
    true,
  );
}

/** Chờ trình vẽ xong hai khung hình (khung đã gỡ toast đã lên màn hình). */
const nextPaint = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/**
 * Chờ `task` (thường là gọi API trước khi mở dialog/màn hình). Quá `delayMs` mà chưa xong thì hiện toast loading
 * (toast đen + vòng quay, chặn chạm) tới khi xong, để người dùng biết hệ thống đang tải; xong nhanh thì không hiện gì
 * để khỏi nháy. Toast đã hiện thì đợi nó gỡ khỏi màn hình rồi mới trả kết quả — AppModal mở ngay sau đó chụp màn hình
 * làm nền kính, chụp lúc toast còn sẽ dính toast vào nền.
 */
async function whileLoading<T>(task: Promise<T>, content: string, delayMs = 250): Promise<T> {
  let key = null as number | null;
  const timer = setTimeout(() => {
    key = loading(content);
  }, delayMs);
  try {
    return await task;
  } finally {
    clearTimeout(timer);
    if (key !== null) {
      Toast.remove(key);
      await nextPaint();
    }
  }
}

export const toast = {
  success: show('success'),
  fail: show('fail'),
  info: show('info'),
  loading,
  whileLoading,
  /** gỡ ngay (không có hiệu ứng mờ dần) */
  remove: (key: number) => Toast.remove(key),
};

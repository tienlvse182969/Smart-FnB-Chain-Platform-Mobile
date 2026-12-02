import { useEffect, useState } from 'react';

import { subscribeOperations } from '@/src/services/customer-display-realtime';

/** Chờ một chút sau sự kiện đầu tiên để gom cả loạt thay đổi (vd. lưu cả bảng giá). */
const DEBOUNCE_MS = 800;
/** Tối đa một lần đồng bộ mỗi khoảng này, dù sự kiện tới liên tục. */
const MIN_INTERVAL_MS = 5_000;
/** Không đổi lưới món khi thu ngân vừa chạm/cuộn — tránh món bị xô lệch đúng lúc bấm. */
const IDLE_AFTER_TOUCH_MS = 2_000;

function createController() {
  let dirty = false;
  let inFlight = false;
  let paused = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastRunAt = 0;
  let lastTouchAt = 0;
  let sync: () => Promise<void> = async () => undefined;

  const schedule = () => {
    if (!dirty || inFlight || paused || timer) return;
    const now = Date.now();
    const delay = Math.max(
      DEBOUNCE_MS,
      lastRunAt + MIN_INTERVAL_MS - now,
      lastTouchAt + IDLE_AFTER_TOUCH_MS - now,
    );
    timer = setTimeout(run, delay);
  };

  const run = async () => {
    timer = undefined;
    if (!dirty || paused) return; // đang bận → chờ hết bận (setPaused(false)) mới chạy
    // vừa có thao tác trong lúc chờ → lùi thêm
    const wait = lastTouchAt + IDLE_AFTER_TOUCH_MS - Date.now();
    if (wait > 0) {
      timer = setTimeout(run, wait);
      return;
    }
    dirty = false;
    inFlight = true;
    try {
      await sync();
    } catch {
      // lỗi mạng: giữ thực đơn đang có; nối lại socket hoặc thay đổi kế tiếp sẽ thử lại
    } finally {
      inFlight = false;
      lastRunAt = Date.now();
      schedule(); // có thay đổi mới tới trong lúc đang tải
    }
  };

  return {
    markDirty() {
      dirty = true;
      schedule();
    },
    touch() {
      lastTouchAt = Date.now();
    },
    setPaused(value: boolean) {
      paused = value;
      schedule();
    },
    setSync(fn: () => Promise<void>) {
      sync = fn;
    },
    dispose() {
      clearTimeout(timer);
      timer = undefined;
      dirty = false;
    },
  };
}

/**
 * Đồng bộ thực đơn theo sự kiện realtime `menu.*` (pha chế / Store Manager / chủ chuỗi đổi menu)
 * mà không làm gián đoạn thu ngân: gom sự kiện, giới hạn tần suất, hoãn khi đang bận
 * (`paused`: đang chọn món, thanh toán, ...) và khi vừa chạm vào lưới món.
 *
 * Trả về hàm gọi mỗi khi thu ngân chạm/cuộn vùng thực đơn.
 */
export function useMenuLiveSync({
  enabled,
  paused,
  sync,
}: {
  enabled: boolean;
  paused: boolean;
  sync: () => Promise<void>;
}) {
  const [controller] = useState(createController);

  useEffect(() => {
    controller.setSync(sync);
  }, [controller, sync]);

  useEffect(() => {
    controller.setPaused(paused);
  }, [controller, paused]);

  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = subscribeOperations((event) => {
      if (event.type === 'reconnected' || event.type.startsWith('menu.')) controller.markDirty();
    });
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller, enabled]);

  return controller.touch;
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import { getProfile } from '@/src/services/auth-api';
import { useAuth } from './auth-context';

const CACHE_KEY = 'smartfnb.branchName';

type Cached = { userId: string; branchName: string | null };

/** Request đang chạy / đã xong của phiên: mọi nơi dùng hook (nav rail ở cả hai hướng màn hình) chung một lần gọi. */
let request: { userId: string; promise: Promise<string | null> } | null = null;

function loadBranchName(userId: string): Promise<string | null> {
  if (request?.userId !== userId) {
    const promise = getProfile().then((profile) => profile.branchName ?? null);
    request = { userId, promise };
    promise
      .then((branchName) => AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ userId, branchName } satisfies Cached)))
      .catch(() => {
        // lỗi mạng: lần dùng sau gọi lại
        if (request?.promise === promise) request = null;
      });
  }
  return request.promise;
}

async function readCached(userId: string): Promise<string | null | undefined> {
  const raw = await AsyncStorage.getItem(CACHE_KEY);
  const cached = raw ? (JSON.parse(raw) as Cached) : null;
  return cached?.userId === userId ? cached.branchName : undefined;
}

/**
 * Tên chi nhánh của nhân viên đang đăng nhập (GET /auth/profile). Hiện ngay bản đã lưu từ lần trước để không nháy,
 * rồi cập nhật theo máy chủ. Chưa có / lỗi thì `null`.
 */
export function useBranchName(): string | null {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [state, setState] = useState<{ userId: string; name: string | null } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let fresh = false;
    readCached(userId)
      .then((name) => {
        if (active && !fresh && name !== undefined) setState({ userId, name });
      })
      .catch(() => undefined);
    loadBranchName(userId)
      .then((name) => {
        fresh = true;
        if (active) setState({ userId, name });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userId]);

  return state && state.userId === userId ? state.name : null;
}

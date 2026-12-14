import type {
  CashDrawerPolicy,
  CashDrawerState,
  CashMovement,
  CashReason,
  CountAttempt,
  CountResolution,
  DrawerCount,
  DrawerTotals,
  VarianceStatus,
} from '@/src/data/cash-drawer';
import { apiClient } from '@/src/lib/api-client';

/** BE trả Decimal dưới dạng chuỗi ("85000.00"). */
type Money = string | number;
const money = (value: Money | null | undefined) => (value === null || value === undefined ? 0 : Number(value));
const moneyOrNull = (value: Money | null | undefined) => (value === null || value === undefined ? null : Number(value));

type ApiActivity = {
  id: string;
  kind: CashMovement['kind'];
  amount: Money;
  at: string;
  actorName: string | null;
  orderId?: string | null;
  orderCode: string | null;
  callNumber: number | null;
  reason: CashReason | null;
  note: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  actorRole?: string | null;
  requestedAt?: string | null;
  reviewedByName?: string | null;
  reviewNote?: string | null;
  reviewedAt?: string | null;
};

type ApiCount = {
  id: string;
  countedAt: string;
  expectedAmount: Money;
  countedAmount: Money;
  variance: Money;
  attempts: { attempt: number; amount: number; at: string }[];
  countedByName: string | null;
  countedBySelf?: boolean;
  keptAmount: Money | null;
  handoverAmount: Money | null;
  closedAt: string | null;
  handoverReceivedAt: string | null;
  handoverReceivedAmount?: Money | null;
  varianceStatus: VarianceStatus;
  explanation: string | null;
  resolution?: CountResolution | null;
  resolutionNote: string | null;
  resolvedByName?: string | null;
  resolvedAt?: string | null;
  resolvedByBrandManager?: boolean;
};

type ApiTotals = { cashSales: Money; cashRefunds: Money; cashIn: Money; cashOut: Money; expected: Money };

type ApiView =
  | { station: { id: string; name: string }; initialized: false; policy: CashDrawerPolicy; blindCount: boolean }
  | {
      station: { id: string; name: string };
      initialized: true;
      policy: CashDrawerPolicy;
      blindCount: boolean;
      periodStartedAt: string;
      openingAmount: Money;
      defaultKeep: Money;
      expected: Money | null;
      totals: ApiTotals | null;
      activityCount: number;
      lowFloat: boolean;
      activities: ApiActivity[];
      recountPending: boolean;
      openCount: ApiCount | null;
      counts: ApiCount[];
    };

const toMovement = (a: ApiActivity): CashMovement => ({
  id: a.id,
  kind: a.kind,
  amount: money(a.amount),
  at: a.at,
  actorName: a.actorName,
  orderId: a.orderId ?? null,
  orderCode: a.orderCode,
  callNumber: a.callNumber,
  reason: a.reason,
  note: a.note,
  pendingApproval: a.status === 'PENDING' || undefined,
  actorRole: a.actorRole ?? null,
  requestedAt: a.requestedAt ?? null,
  reviewedByName: a.reviewedByName ?? null,
  reviewNote: a.reviewNote ?? null,
  reviewedAt: a.reviewedAt ?? null,
});

export const toDrawerCount = (c: ApiCount): DrawerCount => ({
  id: c.id,
  countedAt: c.countedAt,
  countedBy: c.countedByName,
  // backend cũ chưa gửi cờ này: coi là của mình để không ẩn mất thông tin như trước
  countedBySelf: c.countedBySelf ?? true,
  expected: money(c.expectedAmount),
  counted: money(c.countedAmount),
  variance: money(c.variance),
  attempts: (Array.isArray(c.attempts) ? c.attempts : []).map(
    (a): CountAttempt => ({ attempt: a.attempt, amount: Number(a.amount), at: a.at }),
  ),
  kept: moneyOrNull(c.keptAmount),
  handover: moneyOrNull(c.handoverAmount),
  closed: c.closedAt !== null,
  handoverReceived: c.handoverReceivedAt !== null,
  handoverReceivedAmount: moneyOrNull(c.handoverReceivedAmount ?? null),
  handoverReceivedAt: c.handoverReceivedAt,
  varianceStatus: c.varianceStatus,
  explanation: c.explanation,
  resolution: c.resolution ?? null,
  resolutionNote: c.resolutionNote,
  resolvedBy: c.resolvedByName ?? null,
  resolvedAt: c.resolvedAt ?? null,
  resolvedByBrandManager: c.resolvedByBrandManager === true,
});

const toTotals = (t: ApiTotals | null): DrawerTotals | null =>
  t
    ? {
        cashSales: money(t.cashSales),
        cashRefunds: money(t.cashRefunds),
        cashIn: money(t.cashIn),
        cashOut: money(t.cashOut),
        expected: money(t.expected),
      }
    : null;

export type CashDrawerLoad =
  | { initialized: false; stationName: string; policy: CashDrawerPolicy }
  | ({ initialized: true } & CashDrawerState);

/** Két của quầy đang đứng. Khi bật đếm mù, BE không trả số dự kiến. */
export async function getCashDrawer(stationId: string): Promise<CashDrawerLoad> {
  const { data } = await apiClient.get<ApiView>('/cashier/cash-drawer', { params: { stationId } });
  const policy = { ...data.policy, blindCount: data.blindCount };
  if (!data.initialized) return { initialized: false, stationName: data.station.name, policy };
  return {
    initialized: true,
    stationName: data.station.name,
    periodStartedAt: data.periodStartedAt,
    openingAmount: money(data.openingAmount),
    defaultKeep: money(data.defaultKeep),
    expected: moneyOrNull(data.expected),
    totals: toTotals(data.totals),
    activityCount: data.activityCount,
    lowFloat: data.lowFloat === true,
    movements: data.activities.map(toMovement),
    counts: data.counts.map(toDrawerCount),
    policy,
    recountPending: data.recountPending,
    openCount: data.openCount ? toDrawerCount(data.openCount) : null,
  };
}

/**
 * Két có đủ tiền thối không, so với số dự kiến trước lần thu này. BE chỉ trả đủ/thiếu để giữ đếm mù;
 * `enough` null khi quầy chưa có két. Chỉ là cảnh báo: BE không biết số tờ từng mệnh giá.
 */
export async function checkCashChange(stationId: string, amount: number) {
  const { data } = await apiClient.get<{ enough: boolean | null; lowFloat: boolean }>('/cashier/cash-drawer/change-check', {
    params: { stationId, amount },
  });
  return data;
}

export async function createCashMovement(input: {
  stationId: string;
  kind: 'CASH_IN' | 'CASH_OUT';
  reason: CashReason;
  amount: number;
  note: string;
}) {
  const { data } = await apiClient.post<{ needsApproval: boolean }>('/cashier/cash-drawer/movements', {
    stationId: input.stationId,
    type: input.kind,
    reason: input.reason,
    amount: input.amount,
    note: input.note,
  });
  return data;
}

export type CountResult = { result: 'RECOUNT_REQUIRED' } | { result: 'COUNTED'; count: DrawerCount };

/** Gửi số đếm. Lần đầu lệch quá ngưỡng thì BE chỉ trả RECOUNT_REQUIRED, không nói thừa hay thiếu. */
export async function countCashDrawer(input: {
  stationId: string;
  amount: number;
  denominations: Record<number, number>;
}): Promise<CountResult> {
  const denominations = Object.fromEntries(
    Object.entries(input.denominations).filter(([, quantity]) => quantity > 0),
  );
  const { data } = await apiClient.post<{ result: 'RECOUNT_REQUIRED' } | { result: 'COUNTED'; count: ApiCount }>(
    '/cashier/cash-drawer/counts',
    { stationId: input.stationId, amount: input.amount, denominations },
  );
  return data.result === 'COUNTED' ? { result: 'COUNTED', count: toDrawerCount(data.count) } : data;
}

export async function closeCashDrawerCount(countId: string, keptAmount: number, explanation?: string) {
  const { data } = await apiClient.post<ApiCount>(`/cashier/cash-drawer/counts/${countId}/close`, {
    keptAmount,
    ...(explanation?.trim() ? { explanation: explanation.trim() } : {}),
  });
  return toDrawerCount(data);
}

export async function explainCashDrawerCount(countId: string, explanation: string) {
  const { data } = await apiClient.post<ApiCount>(`/cashier/cash-drawer/counts/${countId}/explanation`, {
    explanation,
  });
  return toDrawerCount(data);
}

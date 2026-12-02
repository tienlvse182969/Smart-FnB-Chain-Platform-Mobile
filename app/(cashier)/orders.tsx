import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/src/components/empty-state';
import { OrderDetailDialog } from '@/src/components/pos/order-detail-dialog';
import { ScreenHeader } from '@/src/components/screen-header';
import { OrderStatusBadge, RefundBadge } from '@/src/components/status-badge';
import { Btn } from '@/src/components/ui/button';
import { Field } from '@/src/components/ui/field';
import { Icon, IconButton } from '@/src/components/ui/icon';
import { Segmented } from '@/src/components/ui/segmented';
import { Txt } from '@/src/components/ui/txt';
import { clockAt, formatVnd } from '@/src/data/format';
import type { HistoryOrder } from '@/src/data/types';
import { paymentMethodKey } from '@/src/i18n/labels';
import { listCashRefundApprovals, loadTodayOrders, type RefundApprovalRequest } from '@/src/services/cashier-api';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';

type Filter = 'all' | 'active' | 'refunded' | 'cancelled';

/** Trạng thái đơn đổi khi pha chế xong nên tải lại định kỳ lúc màn hình đang mở. */
const POLL_INTERVAL_MS = 15_000;

type DaySection = { key: string; title: string; data: HistoryOrder[] };

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Khoá ngày theo giờ máy (yyyy-MM-dd) để nhóm đơn. */
function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Nhóm đơn theo ngày tạo, ngày mới nhất lên đầu; giữ nguyên thứ tự đơn trong từng ngày. */
function groupByDay(orders: HistoryOrder[], labels: { today: string; yesterday: string }): DaySection[] {
  const now = new Date();
  const todayKey = dayKey(now);
  const yesterdayKey = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups = new Map<string, DaySection>();
  for (const order of orders) {
    const created = new Date(order.createdAt);
    const key = dayKey(created);
    let section = groups.get(key);
    if (!section) {
      const title =
        key === todayKey
          ? labels.today
          : key === yesterdayKey
            ? labels.yesterday
            : `${pad2(created.getDate())}/${pad2(created.getMonth() + 1)}/${created.getFullYear()}`;
      section = { key, title, data: [] };
      groups.set(key, section);
    }
    section.data.push(order);
  }
  return [...groups.values()].sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
}

/** Mã đơn dài hơn số đơn/số bàn: từ 4 chữ số trở lên mới so cả với mã đơn, tránh "1" khớp gần như mọi mã. */
const MIN_CODE_DIGITS = 4;

/**
 * Tìm theo số đơn (004 hay 4), số bàn (25) hoặc mã đơn (một phần, không phân biệt hoa thường).
 * Chỉ gõ số: khớp đúng số đơn / số bàn, và với 4 chữ số trở lên thì khớp thêm một phần mã đơn.
 */
function matchesSearch(order: HistoryOrder, raw: string): boolean {
  const q = raw.trim().replace(/^#/, '').toLowerCase();
  if (!q) return true;
  if (/^\d+$/.test(q)) {
    const n = Number(q);
    if (order.callNumber === n || order.pagerNumber === n) return true;
    return q.length >= MIN_CODE_DIGITS && order.orderCode.toLowerCase().includes(q);
  }
  return order.orderCode.toLowerCase().includes(q);
}

/** Lịch sử đơn của chi nhánh (CS-05): hôm nay hoặc 30 ngày gần đây — xem lại, in lại bill và hoàn tiền mặt. */
export default function OrdersScreen() {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const { width: windowWidth } = useWindowDimensions();
  const [orders, setOrders] = useState<HistoryOrder[]>([]);
  const [approvalRequests, setApprovalRequests] = useState<RefundApprovalRequest[]>([]);
  const [range, setRange] = useState<'today' | 'recent'>('today');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const requestId = useRef(0);

  const load = useCallback(
    async (mode: 'initial' | 'pull' | 'silent') => {
      const current = ++requestId.current;
      if (mode === 'initial') setLoading(true);
      if (mode === 'pull') setRefreshing(true);
      try {
        const next = await loadTodayOrders(range === 'today' ? 1 : 30);
        const requests = await listCashRefundApprovals().catch(() => null);
        if (current !== requestId.current) return;
        setOrders(next);
        if (requests) setApprovalRequests(requests);
        setError(null);
      } catch (reason) {
        if (current !== requestId.current || mode === 'silent') return;
        setError(reason instanceof Error ? reason.message : t('orders.loadError'));
      } finally {
        if (current === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [t, range],
  );

  useFocusEffect(
    useCallback(() => {
      void load('initial');
      const timer = setInterval(() => void load('silent'), POLL_INTERVAL_MS);
      return () => {
        clearInterval(timer);
        requestId.current += 1;
      };
    }, [load]),
  );

  const searching = query.trim().length > 0;
  const data = useMemo(
    () =>
      orders.filter((o) => {
        if (!matchesSearch(o, query)) return false;
        if (filter === 'all') return true;
        if (filter === 'cancelled') return o.status === 'Đã huỷ';
        if (filter === 'refunded') return (o.refundedAmount ?? 0) > 0;
        return o.status !== 'Đã huỷ';
      }),
    [orders, filter, query],
  );
  // "Hôm nay" chỉ có một ngày nên không cần tiêu đề nhóm; "30 ngày gần đây" nhóm theo từng ngày
  const grouped = range === 'recent';
  const sections = useMemo<DaySection[]>(
    () =>
      grouped
        ? groupByDay(data, { today: t('orders.dayToday'), yesterday: t('orders.dayYesterday') })
        : data.length > 0
          ? [{ key: 'today', title: '', data }]
          : [],
    [data, grouped, t],
  );
  const openOrder = useMemo(() => orders.find((o) => o.id === openId) ?? null, [orders, openId]);
  // yêu cầu hoàn tiền ngày trước đã chi trả có `refundId` → dùng để mở PDF phiếu hoàn của đơn
  const openOrderRefunds = useMemo(
    () =>
      approvalRequests
        .filter((request) => request.orderId === openId && request.status === 'COMPLETED' && request.refundId)
        .map((request) => ({
          id: request.refundId as string,
          amount: Number(request.amount),
          at: request.completedAt ?? undefined,
        })),
    [approvalRequests, openId],
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'right', 'bottom']}>
      <View style={styles.pad}>
        <ScreenHeader
          title={t('orders.title')}
          subtitle={t('orders.subtitle', { count: data.length })}
          right={
            // ô tìm kiếm nằm cùng hàng tiêu đề, bên phải; co lại trên màn hình hẹp (xoay dọc)
            <Field
              containerStyle={{ width: Math.min(380, Math.max(220, windowWidth * 0.32)) }}
              value={query}
              onChangeText={setQuery}
              placeholder={t('orders.searchPlaceholder')}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              left={<Icon name="search" size={16} color={theme.color_text_caption} />}
              right={query ? <IconButton name="clear" size={16} onPress={() => setQuery('')} /> : undefined}
            />
          }
        />
        <Segmented<'today' | 'recent'>
          value={range}
          onChange={setRange}
          style={styles.filter}
          options={[
            { value: 'today', label: t('refund.todayRange') },
            { value: 'recent', label: t('refund.recentRange') },
          ]}
        />
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          style={styles.filter}
          options={[
            { value: 'all', label: t('baristaQueue.filterAll') },
            { value: 'active', label: t('status.order.paid') },
            { value: 'refunded', label: t('orders.filterRefunded') },
            { value: 'cancelled', label: t('status.order.cancelled') },
          ]}
        />

        {error ? (
          <View style={[styles.notice, { borderColor: theme.brand_error, backgroundColor: theme.fill_base }]}>
            <Txt variant="caption" color={theme.brand_error}>
              {error}
            </Txt>
            <Btn label={t('common.retry')} size="sm" onPress={() => void load('initial')} />
          </View>
        ) : null}

        {loading && orders.length === 0 ? (
          <ActivityIndicator style={styles.loader} color={theme.brand_primary} />
        ) : (
          <SectionList
            sections={sections}
            keyExtractor={(o) => o.id}
            contentContainerStyle={styles.list}
            stickySectionHeadersEnabled={false}
            renderSectionHeader={({ section }) =>
              grouped ? (
                <View
                  style={[
                    styles.sectionHeader,
                    section.key !== sections[0]?.key && styles.sectionHeaderSpaced,
                    { borderBottomColor: theme.border_color_thin },
                  ]}>
                  <Txt variant="bodyStrong">{section.title}</Txt>
                  <Txt variant="caption" muted>
                    {t('orders.subtitle', { count: section.data.length })}
                  </Txt>
                </View>
              ) : null
            }
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void load('pull')}
                tintColor={theme.brand_primary}
                colors={[theme.brand_primary]}
              />
            }
            ListEmptyComponent={
              error ? null : searching ? (
                <EmptyState
                  icon="search"
                  title={t('orders.searchEmptyTitle')}
                  hint={t(range === 'today' ? 'orders.searchEmptyHintToday' : 'orders.searchEmptyHint')}
                />
              ) : (
                <EmptyState icon="receipt" title={t('orders.emptyTitle')} hint={t('orders.emptyHint')} />
              )
            }
            renderItem={({ item: o }) => (
              <Pressable
                onPress={() => setOpenId(o.id)}
                style={({ pressed }) => [
                  styles.row,
                  {
                    backgroundColor: theme.fill_base,
                    borderColor: theme.border_color_thin,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}>
                {/* Ô đầu dòng luôn là số đơn, cùng kiểu chữ "ĐƠN" nhỏ phía trên như màn pha chế;
                    số bàn (nếu có) nằm ở thẻ nhỏ cạnh trạng thái. */}
                <View style={[styles.callBox, { borderColor: theme.border_color_base }]}>
                  <Txt variant="tiny" muted style={styles.callLabel}>
                    {t('baristaQueue.orderLabel')}
                  </Txt>
                  {o.callNumber !== undefined ? (
                    <Txt style={styles.callNumber}>{String(o.callNumber).padStart(3, '0')}</Txt>
                  ) : o.status === 'Đã huỷ' ? (
                    // đơn huỷ trước khi thanh toán không có số: ô đọc thành "ĐƠN / Đã huỷ"
                    <Txt style={[styles.callCancelled, { color: theme.brand_error }]} numberOfLines={1}>
                      {t('status.order.cancelled')}
                    </Txt>
                  ) : (
                    <Txt style={styles.callNumber}>—</Txt>
                  )}
                </View>
                <View style={styles.info}>
                  <Txt variant="bodyStrong" numberOfLines={1}>
                    {t('orders.orderCode', { code: o.orderCode })}
                  </Txt>
                  <Txt variant="caption" muted numberOfLines={1}>
                    {clockAt(o.createdAt)}
                    {o.payment ? ` · ${t(paymentMethodKey[o.payment.method])}` : ''}
                    {` · ${t('pos.cartCount', { count: o.lines.reduce((s, l) => s + l.qty, 0) })}`}
                  </Txt>
                  <View style={styles.badges}>
                    <OrderStatusBadge status={o.status} size="sm" />
                    {o.refundedAmount ? <RefundBadge amount={o.refundedAmount} size="sm" /> : null}
                    {o.pagerNumber !== undefined ? (
                      <View style={[styles.pagerTag, { borderColor: theme.border_color_base }]}>
                        <Icon name="pager" size={11} />
                        <Txt variant="tiny">{t('pager.short', { number: o.pagerNumber })}</Txt>
                      </View>
                    ) : null}
                  </View>
                </View>
                <Txt variant="title">{formatVnd(o.total)}</Txt>
              </Pressable>
            )}
          />
        )}
      </View>

      <OrderDetailDialog
        order={openOrder}
        approvalRequest={approvalRequests.find((request) => request.orderId === openOrder?.id && (request.status === 'PENDING' || request.status === 'APPROVED')) ?? approvalRequests.find((request) => request.orderId === openOrder?.id) ?? null}
        knownRefunds={openOrderRefunds}
        onClose={() => setOpenId(null)}
        onRefunded={() => void load('silent')}
        onPagerChanged={() => void load('silent')}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  pad: { flex: 1, paddingHorizontal: 20, paddingTop: 16 },
  filter: { paddingBottom: 8 },
  notice: { padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, gap: 8, marginBottom: 8 },
  loader: { padding: 20 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionHeaderSpaced: { marginTop: 12 },
  list: { gap: 10, paddingVertical: 8, paddingBottom: 24, flexGrow: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
  },
  callBox: {
    width: 64,
    height: 56,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callLabel: { textTransform: 'uppercase', lineHeight: 14 },
  callNumber: { fontFamily: fontFamily.black, fontSize: 22, lineHeight: 26 },
  callCancelled: { fontFamily: fontFamily.bold, fontSize: 13, lineHeight: 26 },
  info: { flex: 1, gap: 3 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pagerTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
});

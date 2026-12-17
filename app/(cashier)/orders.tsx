import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/src/components/empty-state';
import { NumberBox } from '@/src/components/number-box';
import { OrderDetailDialog } from '@/src/components/pos/order-detail-dialog';
import { ScreenHeader } from '@/src/components/screen-header';
import { OrderStatusBadge, RefundBadge, TableBadge } from '@/src/components/status-badge';
import { Btn } from '@/src/components/ui/button';
import { Field } from '@/src/components/ui/field';
import { Icon, IconButton } from '@/src/components/ui/icon';
import { Segmented } from '@/src/components/ui/segmented';
import { toast } from '@/src/components/ui/toast';
import { Txt } from '@/src/components/ui/txt';
import { dateTimeAt, formatVnd } from '@/src/data/format';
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

type Range = 'today' | 'recent';

/** Số lần nháy đơn được mở từ màn két tiền. */
const FLASH_TIMES = 3;

/** Danh sách dài thì chỉ dựng từng đợt bấy nhiêu đơn; cuộn gần cuối mới dựng thêm đợt kế. */
const PAGE_SIZE = 25;

/** Lịch sử đơn của chi nhánh (CS-05): hôm nay hoặc 30 ngày gần đây — xem lại, in lại bill và hoàn tiền mặt. */
export default function OrdersScreen() {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const { width: windowWidth } = useWindowDimensions();
  const [orders, setOrders] = useState<HistoryOrder[]>([]);
  const [approvalRequests, setApprovalRequests] = useState<RefundApprovalRequest[]>([]);
  const [range, setRange] = useState<Range>('today');
  /** khoảng ngày của danh sách đang có, để biết đã tải xong theo bộ lọc mới chưa */
  const [loadedRange, setLoadedRange] = useState<Range | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const requestId = useRef(0);
  /** người dùng vừa bấm đổi "Hôm nay" ↔ "30 ngày gần đây" → lần tải kế tiếp hiện toast đang tải */
  const rangeSwitched = useRef(false);

  const changeRange = useCallback((next: Range) => {
    setRange((prev) => {
      if (prev !== next) rangeSwitched.current = true;
      return next;
    });
  }, []);

  const load = useCallback(
    async (mode: 'initial' | 'pull' | 'silent') => {
      const current = ++requestId.current;
      if (mode === 'initial') setLoading(true);
      if (mode === 'pull') setRefreshing(true);
      const showToast = mode === 'initial' && rangeSwitched.current;
      if (mode === 'initial') rangeSwitched.current = false;
      try {
        const task = (async () => {
          const next = await loadTodayOrders(range === 'today' ? 1 : 30);
          const requests = await listCashRefundApprovals().catch(() => null);
          return { next, requests };
        })();
        const { next, requests } = showToast ? await toast.whileLoading(task, t('common.loading')) : await task;
        if (current !== requestId.current) return;
        setOrders(next);
        setLoadedRange(range);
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

  // Mở từ màn két tiền (?focus=<orderId>&range=…&at=…): đổi bộ lọc, cuộn tới đơn rồi cho nháy.
  const params = useLocalSearchParams<{ focus?: string; range?: string; at?: string }>();
  const handledFocus = useRef<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const flash = useRef(new Animated.Value(0)).current;
  const listRef = useRef<SectionList<HistoryOrder, DaySection>>(null);

  useEffect(() => {
    if (!params.focus) return;
    const key = `${params.focus}:${params.at ?? ''}`;
    if (handledFocus.current === key) return;
    handledFocus.current = key;
    setRange(params.range === 'recent' ? 'recent' : 'today');
    setFilter('all');
    setQuery('');
    setOpenId(null);
    setFocusId(params.focus);
  }, [params.focus, params.range, params.at]);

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
  // Đổi bộ lọc / từ khoá thì quay về đợt đầu.
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [range, filter, query]);
  const visibleData = useMemo(() => data.slice(0, visibleCount), [data, visibleCount]);
  const hasMore = visibleCount < data.length;
  const loadMore = useCallback(() => {
    if (hasMore) setVisibleCount((count) => count + PAGE_SIZE);
  }, [hasMore]);
  /** tổng số đơn mỗi ngày (cả phần chưa dựng) để tiêu đề ngày không đếm thiếu */
  const dayTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const o of data) {
      const key = dayKey(new Date(o.createdAt));
      totals.set(key, (totals.get(key) ?? 0) + 1);
    }
    return totals;
  }, [data]);
  // "Hôm nay" chỉ có một ngày nên không cần tiêu đề nhóm; "30 ngày gần đây" nhóm theo từng ngày
  const grouped = range === 'recent';
  const sections = useMemo<DaySection[]>(
    () =>
      grouped
        ? groupByDay(visibleData, { today: t('orders.dayToday'), yesterday: t('orders.dayYesterday') })
        : visibleData.length > 0
          ? [{ key: 'today', title: '', data: visibleData }]
          : [],
    [visibleData, grouped, t],
  );
  const openOrder = useMemo(() => orders.find((o) => o.id === openId) ?? null, [orders, openId]);

  useEffect(() => {
    if (!focusId || loading || loadedRange !== range || filter !== 'all' || query) return;
    // đơn cần tìm nằm ngoài các đợt đã dựng → dựng thêm tới đợt chứa nó rồi chạy lại
    const dataIndex = data.findIndex((o) => o.id === focusId);
    if (dataIndex >= visibleCount) {
      setVisibleCount(Math.ceil((dataIndex + 1) / PAGE_SIZE) * PAGE_SIZE);
      return;
    }
    setFocusId(null);
    const sectionIndex = sections.findIndex((section) => section.data.some((o) => o.id === focusId));
    if (sectionIndex < 0) {
      toast.info(t('orders.focusNotFound'), 2.5, undefined, false);
      return;
    }
    const itemIndex = sections[sectionIndex].data.findIndex((o) => o.id === focusId);
    // Trong SectionList, vị trí 0 của mỗi nhóm là tiêu đề nhóm nên đơn thứ k nằm ở k + 1.
    setTimeout(() => {
      listRef.current?.scrollToLocation({ sectionIndex, itemIndex: itemIndex + 1, viewPosition: 0.3, animated: true });
    }, 50);
    setFlashId(focusId);
    flash.setValue(0);
    const blink = Animated.sequence([
      Animated.timing(flash, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.timing(flash, { toValue: 0, duration: 260, useNativeDriver: true }),
    ]);
    Animated.sequence([Animated.delay(350), Animated.loop(blink, { iterations: FLASH_TIMES })]).start(({ finished }) => {
      if (finished) setFlashId(null);
    });
  }, [focusId, loading, loadedRange, range, filter, query, sections, data, visibleCount, flash, t]);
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
        {/* lọc theo ngày và lọc theo trạng thái cùng một hàng, ngăn cách bằng vách đứng */}
        <View style={styles.filterRow}>
          <Segmented<Range>
            value={range}
            onChange={changeRange}
            options={[
              { value: 'today', label: t('refund.todayRange') },
              { value: 'recent', label: t('refund.recentRange') },
            ]}
          />
          <View style={[styles.filterDivider, { backgroundColor: theme.border_color_thin }]} />
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: t('baristaQueue.filterAll') },
              { value: 'active', label: t('status.order.paid') },
              { value: 'refunded', label: t('orders.filterRefunded') },
              { value: 'cancelled', label: t('status.order.cancelled') },
            ]}
          />
        </View>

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
            ref={listRef}
            sections={sections}
            // đơn ở xa chưa được dựng nên chưa đo được: cuộn gần đúng trước rồi thử lại
            onScrollToIndexFailed={(info) => {
              listRef.current?.getScrollResponder()?.scrollTo({ y: info.averageItemLength * info.index, animated: false });
              setTimeout(() => {
                const sectionIndex = sections.findIndex((section) => section.data.some((o) => o.id === flashId));
                if (sectionIndex < 0) return;
                const itemIndex = sections[sectionIndex].data.findIndex((o) => o.id === flashId);
                listRef.current?.scrollToLocation({ sectionIndex, itemIndex: itemIndex + 1, viewPosition: 0.3, animated: true });
              }, 120);
            }}
            keyExtractor={(o) => o.id}
            contentContainerStyle={styles.list}
            // cuộn tới gần cuối (còn nửa màn hình) thì dựng thêm đợt kế
            onEndReached={loadMore}
            onEndReachedThreshold={0.5}
            ListFooterComponent={
              hasMore ? <ActivityIndicator style={styles.moreLoader} color={theme.brand_primary} /> : null
            }
            // tiêu đề ngày ghim ở trên khi cuộn, tới ngày cũ hơn thì bị đẩy lên
            stickySectionHeadersEnabled={grouped}
            renderSectionHeader={({ section }) =>
              grouped ? (
                <View
                  style={[
                    styles.sectionHeader,
                    section.key !== sections[0]?.key && styles.sectionHeaderSpaced,
                    // cần nền đặc để đơn cuộn phía sau không lộ qua tiêu đề đang ghim
                    { backgroundColor: theme.fill_body, borderBottomColor: theme.border_color_thin },
                  ]}>
                  <Txt variant="bodyStrong">{section.title}</Txt>
                  <Txt variant="caption" muted>
                    {t('orders.subtitle', { count: dayTotals.get(section.key) ?? section.data.length })}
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
                {/* Ô đầu dòng luôn là số đơn, cùng kiểu chữ "ĐƠN" nhỏ phía trên như màn pha chế. */}
                <NumberBox
                  label={t('baristaQueue.orderLabel')}
                  value={
                    o.callNumber !== undefined
                      ? String(o.callNumber)
                      : o.status === 'Đã huỷ'
                        ? t('status.order.cancelled')
                        : '—'
                  }
                  // đơn huỷ trước khi thanh toán không có số: ô đọc thành "ĐƠN / Đã huỷ"
                  valueStyle={
                    o.callNumber === undefined && o.status === 'Đã huỷ'
                      ? [styles.callCancelled, { color: theme.brand_error }]
                      : undefined
                  }
                />
                <View style={styles.info}>
                  <Txt variant="bodyStrong" numberOfLines={1}>
                    {t('orders.orderCode', { code: o.orderCode })}
                  </Txt>
                  <Txt variant="caption" muted numberOfLines={1}>
                    {dateTimeAt(o.paidAt ?? o.createdAt)}
                    {` · ${t('pos.cartCount', { count: o.lines.reduce((s, l) => s + l.qty, 0) })}`}
                  </Txt>
                  <View style={styles.badges}>
                    <OrderStatusBadge status={o.status} size="sm" />
                    {/* số bàn (nếu có) là badge ngay cạnh trạng thái đơn */}
                    {o.pagerNumber !== undefined ? <TableBadge number={o.pagerNumber} size="sm" /> : null}
                  </View>
                </View>
                {/* phương thức thanh toán nằm ngay dưới giá tiền của đơn, rồi tới badge "Đã hoàn …" (nếu có) */}
                <View style={styles.amount}>
                  <Txt variant="title" style={styles.total}>
                    {formatVnd(o.total)}
                  </Txt>
                  {o.payment ? (
                    <Txt variant="caption" muted numberOfLines={1}>
                      {t(paymentMethodKey[o.payment.method])}
                    </Txt>
                  ) : null}
                  {o.refundedAmount ? (
                    // badge tự canh trái (alignSelf) nên bọc lại để nằm sát mép phải như giá tiền
                    <View style={styles.refundBadge}>
                      <RefundBadge amount={o.refundedAmount} size="sm" />
                    </View>
                  ) : null}
                </View>
                {/* đơn vừa mở từ màn két tiền: viền đậm nháy vài lần để thu ngân thấy */}
                {flashId === o.id ? (
                  <Animated.View
                    pointerEvents="none"
                    style={[styles.flash, { borderColor: theme.brand_primary, opacity: flash }]}
                  />
                ) : null}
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
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 8, paddingBottom: 8 },
  filterDivider: { width: 1, height: 24 },
  notice: { padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, gap: 8, marginBottom: 8 },
  loader: { padding: 20 },
  moreLoader: { paddingVertical: 16 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingTop: 6,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // khoảng cách giữa các ngày dùng padding (không dùng margin) để vùng nền của tiêu đề ghim phủ kín
  sectionHeaderSpaced: { paddingTop: 18 },
  list: { gap: 10, paddingVertical: 8, paddingBottom: 24, flexGrow: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
  },
  flash: { ...StyleSheet.absoluteFillObject, borderWidth: 2, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.06)' },
  callCancelled: { fontFamily: fontFamily.bold, fontSize: 13, lineHeight: 26 },
  info: { flex: 1, gap: 3 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  amount: { alignItems: 'flex-end', gap: 2 },
  refundBadge: { marginTop: 2 },
  total: { fontFamily: fontFamily.bold, fontSize: 18, lineHeight: 24 },
});

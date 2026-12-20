import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CashTag, DANGER, MovementRow, Panel, signedVnd } from '@/src/components/cash-drawer/bits';
import { CloseDrawerDialog } from '@/src/components/cash-drawer/close-drawer-dialog';
import { CountDetailDialog, CountStatusTag } from '@/src/components/cash-drawer/count-detail-dialog';
import { ExplainDialog } from '@/src/components/cash-drawer/explain-dialog';
import { MovementDetailDialog } from '@/src/components/cash-drawer/movement-detail-dialog';
import { MovementDialog, type MovementDraft } from '@/src/components/cash-drawer/movement-dialog';
import { OrderDetailDialog } from '@/src/components/pos/order-detail-dialog';
import { EmptyState } from '@/src/components/empty-state';
import { HintButton } from '@/src/components/hint-button';
import { ScreenHeader } from '@/src/components/screen-header';
import { Btn } from '@/src/components/ui/button';
import { Icon } from '@/src/components/ui/icon';
import { Segmented } from '@/src/components/ui/segmented';
import { toast, useLoadingToast } from '@/src/components/ui/toast';
import { Txt } from '@/src/components/ui/txt';
import type { CashDrawerPolicy, CashMovement, DrawerCount } from '@/src/data/cash-drawer';
import type { HistoryOrder } from '@/src/data/types';
import { getHistoryOrder } from '@/src/services/cashier-api';
import { clockAt, dateTimeAt, formatVnd, relativeDateTimeAt } from '@/src/data/format';
import {
  createCashMovement,
  explainCashDrawerCount,
  getCashDrawer,
  type CashDrawerLoad,
} from '@/src/services/cash-drawer-api';
import { useStation } from '@/src/stations/station-context';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';

type Filter = 'all' | 'orders' | 'manual';

/** Bề ngang vùng nội dung (đã trừ thanh điều hướng) từ đó trở lên thì chia hai cột. */
const TWO_COLUMN_MIN = 900;
/** Số lần chốt gần nhất hiện trên màn hình. */
const HISTORY_LIMIT = 5;

/**
 * Két tiền mặt của quầy đang đứng: số dư (ẩn khi bật đếm mù), giao dịch trong kỳ, nạp/chi ngoài đơn,
 * chốt két và giải trình chênh lệch. Két gắn với quầy, không có ca; kỳ mới bắt đầu sau mỗi lần chốt.
 * Số liệu lấy từ BE (`/cashier/cash-drawer`); khi bật đếm mù BE không trả số dự kiến.
 */
export default function CashDrawerScreen() {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const { selectedStation } = useStation();
  const stationId = selectedStation?.id ?? null;

  const [load, setLoad] = useState<CashDrawerLoad | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [movementKind, setMovementKind] = useState<MovementDraft['kind'] | null>(null);
  const [closing, setClosing] = useState(false);
  const [explaining, setExplaining] = useState<DrawerCount | null>(null);
  const [openCount, setOpenCount] = useState<DrawerCount | null>(null);
  const [openOrder, setOpenOrder] = useState<HistoryOrder | null>(null);
  const [openMovement, setOpenMovement] = useState<CashMovement | null>(null);
  const [openingOrderId, setOpeningOrderId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  /** Tải lại két; trả về false khi lỗi (màn vẫn giữ số liệu cũ nếu đã tải được trước đó). */
  const reload = useCallback(async () => {
    if (!stationId) return false;
    try {
      setLoad(await getCashDrawer(stationId));
      setLoadError(null);
      return true;
    } catch (failure) {
      setLoadError(failure instanceof Error ? failure.message : t('cashDrawer.loadFailed'));
      return false;
    }
  }, [stationId, t]);

  // Nút Làm mới trên đầu màn: xem ngay khoản quản lý vừa nạp / rút / duyệt trên web
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    const ok = await reload();
    setRefreshing(false);
    if (!ok) toast.fail(t('cashDrawer.loadFailed'));
  };
  const refreshButton = (
    <Btn label={t('cashDrawer.refresh')} icon="refresh" variant="ghost" loading={refreshing} onPress={() => void refresh()} />
  );

  // Tải lại mỗi khi quay về màn hình: thu ngân vừa thu tiền hoặc hoàn tiền ở màn khác.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  // chưa có số liệu két lần nào (vừa vào màn): toast đang tải thay cho vòng quay giữa trang
  useLoadingToast(Boolean(stationId) && !load && !loadError, t('common.loading'));
  // bấm Làm mới: hiện toast ngay (không chờ), để thu ngân thấy nút đã ăn kể cả khi tải nhanh
  useLoadingToast(refreshing, t('common.loading'), 0);

  const drawer = load?.initialized ? load : null;
  const wide = width >= TWO_COLUMN_MIN;

  const movements = useMemo(
    () =>
      (drawer?.movements ?? []).filter((m) =>
        filter === 'all' ? true : filter === 'orders' ? m.kind === 'SALE' || m.kind === 'REFUND' : m.kind === 'CASH_IN' || m.kind === 'CASH_OUT',
      ),
    [drawer?.movements, filter],
  );

  if (!stationId || !load) {
    return (
      <SafeAreaView style={[styles.safe, styles.centered]} edges={['top', 'right', 'bottom']}>
        {loadError ? (
          <View style={styles.gap}>
            <EmptyState icon="cash" title={t('cashDrawer.loadFailed')} hint={loadError} />
            <Btn label={t('cashDrawer.retry')} icon="refresh" variant="ghost" onPress={() => void reload()} style={styles.selfCenter} />
          </View>
        ) : null}
      </SafeAreaView>
    );
  }

  if (!drawer) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'right', 'bottom']}>
        <View style={styles.pad}>
          <ScreenHeader title={t('cashDrawer.title')} subtitle={load.stationName} right={refreshButton} />
          <EmptyState icon="vault" title={t('cashDrawer.notInitTitle')} hint={t('cashDrawer.notInitHint')} />
        </View>
      </SafeAreaView>
    );
  }

  const { policy, totals } = drawer;
  const stationName = drawer.stationName;
  const pendingCount = drawer.movements.filter((m) => m.pendingApproval).length;
  const blind = totals === null || drawer.expected === null;
  const onBrand = theme.brand_on_primary;

  const addMovement = async (draft: MovementDraft) => {
    if (saving) return;
    setSaving(true);
    try {
      const { needsApproval } = await createCashMovement({ stationId, ...draft });
      setMovementKind(null);
      toast.success(
        t(needsApproval ? 'cashDrawer.sentApproval' : draft.kind === 'CASH_IN' ? 'cashDrawer.savedIn' : 'cashDrawer.savedOut'),
      );
      await reload();
    } catch (failure) {
      toast.fail(failure instanceof Error ? failure.message : t('cashDrawer.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const submitExplanation = async (count: DrawerCount, explanation: string) => {
    if (saving) return;
    setSaving(true);
    try {
      await explainCashDrawerCount(count.id, explanation);
      setExplaining(null);
      toast.success(t('cashDrawer.explainSent'));
      await reload();
    } catch (failure) {
      toast.fail(failure instanceof Error ? failure.message : t('cashDrawer.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  // két đã từng chốt chưa: chip thời gian ghi "chốt lần cuối" hay "khởi tạo két"
  const everClosed = drawer.counts.length > 0 || !!drawer.openCount;
  const summary = (
    <Panel style={styles.summary}>
      <View style={[styles.hero, { backgroundColor: theme.brand_primary }]}>
        <View style={styles.heroTop}>
          <View style={styles.heroTitleRow}>
            <Txt variant="h2" color={onBrand} style={[styles.panelTitle, styles.heroTitle]}>
              {blind ? t('cashDrawer.blindTitle') : t('cashDrawer.expected')}
            </Txt>
            {/* số tiền đang ẩn: lời giải thích nằm sau icon i, tự mở lần đầu, có "Không hiện lại" */}
            {blind ? (
              <HintButton
                id="cash-drawer-blind"
                title={t('cashDrawer.blindHintTitle')}
                message={t('cashDrawer.blindHint')}
                color={onBrand}
                autoOpen
              />
            ) : null}
          </View>
          <View style={[styles.sinceChip, { borderColor: onBrand }]}>
            <Icon name={everClosed ? 'timer' : 'vault'} size={11} color={onBrand} />
            <Txt variant="tiny" color={onBrand}>
              {/* mốc kỳ là lúc xác nhận số đếm của lần chốt gần nhất; két chưa chốt lần nào thì là lúc khởi tạo */}
              {t(everClosed ? 'cashDrawer.since' : 'cashDrawer.sinceSetup', {
                time: whenLabel(drawer.periodStartedAt, t),
              })}
            </Txt>
          </View>
        </View>
        {blind ? (
          <View style={styles.blindRow}>
            <Icon name="hide" size={26} color={onBrand} />
            <Txt style={[styles.bigAmount, styles.blindDots]} color={onBrand}>
              ••••••
            </Txt>
          </View>
        ) : (
          <Txt style={styles.bigAmount} color={onBrand} numberOfLines={1} adjustsFontSizeToFit>
            {formatVnd(drawer.expected ?? 0)}
          </Txt>
        )}
        {blind ? null : (
          <Txt variant="caption" color={onBrand} style={styles.dim}>
            {t(everClosed ? 'cashDrawer.openingKept' : 'cashDrawer.openingInitial', { amount: formatVnd(drawer.openingAmount) })}
          </Txt>
        )}
      </View>

      <View style={styles.stats}>
        {blind ? (
          <>
            <Stat label={t('cashDrawer.openingShort')} value={formatVnd(drawer.openingAmount)} />
            <Stat label={t('cashDrawer.movementCountLabel')} value={String(drawer.activityCount)} divider />
          </>
        ) : (
          <>
            <Stat label={t('cashDrawer.sales')} value={signedVnd(totals.cashSales)} />
            <Stat label={t('cashDrawer.refunds')} value={signedVnd(-totals.cashRefunds)} divider />
            <Stat label={t('cashDrawer.cashInTotal')} value={signedVnd(totals.cashIn)} divider />
            <Stat label={t('cashDrawer.cashOutTotal')} value={signedVnd(-totals.cashOut)} divider />
          </>
        )}
      </View>

      {pendingCount > 0 || drawer.openCount || drawer.lowFloat ? (
        <View style={[styles.alerts, { borderTopColor: theme.border_color_thin }]}>
          {drawer.lowFloat ? (
            <View style={[styles.lowFloat, { borderColor: WARN.border, backgroundColor: WARN.fill }]}>
              <Icon name="warning" size={16} color={WARN.ink} />
              <View style={styles.flex}>
                <Txt variant="bodyStrong" color={WARN.ink}>
                  {t('cashDrawer.lowFloat')}
                </Txt>
                <Txt variant="caption" color={WARN.ink}>
                  {t('cashDrawer.lowFloatHint')}
                </Txt>
              </View>
            </View>
          ) : null}
          {pendingCount > 0 ? <CashTag label={t('cashDrawer.pendingCount', { count: pendingCount })} icon="timer" /> : null}
          {drawer.openCount ? (
            <Pressable
              onPress={() => setClosing(true)}
              style={[styles.resume, { backgroundColor: theme.fill_grey, borderColor: theme.border_color_thin }]}>
              <Icon name="info" size={16} />
              <Txt variant="bodyStrong" style={styles.flex} numberOfLines={1}>
                {t('cashDrawer.openCountHint')}
              </Txt>
              <Txt variant="bodyStrong">{t('cashDrawer.resumeClose')} ›</Txt>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </Panel>
  );

  const counts = drawer.counts.slice(0, HISTORY_LIMIT);
  // Trang két không cuộn: các khối giữ cố định theo chiều cao màn hình, danh sách cuộn bên trong khối.
  const scrollBody = (children: ReactNode) => (
    <ScrollView style={styles.flex} showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );

  const history = (
    <Panel style={[styles.gap, wide ? styles.historyWide : styles.historyNarrow]}>
      <Txt variant="h2" style={styles.panelTitle}>
        {t('cashDrawer.historyTitle')}
      </Txt>
      {counts.length === 0 ? (
        <Txt variant="caption" muted>
          {t('cashDrawer.historyEmpty')}
        </Txt>
      ) : (
        scrollBody(
          counts.map((count, index) => (
            <CountRow
              key={count.id}
              count={count}
              policy={policy}
              first={index === 0}
              onExplain={() => setExplaining(count)}
              onOpen={() => setOpenCount(count)}
            />
          )),
        )
      )}
    </Panel>
  );

  // Bấm dòng thu đơn / hoàn tiền: tải đơn rồi mở modal chi tiết (chỉ xem), có cả các lượt hoàn và phiếu hoàn của đơn.
  const showOrder = async (movement: CashMovement) => {
    if (!movement.orderId || openingOrderId) return;
    setOpeningOrderId(movement.orderId);
    try {
      // tải đơn có thể mất 1–2 giây khi mạng chậm → toast "Đang tải…" để thu ngân biết đã bấm
      setOpenOrder(await toast.whileLoading(getHistoryOrder(movement.orderId), t('common.loading')));
    } catch (failure) {
      toast.fail(failure instanceof Error ? failure.message : t('cashDrawer.orderLoadFailed'));
    } finally {
      setOpeningOrderId(null);
    }
  };

  // Mở đơn trong lịch sử đơn: hôm nay → lọc "Hôm nay", trong 30 ngày → "30 ngày gần đây", cũ hơn thì báo.
  const showInOrderList = (order: HistoryOrder) => {
    const range = orderListRange(order);
    if (!range) {
      toast.info(t('cashDrawer.orderTooOld'), 2.5, undefined, false);
      return;
    }
    setOpenOrder(null);
    router.replace({ pathname: '/(cashier)/orders', params: { focus: order.id, range, at: String(Date.now()) } });
  };

  const list = (
    <Panel style={[styles.gap, styles.flex]}>
      <View style={styles.listHead}>
        <Txt variant="h2" style={styles.panelTitle}>
          {t('cashDrawer.movementsTitle')}
        </Txt>
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: t('cashDrawer.filterAll') },
            { value: 'orders', label: t('cashDrawer.filterOrders') },
            { value: 'manual', label: t('cashDrawer.filterManual') },
          ]}
        />
      </View>
      {movements.length === 0 ? (
        <EmptyState icon="cash" title={t('cashDrawer.emptyTitle')} />
      ) : (
        scrollBody(
          movements.map((m, index) => (
            <MovementRow
              key={m.id}
              movement={m}
              showDate
              last={index === movements.length - 1}
              onPress={
                (m.kind === 'SALE' || m.kind === 'REFUND') && m.orderId
                  ? () => void showOrder(m)
                  : m.kind === 'CASH_IN' || m.kind === 'CASH_OUT'
                    ? () => setOpenMovement(m)
                    : undefined
              }
            />
          )),
        )
      )}
    </Panel>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'right', 'bottom']}>
      <View style={styles.pad}>
        <ScreenHeader
          title={t('cashDrawer.title')}
          subtitle={stationName}
          right={
            <>
              {refreshButton}
              <Btn label={t('cashDrawer.cashIn')} icon="cashIn" variant="ghost" onPress={() => setMovementKind('CASH_IN')} />
              <Btn label={t('cashDrawer.cashOut')} icon="cashOut" variant="ghost" onPress={() => setMovementKind('CASH_OUT')} />
              <Btn label={t('cashDrawer.close')} icon="lock" onPress={() => setClosing(true)} />
            </>
          }
        />
        {wide ? (
          <View style={styles.wideBody}>
            <View style={[styles.column, styles.sideColumn]}>
              {summary}
              {history}
            </View>
            {list}
          </View>
        ) : (
          <View style={styles.narrowBody}>
            {summary}
            {history}
            {list}
          </View>
        )}
      </View>

      <MovementDialog
        visible={movementKind !== null}
        initialKind={movementKind ?? 'CASH_OUT'}
        spendLimit={policy.cashierSpendLimit}
        submitting={saving}
        onClose={() => setMovementKind(null)}
        onSubmit={(draft) => void addMovement(draft)}
      />
      <CloseDrawerDialog
        visible={closing}
        stationId={stationId}
        stationName={stationName}
        policy={policy}
        defaultKeep={drawer.defaultKeep}
        recountPending={drawer.recountPending}
        resumeCount={drawer.openCount}
        periodStartedAt={drawer.periodStartedAt}
        receiptOrderId={drawer.movements.find((m) => m.orderId)?.orderId}
        onClose={() => setClosing(false)}
        onChanged={() => void reload()}
      />
      <MovementDetailDialog movement={openMovement} onClose={() => setOpenMovement(null)} />
      <CountDetailDialog
        count={openCount}
        stationName={stationName}
        receiptOrderId={drawer.movements.find((m) => m.orderId)?.orderId}
        onClose={() => setOpenCount(null)}
      />
      <OrderDetailDialog
        order={openOrder}
        readOnly
        onClose={() => setOpenOrder(null)}
        onShowInList={openOrder ? () => showInOrderList(openOrder) : undefined}
      />
      <ExplainDialog
        count={explaining}
        submitting={saving}
        onClose={() => setExplaining(null)}
        onSubmit={(count, text) => void submitExplanation(count, text)}
      />
    </SafeAreaView>
  );
}

/** Một ô số liệu dưới thẻ số dư: nhãn nhỏ, số đậm. */
/** Mốc thời gian giữa câu: "hôm nay 22:10", "hôm qua 22:10", ngày khác thì "11/12/2026 22:10". */
function whenLabel(iso: string, t: TFunction): string {
  const at = new Date(iso);
  const now = new Date();
  const day = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  if (day === today) return `${t('cashDrawer.today')} ${clockAt(iso)}`;
  if (day === yesterday) return `${t('cashDrawer.yesterday')} ${clockAt(iso)}`;
  return dateTimeAt(iso);
}

/** Vàng cảnh báo cho khung "sắp hết tiền thối" (chữ vàng đậm để đủ tương phản trên nền vàng nhạt). */
const WARN = { fill: '#FFF8E1', border: '#F2B705', ink: '#7A5600' };

/** Lịch sử đơn chỉ có "Hôm nay" và "30 ngày gần đây" (tính cả hôm nay); null khi đơn cũ hơn. */
function orderListRange(order: HistoryOrder): 'today' | 'recent' | null {
  const at = new Date(order.paidAt ?? order.createdAt);
  const day = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (day >= today) return 'today';
  const oldest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).getTime();
  return day >= oldest ? 'recent' : null;
}

function Stat({ label, value, divider }: { label: string; value: string; divider?: boolean }) {
  const theme = useAppTheme();
  return (
    <View style={[styles.stat, divider && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: theme.border_color_thin }]}>
      <Txt variant="caption" muted numberOfLines={1}>
        {label}
      </Txt>
      <Txt variant="bodyStrong" numberOfLines={1} adjustsFontSizeToFit style={styles.statValue}>
        {value}
      </Txt>
    </View>
  );
}

/** Một lần chốt: giờ chốt, số đếm, chênh lệch và đúng một trạng thái/việc cần làm. */
function CountRow({
  count,
  policy,
  first,
  onExplain,
  onOpen,
}: {
  count: DrawerCount;
  policy: CashDrawerPolicy;
  first: boolean;
  onExplain: () => void;
  onOpen: () => void;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const variance = count.variance;
  const over = Math.abs(variance) > policy.autoAcceptVariance;

  // Chỉ hiện việc quan trọng nhất của lần chốt này để dòng gọn; bấm dòng để xem chi tiết và kết quả xử lý.
  let status = null;
  if (count.closed && count.varianceStatus === 'NEEDS_EXPLANATION')
    status = <Btn label={t('cashDrawer.explain')} icon="edit" size="sm" variant="ghost" onPress={onExplain} />;
  else if (
    !count.closed ||
    count.varianceStatus === 'EXPLAINED' ||
    count.varianceStatus === 'RESOLVED' ||
    ((count.handover ?? 0) > 0 && !count.handoverReceived)
  )
    status = <CountStatusTag count={count} />;

  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.countRow,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border_color_thin },
        pressed && styles.pressed,
      ]}>
      <View style={styles.flex}>
        <Txt variant="bodyStrong">{relativeDateTimeAt(count.countedAt)}</Txt>
        <Txt variant="caption" muted numberOfLines={1}>
          {t('cashDrawer.historyRow', { counted: formatVnd(count.counted) })}
          {count.attempts.length > 1 ? ` · ${t('cashDrawer.recounted')}` : ''}
        </Txt>
      </View>
      <View style={styles.countSide}>
        {variance === 0 ? (
          <View style={styles.inline}>
            <Icon name="check" size={14} />
            <Txt variant="bodyStrong">{t('cashDrawer.variance.match')}</Txt>
          </View>
        ) : (
          <Txt variant="bodyStrong" color={over ? DANGER : undefined} style={styles.varianceText}>
            {signedVnd(variance)}
          </Txt>
        )}
        {status}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  centered: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  selfCenter: { alignSelf: 'center' },
  pad: { flex: 1, paddingHorizontal: 20, paddingTop: 16 },
  column: { gap: 14 },
  sideColumn: { width: 380 },
  panelTitle: { fontFamily: fontFamily.bold },
  wideBody: { flex: 1, flexDirection: 'row', gap: 14, paddingBottom: 24 },
  historyWide: { flex: 1, minHeight: 160 },
  narrowBody: { flex: 1, gap: 14, paddingBottom: 24 },
  historyNarrow: { height: 220 },
  flex: { flex: 1 },
  gap: { gap: 10 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  summary: { padding: 0, overflow: 'hidden' },
  hero: { padding: 20, gap: 4 },
  // tiêu đề trên, chip thời gian (chốt lần cuối / khởi tạo két) ngay dưới
  heroTop: { alignItems: 'flex-start', gap: 6 },
  // chiếm hết bề ngang: co theo bề rộng chữ thì Android đo thiếu với chữ đậm, cắt mất chữ cuối
  heroTitle: { flex: 1 },
  heroTitleRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12 },
  dim: { opacity: 0.7 },
  sinceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  bigAmount: { fontFamily: fontFamily.black, fontSize: 38, lineHeight: 46, marginTop: 4 },
  blindRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  blindDots: { letterSpacing: 4 },
  stats: { flexDirection: 'row', paddingVertical: 14 },
  stat: { flex: 1, paddingHorizontal: 14, gap: 2 },
  statValue: { fontFamily: fontFamily.bold },
  alerts: { gap: 8, padding: 14, borderTopWidth: StyleSheet.hairlineWidth },
  resume: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 10, borderWidth: 1 },
  lowFloat: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 10, borderWidth: 1 },
  countRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  pressed: { opacity: 0.6 },
  countSide: { alignItems: 'flex-end', gap: 4 },
  varianceText: { fontFamily: fontFamily.bold },
  listHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
});

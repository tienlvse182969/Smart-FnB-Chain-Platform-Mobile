import { toast, useLoadingToast } from '@/src/components/ui/toast';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FlatList,
  // Image của React Native, không dùng expo-image — xem lý do ở MenuItemCard (blur của AppModal).
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Spinner } from '@/src/components/ui/spinner';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BatchCard, WAIT_LEVEL_COLOR } from '@/src/components/barista/batch-card';
import { EmptyState } from '@/src/components/empty-state';
import { ScreenHeader } from '@/src/components/screen-header';
import { SplitPanelLayout } from '@/src/components/split-panel-layout';
import { Segmented } from '@/src/components/ui/segmented';
import { Icon } from '@/src/components/ui/icon';
import { Txt } from '@/src/components/ui/txt';
import { waitLevelOf } from '@/src/data/batching';
import { clockAt, durationSince } from '@/src/data/format';
import { customOptions } from '@/src/data/order-utils';
import { serverNow } from '@/src/data/server-clock';
import { useStore } from '@/src/data/store';
import { SIZE_GROUP_ID, type Batch } from '@/src/data/types';
import { useNow } from '@/src/data/use-now';
import { completeUnit, deliverOrder, loadBaristaQueue, loadReadyOrders, startBatch, type ReadyCounterOrder } from '@/src/services/barista-api';
import { loadBaristaMenu } from '@/src/services/cashier-api';
import { useNewOrderSound } from '@/src/services/new-order-sound';
import { notifyPager, pagerErrorMessage } from '@/src/services/pager-api';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';

const GRID_GAP = 12;
const GRID_PADDING = 12;
/** Độ rộng mong muốn tối thiểu của một thẻ mẻ (dùng để tính thêm cột trên màn rất rộng). */
const MIN_CARD_WIDTH = 320;
/** Khớp với MAX_VISIBLE_CUPS của BatchCard: thẻ chỉ hiện sẵn chừng này dòng ly. */
const VISIBLE_CUPS = 4;

/**
 * Ước lượng chiều cao tương đối của một thẻ mẻ (đơn vị ≈ một dòng bàn/đơn) để chia thẻ vào các cột
 * cho đều: phần đầu + nút ≈ 2 dòng, mỗi dòng ly 1 dòng, dòng có nhiều tuỳ chọn/ghi chú cao hơn chút.
 */
function estimateBatchHeight(batch: Batch) {
  const visible = batch.entries.slice(0, VISIBLE_CUPS);
  const cups = visible.reduce((sum, e) => {
    const lines =
      customOptions(e.line.options).filter((o) => o.groupId !== SIZE_GROUP_ID).length + (e.line.note ? 1 : 0);
    return sum + 1 + 0.35 * Math.max(0, lines - 2);
  }, 0);
  return 2 + cups + (batch.entries.length > VISIBLE_CUPS ? 0.4 : 0);
}

/** Bộ lọc hàng đợi: tất cả / đơn mới (chưa bấm Bắt đầu làm) / đang làm. */
type StateFilter = 'all' | 'waiting' | 'started';

/**
 * Màn hình pha chế (BA-01, BA-02): hàng đợi đã gom mẻ theo mục 8, cột "Sẵn sàng nhận" để bấm
 * Đã giao khi khách đưa phiếu số. Không có bàn/phiếu theo bàn — trả trước, nhận theo số.
 * Dùng chung bố cục với màn Bán hàng: lưới mẻ bên trái, cột Sẵn sàng nhận luôn bên phải (cả khi xoay dọc).
 */
export default function BaristaQueueScreen() {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  // useNow chỉ để vẽ lại mỗi 15 giây; số phút chờ tính theo giờ server đã bù độ lệch đồng hồ tablet.
  useNow(15_000);
  const now = serverNow();
  const { state, replaceMenu } = useStore();
  const [batches, setBatches] = useState<Batch[]>([]);
  /** đã tải hàng đợi thành công ít nhất một lần — trước đó chưa so được món mới */
  const [queueLoaded, setQueueLoaded] = useState(false);
  const [readyOrders, setReadyOrders] = useState<ReadyCounterOrder[]>([]);
  const [loading, setLoading] = useState(true);
  /** Thao tác đang gửi (để hiện vòng quay đúng nút): `<batchKey>:start|all|<lineId>` hoặc `deliver:<orderId>`. */
  const [pending, setPending] = useState<string | null>(null);
  const working = pending !== null;
  const [queueWidth, setQueueWidth] = useState(0);
  const [stateFilter, setStateFilter] = useState<StateFilter>('all');

  const refresh = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    try {
      const [queue, ready, menu] = await Promise.all([loadBaristaQueue(), loadReadyOrders(), loadBaristaMenu()]);
      setBatches(queue);
      setQueueLoaded(true);
      setReadyOrders(ready);
      replaceMenu(menu.menu, menu.categories);
    } catch (reason) {
      toast.fail(reason instanceof Error ? reason.message : 'Không thể tải hàng đợi', 2, undefined, false);
    } finally {
      setLoading(false);
    }
  }, [replaceMenu]);

  /** Kéo xuống để làm mới (cả lưới mẻ lẫn cột Sẵn sàng nhận), ngoài vòng tự tải 5 giây. */
  const [refreshing, setRefreshing] = useState(false);
  const pullRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);
  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => void pullRefresh()}
      tintColor={theme.brand_primary}
      colors={[theme.brand_primary]}
    />
  );

  useEffect(() => {
    void refresh(true);
    const timer = setInterval(() => void refresh(), 5_000);
    return () => clearInterval(timer);
  }, [refresh]);
  // lần tải đầu khi vào màn: toast đang tải, và chưa hiện "chưa có món nào cần làm" / cột Sẵn sàng trống
  useLoadingToast(loading, t('common.loading'));

  // Âm báo khi có ly/phần mới vào hàng đợi (mọi loại, không theo bộ lọc Đồ uống/Đồ ăn).
  const unitIds = useMemo(
    () => (queueLoaded ? batches.flatMap((b) => b.entries.map((e) => e.line.id)) : null),
    [batches, queueLoaded],
  );
  useNewOrderSound(unitIds);

  // Vòng quay giữ tới khi tải lại xong để thẻ không nháy về trạng thái cũ trước khi cập nhật.
  const mutate = async (key: string, action: () => Promise<unknown>) => {
    if (working) return;
    setPending(key);
    try {
      await action();
      await refresh();
    } catch (reason) {
      toast.fail(reason instanceof Error ? reason.message : 'Thao tác thất bại', 2, undefined, false);
      await refresh();
    } finally {
      setPending(null);
    }
  };

  /**
   * Một nút "Đã giao" thay cho "Đã gọi máy" + "Đã giao": nếu đơn có máy báo rung chưa được ghi nhận
   * gọi thì ghi nhận gọi trước (backend chỉ nhận khi đơn còn READY), rồi mới giao. Ghi nhận gọi máy
   * lỗi (vd. máy vừa bị đổi số) không chặn việc giao — khách đã nhận đồ rồi.
   */
  const handOver = (order: ReadyCounterOrder) =>
    mutate(`deliver:${order.id}`, async () => {
      if (order.pagerNumber != null && !order.pagerNotifiedAt) {
        try {
          await notifyPager(order.id, order.pagerNumber);
        } catch (reason) {
          toast.fail(pagerErrorMessage(reason, t, order.pagerNumber), 2, undefined, false);
        }
      }
      await deliverOrder(order.id);
    });

  const wide = width >= 900;
  const cups = batches.reduce((s, b) => s + b.cupCount, 0);
  // ảnh món cho thẻ mẻ — menu đã được tải cùng hàng đợi
  const imageByMenuItem = useMemo(
    () => new Map(state.menu.filter((m) => m.image).map((m) => [m.id, m.image])),
    [state.menu],
  );

  // Số cột theo độ rộng thật của phần hàng đợi (như lưới món của POS); thứ tự FIFO đọc theo hàng ngang.
  const inner = Math.max(0, queueWidth - GRID_PADDING * 2);
  // Màn rộng luôn tối thiểu 2 cột để giữ dạng lưới; màn hẹp (vd. tablet dọc, phần lưới chỉ còn ~1 thẻ) được về 1 cột.
  const fit = Math.floor((inner + GRID_GAP) / (MIN_CARD_WIDTH + GRID_GAP));
  const columns = Math.min(3, Math.max(wide ? 2 : 1, fit));
  const cardWidth = (inner - GRID_GAP * (columns - 1)) / columns;

  // Lưới kiểu bảng ghim (masonry): mỗi cột xếp thẻ độc lập, thẻ ngắn không phải chờ thẻ cao cùng hàng.
  // Theo thứ tự FIFO, mỗi mẻ vào cột đang thấp nhất (bằng nhau thì cột bên trái) — nên các mẻ cũ nhất
  // vẫn nằm hàng trên, đọc từ trái sang phải.
  const startedCount = batches.filter((b) => b.state === 'started').length;
  const visibleBatches = useMemo(
    () => (stateFilter === 'all' ? batches : batches.filter((b) => b.state === stateFilter)),
    [batches, stateFilter],
  );

  const batchColumns = useMemo(() => {
    const cols: Batch[][] = Array.from({ length: columns }, () => []);
    const heights = new Array<number>(columns).fill(0);
    for (const batch of visibleBatches) {
      let target = 0;
      for (let c = 1; c < columns; c++) if (heights[c] < heights[target]) target = c;
      cols[target].push(batch);
      heights[target] += estimateBatchHeight(batch);
    }
    return cols;
  }, [visibleBatches, columns]);

  // Ảnh cho từng món trong đơn chờ nhận: theo menuItemId nếu backend có trả, không thì dò theo tên món.
  const imageByName = useMemo(
    () => new Map(state.menu.filter((m) => m.image).map((m) => [m.name.trim().toLowerCase(), m.image])),
    [state.menu],
  );
  const readyItemImage = (item: ReadyCounterOrder['items'][number]) =>
    (item.menuItemId ? imageByMenuItem.get(item.menuItemId) : undefined) ??
    imageByName.get(item.itemName.trim().toLowerCase());

  const readyRow = (o: ReadyCounterOrder) => {
    // Ô lớn bên trái là số bàn để gọi khách; đơn chưa gán bàn mới hiện số đơn để còn nhận diện được.
    const hasTable = o.pagerNumber != null;
    // Khách chờ lấy đồ lâu → vàng (từ 5 phút) / đỏ (quá 10 phút), cùng ngưỡng và màu với thẻ mẻ.
    const level = o.readyAt ? WAIT_LEVEL_COLOR[waitLevelOf(o.readyAt, now)] : undefined;
    return (
      <View key={o.id} style={[styles.readyRow, { borderBottomColor: theme.border_color_thin }]}>
        <View style={styles.readyTop}>
          <View
            style={[
              styles.readyCall,
              { borderColor: level?.border ?? theme.border_color_base },
              level ? { borderWidth: 2, backgroundColor: level.bg } : null,
            ]}>
            <Txt variant="tiny" muted style={styles.readyCallLabel}>
              {hasTable ? t('baristaQueue.tableLabel') : t('baristaQueue.orderLabel')}
            </Txt>
            <Txt style={styles.readyNumber}>
              {hasTable ? String(o.pagerNumber) : String(o.callNumber ?? 0)}
            </Txt>
          </View>
          <View style={styles.readyMeta}>
            {/* cùng cỡ chữ đậm và nền màu với "Chờ …" trên thẻ mẻ bên trái */}
            {o.readyAt ? (
              <View style={[styles.readyWaitBadge, level ? { backgroundColor: level.bg } : null]}>
                <Txt style={[styles.readyWait, level ? { color: level.border } : null]} numberOfLines={1}>
                  {t('baristaQueue.waited', { duration: durationSince(o.readyAt, now) })}
                </Txt>
              </View>
            ) : null}
            {o.pagerNotifiedAt ? (
              <Txt variant="tiny" muted numberOfLines={1}>
                {t('pager.notified', { time: clockAt(o.pagerNotifiedAt) })}
              </Txt>
            ) : null}
          </View>
        </View>
        <View style={styles.readyItems}>
          {o.items.map((item) => {
            const image = readyItemImage(item);
            return (
              <View key={item.id} style={styles.readyItem}>
                {image ? (
                  <Image
                    source={{ uri: image }}
                    style={[styles.readyThumb, { backgroundColor: theme.fill_body }]}
                    resizeMode="cover"
                    resizeMethod="resize"
                    fadeDuration={150}
                  />
                ) : (
                  <View style={[styles.readyThumb, styles.readyThumbPlaceholder, { backgroundColor: theme.fill_body }]}>
                    <Icon name="brand" size={20} color={theme.color_text_caption} strokeWidth={1.4} />
                  </View>
                )}
                <Txt variant="body" style={styles.readyItemName} numberOfLines={2}>
                  {item.itemName}
                </Txt>
                <Txt style={styles.readyItemQty}>×{item.quantity}</Txt>
              </View>
            );
          })}
        </View>
        <Pressable
          disabled={working}
          onPress={() => void handOver(o)}
          style={({ pressed }) => [
            styles.handOverBtn,
            { backgroundColor: theme.brand_primary },
            working && pending !== `deliver:${o.id}` && styles.btnDisabled,
            pressed && { opacity: 0.7 },
          ]}>
          {pending === `deliver:${o.id}` ? (
            <Spinner size="small" color={theme.brand_on_primary} />
          ) : (
            <Icon name="served" size={18} color={theme.brand_on_primary} />
          )}
          <Txt style={[styles.handOverText, { color: theme.brand_on_primary }]}>{t('baristaQueue.handOver')}</Txt>
        </Pressable>
      </View>
    );
  };

  const readyHeader = (
    <View style={styles.readyHead}>
      {/* icon trong ô viền như ô "ĐƠN" cạnh tiêu đề modal chi tiết đơn (NumberBox) */}
      <View style={[styles.readyHeadIcon, { borderColor: theme.border_color_base }]}>
        <Icon name="ready" size={26} />
      </View>
      <View style={styles.readyHeadText}>
        <Txt variant="h2" style={styles.readyTitle}>
          {t('baristaQueue.readyTitle')}
        </Txt>
        <Txt variant="caption" muted>
          {t('baristaQueue.readyCount', { count: readyOrders.length })}
        </Txt>
      </View>
    </View>
  );

  // Cột phải cao hết màn hình, danh sách cuộn riêng (giống giỏ hàng của POS).
  const readyPanel = (
    <>
      {readyHeader}
      <View style={[styles.divider, { backgroundColor: theme.border_color_thin }]} />
      {readyOrders.length === 0 ? (
        <View style={styles.readyEmpty}>
          {loading ? null : <EmptyState icon="ready" title={t('baristaQueue.readyEmpty')} />}
        </View>
      ) : (
        <FlatList
          style={styles.readyList}
          data={readyOrders}
          keyExtractor={(o) => o.id}
          contentContainerStyle={styles.readyListContent}
          refreshControl={refreshControl}
          renderItem={({ item }) => readyRow(item)}
        />
      )}
    </>
  );

  // Dữ liệu và thao tác của thẻ sticky note cho một mẻ.
  const batchProps = (item: Batch) => ({
    batch: item,
    image: imageByMenuItem.get(item.menuItemId),
    now,
    busy: pending?.startsWith(`${item.key}:`) ? pending.slice(item.key.length + 1) : null,
    disabled: working,
    onStart: (unitIds: string[]) => void mutate(`${item.key}:start`, () => startBatch(unitIds)),
    onFinish: (unitIds: string[], part: string) =>
      void mutate(`${item.key}:${part}`, () => Promise.all(unitIds.map(completeUnit))),
  });

  const queueSide = (
    <View style={styles.queueSide}>
      <View style={styles.headerWrap}>
        <ScreenHeader
          title={t('baristaQueue.title')}
          subtitle={t('baristaQueue.subtitle', { batches: batches.length, cups })}
        />
        <Segmented<StateFilter>
          style={styles.filter}
          value={stateFilter}
          onChange={setStateFilter}
          options={[
            { value: 'all', label: t('baristaQueue.filterAllCount', { count: batches.length }) },
            { value: 'waiting', label: t('baristaQueue.filterNew', { count: batches.length - startedCount }) },
            { value: 'started', label: t('baristaQueue.filterStarted', { count: startedCount }) },
          ]}
        />
      </View>

      {queueWidth > 0 ? (
        <ScrollView style={styles.list} contentContainerStyle={styles.grid} refreshControl={refreshControl}>
          {batches.length === 0 ? (
            loading ? null : (
              <EmptyState icon="bellOff" title={t('baristaQueue.emptyTitle')} hint={t('baristaQueue.emptyHint')} />
            )
          ) : visibleBatches.length === 0 ? (
            <EmptyState icon="filter" title={t('baristaMenu.noStatusMatch')} />
          ) : (
            <View style={styles.gridRow}>
              {batchColumns.map((column, index) => (
                <View key={index} style={[styles.gridColumn, { width: cardWidth }]}>
                  {column.map((item) => (
                    <BatchCard key={item.key} {...batchProps(item)} />
                  ))}
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'right', 'bottom']}>
      {/* Cột Sẵn sàng nhận luôn nằm bên phải, kể cả khi tablet xoay dọc (giống giỏ hàng của POS). */}
      <SplitPanelLayout onMainWidth={setQueueWidth} panel={readyPanel}>
        {queueSide}
      </SplitPanelLayout>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  queueSide: { flex: 1 },
  headerWrap: { paddingHorizontal: GRID_PADDING, paddingTop: 16 },
  filter: { flexWrap: 'wrap', paddingBottom: 4 },
  list: { flex: 1 },
  grid: { padding: GRID_PADDING, paddingBottom: 24 },
  // các cột đứng cạnh nhau, mỗi cột cao theo các thẻ của nó; thẻ cao theo nội dung, không giãn theo thẻ khác
  gridRow: { flexDirection: 'row', gap: GRID_GAP, alignItems: 'flex-start' },
  gridColumn: { gap: GRID_GAP },
  divider: { height: StyleSheet.hairlineWidth },
  readyHead: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  // cùng khung với NumberBox: rộng 64, cao 56, bo 8, viền 1
  readyHeadIcon: {
    width: 64,
    height: 56,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  readyHeadText: { flex: 1, gap: 3 },
  readyTitle: { fontFamily: fontFamily.semibold },
  readyEmpty: { flex: 1, justifyContent: 'center' },
  readyList: { flex: 1 },
  readyListContent: { paddingHorizontal: 14, paddingBottom: 14 },
  readyRow: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  readyTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  readyCall: {
    minWidth: 72,
    height: 52,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  readyCallLabel: { textTransform: 'uppercase', lineHeight: 14 },
  readyNumber: { fontFamily: fontFamily.black, fontSize: 22, lineHeight: 26 },
  readyMeta: { flex: 1, gap: 2 },
  // lệch trái 6 = phần đệm của nền màu, để chữ "Chờ" vẫn thẳng hàng với dòng "Đã gọi lúc" khi chưa có màu
  readyWaitBadge: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, marginLeft: -6 },
  readyWait: { fontFamily: fontFamily.bold, fontSize: 13, lineHeight: 18 },
  readyItems: { gap: 8 },
  readyItem: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  readyThumb: { width: 44, height: 44, borderRadius: 6 },
  readyThumbPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  readyItemName: { flex: 1 },
  readyItemQty: { fontFamily: fontFamily.bold, fontSize: 15 },
  handOverBtn: {
    minHeight: 48,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  btnDisabled: { opacity: 0.45 },
  handOverText: { fontFamily: fontFamily.bold, fontSize: 15 },
});

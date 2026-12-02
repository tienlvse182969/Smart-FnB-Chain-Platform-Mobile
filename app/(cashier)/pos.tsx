import { toast } from '@/src/components/ui/toast';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/src/components/empty-state';
import { CustomerDisplayBar } from '@/src/components/pos/customer-display-bar';
import { ServerCheckoutDialog } from '@/src/components/pos/server-checkout-dialog';
import { ComboOptionsDialog, type ComboDraft } from '@/src/components/pos/combo-options-dialog';
import { DialogItemImage, ItemOptionsDialog, type ItemDraft } from '@/src/components/pos/item-options-dialog';
import { ALL_CATEGORIES, MenuCategoryTabs } from '@/src/components/pos/menu-category-tabs';
import { MenuItemCard } from '@/src/components/pos/menu-item-card';
import { useMenuLiveSync } from '@/src/components/pos/use-menu-live-sync';
import { SplitPanelLayout } from '@/src/components/split-panel-layout';
import { StaffAvatarButton } from '@/src/components/staff-avatar';
import { AppModal } from '@/src/components/ui/app-modal';
import { Btn } from '@/src/components/ui/button';
import { Field } from '@/src/components/ui/field';
import { Icon, IconButton } from '@/src/components/ui/icon';
import { Stepper } from '@/src/components/ui/stepper';
import { Txt } from '@/src/components/ui/txt';
import { formatVnd } from '@/src/data/format';
import { extraLabel, newItemsFirst, normalizeText } from '@/src/data/order-utils';
import { useStore, type CartLine } from '@/src/data/store';
import type { MenuCategory, MenuCombo, MenuItem } from '@/src/data/types';
import {
  checkoutCart,
  getCounterOrder,
  loadCashierMenu,
  type CounterOrder,
} from '@/src/services/cashier-api';
import {
  snapshotFromCart,
  updateCustomerDisplay,
} from '@/src/services/customer-display-realtime';
import { useStation } from '@/src/stations/station-context';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { useAuth } from '@/src/auth/auth-context';
import {
  clearPendingPayosCheckout,
  loadPendingPayosCheckout,
} from '@/src/services/pending-payment-storage';

const GRID_GAP = 10;
const GRID_PADDING = 12;
/** Tab ảo chứa các combo (combo không thuộc danh mục món trong context của thu ngân). */
const COMBO_CATEGORY = '__combo';

/** Combo hiển thị trên lưới bằng chính thẻ món. */
const comboCard = (combo: MenuCombo): MenuItem => ({
  id: combo.id,
  name: combo.name,
  categoryId: COMBO_CATEGORY,
  price: combo.price,
  available: combo.available,
  image: combo.image,
  options: [],
  batchable: true,
});

/** Hiện tối đa ngần này thành phần trên thẻ combo, còn lại gộp thành "+N món khác". */
const COMBO_CARD_MAX_LINES = 4;

/** Các món trong combo, hiện dưới tên trên thẻ: món cố định ghi tên, thành phần được chọn ghi các lựa chọn. */
function comboCardDetails(combo: MenuCombo, more: (count: number) => string): string[] {
  const lines = combo.components.map((c) => {
    const qty = c.quantity > 1 ? `${c.quantity}× ` : '';
    const names = c.type === 'FIXED' ? c.choices[0]?.name ?? c.name : c.choices.map((x) => x.name).join(' / ');
    return `• ${qty}${names || c.name}`;
  });
  if (lines.length <= COMBO_CARD_MAX_LINES) return lines;
  const shown = lines.slice(0, COMBO_CARD_MAX_LINES - 1);
  return [...shown, more(lines.length - shown.length)];
}

/**
 * Dòng mô tả dưới tên món trong giỏ, mỗi tuỳ chọn một dòng: tuỳ chọn (trừ size), topping,
 * món trong combo (tuỳ chọn của từng món thụt vào bên dưới), ghi chú.
 */
function cartLineDetail(l: CartLine): string[] {
  const note = l.note ? [`“${l.note}”`] : [];
  if (l.combo) {
    return [
      ...l.combo.components.flatMap((c) => {
        const size = c.options.find((o) => o.groupId === 'size');
        const rest = [
          ...c.options.filter((o) => o.groupId !== 'size').map((o) => o.label),
          ...c.extras.map(extraLabel),
        ];
        return [
          `• ${c.quantity > 1 ? `${c.quantity}× ` : ''}${c.itemName}${size ? ` (${size.label})` : ''}`,
          ...rest.map((label) => `    – ${label}`),
        ];
      }),
      ...note,
    ];
  }
  return [
    ...l.options.filter((o) => o.groupId !== 'size').map((o) => `• ${o.label}`),
    ...(l.extras ?? []).map((e) => `• ${extraLabel(e)}`),
    ...note,
  ];
}

/** POS tạo đơn tại quầy (CS-01): chọn món + tuỳ chọn, giỏ ở cột phải, chốt đơn rồi thu tiền. */
export default function PosScreen() {
  const theme = useAppTheme();
  const { user } = useAuth();
  const { t } = useTranslation();
  const {
    state,
    isMenuAvailable,
    addCartLine,
    setCartQty,
    updateCartLine,
    removeCartLine,
    decrementMenuItem,
    clearCart,
    replaceMenu,
  } = useStore();
  const { selectedStation } = useStation();
  const { menu, categories, cart } = state;

  const [menuWidth, setMenuWidth] = useState(0);
  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [query, setQuery] = useState('');
  const [picking, setPicking] = useState<MenuItem | null>(null);
  const [combos, setCombos] = useState<MenuCombo[]>([]);
  const [pickingCombo, setPickingCombo] = useState<MenuCombo | null>(null);
  /** Dòng giỏ đang được sửa (bấm vào món trong "Đơn đang tạo"); null = đang thêm món mới. */
  const [editingLine, setEditingLine] = useState<CartLine | null>(null);
  const [checkoutOrder, setCheckoutOrder] = useState<CounterOrder | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const pullRefresh = useRef(false);
  /** Dấu vân tay thực đơn đang hiện — bản tải về giống hệt thì bỏ qua. */
  const menuFingerprint = useRef('');

  const closeCheckout = useCallback((paid: boolean) => {
    setCheckoutOrder(null);
    if (paid) clearCart();
  }, [clearCart]);

  // Khôi phục đơn QR đang chờ sau khi app bị đóng/refresh. Dialog sẽ khôi phục paymentId
  // và recheck PayOS; không tạo đơn hoặc QR mới nên không thể thu trùng.
  useEffect(() => {
    if (!user || !selectedStation || checkoutOrder) return;
    let active = true;
    loadPendingPayosCheckout(user.id, selectedStation.branchId)
      .then(async (pending) => {
        if (!pending || pending.stationId !== selectedStation.id) return;
        const latest = await getCounterOrder(pending.order.id);
        if (!active) return;
        if (latest.status === 'CANCELLED') {
          await clearPendingPayosCheckout(user.id, selectedStation.branchId);
          return;
        }
        setCheckoutOrder(latest);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [checkoutOrder, selectedStation, user]);

  // giữ nguyên object khi giỏ không đổi — hộp thanh toán dùng nó làm phụ thuộc của effect,
  // object mới mỗi lần render sẽ gửi lại PAYMENT_PENDING và đè mất QR trên màn hình khách
  const cartSnapshot = useMemo(() => snapshotFromCart(cart), [cart]);

  useEffect(() => {
    if (!selectedStation) return;
    const timer = setTimeout(() => {
      void updateCustomerDisplay(selectedStation.id, cartSnapshot);
    }, 120);
    return () => clearTimeout(timer);
  }, [cartSnapshot, selectedStation]);

  /** Áp thực đơn mới; trả về false nếu y hệt bản đang hiện (khỏi vẽ lại cả lưới). */
  const applyMenu = useCallback(
    (result: Awaited<ReturnType<typeof loadCashierMenu>>) => {
      const fingerprint = JSON.stringify([result.menu, result.categories, result.combos]);
      if (fingerprint === menuFingerprint.current) return false;
      menuFingerprint.current = fingerprint;
      replaceMenu(result.menu, result.categories);
      setCombos(result.combos);
      return true;
    },
    [replaceMenu],
  );

  useEffect(() => {
    let active = true;
    // kéo xuống để làm mới: giữ nguyên thực đơn đang hiện, chỉ dùng spinner của RefreshControl
    const pulled = pullRefresh.current;
    pullRefresh.current = false;
    setMenuError(null);
    if (!pulled) {
      setMenuLoading(true);
      menuFingerprint.current = '';
      replaceMenu([], []);
      setCombos([]);
    }
    loadCashierMenu()
      .then((result) => {
        if (active) applyMenu(result);
      })
      .catch((reason) => {
        if (active) setMenuError(reason instanceof Error ? reason.message : 'Không thể tải thực đơn');
      })
      .finally(() => {
        if (!active) return;
        setMenuLoading(false);
        setRefreshing(false);
      });
    return () => { active = false; };
  }, [applyMenu, reloadToken, replaceMenu, selectedStation?.id]);

  const refreshMenu = useCallback(() => {
    pullRefresh.current = true;
    setRefreshing(true);
    setReloadToken((value) => value + 1);
  }, []);

  // Pha chế / Store Manager đổi thực đơn (hết món, bật/tắt món, giá, combo, topping) → tải ngầm,
  // không spinner, không xoá trắng, giữ giỏ, tab và từ khoá; hoãn khi thu ngân đang thao tác.
  const syncMenu = useCallback(async () => {
    const result = await loadCashierMenu();
    if (applyMenu(result)) setMenuError(null);
  }, [applyMenu]);
  const noteMenuTouch = useMenuLiveSync({
    enabled: Boolean(selectedStation),
    paused:
      Boolean(picking || pickingCombo || checkoutOrder) ||
      checkingOut ||
      confirmingClear ||
      menuLoading ||
      refreshing,
    sync: syncMenu,
  });

  const columns = menuWidth >= 760 ? 4 : menuWidth >= 520 ? 3 : 2;
  const itemWidth = (menuWidth - GRID_PADDING * 2 - GRID_GAP * (columns - 1)) / columns;

  const comboById = useMemo(() => new Map(combos.map((c) => [c.id, c])), [combos]);
  /** Ảnh cho dòng trong "Đơn đang tạo": `menuItemId` của dòng là id món, hoặc id combo với dòng combo. */
  const cartImageById = useMemo(
    () =>
      new Map<string, string>([
        ...menu.map((m) => [m.id, m.image] as const),
        ...combos.map((c) => [c.id, c.image] as const),
      ]),
    [menu, combos],
  );
  const comboDetailsById = useMemo(
    () => new Map(combos.map((c) => [c.id, comboCardDetails(c, (count) => t('pos.comboMore', { count }))])),
    [combos, t],
  );
  const tabs = useMemo<MenuCategory[]>(
    () =>
      combos.length
        ? [{ id: COMBO_CATEGORY, label: t('pos.comboTab'), kind: 'drink' }, ...categories]
        : categories,
    [combos.length, categories, t],
  );
  // danh mục đang xem vừa bị gỡ khỏi menu (realtime) → tạm hiện "Tất cả" thay vì lưới trống
  const activeCategory =
    category === ALL_CATEGORIES || !tabs.length || tabs.some((c) => c.id === category)
      ? category
      : ALL_CATEGORIES;
  // lọc theo danh mục ("Tất cả" = mọi món + combo) VÀ từ khoá; tìm không phân biệt hoa/thường, không dấu
  const visibleMenu = useMemo(() => {
    const q = normalizeText(query);
    const filtered = [...combos.map(comboCard), ...menu].filter((m) => {
      if (activeCategory !== ALL_CATEGORIES && m.categoryId !== activeCategory) return false;
      if (!q) return true;
      const label = tabs.find((c) => c.id === m.categoryId)?.label ?? '';
      return normalizeText(`${m.name} ${label}`).includes(q);
    });
    // món mới (badge "Mới") luôn lên đầu, kể cả trước combo
    return newItemsFirst(filtered, (m) => m);
  }, [menu, combos, tabs, activeCategory, query]);
  const searching = query.trim().length > 0;
  const total = cart.reduce((s, l) => s + l.unitPrice * l.qty, 0);
  const cartCount = cart.reduce((s, l) => s + l.qty, 0);
  const qtyByMenuItem = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const l of cart) acc[l.menuItemId] = (acc[l.menuItemId] ?? 0) + l.qty;
    return acc;
  }, [cart]);

  /** Thêm dòng mới, hoặc thay nội dung dòng đang sửa (giữ vị trí trong giỏ). */
  const saveLine = (line: Omit<CartLine, 'key'>) => {
    if (editingLine) updateCartLine(editingLine.key, line);
    else addCartLine(line);
  };

  const closeItemDialog = () => {
    setPicking(null);
    setEditingLine(null);
  };

  const closeComboDialog = () => {
    setPickingCombo(null);
    setEditingLine(null);
  };

  const addFromDraft = (draft: ItemDraft) => {
    if (!picking) return;
    saveLine({
      menuItemId: picking.id,
      name: picking.name,
      qty: draft.qty,
      note: draft.note || undefined,
      options: draft.options,
      extras: draft.extras,
      unitPrice: draft.unitPrice,
    });
    closeItemDialog();
  };

  const addComboFromDraft = (draft: ComboDraft) => {
    if (!pickingCombo) return;
    saveLine({
      menuItemId: pickingCombo.id,
      name: pickingCombo.name,
      qty: draft.qty,
      note: draft.note || undefined,
      options: [],
      unitPrice: draft.unitPrice,
      combo: { comboId: pickingCombo.id, components: draft.components },
    });
    closeComboDialog();
  };

  /** Bấm vào món trong "Đơn đang tạo": mở lại dialog chọn tuỳ chọn với lựa chọn cũ để sửa. */
  const editLine = (line: CartLine) => {
    if (line.combo) {
      const combo = comboById.get(line.combo.comboId);
      if (!combo) {
        toast.fail(t('pos.lineNotOnMenu'), 2, undefined, false);
        return;
      }
      setEditingLine(line);
      setPickingCombo(combo);
      return;
    }
    const item = menu.find((m) => m.id === line.menuItemId);
    if (!item) {
      toast.fail(t('pos.lineNotOnMenu'), 2, undefined, false);
      return;
    }
    setEditingLine(line);
    setPicking(item);
  };

  const itemInitial = useMemo(
    () =>
      editingLine && !editingLine.combo
        ? {
            qty: editingLine.qty,
            note: editingLine.note ?? '',
            options: editingLine.options,
            extras: editingLine.extras ?? [],
          }
        : null,
    [editingLine],
  );
  const comboInitial = useMemo(
    () =>
      editingLine?.combo
        ? { qty: editingLine.qty, note: editingLine.note ?? '', components: editingLine.combo.components }
        : null,
    [editingLine],
  );

  const checkout = async () => {
    if (!cart.length || checkingOut) return;
    setCheckingOut(true);
    try {
      setCheckoutOrder(await checkoutCart(cart));
    } catch (reason) {
      toast.fail(reason instanceof Error ? reason.message : 'Không thể chốt đơn', 3, undefined, false);
      setReloadToken((value) => value + 1);
    } finally {
      setCheckingOut(false);
    }
  };

  const cartPanel = (
    <>
      <View style={styles.cartHeader}>
        <View style={styles.cartHeadText}>
          <Txt variant="h2" style={styles.cartTitle}>
            {t('pos.cartTitle')}
          </Txt>
          <Txt variant="caption" muted>
            {t('pos.cartCount', { count: cartCount })}
          </Txt>
        </View>
        {cart.length > 0 ? <IconButton name="remove" size={18} onPress={() => setConfirmingClear(true)} /> : null}
      </View>
      <CustomerDisplayBar />
      <View style={[styles.divider, { backgroundColor: theme.border_color_thin }]} />

      {cart.length === 0 ? (
        <View style={styles.emptyWrap}>
          <EmptyState icon="receipt" title={t('pos.emptyCartTitle')} hint={t('pos.emptyCart')} />
        </View>
      ) : (
        <FlatList
          style={styles.cartList}
          data={cart}
          extraData={cartImageById}
          keyExtractor={(l) => l.key}
          contentContainerStyle={styles.cartListContent}
          renderItem={({ item: l }) => {
            const size = l.options.find((o) => o.groupId === 'size');
            const detail = cartLineDetail(l).join('\n');
            return (
              <View style={[styles.cartLine, { borderBottomColor: theme.border_color_thin }]}>
                {/* bấm vào tên / tuỳ chọn để sửa lại món; số lượng và xoá vẫn chỉnh nhanh ở hàng dưới */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t('pos.editLine')}: ${l.name}`}
                  onPress={() => editLine(l)}
                  style={({ pressed }) => [styles.cartLineMain, pressed && styles.cartLinePressed]}>
                  <DialogItemImage uri={cartImageById.get(l.menuItemId)} size={48} />
                  <View style={styles.cartLineText}>
                    <View style={styles.cartLineTitleRow}>
                      <Txt variant="bodyStrong" numberOfLines={2} style={styles.cartLineName}>
                        {l.name}
                        {size ? ` (${size.label})` : ''}
                      </Txt>
                      <Txt variant="bodyStrong">{formatVnd(l.unitPrice * l.qty)}</Txt>
                    </View>
                    {detail ? (
                      <Txt variant="caption" muted>
                        {detail}
                      </Txt>
                    ) : null}
                  </View>
                </Pressable>
                <View style={styles.cartLineFoot}>
                  <Stepper value={l.qty} size="sm" onChange={(q) => setCartQty(l.key, q)} />
                  <View style={styles.cartLineActions}>
                    <IconButton name="edit" size={15} onPress={() => editLine(l)} />
                    <IconButton name="remove" size={15} onPress={() => removeCartLine(l.key)} />
                  </View>
                </View>
              </View>
            );
          }}
        />
      )}

      <View style={[styles.divider, { backgroundColor: theme.border_color_thin }]} />
      <View style={styles.cartFooter}>
        <View style={styles.summaryRow}>
          <Txt variant="title" muted>
            {t('pos.totalLabel')}
          </Txt>
          <Txt style={styles.summaryTotal}>{formatVnd(total)}</Txt>
        </View>
        <Btn
          label={t('pos.checkoutBtn')}
          icon="payment"
          block
          disabled={cart.length === 0}
          loading={checkingOut}
          onPress={() => void checkout()}
        />
      </View>
    </>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'right', 'bottom']}>
      <SplitPanelLayout onMainWidth={setMenuWidth} panel={cartPanel}>
        <View style={styles.menuSide} onTouchStart={noteMenuTouch}>
          <View style={styles.searchWrap}>
            {/* màn hình dọc: POS không có tiêu đề nên avatar nằm bên trái ô tìm món */}
            <StaffAvatarButton />
            <View style={styles.searchField}>
              <Field
                value={query}
                onChangeText={setQuery}
                placeholder={t('pos.searchPlaceholder')}
                autoCorrect={false}
                autoCapitalize="none"
                left={<Icon name="search" size={16} color={theme.color_text_caption} />}
                right={query ? <IconButton name="clear" size={16} onPress={() => setQuery('')} /> : undefined}
              />
            </View>
          </View>
          <View style={styles.tabsWrap}>
            <MenuCategoryTabs
              categories={tabs}
              value={activeCategory}
              onChange={setCategory}
              allLabel={t('pos.allCategories')}
            />
          </View>
          {menuError ? (
            <View style={[styles.menuNotice, { borderColor: theme.brand_error, backgroundColor: theme.fill_base }]}>
              <Txt variant="caption" color={theme.brand_error}>{menuError}</Txt>
              <Btn label="Tải lại" size="sm" onPress={() => setReloadToken((value) => value + 1)} />
            </View>
          ) : null}
          {menuLoading ? <ActivityIndicator style={styles.loader} color={theme.brand_primary} /> : null}
          <FlatList
            key={`${activeCategory}-${columns}`}
            style={styles.list}
            data={visibleMenu}
            numColumns={columns}
            keyExtractor={(m) => m.id}
            // cuộn quán tính còn chạy sau khi nhấc tay → tính là đang thao tác
            onMomentumScrollEnd={noteMenuTouch}
            columnWrapperStyle={styles.row}
            contentContainerStyle={styles.grid}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refreshMenu}
                tintColor={theme.brand_primary}
                colors={[theme.brand_primary]}
              />
            }
            ListEmptyComponent={
              searching ? (
                <EmptyState icon="search" title={t('pos.noResultsTitle')} hint={t('pos.noResultsHint')} />
              ) : (
                <EmptyState icon="receipt" title={t('pos.emptyMenu')} />
              )
            }
            renderItem={({ item }) => (
              <View style={{ width: itemWidth }}>
                <MenuItemCard
                  item={item}
                  available={comboById.get(item.id)?.available ?? isMenuAvailable(item.id)}
                  details={comboDetailsById.get(item.id)}
                  qtyInCart={qtyByMenuItem[item.id] ?? 0}
                  onPress={() => {
                    const combo = comboById.get(item.id);
                    if (combo) setPickingCombo(combo);
                    else setPicking(item);
                  }}
                  onDecrement={() => decrementMenuItem(item.id)}
                />
              </View>
            )}
          />
        </View>
      </SplitPanelLayout>

      <ItemOptionsDialog
        visible={!!picking}
        item={picking}
        initial={itemInitial}
        onDismiss={closeItemDialog}
        onConfirm={addFromDraft}
      />
      <ComboOptionsDialog
        visible={!!pickingCombo}
        combo={pickingCombo}
        initial={comboInitial}
        onDismiss={closeComboDialog}
        onConfirm={addComboFromDraft}
      />
      <AppModal
        visible={confirmingClear}
        icon="remove"
        title={t('pos.clearCartTitle')}
        onClose={() => setConfirmingClear(false)}
        maxWidth={400}
        actions={[
          { text: t('common.cancel'), onPress: () => setConfirmingClear(false) },
          {
            text: t('pos.clearCartConfirm'),
            primary: true,
            onPress: () => {
              setConfirmingClear(false);
              clearCart();
            },
          },
        ]}>
        <Txt variant="body" style={styles.confirmText}>
          {t('pos.clearCartMessage', { count: cartCount })}
        </Txt>
      </AppModal>
      <ServerCheckoutDialog
        order={checkoutOrder}
        cartSnapshot={cartSnapshot}
        onClose={closeCheckout}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  menuSide: { flex: 1 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: GRID_PADDING, paddingTop: 12 },
  searchField: { flex: 1 },
  tabsWrap: { paddingHorizontal: GRID_PADDING, paddingTop: 8 },
  menuNotice: { margin: GRID_PADDING, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, gap: 8 },
  loader: { padding: 20 },
  list: { flex: 1 },
  grid: { gap: GRID_GAP, padding: GRID_PADDING },
  row: { gap: GRID_GAP },
  cartHeader: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 8 },
  cartHeadText: { flex: 1, gap: 3 },
  cartTitle: { fontFamily: fontFamily.semibold },
  divider: { height: StyleSheet.hairlineWidth },
  emptyWrap: { flex: 1, justifyContent: 'center' },
  cartList: { flex: 1 },
  cartListContent: { padding: 14 },
  cartLine: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, gap: 6 },
  cartLineMain: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  cartLineText: { flex: 1, gap: 6 },
  cartLinePressed: { opacity: 0.55 },
  cartLineActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cartLineTitleRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  cartLineName: { flexShrink: 1 },
  cartLineFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cartFooter: { padding: 14, gap: 10 },
  confirmText: { textAlign: 'center' },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryTotal: { fontFamily: fontFamily.bold, fontSize: 22, lineHeight: 28 },
});

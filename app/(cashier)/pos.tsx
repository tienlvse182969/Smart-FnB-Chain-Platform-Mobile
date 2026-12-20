import { toast, useLoadingToast } from '@/src/components/ui/toast';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/src/components/empty-state';
import { CartBar, CartDialog } from '@/src/components/pos/cart-sheet';
import { ServerCheckoutDialog } from '@/src/components/pos/server-checkout-dialog';
import { ComboOptionsDialog, type ComboDraft } from '@/src/components/pos/combo-options-dialog';
import { ItemOptionsDialog, type ItemDraft } from '@/src/components/pos/item-options-dialog';
import { ALL_CATEGORIES, MenuCategoryTabs } from '@/src/components/pos/menu-category-tabs';
import { MenuItemCard } from '@/src/components/pos/menu-item-card';
import { useMenuLiveSync } from '@/src/components/pos/use-menu-live-sync';
import { ScreenHeader } from '@/src/components/screen-header';
import { AppModal } from '@/src/components/ui/app-modal';
import { Btn } from '@/src/components/ui/button';
import { Field } from '@/src/components/ui/field';
import { Icon, IconButton } from '@/src/components/ui/icon';
import { Txt } from '@/src/components/ui/txt';
import { newItemsFirst, normalizeText } from '@/src/data/order-utils';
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

/**
 * Chạy sau khi khung hình kế tiếp đã vẽ xong — để modal vừa gỡ thật sự biến mất khỏi màn hình trước
 * khi modal mới chụp màn hình làm nền kính mờ (chụp lúc modal cũ còn đang gỡ → lỗi/quá giờ → mất blur).
 */
const afterPaint = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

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
  /** Hộp xem giỏ hàng (mở từ thanh giỏ dưới lưới món). */
  const [cartOpen, setCartOpen] = useState(false);
  /** Phần đáy lưới món bị thanh giỏ hàng nổi che (chiều cao thanh + khoảng cách đáy). */
  const [cartBarHeight, setCartBarHeight] = useState(0);
  /** Đang sửa món mở từ hộp giỏ hàng → đóng dialog tuỳ chọn xong thì mở lại hộp giỏ. */
  const reopenCart = useRef(false);
  /** Việc cần làm sau khi hộp giỏ hàng đóng hẳn (mở dialog sửa món / chốt đơn). */
  const afterCartClosed = useRef<(() => void) | null>(null);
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

  useLoadingToast(menuLoading, t('common.loading'));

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
      cartOpen ||
      checkingOut ||
      confirmingClear ||
      menuLoading ||
      refreshing,
    sync: syncMenu,
  });

  // lưới món chiếm hết chiều ngang → số món một hàng theo bề rộng lưới
  // (Xiaomi Pad 8 ngang ≈ 950–1050dp → 5 món; tablet dọc ≈ 700–800dp → 4 món)
  const columns = menuWidth >= 1280 ? 6 : menuWidth >= 860 ? 5 : menuWidth >= 640 ? 4 : menuWidth >= 460 ? 3 : 2;
  const itemWidth = (menuWidth - GRID_PADDING * 2 - GRID_GAP * (columns - 1)) / columns;

  const comboById = useMemo(() => new Map(combos.map((c) => [c.id, c])), [combos]);
  /**
   * Ảnh cho món trong giỏ: `menuItemId` của dòng là id món, hoặc id combo với dòng combo;
   * món con trong combo tra bằng `menuItemId` của chính nó.
   */
  const cartImageById = useMemo(
    () =>
      new Map<string, string>([
        ...menu.map((m) => [m.id, m.image] as const),
        ...combos.map((c) => [c.id, c.image] as const),
      ]),
    [menu, combos],
  );

  // Ảnh của riêng các món đang trong giỏ (cả món con của combo), gửi kèm sang màn hình khách. So bằng
  // chuỗi để menu đồng bộ ngầm mà ảnh các món này không đổi thì không sinh snapshot mới.
  const cartImageKey = useMemo(() => {
    const ids = new Set<string>();
    for (const l of cart) {
      ids.add(l.menuItemId);
      for (const c of l.combo?.components ?? []) ids.add(c.menuItemId);
    }
    return JSON.stringify([...ids].map((id) => [id, cartImageById.get(id) ?? '']));
  }, [cart, cartImageById]);
  const cartImages = useMemo(() => new Map<string, string>(JSON.parse(cartImageKey)), [cartImageKey]);

  // giữ nguyên object khi giỏ không đổi — hộp thanh toán dùng nó làm phụ thuộc của effect,
  // object mới mỗi lần render sẽ gửi lại PAYMENT_PENDING và đè mất QR trên màn hình khách
  const cartSnapshot = useMemo(
    () => snapshotFromCart(cart, (id) => cartImages.get(id) || undefined),
    [cart, cartImages],
  );

  useEffect(() => {
    if (!selectedStation) return;
    const timer = setTimeout(() => {
      void updateCustomerDisplay(selectedStation.id, cartSnapshot);
    }, 120);
    return () => clearTimeout(timer);
  }, [cartSnapshot, selectedStation]);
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

  /**
   * Sửa món mở từ hộp giỏ hàng → quay lại hộp giỏ sau khi đóng dialog tuỳ chọn. Dialog tuỳ chọn gỡ
   * ngay khi `picking` về null (không có hiệu ứng đóng), nên chỉ cần đợi khung hình đó vẽ xong.
   */
  const backToCart = () => {
    if (!reopenCart.current) return;
    reopenCart.current = false;
    afterPaint(() => setCartOpen(true));
  };

  /** Đóng hộp giỏ hàng rồi mới làm `next` — sau khi hiệu ứng đóng chạy xong và hộp đã gỡ khỏi màn hình. */
  const closeCartThen = (next: () => void) => {
    afterCartClosed.current = next;
    setCartOpen(false);
  };

  const onCartExited = () => {
    const next = afterCartClosed.current;
    afterCartClosed.current = null;
    if (next) afterPaint(next);
  };

  const closeItemDialog = () => {
    setPicking(null);
    setEditingLine(null);
    backToCart();
  };

  const closeComboDialog = () => {
    setPickingCombo(null);
    setEditingLine(null);
    backToCart();
  };

  // giỏ trống (xoá món cuối / xoá cả đơn / thanh toán xong) → đóng hộp giỏ hàng
  useEffect(() => {
    if (!cart.length) setCartOpen(false);
  }, [cart.length]);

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

  /**
   * Bấm vào món trong hộp giỏ hàng: đóng hộp giỏ, mở lại dialog chọn tuỳ chọn với lựa chọn cũ để sửa,
   * sửa xong (hoặc huỷ) thì quay lại hộp giỏ.
   */
  const editLine = (line: CartLine) => {
    const combo = line.combo ? comboById.get(line.combo.comboId) : undefined;
    const item = line.combo ? undefined : menu.find((m) => m.id === line.menuItemId);
    if (!combo && !item) {
      toast.fail(t('pos.lineNotOnMenu'), 2, undefined, false);
      return;
    }
    reopenCart.current = true;
    closeCartThen(() => {
      setEditingLine(line);
      if (combo) setPickingCombo(combo);
      else if (item) setPicking(item);
    });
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

  /** Thanh toán từ hộp giỏ hàng: đóng hộp trước rồi mới chốt đơn (hộp thanh toán mở sau). */
  const checkoutFromCart = () => closeCartThen(() => void checkout());

  const checkout = async () => {
    if (!cart.length || checkingOut) return;
    setCheckingOut(true);
    // toast đen giữa màn hình trong lúc chốt đơn, tới khi hộp chọn phương thức thanh toán mở
    const busy = toast.loading(t('pos.processing'));
    try {
      const order = await checkoutCart(cart);
      toast.remove(busy);
      // đợi toast gỡ khỏi màn hình rồi mới mở hộp thanh toán — hộp chụp màn hình làm nền kính lúc mở
      afterPaint(() => setCheckoutOrder(order));
    } catch (reason) {
      toast.remove(busy);
      toast.fail(reason instanceof Error ? reason.message : 'Không thể chốt đơn', 3, undefined, false);
      setReloadToken((value) => value + 1);
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'right', 'bottom']}>
      {/* lưới món chiếm hết chiều ngang; giỏ hàng thu gọn thành thanh dưới cùng + hộp xem giỏ */}
      <View style={styles.menuSide} onTouchStart={noteMenuTouch}>
        <View style={styles.menuSide} onLayout={(e) => setMenuWidth(e.nativeEvent.layout.width)}>
          <View style={styles.headerWrap}>
            <ScreenHeader
              title={t('nav.cashier.pos')}
              right={
                <Field
                  // ô tìm nằm bên phải tiêu đề: rộng tối đa 360, co lại trên màn hẹp để tiêu đề còn chỗ
                  containerStyle={{ width: Math.min(360, Math.max(220, menuWidth / 2)) }}
                  value={query}
                  onChangeText={setQuery}
                  placeholder={t('pos.searchPlaceholder')}
                  autoCorrect={false}
                  autoCapitalize="none"
                  left={<Icon name="search" size={16} color={theme.color_text_caption} />}
                  right={query ? <IconButton name="clear" size={16} onPress={() => setQuery('')} /> : undefined}
                />
              }
            />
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
          <FlatList
            key={`${activeCategory}-${columns}`}
            style={styles.list}
            data={visibleMenu}
            numColumns={columns}
            keyExtractor={(m) => m.id}
            // cuộn quán tính còn chạy sau khi nhấc tay → tính là đang thao tác
            onMomentumScrollEnd={noteMenuTouch}
            columnWrapperStyle={styles.row}
            // chừa chỗ dưới cùng cho thanh giỏ hàng nổi, món cuối không bị che
            contentContainerStyle={[styles.grid, { paddingBottom: GRID_PADDING + cartBarHeight }]}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refreshMenu}
                tintColor={theme.brand_primary}
                colors={[theme.brand_primary]}
              />
            }
            // đang tải thực đơn: để trống, toast "đang tải" đã báo — khỏi hiện "chưa có món nào"
            ListEmptyComponent={
              menuLoading ? null : searching ? (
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
        <CartBar
          count={cartCount}
          total={total}
          onOpen={() => setCartOpen(true)}
          onHeight={setCartBarHeight}
        />
      </View>

      <CartDialog
        visible={cartOpen}
        cart={cart}
        imageById={cartImageById}
        count={cartCount}
        total={total}
        checkingOut={checkingOut}
        onClose={() => setCartOpen(false)}
        onExited={onCartExited}
        onQty={setCartQty}
        onEdit={editLine}
        onRemove={removeCartLine}
        onClear={() => setConfirmingClear(true)}
        onCheckout={checkoutFromCart}
      />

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
  headerWrap: { paddingHorizontal: GRID_PADDING, paddingTop: 16 },
  // sát tiêu đề hơn: chỉ còn khoảng cách đáy của ScreenHeader
  tabsWrap: { paddingHorizontal: GRID_PADDING },
  menuNotice: { margin: GRID_PADDING, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, gap: 8 },
  list: { flex: 1 },
  grid: { gap: GRID_GAP, padding: GRID_PADDING },
  row: { gap: GRID_GAP },
  confirmText: { textAlign: 'center' },
});

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { useAuth } from '@/src/auth/auth-context';
import { AppModal } from '@/src/components/ui/app-modal';
import { Btn } from '@/src/components/ui/button';
import { SettingsRow } from '@/src/components/ui/settings-list';
import { toast } from '@/src/components/ui/toast';
import { Txt } from '@/src/components/ui/txt';
import { useStore } from '@/src/data/store';
import { snapshotFromCart, updateCustomerDisplay } from '@/src/services/customer-display-realtime';
import { disconnectStationDisplay } from '@/src/services/display-pairing-api';
import { loadPendingPayosCheckout } from '@/src/services/pending-payment-storage';
import { useStation } from '@/src/stations/station-context';
import { useAppTheme } from '@/src/theme/use-theme';

/**
 * Dòng quầy đang dùng + nút "Đổi quầy", đứng đầu nhóm "Quầy làm việc" trong menu avatar của thu ngân
 * (chung nhóm với màn hình phía khách và máy in hoá đơn).
 * Đổi quầy = bỏ quầy đã lưu rồi để layout thu ngân đưa về màn `select-station` như lúc mới đăng nhập,
 * chọn xong thì máy in và màn hình khách theo quầy mới.
 * - Đơn QR đang chờ thanh toán ở quầy này → chặn: phải thu xong hoặc huỷ trước (đổi quầy sẽ làm mất đơn chờ).
 * - Giỏ còn món → báo trước là giỏ sẽ bị xoá.
 * - Thu ngân rời quầy nên màn hình khách của quầy cũ bị ngắt, giống lúc đăng xuất.
 */
export function StationSetting() {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const { user } = useAuth();
  const { selectedStation, clearStation } = useStation();
  const { state, clearCart } = useStore();
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [switching, setSwitching] = useState(false);
  /** Mã đơn QR đang chờ thanh toán ở quầy này — có thì không cho đổi quầy. */
  const [pendingOrderCode, setPendingOrderCode] = useState<string | null>(null);

  const cartCount = state.cart.reduce((sum, line) => sum + line.qty, 0);

  const requestSwitch = async () => {
    if (!selectedStation || !user || checking) return;
    setChecking(true);
    try {
      const pending = await loadPendingPayosCheckout(user.id, selectedStation.branchId).catch(() => null);
      if (pending && pending.stationId === selectedStation.id) {
        setPendingOrderCode(pending.order.orderCode);
        return;
      }
      setConfirming(true);
    } finally {
      setChecking(false);
    }
  };

  const confirmSwitch = async () => {
    if (!selectedStation || switching) return;
    const leaving = selectedStation;
    setSwitching(true);
    try {
      // màn hình khách của quầy cũ về trạng thái chờ, rồi ngắt hẳn; lỗi mạng thì vẫn cho đổi quầy
      void updateCustomerDisplay(leaving.id, snapshotFromCart([]));
      const displayDisconnected = await disconnectStationDisplay(leaving.id).catch(() => false);
      clearCart();
      setConfirming(false);
      // không còn quầy đã chọn → layout thu ngân chuyển sang màn chọn quầy
      await clearStation();
      if (displayDisconnected) {
        toast.info(t('station.displayDisconnected', { station: leaving.name }), 3, undefined, false);
      }
    } finally {
      setSwitching(false);
    }
  };

  if (!selectedStation) return null;
  const printer =
    selectedStation.printerConnection !== 'NONE'
      ? t('station.printer', { connection: selectedStation.printerConnection })
      : t('station.noPrinter');

  return (
    <>
      <SettingsRow
        icon="station"
        title={selectedStation.name}
        subtitle={`${t('station.inUse')} · ${printer}`}
        trailing={
          <Btn
            label={t('station.switch')}
            icon="switchStation"
            variant="ghost"
            size="sm"
            loading={checking}
            onPress={() => void requestSwitch()}
          />
        }
      />

      <AppModal
        visible={confirming}
        icon="switchStation"
        title={t('station.switchTitle')}
        onClose={() => setConfirming(false)}
        maxWidth={420}
        actions={[
          { text: t('common.cancel'), onPress: () => setConfirming(false), disabled: switching },
          {
            text: t('station.switchConfirm'),
            primary: true,
            loading: switching,
            onPress: () => void confirmSwitch(),
          },
        ]}>
        <View style={styles.body}>
          <Txt variant="body">{t('station.switchBody', { station: selectedStation.name })}</Txt>
          {cartCount > 0 ? (
            <Txt variant="body" color={theme.brand_error}>
              {t('station.switchCartWarning', { count: cartCount })}
            </Txt>
          ) : null}
        </View>
      </AppModal>

      <AppModal
        visible={pendingOrderCode !== null}
        icon="qr"
        title={t('station.blockedTitle')}
        onClose={() => setPendingOrderCode(null)}
        maxWidth={420}
        actions={[{ text: t('common.close'), primary: true, onPress: () => setPendingOrderCode(null) }]}>
        <Txt variant="body">{t('station.blockedPendingPayment', { code: pendingOrderCode ?? '' })}</Txt>
      </AppModal>
    </>
  );
}

const styles = StyleSheet.create({
  body: { gap: 10 },
});

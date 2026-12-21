import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Spinner } from '@/src/components/ui/spinner';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { Btn } from '@/src/components/ui/button';
import { Icon, type IconName } from '@/src/components/ui/icon';
import { Txt } from '@/src/components/ui/txt';
import { getCashDrawer, type CashDrawerLoad } from '@/src/services/cash-drawer-api';
import { useStation } from '@/src/stations/station-context';
import { useAppTheme } from '@/src/theme/use-theme';

type AppTheme = ReturnType<typeof useAppTheme>;
/** undefined: đang tải; null: không tải được */
type DrawerStatus = CashDrawerLoad | null | undefined;

/** Một dòng trạng thái két cho thẻ quầy: việc cần xử lý trước, rồi mới tới "sẵn sàng". */
function drawerStatusLine(
  status: DrawerStatus,
  theme: AppTheme,
): { text: string; icon: IconName; color?: string } {
  if (status === undefined) return { text: 'Đang tải trạng thái két…', icon: 'preparing' };
  if (status === null) return { text: 'Không tải được trạng thái két', icon: 'clear', color: theme.brand_error };
  if (!status.initialized) return { text: 'Két chưa được khởi tạo', icon: 'vault', color: theme.brand_warning };
  if (status.openCount) return { text: 'Lần chốt két trước chưa xong', icon: 'timer', color: theme.brand_warning };
  if (status.recountPending) return { text: 'Két đang chờ đếm lại', icon: 'refresh', color: theme.brand_warning };
  if (status.lowFloat) return { text: 'Két sắp hết tiền thối', icon: 'cash', color: theme.brand_warning };
  return { text: 'Két sẵn sàng', icon: 'done', color: theme.brand_success };
}

export default function SelectStationScreen() {
  const theme = useAppTheme();
  const { user, loading: authLoading, logout } = useAuth();
  const { stations, selectedStation, loading, error, refresh, selectStation } = useStation();
  const [drawers, setDrawers] = useState<Record<string, DrawerStatus>>({});

  // Trạng thái két từng quầy: tải song song, quầy nào lỗi chỉ báo lỗi ở thẻ của quầy đó.
  useEffect(() => {
    let cancelled = false;
    setDrawers({});
    for (const station of stations) {
      getCashDrawer(station.id)
        .then((load) => {
          if (!cancelled) setDrawers((prev) => ({ ...prev, [station.id]: load }));
        })
        .catch(() => {
          if (!cancelled) setDrawers((prev) => ({ ...prev, [station.id]: null }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [stations]);

  if (authLoading) return null;
  if (user?.role !== 'CASHIER') return <Redirect href="/login" />;

  const openStation = async (station: (typeof stations)[number]) => {
    await selectStation(station);
    router.replace('/(cashier)/pos');
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.fill_body }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.heading}>
          <View style={styles.headingText}>
            <Txt variant="display">Chọn quầy làm việc</Txt>
            <Txt variant="body" muted>Mỗi ca thu ngân phải gắn với đúng quầy và máy in hóa đơn.</Txt>
          </View>
          <Btn label="Đăng xuất" onPress={() => void logout()} />
        </View>
        {loading ? <Spinner color={theme.brand_primary} /> : null}
        {error ? (
          <View style={[styles.notice, { backgroundColor: theme.fill_base, borderColor: theme.brand_error }]}>
            <Txt color={theme.brand_error}>{error}</Txt>
            <Btn label="Thử lại" onPress={() => void refresh()} />
          </View>
        ) : null}
        {!loading && !error && stations.length === 0 ? (
          <View style={[styles.notice, { backgroundColor: theme.fill_base, borderColor: theme.border_color_thin }]}>
            <Txt variant="h2">Chưa có quầy hoạt động</Txt>
            <Txt muted>Quản lý cần tạo và kích hoạt quầy trước khi bắt đầu bán hàng.</Txt>
            <Btn label="Tải lại" onPress={() => void refresh()} />
          </View>
        ) : null}
        <View style={styles.grid}>
          {stations.map((station) => {
            const drawer = drawerStatusLine(drawers[station.id], theme);
            return (
            <Pressable
              key={station.id}
              accessibilityRole="button"
              onPress={() => void openStation(station)}
              style={({ pressed }) => [styles.station, {
                backgroundColor: theme.fill_base,
                borderColor: selectedStation?.id === station.id ? theme.brand_primary : theme.border_color_thin,
                opacity: pressed ? 0.75 : 1,
              }]}>
              <View style={[styles.stationIcon, { borderColor: theme.border_color_base }]}>
                <Icon name="station" size={22} color={theme.color_text_base} />
              </View>
              <View style={styles.stationText}>
                <Txt variant="h2">{station.name}</Txt>
                <View style={[styles.drawerLine, !drawer.color && styles.drawerLineMuted]}>
                  <Icon name={drawer.icon} size={14} color={drawer.color ?? theme.color_text_base} />
                  <Txt variant="caption" color={drawer.color} style={styles.drawerText}>
                    {drawer.text}
                  </Txt>
                </View>
              </View>
            </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { width: '100%', maxWidth: 960, alignSelf: 'center', padding: 32, gap: 24 },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 16 },
  headingText: { flex: 1, gap: 6 },
  notice: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 20, gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  station: { width: 260, borderWidth: 2, borderRadius: 8, padding: 20, flexDirection: 'row', alignItems: 'center', gap: 14 },
  stationIcon: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stationText: { flex: 1, gap: 2 },
  drawerLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  drawerLineMuted: { opacity: 0.6 },
  drawerText: { flexShrink: 1 },
});

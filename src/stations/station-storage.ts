import AsyncStorage from '@react-native-async-storage/async-storage';

/** Quầy thu ngân đã chọn trên máy này, lưu theo chi nhánh. */
export const stationStorageKey = (branchId: string) => `smartfnb.station.${branchId}`;

/** Đọc được cả ngoài `StationProvider` (vd. lúc đăng xuất trong `AuthProvider`). */
export const savedStationId = (branchId: string) => AsyncStorage.getItem(stationStorageKey(branchId));

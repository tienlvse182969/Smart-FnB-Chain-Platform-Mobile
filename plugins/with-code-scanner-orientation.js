const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

/**
 * expo-dev-launcher (expo-dev-client) kéo theo Google Code Scanner, có Activity quét mã khoá chiều dọc
 * (`screenOrientation="PORTRAIT"`). Play Console cảnh báo hạn chế hướng màn hình cho máy tính bảng/máy gập
 * (Android 16 bỏ qua hạn chế này). App không dùng màn hình này; ghi đè khai báo để gỡ thuộc tính khi gộp manifest.
 */
const ACTIVITY = 'com.google.mlkit.vision.codescanner.internal.GmsBarcodeScanningDelegateActivity';
const ATTRIBUTE = 'android:screenOrientation';

module.exports = function withCodeScannerOrientation(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] ?? 'http://schemas.android.com/tools';

    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    application.activity = application.activity ?? [];
    let activity = application.activity.find((item) => item.$['android:name'] === ACTIVITY);
    if (!activity) {
      activity = { $: { 'android:name': ACTIVITY } };
      application.activity.push(activity);
    }

    const removed = new Set(
      (activity.$['tools:remove'] ?? '')
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean),
    );
    removed.add(ATTRIBUTE);
    activity.$['tools:remove'] = [...removed].join(',');
    return cfg;
  });
};

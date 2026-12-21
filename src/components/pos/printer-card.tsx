import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { Spinner } from '@/src/components/ui/spinner';

import { AppModal } from '@/src/components/ui/app-modal';
import { Btn } from '@/src/components/ui/button';
import { Segmented } from '@/src/components/ui/segmented';
import { SettingsActions, SettingsGroup, SettingsRow } from '@/src/components/ui/settings-list';
import { toast } from '@/src/components/ui/toast';
import { Txt } from '@/src/components/ui/txt';
import {
  BUILTIN_ADDRESS,
  clearPrinterConfig,
  loadPrinterConfig,
  savePrinterConfig,
  toPrintFailure,
  type PrinterConfig,
  type PrinterDevice,
  type PrinterTransport,
  type PrintFailure,
  type PrintMode,
} from '@/src/services/printer/printer-core';
import { getBuiltInPrinterName, requestUsbPermission } from '@/src/services/printer/native-transport';
import { printTestPage } from '@/src/services/printer/print-service';
import { listPrinters } from '@/src/services/printer/transport';
import { useAppTheme } from '@/src/theme/use-theme';
import { PrintErrorDialog } from './print-error-dialog';

/**
 * Các dòng "Máy in hóa đơn" (trong nhóm Quầy làm việc ở Tài khoản thu ngân):
 * chọn máy in (Bluetooth / USB / tích hợp), kiểu chữ, in thử.
 */
export function PrinterCard() {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const [config, setConfig] = useState<PrinterConfig | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [transport, setTransport] = useState<PrinterTransport>('BLUETOOTH');
  const [devices, setDevices] = useState<PrinterDevice[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testFailure, setTestFailure] = useState<PrintFailure | null>(null);

  useEffect(() => {
    void loadPrinterConfig().then(setConfig);
  }, []);

  const loadDevices = useCallback(
    async (next: PrinterTransport) => {
      setTransport(next);
      setDevices(null);
      setLoadError(null);
      try {
        if (next === 'BUILTIN') {
          const name = await getBuiltInPrinterName();
          setDevices(name ? [{ address: BUILTIN_ADDRESS, name }] : []);
        } else {
          setDevices(await listPrinters(next));
        }
      } catch (failure) {
        setDevices([]);
        setLoadError(failure instanceof Error && failure.message ? failure.message : t('printer.loadFailed'));
      }
    },
    [t],
  );

  const openPicker = useCallback(() => {
    setPickerOpen(true);
    void loadDevices(config?.transport ?? 'BLUETOOTH');
  }, [config?.transport, loadDevices]);

  const choose = async (device: PrinterDevice) => {
    if (transport === 'USB') {
      // Xin quyền ngay bây giờ để lúc thanh toán không bị hộp thoại hệ thống chen ngang.
      try {
        await requestUsbPermission(device.address);
      } catch (failure) {
        toast.fail(failure instanceof Error ? failure.message : t('printer.loadFailed'), 3, undefined, false);
        return;
      }
    }
    const next: PrinterConfig = {
      transport,
      address: device.address,
      name: device.name,
      printMode: config?.printMode ?? 'image',
    };
    await savePrinterConfig(next);
    setConfig(next);
    setPickerOpen(false);
  };

  const changeMode = async (printMode: PrintMode) => {
    if (!config) return;
    const next = { ...config, printMode };
    await savePrinterConfig(next);
    setConfig(next);
  };

  const remove = async () => {
    await clearPrinterConfig();
    setConfig(null);
  };

  const testPrint = async () => {
    if (!config || testing) return;
    setTesting(true);
    try {
      await printTestPage(config);
      toast.success(t('printer.testPrinted'), 1.5, undefined, false);
    } catch (failure) {
      setTestFailure(toPrintFailure(failure));
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <SettingsGroup>
        <SettingsRow
          icon="print"
          title={t('printer.section')}
          // trạng thái kết nối: máy nào, qua hình thức nào
          subtitle={
            !config
              ? t('printer.notConnected')
              : config.transport === 'BUILTIN'
                ? t('printer.connectedBuiltin', { name: config.name })
                : t('printer.connectedTo', {
                    name: config.name,
                    transport: t(`printer.transport.${config.transport}`),
                  })
          }
          // bấm cả dòng → mở hộp chọn máy in
          onPress={openPicker}
        />

        {config ? (
          <SettingsRow
            icon="receipt"
            title={t('printer.printMode')}
            subtitle={t(config.printMode === 'image' ? 'printer.modeImageHint' : 'printer.modeTextHint')}>
            <Segmented<PrintMode>
              value={config.printMode}
              onChange={(mode) => void changeMode(mode)}
              options={[
                { value: 'image', label: t('printer.modeImage') },
                { value: 'text', label: t('printer.modeText') },
              ]}
            />
          </SettingsRow>
        ) : null}

        {config ? (
          <SettingsActions>
            <Btn label={t('printer.remove')} variant="plain" size="sm" onPress={() => void remove()} />
            <Btn
              label={t('printer.testPrint')}
              icon="print"
              variant="ghost"
              size="sm"
              loading={testing}
              onPress={() => void testPrint()}
            />
          </SettingsActions>
        ) : null}
      </SettingsGroup>

      <PrintErrorDialog
        failure={testFailure}
        onClose={() => setTestFailure(null)}
        onRetry={() => {
          setTestFailure(null);
          void testPrint();
        }}
      />

      <AppModal
        visible={pickerOpen}
        title={t('printer.pickTitle')}
        icon="print"
        onClose={() => setPickerOpen(false)}
        maxWidth={460}
        actions={[{ text: t('common.close'), onPress: () => setPickerOpen(false) }]}>
        <Segmented<PrinterTransport>
          value={transport}
          onChange={(next) => void loadDevices(next)}
          options={[
            { value: 'BLUETOOTH', label: t('printer.transport.BLUETOOTH') },
            { value: 'USB', label: t('printer.transport.USB') },
            { value: 'BUILTIN', label: t('printer.transport.BUILTIN') },
          ]}
          style={styles.transports}
        />
        <ScrollView style={styles.list}>
          {devices === null ? (
            <Spinner color={theme.brand_primary} />
          ) : devices.length === 0 ? (
            <Txt variant="caption" muted>
              {loadError ?? t(`printer.pickEmpty.${transport}`)}
            </Txt>
          ) : (
            devices.map((device) => (
              <Pressable
                key={device.address}
                onPress={() => void choose(device)}
                style={({ pressed }) => [
                  styles.device,
                  { borderBottomColor: theme.border_color_thin },
                  pressed && { opacity: 0.55 },
                ]}>
                <Txt variant="body">{device.name}</Txt>
                {transport === 'BUILTIN' ? null : (
                  <Txt variant="tiny" muted>
                    {device.address}
                  </Txt>
                )}
              </Pressable>
            ))
          )}
        </ScrollView>
      </AppModal>
    </>
  );
}

const styles = StyleSheet.create({
  transports: { flexWrap: 'wrap', marginBottom: 8 },
  list: { maxHeight: 360 },
  device: { paddingVertical: 12, gap: 2, borderBottomWidth: StyleSheet.hairlineWidth },
});

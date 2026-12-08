import { Switch } from '@ant-design/react-native';
import { useTranslation } from 'react-i18next';

import { SettingsGroup, SettingsRow } from '@/src/components/ui/settings-list';
import { isPairingMock } from '@/src/services/display-pairing-api';
import { useCustomerDisplay } from '@/src/stations/customer-display-context';

const DANGER = '#C0392B';

/** Các dòng "Màn hình phía khách" (trong nhóm Quầy làm việc ở Tài khoản thu ngân): trạng thái ghép + nút ghép. */
export function CustomerDisplayCard() {
  const { t } = useTranslation();
  const { link, openPairing, simulateDisconnected, setSimulateDisconnected } = useCustomerDisplay();

  const paired = link.status === 'connected' || link.status === 'disconnected';
  const status = t(`customerDisplay.status.${link.status}`);

  return (
    <SettingsGroup>
      {/* chỉ hiện trạng thái ghép; quầy đã có ở dòng quầy phía trên */}
      <SettingsRow
        icon="cast"
        tileColor={link.status === 'disconnected' ? DANGER : undefined}
        title={t('customerDisplay.pairCta')}
        subtitle={status}
        subtitleColor={link.status === 'disconnected' ? DANGER : undefined}
        // bấm cả dòng → mở thẳng hộp nhập mã 6 số
        onPress={openPairing}
        disabled={link.status === 'loading'}
      />

      {paired && isPairingMock ? (
        <SettingsRow
          icon="cast"
          title={t('customerDisplay.simulateDisconnect')}
          subtitle={t('customerDisplay.simulateDisconnectHint')}
          trailing={<Switch checked={simulateDisconnected} onChange={setSimulateDisconnected} />}
        />
      ) : null}
    </SettingsGroup>
  );
}

import { Switch } from '@ant-design/react-native';
import { useTranslation } from 'react-i18next';

import {
  setNewOrderSoundEnabled,
  useNewOrderSoundEnabled,
  useNewOrderSoundPlayer,
} from '@/src/services/new-order-sound';
import { SettingsRow } from '../ui/settings-list';

/** Dòng cài đặt ở màn hình Tài khoản của pha chế: bật/tắt âm báo món mới. Bật lên thì phát thử một lần. */
export function NewOrderSoundSetting() {
  const { t } = useTranslation();
  const enabled = useNewOrderSoundEnabled();
  const play = useNewOrderSoundPlayer();

  return (
    <SettingsRow
      icon={enabled ? 'bell' : 'bellOff'}
      title={t('account.newOrderSound.label')}
      subtitle={t('account.newOrderSound.description')}
      trailing={
        <Switch
          checked={enabled}
          onChange={(value) => {
            setNewOrderSoundEnabled(value);
            if (value) play();
          }}
        />
      }
    />
  );
}

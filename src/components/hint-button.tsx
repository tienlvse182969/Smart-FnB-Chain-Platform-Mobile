import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { AppModal } from '@/src/components/ui/app-modal';
import { Icon } from '@/src/components/ui/icon';
import { Txt } from '@/src/components/ui/txt';

const keyOf = (id: string) => `hint.dismissed.${id}`;

/**
 * Icon "i" mở hộp thoại ghi chú. `autoOpen`: tự mở một lần khi màn được mở (mỗi lần mở app),
 * trừ khi người dùng đã bấm "Không hiện lại" (nhớ trên máy). Icon luôn còn đó để đọc lại.
 */
export function HintButton({
  id,
  title,
  message,
  autoOpen = false,
  color,
  style,
}: {
  id: string;
  title: string;
  message: string;
  autoOpen?: boolean;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // chỉ tự mở một lần cho mỗi lần màn được dựng, không mở lại mỗi lần quay về tab
  const [autoChecked, setAutoChecked] = useState(false);

  useEffect(() => {
    if (!autoOpen || autoChecked) return;
    setAutoChecked(true);
    AsyncStorage.getItem(keyOf(id))
      .then((value) => {
        if (value !== '1') setOpen(true);
      })
      .catch(() => setOpen(true));
  }, [autoOpen, autoChecked, id]);

  const neverAgain = () => {
    setOpen(false);
    AsyncStorage.setItem(keyOf(id), '1').catch(() => undefined);
  };

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={title}
        style={({ pressed }) => [styles.trigger, pressed && styles.pressed, style]}>
        <Icon name="info" size={20} color={color} />
      </Pressable>
      <AppModal
        visible={open}
        title={title}
        icon="info"
        maxWidth={440}
        onClose={() => setOpen(false)}
        actions={[
          { text: t('common.dontShowAgain'), onPress: neverAgain },
          { text: t('common.gotIt'), primary: true, onPress: () => setOpen(false) },
        ]}>
        <Txt variant="body" style={styles.message}>
          {message}
        </Txt>
      </AppModal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { padding: 2 },
  pressed: { opacity: 0.6 },
  message: { textAlign: 'center' },
});

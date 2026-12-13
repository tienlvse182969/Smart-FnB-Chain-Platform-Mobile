import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppModal } from '@/src/components/ui/app-modal';
import { Field } from '@/src/components/ui/field';
import { Txt } from '@/src/components/ui/txt';
import type { DrawerCount } from '@/src/data/cash-drawer';
import { dateTimeAt } from '@/src/data/format';
import { DANGER, signedVnd } from './bits';

/** Thu ngân gửi giải trình cho một lần chốt két bị lệch; quản lý quyết định cách xử lý trên web. */
export function ExplainDialog({
  count,
  submitting,
  onClose,
  onSubmit,
}: {
  count: DrawerCount | null;
  submitting?: boolean;
  onClose: () => void;
  onSubmit: (count: DrawerCount, explanation: string) => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    if (count) {
      setText('');
      setError(false);
    }
  }, [count]);

  const submit = () => {
    if (!count) return;
    if (text.trim().length < 5) return setError(true);
    onSubmit(count, text.trim());
  };

  return (
    <AppModal
      visible={!!count}
      title={t('cashDrawer.explainTitle')}
      icon="edit"
      onClose={onClose}
      actions={[
        { text: t('common.cancel'), onPress: onClose },
        { text: t('cashDrawer.explainSend'), icon: 'send', primary: true, loading: submitting, disabled: submitting, onPress: submit },
      ]}>
      {count ? (
        <Txt variant="body">
          {t('cashDrawer.explainHint', { at: dateTimeAt(count.countedAt), amount: signedVnd(count.variance) })}
        </Txt>
      ) : null}
      <Field
        value={text}
        onChangeText={(value) => {
          setText(value);
          setError(false);
        }}
        placeholder={t('cashDrawer.explainPlaceholder')}
        maxLength={300}
      />
      {error ? (
        <Txt variant="caption" color={DANGER}>
          {t('cashDrawer.explainRequired')}
        </Txt>
      ) : null}
    </AppModal>
  );
}

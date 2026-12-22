import { Switch } from '@ant-design/react-native';
import { useTranslation } from 'react-i18next';
// Image của React Native, không dùng expo-image — xem lý do ở MenuItemCard (blur của AppModal).
import { Image, StyleSheet, View } from 'react-native';

import type { MenuCardToggle } from '@/src/components/pos/menu-item-card';
import { isNewMenuItem } from '@/src/data/order-utils';
import type { MenuItem } from '@/src/data/types';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { Icon } from '../ui/icon';
import { Txt } from '../ui/txt';

/**
 * Một dòng của màn Kiểm tra món ở dạng danh sách: cùng dữ liệu và công tắc với thẻ lưới
 * (`MenuItemCard` chế độ toggle), nhưng ảnh nhỏ bên trái, công tắc bên phải để dò nhanh cả menu.
 */
export function MenuToggleRow({
  item,
  available,
  subtitle,
  toggle,
  hideImage = false,
}: {
  item: MenuItem;
  available: boolean;
  /** danh mục của món, hoặc tên nhóm tuỳ chọn của topping */
  subtitle?: string;
  toggle: MenuCardToggle;
  /** topping / tuỳ chọn không có ảnh */
  hideImage?: boolean;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const isNew = isNewMenuItem(item);
  const statusText = toggle.checked ? t('baristaMenu.available') : (toggle.badge ?? t('baristaMenu.unavailable'));

  return (
    <View style={[styles.row, { backgroundColor: theme.fill_base, borderColor: theme.border_color_thin }]}>
      {hideImage ? null : item.image ? (
        <Image
          source={{ uri: item.image }}
          style={[styles.thumb, { backgroundColor: theme.fill_body }, !available && styles.thumbOff]}
          resizeMode="cover"
          // Ảnh menu là ảnh gốc upload (tới 5MB): giải nén theo kích thước ô thay vì full-size.
          resizeMethod="resize"
          fadeDuration={150}
        />
      ) : (
        <View style={[styles.thumb, styles.placeholder, { backgroundColor: theme.fill_body }, !available && styles.thumbOff]}>
          <Icon name="brand" size={22} color={theme.color_text_caption} strokeWidth={1.4} />
        </View>
      )}

      <View style={styles.info}>
        {/* Badge "Mới" là chữ lồng trong cùng dòng tên (không phải View đứng cạnh): ô tên ôm khít chữ
            hay bị Android đo hụt vài pixel làm tên ngắn cũng rớt dòng, còn chữ lồng thì cùng một lần đo. */}
        <Txt variant="title" numberOfLines={2}>
          {item.name}
          {isNew ? (
            <>
              {'  '}
              <Txt
                variant="caption"
                color={theme.brand_on_primary}
                style={[styles.newBadgeText, { backgroundColor: theme.brand_primary }]}>
                {` ${t('pos.newItem')} `}
              </Txt>
            </>
          ) : null}
        </Txt>
        {subtitle ? (
          <Txt variant="caption" muted numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
        {toggle.note && !toggle.hidden ? (
          <Txt variant="tiny" color={toggle.noteColor ?? theme.color_text_caption} numberOfLines={2}>
            {toggle.note}
          </Txt>
        ) : null}
      </View>

      {toggle.hidden ? (
        // ngừng kinh doanh: chi nhánh không bật lại được → chỉ hiện nhãn, không có công tắc
        <View style={[styles.offBadge, { backgroundColor: theme.fill_mask }]}>
          <Txt variant="caption" color={theme.color_text_base_inverse}>
            {statusText}
          </Txt>
        </View>
      ) : (
        <View style={styles.toggle}>
          <Txt
            variant="label"
            numberOfLines={1}
            style={styles.toggleLabel}
            color={toggle.checked ? theme.brand_success : theme.brand_error}>
            {statusText}
          </Txt>
          <Switch
            checked={toggle.checked}
            disabled={toggle.disabled}
            loading={toggle.loading}
            onChange={toggle.onChange}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 72,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
  },
  thumb: { width: 56, height: 56, borderRadius: 8 },
  thumbOff: { opacity: 0.45 },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, gap: 2 },
  newBadgeText: { fontFamily: fontFamily.bold },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  toggleLabel: { textAlign: 'right' },
  offBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 },
});

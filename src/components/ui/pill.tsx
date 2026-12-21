import { Tag } from '@ant-design/react-native';
import type { TagStyle } from '@ant-design/react-native/lib/tag/style';
import { Text, View } from 'react-native';

import { Icon, type IconName } from '@/src/components/ui/icon';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';

/** Chip lọc chọn/không chọn — dựng trên antd `Tag`, override style cho monochrome. Có `icon` thì icon nằm trước chữ. */
export function Pill({
  label,
  icon,
  selected,
  onPress,
}: {
  label: string;
  icon?: IconName;
  selected?: boolean;
  onPress?: () => void;
}) {
  const theme = useAppTheme();

  const styles: Partial<TagStyle> = {
    wrap: { height: 32, paddingHorizontal: 12, paddingVertical: 0, borderRadius: 8, borderWidth: 1 },
    text: { fontFamily: fontFamily.regular, fontSize: 13 },
    normalWrap: { backgroundColor: 'transparent', borderColor: theme.border_color_base },
    normalText: { color: theme.color_text_base },
    activeWrap: { backgroundColor: theme.brand_primary, borderColor: theme.brand_primary },
    activeText: { color: theme.brand_on_primary },
  };
  const color = selected ? theme.brand_on_primary : theme.color_text_base;

  return (
    <Tag selected={selected} onChange={() => onPress?.()} styles={styles}>
      {icon ? (
        // antd Tag vẽ thẳng phần tử con (không bọc Text) → tự dựng hàng icon + chữ, cùng font/màu như chữ thường
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name={icon} size={15} color={color} />
          <Text style={{ fontFamily: fontFamily.regular, fontSize: 13, color }}>{label}</Text>
        </View>
      ) : (
        label
      )}
    </Tag>
  );
}

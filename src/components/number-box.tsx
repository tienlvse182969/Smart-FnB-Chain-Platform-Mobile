import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { Txt } from '@/src/components/ui/txt';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';

/**
 * Ô số đóng khung, nhãn nhỏ viết hoa phía trên ("ĐƠN", "BÀN") và số lớn phía dưới — cùng kiểu ô số ở cột
 * "Sẵn sàng nhận" của hàng đợi pha chế. Dùng cho số đơn / số bàn ở lịch sử đơn và chi tiết đơn.
 */
export function NumberBox({
  label,
  value,
  valueStyle,
}: {
  label: string;
  value: string | number;
  /** vd. chữ "Đã huỷ" đỏ, nhỏ hơn thay cho số */
  valueStyle?: StyleProp<TextStyle>;
}) {
  const theme = useAppTheme();
  return (
    <View style={[styles.box, { borderColor: theme.border_color_base }]}>
      <Txt variant="tiny" muted style={styles.label}>
        {label}
      </Txt>
      <Txt style={[styles.value, valueStyle]} numberOfLines={1}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    minWidth: 64,
    height: 56,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  label: { textTransform: 'uppercase', lineHeight: 14 },
  value: { fontFamily: fontFamily.black, fontSize: 22, lineHeight: 26 },
});

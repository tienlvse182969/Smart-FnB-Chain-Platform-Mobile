import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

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
  compact,
  style,
}: {
  label: string;
  value: string | number;
  /** vd. chữ "Đã huỷ" đỏ, nhỏ hơn thay cho số */
  valueStyle?: StyleProp<TextStyle>;
  /** bản nhỏ cao bằng icon tròn 36px, vd. dòng thu đơn ở màn két tiền */
  compact?: boolean;
  /** ghi đè khung ô, vd. cao bằng nút "Xong" trên thẻ mẻ pha chế */
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useAppTheme();
  return (
    <View style={[styles.box, compact && styles.boxCompact, { borderColor: theme.border_color_base }, style]}>
      <Txt variant="tiny" muted style={[styles.label, compact && styles.labelCompact]}>
        {label}
      </Txt>
      <Txt style={[styles.value, compact && styles.valueCompact, valueStyle]} numberOfLines={1}>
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
  boxCompact: { minWidth: 40, height: 36, borderRadius: 6, paddingHorizontal: 5 },
  labelCompact: { fontSize: 8, lineHeight: 10 },
  valueCompact: { fontSize: 14, lineHeight: 17 },
});

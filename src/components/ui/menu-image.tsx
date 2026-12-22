import { useEffect, useState } from 'react';
// Cố ý dùng Image của React Native (Fresco), KHÔNG dùng expo-image: Glide của expo-image mặc định tạo
// hardware bitmap, mà ảnh chụp màn hình cho nền kính mờ của AppModal (react-native-view-shot) vẽ bằng
// software canvas → hardware bitmap làm lần chụp thất bại trên Android (dialog mất blur).
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useAppTheme } from '@/src/theme/use-theme';
import { Spinner } from './spinner';

/** Ảnh đã có trong cache hiện gần như ngay → chờ một nhịp rồi mới hiện vòng quay để khỏi nháy khi cuộn. */
const SPINNER_DELAY_MS = 150;

type MenuImageProps = {
  uri: string;
  /** kích thước, bo góc, độ mờ của ô ảnh */
  style?: StyleProp<ViewStyle>;
  spinnerSize?: 'small' | 'default';
};

/** Ảnh món, hiện vòng quay giữa ô trong lúc ảnh đang tải; tải xong hoặc lỗi thì vòng quay tắt. */
export function MenuImage(props: MenuImageProps) {
  // key theo uri: đổi ảnh thì bắt đầu lại trạng thái đang tải
  return <MenuImageContent key={props.uri} {...props} />;
}

function MenuImageContent({ uri, style, spinnerSize = 'default' }: MenuImageProps) {
  const theme = useAppTheme();
  const [loading, setLoading] = useState(true);
  const [delayPassed, setDelayPassed] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDelayPassed(true), SPINNER_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View style={[styles.box, { backgroundColor: theme.fill_body }, style]}>
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        // Ảnh menu là ảnh gốc upload (tới 5MB): giải nén theo kích thước ô thay vì full-size.
        resizeMethod="resize"
        fadeDuration={150}
        onLoadEnd={() => setLoading(false)}
      />
      {loading && delayPassed ? (
        <View pointerEvents="none" style={styles.spinner}>
          <Spinner size={spinnerSize} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden' },
  spinner: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});

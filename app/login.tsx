import type InputItem from '@ant-design/react-native/lib/input-item';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, ImageBackground, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { ForgotPasswordForm } from '@/src/components/auth/forgot-password-form';
import { forgetAccount, loadRecentAccounts, rememberAccount, type RecentAccount } from '@/src/auth/recent-accounts';
import { Btn } from '@/src/components/ui/button';
import { Field } from '@/src/components/ui/field';
import { measureWindowRect } from '@/src/components/ui/glass/backdrop-snapshot';
import { GlassLayer } from '@/src/components/ui/glass/glass-layer';
import type { WindowRect } from '@/src/components/ui/glass/types';
import { Icon } from '@/src/components/ui/icon';
import { Txt } from '@/src/components/ui/txt';
import { useStore } from '@/src/data/store';
import { APP_VERSION } from '@/src/lib/app-version';
import { openPrivacyPolicy } from '@/src/lib/legal-links';
import { ApiError } from '@/src/services/auth-types';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';

const LOGIN_BACKGROUND = require('@/assets/images/login-background.jpg');

const AVATAR_COLORS =['#1677ff', '#52a41a', '#fa8c16', '#eb2f96', '#722ed1', '#13a8a8'];

const initialsOf = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
};

const colorOf = (email: string) => {
  let hash = 0;
  for (const ch of email) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
};

function Avatar({ account, size }: { account: RecentAccount; size: number }) {
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: colorOf(account.email) }]}>
      <Txt variant="title" color="#ffffff" style={{ fontSize: size * 0.38, lineHeight: size * 0.5 }}>{initialsOf(account.name)}</Txt>
    </View>
  );
}

export default function LoginScreen() {
  const theme = useAppTheme();
  const { login } = useAuth();
  const { checkIn } = useStore();
  const [accounts, setAccounts] = useState<RecentAccount[]>([]);
  const [selected, setSelected] = useState<RecentAccount | null>(null);
  // 'pick': chọn avatar — 'manual': nhập email + mật khẩu
  const [mode, setMode] = useState<'pick' | 'manual'>('manual');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const passwordRef = useRef<InputItem>(null);
  const scrollRef = useRef<ScrollView>(null);
  const passwordBoxRef = useRef<View>(null);
  const scrollY = useRef(0);
  // Bàn phím tablet cao che ô mật khẩu khi focus chuyển từ email xuống: chỉ cuộn đúng phần ô bị che (+ chút đệm), không cuộn hết.
  const revealPassword = () => {
    setTimeout(() => {
      const keyboardTop = Keyboard.metrics()?.screenY;
      if (keyboardTop === undefined) return;
      passwordBoxRef.current?.measureInWindow((_x, y, _w, height) => {
        const overflow = y + height + 96 - keyboardTop;
        if (overflow > 0) scrollRef.current?.scrollTo({ y: scrollY.current + overflow, animated: true });
      });
    }, 200);
  };
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Màn "Quên mật khẩu" chồng lên mode hiện tại — quay lại thì giữ nguyên tài khoản đang chọn.
  const [forgot, setForgot] = useState(false);

  // Kính mờ của thẻ đăng nhập: vẽ lại chính ảnh nền (đã blur) đúng phần nằm sau thẻ.
  const backgroundRef = useRef<View>(null);
  const cardRef = useRef<View>(null);
  const [backgroundRect, setBackgroundRect] = useState<WindowRect | null>(null);
  const [cardFrame, setCardFrame] = useState<Pick<WindowRect, 'x' | 'y'> | null>(null);
  const measureBackground = () => {
    if (backgroundRef.current) void measureWindowRect(backgroundRef.current).then(setBackgroundRect);
  };
  const measureCard = () => {
    if (cardRef.current) void measureWindowRect(cardRef.current).then(({ x, y }) => setCardFrame({ x, y }));
  };

  useEffect(() => {
    let active = true;
    void loadRecentAccounts().then((saved) => {
      if (!active || !saved.length) return;
      setAccounts(saved);
      setMode('pick');
    });
    return () => {
      active = false;
    };
  }, []);

  const choose = (account: RecentAccount) => {
    setSelected(account);
    setPassword('');
    setError(null);
  };

  const showPicker = () => {
    setSelected(null);
    setPassword('');
    setError(null);
    setMode('pick');
  };

  const showManual = () => {
    setSelected(null);
    setEmail('');
    setPassword('');
    setError(null);
    setMode('manual');
  };

  const openForgot = () => {
    setPassword('');
    setError(null);
    setForgot(true);
  };

  const remove = async (account: RecentAccount) => {
    const next = await forgetAccount(account.email);
    setAccounts(next);
    if (!next.length) setMode('manual');
  };

  const submit = async () => {
    const loginEmail = selected?.email ?? email;
    if (!loginEmail.trim() || !password) return setError(selected ? 'Vui lòng nhập mật khẩu' : 'Vui lòng nhập email và mật khẩu');
    setSubmitting(true);
    setError(null);
    try {
      const user = await login(loginEmail, password);
      const name = user.employee
        ? `${user.employee.firstName} ${user.employee.lastName}`.trim() || user.email
        : user.email;
      await rememberAccount({ email: user.email, name, role: user.role });
      if (user.role === 'CASHIER') {
        checkIn('Thu ngân', { id: user.id, name });
        router.replace('/select-station');
      } else {
        checkIn('Pha chế', { id: user.id, name });
        router.replace('/(barista)/queue');
      }
    } catch (reason) {
      setError(reason instanceof ApiError && reason.status === 401 ? (selected ? 'Mật khẩu không đúng' : 'Email hoặc mật khẩu không đúng') : reason instanceof Error ? reason.message : 'Không thể đăng nhập');
    } finally {
      setSubmitting(false);
    }
  };

  const roleLabel = (role: RecentAccount['role']) => (role === 'CASHIER' ? 'Thu ngân' : 'Bếp & pha chế');

  return (
    <ImageBackground source={LOGIN_BACKGROUND} style={styles.safe} imageStyle={styles.backgroundImage} resizeMode="cover">
    <View ref={backgroundRef} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={measureBackground} />
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.center}
          keyboardShouldPersistTaps="handled"
          onScroll={(event) => {
            scrollY.current = event.nativeEvent.contentOffset.y;
            measureCard();
          }}
          scrollEventThrottle={32}>
          <View ref={cardRef} collapsable={false} style={styles.card} onLayout={measureCard}>
            <GlassLayer frame={cardFrame} source={LOGIN_BACKGROUND} sourceRect={backgroundRect} blur={20} veil="rgba(255,255,255,0.6)" />
            <Image source={require('@/assets/logo/logo1.png')} style={styles.logo} resizeMode="contain" />
            <Txt variant="title" style={styles.title}>{forgot ? 'Quên mật khẩu' : 'Đăng nhập nhân viên'}</Txt>

            {forgot ? (
              <ForgotPasswordForm initialEmail={selected?.email ?? email} onBack={() => setForgot(false)} />
            ) : mode === 'pick' && !selected ? (
              <>
                <Txt variant="body" muted style={styles.subtitle}>Chọn tài khoản để đăng nhập</Txt>
                <View style={styles.accounts}>
                  {accounts.map((account) => (
                    <View key={account.email} style={styles.accountWrap}>
                      <Pressable accessibilityRole="button" accessibilityLabel={account.name} onPress={() => choose(account)} style={styles.account}>
                        <Avatar account={account} size={64} />
                        <Txt variant="bodyStrong" numberOfLines={1} style={styles.accountName}>{account.name}</Txt>
                        <Txt variant="caption" muted>{roleLabel(account.role)}</Txt>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Xoá ${account.name} khỏi danh sách`}
                        hitSlop={8}
                        onPress={() => void remove(account)}
                        style={[styles.removeBadge, { backgroundColor: theme.fill_body, borderColor: theme.border_color_base }]}>
                        <Icon name="close" size={12} color={theme.color_text_caption} />
                      </Pressable>
                    </View>
                  ))}
                </View>
                <Btn label="Dùng tài khoản khác" icon="user" variant="ghost" block onPress={showManual} />
              </>
            ) : selected ? (
              <>
                <View style={styles.selected}>
                  <Avatar account={selected} size={72} />
                  <Txt variant="bodyStrong" style={styles.selectedText}>{selected.name}</Txt>
                  <Txt variant="caption" muted style={styles.selectedText}>{selected.email} · {roleLabel(selected.role)}</Txt>
                </View>
                <View ref={passwordBoxRef} collapsable={false}>
                  <Field label="Mật khẩu" value={password} onChangeText={setPassword} secureTextEntry autoFocus onFocus={revealPassword} returnKeyType="done" onSubmitEditing={() => void submit()} left={<Icon name="lock" size={17} color={theme.color_text_caption} />} />
                </View>
                {error ? <Txt variant="caption" color={theme.brand_error}>{error}</Txt> : null}
                <Btn label="Đăng nhập" icon="login" block loading={submitting} onPress={submit} />
                <Btn label="Quên mật khẩu?" variant="plain" block onPress={openForgot} />
                <Btn label="Chọn tài khoản khác" variant="plain" block onPress={showPicker} />
              </>
            ) : (
              <>
                <Txt variant="body" muted style={styles.subtitle}>Dành cho Thu ngân và Pha chế</Txt>
                <Field
                  label="Email"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => passwordRef.current?.focus()}
                  left={<Icon name="user" size={17} color={theme.color_text_caption} />}
                />
                <View ref={passwordBoxRef} collapsable={false}>
                  <Field
                    inputRef={passwordRef}
                    onFocus={revealPassword}
                    label="Mật khẩu"
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    returnKeyType="done"
                    onSubmitEditing={() => void submit()}
                    left={<Icon name="lock" size={17} color={theme.color_text_caption} />}
                  />
                </View>
                {error ? <Txt variant="caption" color={theme.brand_error}>{error}</Txt> : null}
                <Btn label="Đăng nhập" icon="login" block loading={submitting} onPress={submit} />
                <Btn label="Quên mật khẩu?" variant="plain" block onPress={openForgot} />
                {accounts.length ? <Btn label="Chọn từ tài khoản đã đăng nhập" variant="plain" block onPress={showPicker} /> : null}
              </>
            )}
            <View style={styles.footer}>
              <Pressable accessibilityRole="link" hitSlop={8} onPress={() => void openPrivacyPolicy()} style={styles.privacy}>
                <Icon name="privacy" size={14} color={theme.color_text_caption} />
                <Txt variant="caption" muted style={styles.privacyText}>Chính sách quyền riêng tư</Txt>
              </Pressable>
              <Txt variant="tiny" muted style={styles.version}>Phiên bản {APP_VERSION}</Txt>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  // Web: không có width/height thì Image lấy kích thước gốc của ảnh (1280×853) → màn lớn hơn lộ nền trắng.
  backgroundImage: { width: '100%', height: '100%' },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    width: '100%',
    maxWidth: 440,
    padding: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.55)',
    borderRadius: 16,
    overflow: 'hidden',
    gap: 16,
  },
  logo: { width: 220, height: 90, alignSelf: 'center' },
  title: { textAlign: 'center', fontFamily: fontFamily.bold, fontSize: 20, lineHeight: 26 },
  subtitle: { textAlign: 'center', marginTop: -10 },
  accounts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16 },
  accountWrap: { width: 120 },
  account: { alignItems: 'center', gap: 4, paddingVertical: 8 },
  accountName: { maxWidth: 112, textAlign: 'center', marginTop: 4 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  removeBadge: { position: 'absolute', top: 4, right: 12, width: 20, height: 20, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  selected: { alignItems: 'center', gap: 4 },
  // Android: Text co theo nội dung đo được (alignItems: center) dễ bị đo hụt vài px với font tuỳ chỉnh
  // → chữ cuối của tên bị cắt. Cho Text chiếm đủ bề ngang thẻ rồi căn giữa bằng textAlign để không phụ thuộc số đo.
  selectedText: { alignSelf: 'stretch', textAlign: 'center' },
  footer: { alignItems: 'center', gap: 4, marginTop: -4 },
  privacy: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  // paddingRight: chừa dư bề ngang, tránh Android đo hụt làm mất chữ cuối ("tư").
  privacyText: { textDecorationLine: 'underline', paddingRight: 4 },
  version: { textAlign: 'center' },
});

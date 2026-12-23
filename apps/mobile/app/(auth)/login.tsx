import { loginSchema } from '@avara/shared-types';
import { colors, layout } from '@avara/ui-tokens';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/auth-context';

export default function ResidentLoginScreen() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async () => {
    setErrorMsg(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Periksa kembali email dan kata sandi.');
      return;
    }

    setSubmitting(true);
    try {
      await login(parsed.data.email, parsed.data.password);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Login gagal. Coba kembali.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.hero}>
            <Text style={styles.brandTag}>AVARA LIVING</Text>
            <Text style={styles.heroTitle}>Selamat Datang di AVARA Residence</Text>
            <Text style={styles.heroSub}>
              Akses unit, kontrol perangkat, dan layanan penghuni terintegrasi dalam satu aplikasi.
            </Text>
          </View>

          {errorMsg ? (
            <View style={styles.errorBanner} accessibilityRole="alert">
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          <View style={styles.form}>
            <Text style={styles.label}>Email Penghuni</Text>
            <TextInput
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              placeholder="nama@domain.id"
              placeholderTextColor={colors.neutral.textMuted}
              value={email}
              onChangeText={setEmail}
            />

            <Text style={styles.label}>Kata Sandi</Text>
            <TextInput
              style={styles.input}
              secureTextEntry
              placeholder="Masukkan kata sandi"
              placeholderTextColor={colors.neutral.textMuted}
              value={password}
              onChangeText={setPassword}
            />

            <Pressable
              accessibilityRole="button"
              disabled={submitting}
              onPress={handleLogin}
              style={({ pressed }) => [
                styles.primaryBtn,
                pressed && styles.pressed,
                submitting && styles.disabled,
              ]}
            >
              {submitting ? (
                <ActivityIndicator color={colors.neutral.surface} />
              ) : (
                <Text style={styles.primaryBtnText}>Masuk ke AVARA Living</Text>
              )}
            </Pressable>

            <Text style={styles.securityNote}>
              Kredensial sesi disimpan terenkripsi menggunakan Android Keystore / iOS Keychain.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.neutral.canvas },
  flex: { flex: 1 },
  container: { padding: layout.spacing.xl, gap: layout.spacing.lg },
  hero: {
    backgroundColor: colors.brand.navy900,
    borderRadius: layout.radius.lg,
    padding: layout.spacing.xl,
    gap: layout.spacing.sm,
  },
  brandTag: { color: colors.brand.gold100, fontSize: 12, fontWeight: '700', letterSpacing: 1.4 },
  heroTitle: { color: colors.neutral.surface, fontSize: 22, fontWeight: '700', lineHeight: 30 },
  heroSub: { color: '#CBD5E1', fontSize: 13, lineHeight: 19 },
  errorBanner: {
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: layout.spacing.md,
  },
  errorText: { color: colors.semantic.dangerText, fontSize: 13, fontWeight: '500' },
  form: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: layout.spacing.lg,
    gap: layout.spacing.sm,
  },
  label: { color: colors.neutral.textPrimary, fontSize: 13, fontWeight: '600', marginTop: 4 },
  input: {
    minHeight: layout.touchTargetMinPx,
    borderColor: colors.neutral.borderStrong,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    backgroundColor: colors.neutral.canvas,
    paddingHorizontal: layout.spacing.md,
    fontSize: 15,
    color: colors.neutral.textPrimary,
  },
  primaryBtn: {
    marginTop: layout.spacing.md,
    minHeight: layout.touchTargetMinPx,
    borderRadius: layout.radius.md,
    backgroundColor: colors.brand.navy900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: colors.neutral.surface, fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.88 },
  disabled: { opacity: 0.6 },
  securityNote: {
    marginTop: layout.spacing.sm,
    fontSize: 12,
    lineHeight: 17,
    color: colors.neutral.textMuted,
    textAlign: 'center',
  },
});

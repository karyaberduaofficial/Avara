import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { loginSchema } from '@avara/shared-types';
import { colors, layout } from '@avara/ui-tokens';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  ImageBackground,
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
import { mobileApiRequest } from '../../src/lib/api';

const HERO_RESIDENCE_IMG = require('../../assets/images/hero-residence.jpg');

interface DemoAccountOption {
  role: string;
  label: string;
  name: string;
  subtitle: string;
  email: string;
  audience: 'WEB' | 'MOBILE';
}

interface AppConfigDemoPayload {
  demoModeEnabled?: boolean;
  demoAccounts?: DemoAccountOption[];
}

export default function ResidentLoginScreen() {
  const { login, demoLogin } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoRoleBusy, setDemoRoleBusy] = useState<string | null>(null);
  const [demoTab, setDemoTab] = useState<'MOBILE' | 'WEB'>('MOBILE');

  const configQuery = useQuery({
    queryKey: ['mobile-public-app-config'],
    queryFn: () => mobileApiRequest<AppConfigDemoPayload>('/app-config', { auth: false }),
    retry: false,
  });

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

  const handleDemoLogin = async (role: string) => {
    setErrorMsg(null);
    setDemoRoleBusy(role);
    try {
      await demoLogin(role);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal masuk Mode Demo.');
    } finally {
      setDemoRoleBusy(null);
    }
  };

  const demoEnabled = Boolean(configQuery.data?.demoModeEnabled);
  const allDemoAccounts = configQuery.data?.demoAccounts ?? [];
  const filteredDemo = allDemoAccounts.filter((a) => a.audience === demoTab);

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          bounces={false}
        >
          {/* Architectural Luxury Hero Banner */}
          <ImageBackground source={HERO_RESIDENCE_IMG} style={styles.heroImage} resizeMode="cover">
            <View style={styles.heroScrim}>
              <View style={styles.brandRow}>
                <View style={styles.logoMark}>
                  <Ionicons name="business" size={20} color={colors.brand.gold500} />
                </View>
                <View>
                  <Text style={styles.brandTag}>AVARA LIVING</Text>
                  <Text style={styles.brandSub}>Smart Residential Ecosystem</Text>
                </View>
              </View>

              <View style={styles.heroCopy}>
                <Text style={styles.heroTitle}>Selamat Datang di Hunian Modern Anda</Text>
                <Text style={styles.heroSub}>
                  Akses pintu pintar, kendali ruangan, paket, dan layanan eksklusif AVARA Residence.
                </Text>
              </View>
            </View>
          </ImageBackground>

          {/* Elevated Warm Ivory Sign-In Card */}
          <View style={styles.formWrap}>
            <View style={styles.formCard}>
              <Text style={styles.cardOverline}>OTENTIKASI PENGHUNI</Text>
              <Text style={styles.cardTitle}>Masuk ke Akun Anda</Text>

              {errorMsg ? (
                <View style={styles.errorBanner} accessibilityRole="alert">
                  <Ionicons name="alert-circle" size={18} color={colors.semantic.dangerText} />
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Email Penghuni</Text>
                <View style={styles.inputRow}>
                  <Ionicons
                    name="mail-outline"
                    size={18}
                    color={colors.neutral.textMuted}
                    style={styles.inputIcon}
                  />
                  <TextInput
                    style={styles.input}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    placeholder="tenant.12a@avara-demo.id"
                    placeholderTextColor={colors.neutral.textMuted}
                    value={email}
                    onChangeText={setEmail}
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Kata Sandi</Text>
                <View style={styles.inputRow}>
                  <Ionicons
                    name="lock-closed-outline"
                    size={18}
                    color={colors.neutral.textMuted}
                    style={styles.inputIcon}
                  />
                  <TextInput
                    style={styles.input}
                    secureTextEntry={!showPassword}
                    placeholder="Masukkan kata sandi"
                    placeholderTextColor={colors.neutral.textMuted}
                    value={password}
                    onChangeText={setPassword}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    onPress={() => setShowPassword((v) => !v)}
                    style={styles.eyeBtn}
                  >
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={18}
                      color={colors.neutral.textMuted}
                    />
                  </Pressable>
                </View>
              </View>

              <Pressable
                accessibilityRole="button"
                disabled={submitting || Boolean(demoRoleBusy)}
                onPress={handleLogin}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed && styles.pressed,
                  (submitting || Boolean(demoRoleBusy)) && styles.disabled,
                ]}
              >
                {submitting ? (
                  <ActivityIndicator color={colors.neutral.surface} />
                ) : (
                  <View style={styles.btnInner}>
                    <Text style={styles.primaryBtnText}>Masuk ke AVARA Living</Text>
                    <Ionicons name="arrow-forward" size={18} color={colors.brand.gold200} />
                  </View>
                )}
              </Pressable>

              <View style={styles.securityFooter}>
                <Ionicons name="shield-checkmark" size={15} color={colors.brand.gold600} />
                <Text style={styles.securityNote}>
                  Sesi terenkripsi Android Keystore / iOS Keychain dengan rotasi refresh token.
                </Text>
              </View>
            </View>

            {/* Env-Gated Mode Demo — 1-Tap Login for ALL Roles on Mobile */}
            {demoEnabled && allDemoAccounts.length > 0 ? (
              <View style={styles.demoCard}>
                <View style={styles.demoHeaderRow}>
                  <View style={styles.demoTitleRow}>
                    <Ionicons name="sparkles" size={15} color={colors.brand.gold600} />
                    <Text style={styles.demoOverline}>MODE DEMO · MASUK 1-TAP</Text>
                  </View>
                  <View style={styles.demoToggle}>
                    <Pressable
                      onPress={() => setDemoTab('MOBILE')}
                      style={[styles.demoTabBtn, demoTab === 'MOBILE' && styles.demoTabActive]}
                    >
                      <Text
                        style={[
                          styles.demoTabText,
                          demoTab === 'MOBILE' && styles.demoTabTextActive,
                        ]}
                      >
                        Penghuni (3)
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setDemoTab('WEB')}
                      style={[styles.demoTabBtn, demoTab === 'WEB' && styles.demoTabActive]}
                    >
                      <Text
                        style={[styles.demoTabText, demoTab === 'WEB' && styles.demoTabTextActive]}
                      >
                        Staf (5)
                      </Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.demoList}>
                  {filteredDemo.map((acc) => {
                    const busy = demoRoleBusy === acc.role;
                    return (
                      <Pressable
                        key={acc.role}
                        accessibilityRole="button"
                        disabled={submitting || Boolean(demoRoleBusy)}
                        onPress={() => void handleDemoLogin(acc.role)}
                        style={({ pressed }) => [
                          styles.demoRoleBtn,
                          pressed && styles.pressed,
                          (submitting || Boolean(demoRoleBusy)) && styles.disabled,
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.demoRoleLabel}>
                            {busy ? 'Memasuki sesi...' : acc.label}
                          </Text>
                          <Text style={styles.demoRoleSub} numberOfLines={1}>
                            {acc.name} · {acc.subtitle}
                          </Text>
                        </View>
                        {busy ? (
                          <ActivityIndicator size="small" color={colors.brand.navy900} />
                        ) : (
                          <Ionicons name="arrow-forward-circle" size={22} color={colors.brand.gold600} />
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.neutral.canvas },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingBottom: 36 },
  heroImage: { width: '100%', height: 290 },
  heroScrim: {
    flex: 1,
    backgroundColor: 'rgba(9, 19, 37, 0.68)',
    paddingHorizontal: layout.spacing.xl,
    paddingTop: Platform.OS === 'ios' ? 54 : 38,
    paddingBottom: 42,
    justifyContent: 'space-between',
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoMark: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(15, 30, 54, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(197, 164, 109, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTag: { color: colors.brand.gold100, fontSize: 13, fontWeight: '800', letterSpacing: 2.2 },
  brandSub: { color: '#CBD5E1', fontSize: 11, fontWeight: '500', marginTop: 1 },
  heroCopy: { gap: 6 },
  heroTitle: { color: '#FFFFFF', fontSize: 23, fontWeight: '800', lineHeight: 30 },
  heroSub: { color: 'rgba(226, 232, 240, 0.9)', fontSize: 13, lineHeight: 19 },
  formWrap: { paddingHorizontal: layout.spacing.lg, marginTop: -24, gap: 14 },
  formCard: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.xl,
    padding: layout.spacing.xl,
    gap: 14,
    shadowColor: colors.brand.navy950,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 5,
  },
  cardOverline: {
    color: colors.brand.gold600,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  cardTitle: { color: colors.brand.navy900, fontSize: 20, fontWeight: '700', marginTop: -6 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: layout.spacing.md,
  },
  errorText: { flex: 1, color: colors.semantic.dangerText, fontSize: 12, fontWeight: '600' },
  fieldGroup: { gap: 6 },
  label: { color: colors.brand.navy900, fontSize: 12, fontWeight: '700' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    borderColor: colors.neutral.borderStrong,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    backgroundColor: colors.neutral.canvas,
    paddingHorizontal: 12,
  },
  inputIcon: { marginRight: 8 },
  input: {
    flex: 1,
    minHeight: 48,
    fontSize: 15,
    color: colors.neutral.textPrimary,
  },
  eyeBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    marginTop: 4,
    minHeight: 52,
    borderRadius: layout.radius.md,
    backgroundColor: colors.brand.navy900,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  btnInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  primaryBtnText: { color: colors.neutral.surface, fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.88 },
  disabled: { opacity: 0.6 },
  securityFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.neutral.border,
    paddingTop: 12,
    marginTop: 2,
  },
  securityNote: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
    color: colors.neutral.textMuted,
  },
  demoCard: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.brand.gold200,
    borderWidth: 1,
    borderRadius: layout.radius.xl,
    padding: 16,
    gap: 12,
  },
  demoHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  demoTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  demoOverline: {
    color: colors.brand.gold600,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  demoToggle: {
    flexDirection: 'row',
    backgroundColor: colors.neutral.canvas,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 2,
  },
  demoTabBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  demoTabActive: { backgroundColor: colors.brand.navy900 },
  demoTabText: { fontSize: 11, fontWeight: '700', color: colors.neutral.textSecondary },
  demoTabTextActive: { color: '#FFFFFF' },
  demoList: { gap: 8 },
  demoRoleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: layout.radius.md,
    borderWidth: 1,
    borderColor: colors.neutral.border,
    backgroundColor: colors.neutral.canvas,
  },
  demoRoleLabel: { color: colors.brand.navy900, fontSize: 13, fontWeight: '800' },
  demoRoleSub: { color: colors.neutral.textSecondary, fontSize: 11, marginTop: 1 },
});

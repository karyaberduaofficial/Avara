import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { loginSchema } from '@avara/shared-types';
import { colors, layout } from '@avara/ui-tokens';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ImageBackground,
  KeyboardAvoidingView,
  Linking,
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
const ANDROID_APK_DOWNLOAD_URL =
  'https://github.com/karyaberduaofficial/Avara/releases/latest/download/AVARA-Living.apk';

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
  demoPassword?: string | null;
  demoAccounts?: DemoAccountOption[];
}

interface BeforeInstallPromptEvent {
  preventDefault: () => void;
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface WebWindowEvents {
  addEventListener?: (name: string, cb: (event: unknown) => void) => void;
  removeEventListener?: (name: string, cb: (event: unknown) => void) => void;
}

export default function ResidentLoginScreen() {
  const { login, demoLogin } = useAuth();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filledNotice, setFilledNotice] = useState<string | null>(null);
  const [selectedAutoFillRole, setSelectedAutoFillRole] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoRoleBusy, setDemoRoleBusy] = useState<string | null>(null);
  const [demoTab, setDemoTab] = useState<'MOBILE' | 'WEB'>('MOBILE');
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installedPwa, setInstalledPwa] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const g = globalThis as unknown as WebWindowEvents;
    if (!g.addEventListener || !g.removeEventListener) return;
    const onBeforeInstall = (e: unknown) => {
      const ev = e as BeforeInstallPromptEvent;
      ev.preventDefault?.();
      setInstallPrompt(ev);
    };
    const onInstalled = () => {
      setInstalledPwa(true);
      setInstallPrompt(null);
    };
    g.addEventListener('beforeinstallprompt', onBeforeInstall);
    g.addEventListener('appinstalled', onInstalled);
    return () => {
      g.removeEventListener?.('beforeinstallprompt', onBeforeInstall);
      g.removeEventListener?.('appinstalled', onInstalled);
    };
  }, []);

  const configQuery = useQuery({
    queryKey: ['mobile-public-app-config'],
    queryFn: () => mobileApiRequest<AppConfigDemoPayload>('/app-config', { auth: false }),
    retry: 1,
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

  const handleAutoFillDemo = (acc: DemoAccountOption) => {
    setErrorMsg(null);
    setEmail(acc.email);
    const demoPass = configQuery.data?.demoPassword ?? '';
    if (demoPass) {
      setPassword(demoPass);
      setShowPassword(true);
      setSelectedAutoFillRole(acc.role);
      setFilledNotice(
        `Email & kata sandi demo ${acc.label} (${acc.name}) sudah terisi otomatis. Ketuk "Masuk ke AVARA Living" di bawah.`,
      );
    } else {
      setSelectedAutoFillRole(acc.role);
      setFilledNotice(
        `Email ${acc.email} sudah terisi. Gunakan tombol "Masuk 1-Tap" atau masukkan sandi akun.`,
      );
    }
    scrollRef.current?.scrollTo({ y: 180, animated: true });
  };

  const handleDemoLogin = async (role: string) => {
    setErrorMsg(null);
    setFilledNotice(null);
    setDemoRoleBusy(role);
    try {
      await demoLogin(role);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal masuk Mode Demo.');
    } finally {
      setDemoRoleBusy(null);
    }
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstalledPwa(true);
      setInstallPrompt(null);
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
          ref={scrollRef}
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

              {filledNotice ? (
                <View style={styles.successBanner}>
                  <Ionicons name="checkmark-circle" size={18} color={colors.semantic.successText} />
                  <Text style={styles.successText}>{filledNotice}</Text>
                </View>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Email Akun</Text>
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
                  Sesi terenkripsi dengan rotasi refresh token & isolasi privasi 5-lapis.
                </Text>
              </View>
            </View>

            {/* Env-Gated Mode Demo — Auto-Fill Email & Password + 1-Tap Login for ALL 8 Roles */}
            {configQuery.isLoading ? (
              <View style={styles.demoCard}>
                <View style={styles.demoTitleRow}>
                  <ActivityIndicator size="small" color={colors.brand.gold600} />
                  <Text style={styles.demoSubNote}>Memuat daftar akun Mode Demo (8 Role)...</Text>
                </View>
              </View>
            ) : configQuery.isError ? (
              <View style={styles.demoCard}>
                <View style={styles.demoHeaderRow}>
                  <View style={styles.demoTitleRow}>
                    <Ionicons name="cloud-offline-outline" size={16} color={colors.semantic.dangerText} />
                    <Text style={styles.demoOverline}>KONEKSI SERVER DEMO</Text>
                  </View>
                  <Pressable onPress={() => void configQuery.refetch()} style={styles.retryChip}>
                    <Text style={styles.retryChipText}>Muat Ulang</Text>
                  </Pressable>
                </View>
                <Text style={styles.demoSubNote}>
                  Tidak dapat memuat Mode Demo. Pastikan HP terhubung internet lalu ketuk Muat Ulang.
                </Text>
              </View>
            ) : demoEnabled && allDemoAccounts.length > 0 ? (
              <View style={styles.demoCard}>
                <View style={styles.demoHeaderRow}>
                  <View style={styles.demoTitleRow}>
                    <Ionicons name="sparkles" size={15} color={colors.brand.gold600} />
                    <Text style={styles.demoOverline}>MODE DEMO · 8 ROLE OTOMATIS</Text>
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

                <Text style={styles.demoSubNote}>
                  Pilih <Text style={{ fontWeight: '800', color: colors.brand.navy900 }}>Isi Email &amp; Sandi</Text>{' '}
                  untuk mengisi form otomatis, atau <Text style={{ fontWeight: '800', color: colors.brand.navy900 }}>Masuk 1-Tap</Text>{' '}
                  untuk langsung membuka aplikasi.
                </Text>

                <View style={styles.demoList}>
                  {filteredDemo.map((acc) => {
                    const busy = demoRoleBusy === acc.role;
                    const isFilled = selectedAutoFillRole === acc.role;
                    return (
                      <View
                        key={acc.role}
                        style={[styles.demoRoleCard, isFilled && styles.demoRoleCardActive]}
                      >
                        <View style={styles.demoRoleInfo}>
                          <Text style={styles.demoRoleLabel}>{acc.label}</Text>
                          <Text style={styles.demoRoleEmail}>{acc.email}</Text>
                          <Text style={styles.demoRoleSub} numberOfLines={2}>
                            {acc.name} · {acc.subtitle}
                          </Text>
                        </View>

                        <View style={styles.demoActionRow}>
                          <Pressable
                            accessibilityRole="button"
                            disabled={submitting || Boolean(demoRoleBusy)}
                            onPress={() => handleAutoFillDemo(acc)}
                            style={({ pressed }) => [
                              styles.autoFillBtn,
                              pressed && styles.pressed,
                            ]}
                          >
                            <Ionicons name="key-outline" size={14} color={colors.brand.navy900} />
                            <Text style={styles.autoFillBtnText}>Isi Email &amp; Sandi</Text>
                          </Pressable>

                          <Pressable
                            accessibilityRole="button"
                            disabled={submitting || Boolean(demoRoleBusy)}
                            onPress={() => void handleDemoLogin(acc.role)}
                            style={({ pressed }) => [
                              styles.quickEnterBtn,
                              pressed && styles.pressed,
                              (submitting || Boolean(demoRoleBusy)) && styles.disabled,
                            ]}
                          >
                            {busy ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <>
                                <Text style={styles.quickEnterBtnText}>Masuk 1-Tap</Text>
                                <Ionicons name="arrow-forward" size={14} color={colors.brand.gold200} />
                              </>
                            )}
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Free Installable PWA & Native Android APK (No Play Store Needed) */}
            {Platform.OS === 'web' && !installedPwa ? (
              <View style={styles.installCard}>
                <View style={styles.demoTitleRow}>
                  <Ionicons name="phone-portrait-outline" size={16} color={colors.brand.gold600} />
                  <Text style={styles.demoOverline}>PASANG DI HP TANPA PLAY STORE</Text>
                </View>
                <Text style={styles.demoSubNote}>
                  Pilih cara paling nyaman untuk mengakses AVARA Living di HP Anda:
                  {'\n'}• <Text style={{ fontWeight: '700' }}>Native Android (.APK):</Text> Unduh langsung aplikasi Android asli via tombol di bawah.
                  {'\n'}• <Text style={{ fontWeight: '700' }}>Android Chrome (PWA):</Text> Menu ⋮ → &quot;Tambahkan ke layar utama / Install app&quot;.
                  {'\n'}• <Text style={{ fontWeight: '700' }}>iPhone Safari (PWA):</Text> Ikon Bagikan (↑) → &quot;Tambah ke Layar Utama&quot;.
                </Text>
                <View style={styles.installBtnStack}>
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => void Linking.openURL(ANDROID_APK_DOWNLOAD_URL)}
                    style={({ pressed }) => [styles.apkBtn, pressed && styles.pressed]}
                  >
                    <Ionicons name="logo-android" size={17} color={colors.brand.gold200} />
                    <Text style={styles.apkBtnText}>Unduh APK Android (Terbaru · Gratis)</Text>
                    <Ionicons name="download-outline" size={16} color="#FFFFFF" />
                  </Pressable>
                  {installPrompt ? (
                    <Pressable
                      onPress={() => void handleInstallPwa()}
                      style={({ pressed }) => [styles.installBtn, pressed && styles.pressed]}
                    >
                      <Ionicons name="add-circle-outline" size={16} color={colors.brand.navy900} />
                      <Text style={styles.installBtnText}>Pasang Web App (PWA) ke Layar Utama</Text>
                    </Pressable>
                  ) : null}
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
  heroImage: { width: '100%', height: 280 },
  heroScrim: {
    flex: 1,
    backgroundColor: 'rgba(9, 19, 37, 0.68)',
    paddingHorizontal: layout.spacing.xl,
    paddingTop: Platform.OS === 'ios' ? 54 : 36,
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
  heroTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '800', lineHeight: 29 },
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
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.semantic.successBg,
    borderColor: colors.semantic.successBorder,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: layout.spacing.md,
  },
  successText: { flex: 1, color: colors.semantic.successText, fontSize: 12, fontWeight: '600', lineHeight: 17 },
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
  installCard: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.xl,
    padding: 16,
    gap: 10,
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
  demoSubNote: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.neutral.textSecondary,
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
  demoList: { gap: 10 },
  demoRoleCard: {
    gap: 10,
    padding: 12,
    borderRadius: layout.radius.md,
    borderWidth: 1,
    borderColor: colors.neutral.border,
    backgroundColor: colors.neutral.canvas,
  },
  demoRoleCardActive: {
    borderColor: colors.brand.gold500,
    backgroundColor: '#FFFDF8',
  },
  demoRoleInfo: { gap: 2 },
  demoRoleLabel: { color: colors.brand.navy900, fontSize: 13, fontWeight: '800' },
  demoRoleEmail: { color: colors.brand.gold600, fontSize: 11, fontWeight: '700' },
  demoRoleSub: { color: colors.neutral.textSecondary, fontSize: 11, lineHeight: 16 },
  demoActionRow: { flexDirection: 'row', gap: 8 },
  autoFillBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.brand.gold200,
    backgroundColor: colors.brand.gold100,
  },
  autoFillBtnText: { color: colors.brand.navy900, fontSize: 11, fontWeight: '800' },
  quickEnterBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: colors.brand.navy900,
  },
  quickEnterBtnText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  retryChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: colors.brand.navy900,
  },
  retryChipText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  installBtnStack: {
    gap: 8,
    marginTop: 2,
  },
  apkBtn: {
    minHeight: 46,
    borderRadius: layout.radius.md,
    backgroundColor: colors.brand.navy900,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  apkBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  installBtn: {
    minHeight: 44,
    borderRadius: layout.radius.md,
    borderWidth: 1,
    borderColor: colors.brand.gold200,
    backgroundColor: colors.brand.gold100,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  installBtnText: { color: colors.brand.navy900, fontSize: 13, fontWeight: '700' },
});

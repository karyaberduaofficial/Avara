import { colors, layout } from '@avara/ui-tokens';
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/auth-context';

export default function ProfileTabScreen() {
  const { user, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  const handleAccountDeletionInfo = () => {
    Alert.alert(
      'Permintaan Penonaktifan / Hapus Akun',
      'Sesuai kebijakan privasi & persyaratan App Store / Play Store, pengajuan penonaktifan atau penghapusan akun penghuni diproses melalui verifikasi Building Management agar hak akses unit dan riwayat tagihan diselesaikan secara aman.',
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <Text style={styles.overline}>PROFIL PENGHUNI</Text>
          <Text style={styles.name}>{user?.fullName ?? '-'}</Text>
          <Text style={styles.meta}>{user?.email ?? '-'}</Text>
          <Text style={styles.meta}>Role: {user?.roles.join(', ') ?? '-'}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Privasi & Keamanan Akun</Text>
          <Text style={styles.body}>
            • Sesi token terenkripsi pada SecureStore (Keystore / Keychain).{'\n'}
            • Notifikasi lock screen menyembunyikan data sensitif secara default.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={handleAccountDeletionInfo}
            style={styles.secondaryBtn}
          >
            <Text style={styles.secondaryBtnText}>Ajukan Penonaktifan / Hapus Akun</Text>
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={loggingOut}
          onPress={handleLogout}
          style={[styles.dangerBtn, loggingOut && { opacity: 0.6 }]}
        >
          <Text style={styles.dangerBtnText}>
            {loggingOut ? 'Mencabut sesi...' : 'Keluar (Revoke Sesi)'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.neutral.canvas },
  container: { padding: layout.spacing.lg, gap: layout.spacing.lg },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: layout.spacing.lg,
    gap: 6,
  },
  overline: { color: colors.brand.gold600, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  name: { color: colors.brand.navy900, fontSize: 20, fontWeight: '700' },
  meta: { color: colors.neutral.textSecondary, fontSize: 13 },
  sectionTitle: { color: colors.brand.navy900, fontSize: 15, fontWeight: '700' },
  body: { color: colors.neutral.textSecondary, fontSize: 13, lineHeight: 20 },
  secondaryBtn: {
    marginTop: 8,
    minHeight: layout.touchTargetMinPx,
    borderRadius: layout.radius.md,
    borderColor: colors.neutral.borderStrong,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { color: colors.neutral.textPrimary, fontSize: 13, fontWeight: '600' },
  dangerBtn: {
    minHeight: layout.touchTargetMinPx,
    borderRadius: layout.radius.md,
    backgroundColor: colors.semantic.dangerText,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtnText: { color: colors.neutral.surface, fontSize: 14, fontWeight: '600' },
});

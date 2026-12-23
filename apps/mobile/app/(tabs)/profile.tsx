import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, layout } from '@avara/ui-tokens';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/auth-context';
import { mobileApiRequest } from '../../src/lib/api';

interface ResidentUnitItem {
  relationshipId: string;
  relationshipType: 'UNIT_OWNER' | 'TENANT' | 'FAMILY_MEMBER';
  unit: {
    id: string;
    unitCode: string;
    occupancyMode: string;
    floor: { name: string };
  };
}

interface UnitMembersResponse {
  relationships: Array<{
    id: string;
    relationshipType: string;
    user: { id: string; fullName: string; email: string };
  }>;
}

interface MyAuditResponse {
  items: Array<{
    id: string;
    action: string;
    result: string;
    occurredAt: string;
  }>;
}

export default function ProfileTabScreen() {
  const { user, logout, reloadMe } = useAuth();
  const qc = useQueryClient();

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [hideLockScreenPii, setHideLockScreenPii] = useState(true);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deactivatePassword, setDeactivatePassword] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPhone(user.phone ?? '');
    }
  }, [user]);

  const unitsQuery = useQuery({
    queryKey: ['mobile-resident-units'],
    queryFn: () => mobileApiRequest<ResidentUnitItem[]>('/resident/units'),
  });

  const primaryRel = unitsQuery.data?.[0];
  const primaryUnitId = primaryRel?.unit.id;
  const canManageFamily =
    primaryRel &&
    (primaryRel.relationshipType === 'TENANT' ||
      (primaryRel.relationshipType === 'UNIT_OWNER' &&
        primaryRel.unit.occupancyMode !== 'TENANT_OCCUPIED'));

  const membersQuery = useQuery({
    queryKey: ['mobile-unit-members', primaryUnitId],
    queryFn: () => mobileApiRequest<UnitMembersResponse>(`/units/${primaryUnitId}/members`),
    enabled: Boolean(primaryUnitId),
  });

  const activityQuery = useQuery({
    queryKey: ['mobile-my-activity'],
    queryFn: () => mobileApiRequest<MyAuditResponse>('/audit-logs?mine=true&pageSize=8'),
  });

  const saveProfileMut = useMutation({
    mutationFn: () =>
      mobileApiRequest('/resident/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: fullName.trim(),
          ...(phone.trim().length >= 8 ? { phone: phone.trim() } : {}),
          notificationPrefs: { lockScreenHideSensitive: hideLockScreenPii },
        }),
      }),
    onSuccess: () => {
      setStatusMessage('Profil & preferensi privasi berhasil diperbarui.');
      void reloadMe();
      void qc.invalidateQueries({ queryKey: ['mobile-my-activity'] });
    },
    onError: (err: Error) => setStatusMessage(err.message),
  });

  const inviteFamilyMut = useMutation({
    mutationFn: () =>
      mobileApiRequest(`/units/${primaryUnitId}/members/invitations`, {
        method: 'POST',
        body: JSON.stringify({
          email: inviteEmail.trim(),
          fullName: inviteName.trim() || undefined,
          scopes: ['ACCESS_DOOR', 'ROOM_CONTROL', 'PACKAGES'],
        }),
      }),
    onSuccess: () => {
      setInviteEmail('');
      setInviteName('');
      setStatusMessage('Anggota keluarga berhasil diundang dengan akses terbatas.');
      void qc.invalidateQueries({ queryKey: ['mobile-unit-members', primaryUnitId] });
      void qc.invalidateQueries({ queryKey: ['mobile-my-activity'] });
    },
    onError: (err: Error) => setStatusMessage(err.message),
  });

  const revokeFamilyMut = useMutation({
    mutationFn: (relId: string) =>
      mobileApiRequest(`/unit-relationships/${relId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setStatusMessage('Akses anggota keluarga berhasil dicabut.');
      void qc.invalidateQueries({ queryKey: ['mobile-unit-members', primaryUnitId] });
      void qc.invalidateQueries({ queryKey: ['mobile-my-activity'] });
    },
    onError: (err: Error) => setStatusMessage(err.message),
  });

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  const deactivateMut = useMutation({
    mutationFn: () =>
      mobileApiRequest('/resident/account/deactivate', {
        method: 'POST',
        body: JSON.stringify({
          password: deactivatePassword,
          reason: 'Self-deactivation requested via AVARA Living',
        }),
      }),
    onSuccess: async () => {
      setDeactivatePassword('');
      setDeactivateOpen(false);
      Alert.alert(
        'Akun Dinonaktifkan',
        'Akun Anda telah dinonaktifkan dan seluruh sesi serta kredensial akses telah dicabut secara instan.',
      );
      await logout();
    },
    onError: (err: Error) => Alert.alert('Gagal Menutup Akun', err.message),
  });

  const handleAccountDeletionToggle = () => {
    setDeactivateOpen((prev) => !prev);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        {statusMessage ? (
          <View style={styles.infoBanner}>
            <Text style={styles.infoBannerText}>{statusMessage}</Text>
          </View>
        ) : null}

        {/* Edit Profile (FR-RES-001, FR-NOT-005) */}
        <View style={styles.card}>
          <Text style={styles.overline}>PROFIL & PRIVASI PENGHUNI</Text>
          <Text style={styles.meta}>
            {user?.email ?? '-'} · {user?.roles.join(', ') ?? '-'}
          </Text>

          <Text style={styles.label}>Nama Lengkap</Text>
          <TextInput style={styles.input} value={fullName} onChangeText={setFullName} />

          <Text style={styles.label}>Nomor Telepon</Text>
          <TextInput
            style={styles.input}
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
          />

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Sembunyikan info sensitif pada lock screen</Text>
            <Switch value={hideLockScreenPii} onValueChange={setHideLockScreenPii} />
          </View>

          <Pressable
            accessibilityRole="button"
            disabled={saveProfileMut.isPending}
            onPress={() => saveProfileMut.mutate()}
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnText}>
              {saveProfileMut.isPending ? 'Menyimpan...' : 'Simpan Profil'}
            </Text>
          </Pressable>
        </View>

        {/* Family Access Management (FR-FAM-001..003) */}
        {primaryRel ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>
              Anggota Unit {primaryRel.unit.unitCode} ({primaryRel.unit.occupancyMode})
            </Text>
            {membersQuery.isLoading ? (
              <ActivityIndicator color={colors.brand.navy900} />
            ) : (
              (membersQuery.data?.relationships ?? []).map((m) => (
                <View key={m.id} style={styles.memberRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.memberName}>{m.user.fullName}</Text>
                    <Text style={styles.meta}>
                      {m.user.email} · {m.relationshipType}
                    </Text>
                  </View>
                  {canManageFamily && m.relationshipType === 'FAMILY_MEMBER' ? (
                    <Pressable
                      onPress={() => revokeFamilyMut.mutate(m.id)}
                      style={styles.revokeChip}
                    >
                      <Text style={styles.revokeChipText}>Cabut</Text>
                    </Pressable>
                  ) : null}
                </View>
              ))
            )}

            {canManageFamily ? (
              <View style={styles.inviteBox}>
                <Text style={styles.label}>Undang Anggota Keluarga</Text>
                <TextInput
                  style={styles.input}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="Email anggota keluarga"
                  placeholderTextColor={colors.neutral.textMuted}
                  value={inviteEmail}
                  onChangeText={setInviteEmail}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Nama lengkap (opsional)"
                  placeholderTextColor={colors.neutral.textMuted}
                  value={inviteName}
                  onChangeText={setInviteName}
                />
                <Pressable
                  disabled={inviteFamilyMut.isPending || !inviteEmail.trim()}
                  onPress={() => inviteFamilyMut.mutate()}
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>
                    {inviteFamilyMut.isPending ? 'Memproses...' : '+ Undang Anggota Keluarga'}
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Text style={styles.meta}>
                Penambahan/pencabutan anggota keluarga hanya tersedia bagi penghuni utama yang berwenang.
              </Text>
            )}
          </View>
        ) : null}

        {/* Personal Activity History (FR-LOG-004) */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Riwayat Aktivitas Saya</Text>
          {(activityQuery.data?.items ?? []).length === 0 ? (
            <Text style={styles.meta}>Belum ada aktivitas tercatat.</Text>
          ) : (
            (activityQuery.data?.items ?? []).map((item) => (
              <View key={item.id} style={styles.activityRow}>
                <Text style={styles.activityAction}>{item.action}</Text>
                <Text style={styles.meta}>
                  {item.result} · {new Date(item.occurredAt).toLocaleString('id-ID')}
                </Text>
              </View>
            ))
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={handleAccountDeletionToggle}
          style={styles.secondaryBtn}
        >
          <Text style={styles.secondaryBtnText}>
            {deactivateOpen ? 'Batal Penonaktifan Akun' : 'Ajukan Penonaktifan / Hapus Akun'}
          </Text>
        </Pressable>

        {deactivateOpen ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Konfirmasi Penonaktifan Akun</Text>
            <Text style={styles.meta}>
              Menonaktifkan akun akan mencabut seluruh sesi aktif, kredensial akses pintu, dan token QR secara permanen hingga diaktifkan kembali oleh Building Management.
            </Text>
            <TextInput
              style={styles.input}
              secureTextEntry
              placeholder="Masukkan kata sandi Anda untuk konfirmasi"
              placeholderTextColor={colors.neutral.textMuted}
              value={deactivatePassword}
              onChangeText={setDeactivatePassword}
            />
            <Pressable
              accessibilityRole="button"
              disabled={deactivateMut.isPending || deactivatePassword.length < 8}
              onPress={() => deactivateMut.mutate()}
              style={[styles.dangerBtn, deactivatePassword.length < 8 && { opacity: 0.5 }]}
            >
              <Text style={styles.dangerBtnText}>
                {deactivateMut.isPending ? 'Memproses...' : 'Konfirmasi Nonaktifkan Akun'}
              </Text>
            </Pressable>
          </View>
        ) : null}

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
  infoBanner: {
    backgroundColor: colors.semantic.infoBg,
    borderColor: colors.semantic.infoBorder,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: layout.spacing.md,
  },
  infoBannerText: { color: colors.semantic.infoText, fontSize: 13, fontWeight: '500' },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: layout.spacing.lg,
    gap: 8,
  },
  overline: { color: colors.brand.gold600, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  sectionTitle: { color: colors.brand.navy900, fontSize: 15, fontWeight: '700' },
  meta: { color: colors.neutral.textSecondary, fontSize: 12, lineHeight: 17 },
  label: { color: colors.neutral.textPrimary, fontSize: 12, fontWeight: '600', marginTop: 4 },
  input: {
    minHeight: layout.touchTargetMinPx,
    borderColor: colors.neutral.borderStrong,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    backgroundColor: colors.neutral.canvas,
    paddingHorizontal: layout.spacing.md,
    fontSize: 14,
    color: colors.neutral.textPrimary,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  switchLabel: { flex: 1, fontSize: 13, color: colors.neutral.textPrimary, paddingRight: 12 },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.neutral.border,
    paddingTop: 10,
    marginTop: 4,
  },
  memberName: { fontSize: 14, fontWeight: '600', color: colors.brand.navy900 },
  revokeChip: {
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  revokeChipText: { color: colors.semantic.dangerText, fontSize: 12, fontWeight: '600' },
  inviteBox: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.neutral.border,
    gap: 8,
  },
  activityRow: {
    borderTopWidth: 1,
    borderTopColor: colors.neutral.border,
    paddingTop: 8,
  },
  activityAction: { fontSize: 12, fontWeight: '700', color: colors.brand.navy900 },
  primaryBtn: {
    marginTop: 8,
    minHeight: layout.touchTargetMinPx,
    borderRadius: layout.radius.md,
    backgroundColor: colors.brand.navy900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: colors.neutral.surface, fontSize: 14, fontWeight: '600' },
  secondaryBtn: {
    minHeight: layout.touchTargetMinPx,
    borderRadius: layout.radius.md,
    borderColor: colors.neutral.borderStrong,
    borderWidth: 1,
    backgroundColor: colors.neutral.surface,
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

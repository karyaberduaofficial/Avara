import { Ionicons } from '@expo/vector-icons';
import type { RoleCode } from '@avara/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, layout } from '@avara/ui-tokens';
import React, { useCallback, useEffect, useState } from 'react';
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
import { useScreenLiveSync } from '../../src/lib/use-live-sync';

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

function getInitials(name?: string): string {
  if (!name) return 'AV';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length > 1
    ? `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase()
    : parts[0]!.slice(0, 2).toUpperCase();
}

export default function ProfileTabScreen() {
  const { user, logout, reloadMe, demoLogin } = useAuth();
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
  const [switchingDemoRole, setSwitchingDemoRole] = useState<string | null>(null);

  const demoConfigQuery = useQuery({
    queryKey: ['mobile-public-app-config'],
    queryFn: () =>
      mobileApiRequest<{
        demoModeEnabled?: boolean;
        demoAccounts?: Array<{
          role: RoleCode;
          label: string;
          name: string;
          audience: 'WEB' | 'MOBILE';
        }>;
      }>('/app-config', { auth: false }),
    retry: false,
  });

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPhone(user.phone ?? '');
    }
  }, [user]);

  const { refetchInterval } = useScreenLiveSync(
    useCallback(() => {
      void qc.invalidateQueries({ queryKey: ['mobile-resident-units'] });
      void qc.invalidateQueries({ queryKey: ['mobile-unit-members'] });
      void qc.invalidateQueries({ queryKey: ['mobile-my-activity'] });
    }, [qc]),
  );

  const unitsQuery = useQuery({
    queryKey: ['mobile-resident-units'],
    queryFn: () => mobileApiRequest<ResidentUnitItem[]>('/resident/units'),
    refetchInterval,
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
    refetchInterval,
  });

  const activityQuery = useQuery({
    queryKey: ['mobile-my-activity'],
    queryFn: () => mobileApiRequest<MyAuditResponse>('/audit-logs?mine=true&pageSize=8'),
    refetchInterval,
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
        'Akun Anda telah dinonaktifkan dan seluruh sesi serta kredensial akses telah dicabut instan.',
      );
      await logout();
    },
    onError: (err: Error) => Alert.alert('Gagal Menutup Akun', err.message),
  });

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        {/* Deep Navy Resident Identity Header */}
        <View style={styles.identityBanner}>
          <View style={styles.avatarLg}>
            <Text style={styles.avatarLgText}>{getInitials(user?.fullName)}</Text>
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={styles.identityName}>{user?.fullName ?? 'Penghuni AVARA'}</Text>
            <Text style={styles.identityEmail}>{user?.email ?? '—'}</Text>
            <View style={styles.identityPills}>
              <View style={styles.goldTag}>
                <Text style={styles.goldTagText}>{user?.roles.join(' · ') ?? 'RESIDENT'}</Text>
              </View>
              {primaryRel ? (
                <View style={styles.navySubTag}>
                  <Text style={styles.navySubTagText}>Unit {primaryRel.unit.unitCode}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {statusMessage ? (
          <View style={styles.infoBanner}>
            <Ionicons name="checkmark-circle" size={18} color={colors.semantic.infoText} />
            <Text style={styles.infoBannerText}>{statusMessage}</Text>
          </View>
        ) : null}

        {/* Mode Demo — In-App 1-Tap Role Switcher */}
        {demoConfigQuery.data?.demoModeEnabled && (demoConfigQuery.data.demoAccounts?.length ?? 0) > 0 ? (
          <View style={styles.card}>
            <Text style={styles.overline}>MODE DEMO · GANTI ROLE CEPAT</Text>
            <Text style={styles.meta}>
              Ketuk role di bawah untuk langsung mencoba hak akses berbeda tanpa perlu keluar.
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingTop: 4 }}
            >
              {(demoConfigQuery.data.demoAccounts ?? []).map((acc) => {
                const isCurrent = user?.roles.includes(acc.role);
                const busy = switchingDemoRole === acc.role;
                return (
                  <Pressable
                    key={acc.role}
                    disabled={Boolean(switchingDemoRole) || isCurrent}
                    onPress={async () => {
                      setSwitchingDemoRole(acc.role);
                      try {
                        await demoLogin(acc.role);
                        await qc.invalidateQueries();
                        setStatusMessage(`Berpindah ke Mode Demo: ${acc.label} (${acc.name}).`);
                      } catch (err) {
                        setStatusMessage(err instanceof Error ? err.message : 'Gagal berpindah role.');
                      } finally {
                        setSwitchingDemoRole(null);
                      }
                    }}
                    style={[
                      styles.revokeChip,
                      {
                        backgroundColor: isCurrent ? colors.brand.navy900 : colors.brand.gold100,
                        borderColor: isCurrent ? colors.brand.navy900 : colors.brand.gold200,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: isCurrent ? '#FFFFFF' : colors.brand.navy900,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    >
                      {busy ? 'Memuat...' : acc.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* Edit Profile & Privacy Preferences */}
        <View style={styles.card}>
          <Text style={styles.overline}>PROFIL &amp; PRIVASI PENGHUNI</Text>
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
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.switchLabel}>Sembunyikan info sensitif di lock screen</Text>
              <Text style={styles.meta}>Notifikasi tampil tanpa nomor unit atau nama lengkap.</Text>
            </View>
            <Switch
              value={hideLockScreenPii}
              onValueChange={setHideLockScreenPii}
              trackColor={{ false: colors.neutral.borderStrong, true: colors.brand.navy900 }}
            />
          </View>

          <Pressable
            accessibilityRole="button"
            disabled={saveProfileMut.isPending}
            onPress={() => saveProfileMut.mutate()}
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnText}>
              {saveProfileMut.isPending ? 'Menyimpan...' : 'Simpan Perubahan Profil'}
            </Text>
          </Pressable>
        </View>

        {/* Family Access Management */}
        {primaryRel ? (
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Anggota Unit {primaryRel.unit.unitCode}</Text>
              <Text style={styles.meta}>{primaryRel.unit.occupancyMode}</Text>
            </View>
            {membersQuery.isLoading ? (
              <ActivityIndicator color={colors.brand.navy900} />
            ) : (
              (membersQuery.data?.relationships ?? []).map((m) => (
                <View key={m.id} style={styles.memberRow}>
                  <View style={styles.memberAvatar}>
                    <Text style={styles.memberAvatarText}>{getInitials(m.user.fullName)}</Text>
                  </View>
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
                <Text style={styles.label}>Undang Anggota Keluarga (Akses Terbatas)</Text>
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
                  <Ionicons name="person-add-outline" size={16} color={colors.brand.navy900} />
                  <Text style={styles.secondaryBtnText}>
                    {inviteFamilyMut.isPending ? 'Memproses...' : 'Undang Anggota Keluarga'}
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

        {/* Personal Activity Timeline */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Riwayat Aktivitas Saya</Text>
          {(activityQuery.data?.items ?? []).length === 0 ? (
            <Text style={styles.meta}>Belum ada aktivitas tercatat.</Text>
          ) : (
            (activityQuery.data?.items ?? []).map((item) => (
              <View key={item.id} style={styles.activityRow}>
                <View style={styles.activityDot} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.activityAction}>{item.action}</Text>
                  <Text style={styles.meta}>
                    {item.result} · {new Date(item.occurredAt).toLocaleString('id-ID')}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Account Deactivation & Logout */}
        <Pressable
          accessibilityRole="button"
          onPress={() => setDeactivateOpen((prev) => !prev)}
          style={styles.secondaryBtn}
        >
          <Ionicons name="shield-outline" size={16} color={colors.brand.navy900} />
          <Text style={styles.secondaryBtnText}>
            {deactivateOpen ? 'Batal Penonaktifan Akun' : 'Ajukan Penonaktifan / Hapus Akun'}
          </Text>
        </Pressable>

        {deactivateOpen ? (
          <View style={styles.dangerCard}>
            <Text style={styles.dangerTitle}>Konfirmasi Penonaktifan Akun</Text>
            <Text style={styles.meta}>
              Menonaktifkan akun akan mencabut seluruh sesi aktif, kredensial pintu, dan token QR
              hingga diaktifkan kembali oleh Building Management.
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
          <Ionicons name="log-out-outline" size={17} color="#FFFFFF" />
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
  container: { padding: layout.spacing.lg, gap: 16, paddingBottom: 36 },
  identityBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.brand.navy900,
    borderRadius: layout.radius.xl,
    padding: 18,
  },
  avatarLg: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brand.navy800,
    borderWidth: 2,
    borderColor: colors.brand.gold500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLgText: { color: colors.brand.gold100, fontSize: 18, fontWeight: '800' },
  identityName: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  identityEmail: { color: '#CBD5E1', fontSize: 12 },
  identityPills: { flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' },
  goldTag: {
    backgroundColor: 'rgba(197, 164, 109, 0.22)',
    borderColor: 'rgba(197, 164, 109, 0.45)',
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  goldTagText: { color: colors.brand.gold100, fontSize: 10, fontWeight: '700' },
  navySubTag: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  navySubTagText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.semantic.infoBg,
    borderColor: colors.semantic.infoBorder,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: 12,
  },
  infoBannerText: { flex: 1, color: colors.semantic.infoText, fontSize: 12, fontWeight: '600' },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 16,
    gap: 8,
  },
  dangerCard: {
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 16,
    gap: 10,
  },
  dangerTitle: { color: colors.semantic.dangerText, fontSize: 15, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  overline: { color: colors.brand.gold600, fontSize: 11, fontWeight: '700', letterSpacing: 1.2 },
  sectionTitle: { color: colors.brand.navy900, fontSize: 15, fontWeight: '800' },
  meta: { color: colors.neutral.textSecondary, fontSize: 12, lineHeight: 17 },
  label: { color: colors.brand.navy900, fontSize: 12, fontWeight: '700', marginTop: 4 },
  input: {
    minHeight: layout.touchTargetMinPx,
    borderColor: colors.neutral.borderStrong,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    backgroundColor: colors.neutral.canvas,
    paddingHorizontal: 13,
    fontSize: 14,
    color: colors.neutral.textPrimary,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    paddingVertical: 4,
  },
  switchLabel: { fontSize: 13, fontWeight: '600', color: colors.brand.navy900 },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.neutral.border,
    paddingTop: 10,
    marginTop: 4,
  },
  memberAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brand.gold100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberAvatarText: { color: colors.brand.navy900, fontSize: 12, fontWeight: '800' },
  memberName: { fontSize: 14, fontWeight: '700', color: colors.brand.navy900 },
  revokeChip: {
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
  },
  revokeChipText: { color: colors.semantic.dangerText, fontSize: 12, fontWeight: '700' },
  inviteBox: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.neutral.border,
    gap: 8,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.neutral.border,
    paddingTop: 9,
  },
  activityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.brand.gold500,
    marginTop: 5,
  },
  activityAction: { fontSize: 12, fontWeight: '700', color: colors.brand.navy900, fontFamily: 'monospace' },
  primaryBtn: {
    marginTop: 6,
    minHeight: layout.touchTargetMinPx,
    borderRadius: layout.radius.md,
    backgroundColor: colors.brand.navy900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: colors.neutral.surface, fontSize: 14, fontWeight: '700' },
  secondaryBtn: {
    minHeight: layout.touchTargetMinPx,
    borderRadius: layout.radius.md,
    borderColor: colors.neutral.borderStrong,
    borderWidth: 1,
    backgroundColor: colors.neutral.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: { color: colors.brand.navy900, fontSize: 13, fontWeight: '700' },
  dangerBtn: {
    minHeight: layout.touchTargetMinPx,
    borderRadius: layout.radius.md,
    backgroundColor: colors.semantic.dangerText,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dangerBtnText: { color: colors.neutral.surface, fontSize: 14, fontWeight: '700' },
});

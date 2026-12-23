import { colors, layout } from '@avara/ui-tokens';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { mobileApiRequest } from '../../src/lib/api';

type ServiceTab =
  | 'packages'
  | 'maintenance'
  | 'visitors'
  | 'facilities'
  | 'cctv'
  | 'billing'
  | 'inbox'
  | 'emergency';

interface MobileCameraItem {
  id: string;
  cameraCode: string;
  cameraName: string;
  privacyZone: string;
  canWatchStream: boolean;
}

interface MobileCameraSession {
  cameraCode: string;
  cameraName: string;
  overlayLabel: string;
  integrationMode: string;
  isLiveStream: boolean;
  streamUrl: string;
  expiresInSeconds: number;
}

interface MobileInvoiceItem {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  totalAmountIdr: number;
  paidAmountIdr: number;
  remainingAmountIdr: number;
  status: string;
  items: Array<{ id: string; description: string; amountIdr: number }>;
}

interface ResidentUnitRel {
  unit: {
    id: string;
    unitCode: string;
    occupancyMode: string;
  };
}

interface PackageItem {
  id: string;
  recipientName: string;
  courier: string;
  trackingNumber: string | null;
  status: string;
  receivedAt: string;
  unit: { unitCode: string };
}

interface TicketItem {
  id: string;
  ticketNumber: string;
  category: string;
  description: string;
  priority: string;
  status: string;
  unit: { unitCode: string } | null;
}

interface VisitorItem {
  id: string;
  visitorName: string;
  visitorType: string;
  startsAt: string;
  endsAt: string;
  usedCount: number;
  maxUses: number;
  status: string;
}

interface FacilityItem {
  id: string;
  code: string;
  name: string;
  capacity: number;
  openTime: string;
  closeTime: string;
  hourlyRateIdr: number;
  requiresApproval: boolean;
}

interface BookingItem {
  id: string;
  startsAt: string;
  endsAt: string;
  status: string;
  totalAmountSnapshotIdr: number;
  facility: { name: string };
}

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  priority: string;
}

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  category: string;
  readAt: string | null;
}

interface AccessPointLite {
  id: string;
  code: string;
  name: string;
  unitId: string | null;
}

interface AppConfigEmergency {
  emergency?: {
    securityDeskExtension: string;
    lifeSafetyDisclaimer: string;
  };
}

export default function ServicesTabScreen() {
  const [tab, setTab] = useState<ServiceTab>('packages');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [accessPoints, setAccessPoints] = useState<AccessPointLite[]>([]);

  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [pickupQr, setPickupQr] = useState<{ packageId: string; payload: string; expiresAt: string } | null>(null);

  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [ticketCat, setTicketCat] = useState('HVAC / AC');
  const [ticketDesc, setTicketDesc] = useState('');

  const [visitors, setVisitors] = useState<VisitorItem[]>([]);
  const [visitorName, setVisitorName] = useState('');
  const [visitorContact, setVisitorContact] = useState('');
  const [visitorQr, setVisitorQr] = useState<string | null>(null);

  const [facilities, setFacilities] = useState<FacilityItem[]>([]);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [cameras, setCameras] = useState<MobileCameraItem[]>([]);
  const [commonCameras, setCommonCameras] = useState<Array<{ id: string; cameraCode: string; cameraName: string }>>([]);
  const [cameraSession, setCameraSession] = useState<MobileCameraSession | null>(null);
  const [footageReason, setFootageReason] = useState('');
  const [invoices, setInvoices] = useState<MobileInvoiceItem[]>([]);
  const [checkoutInfo, setCheckoutInfo] = useState<{ providerReference: string; virtualAccountNumber?: string; amountIdr: number } | null>(null);

  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [emergencyConfig, setEmergencyConfig] = useState<{
    securityDeskExtension: string;
    lifeSafetyDisclaimer: string;
  }>({
    securityDeskExtension: 'Ext. 911 — Pos Keamanan Lobby Utama',
    lifeSafetyDisclaimer:
      'Aplikasi AVARA Living tidak menggantikan sistem fire alarm, fire suppression, maupun jalur evakuasi darurat bangunan.',
  });
  const [incCategory, setIncCategory] = useState('Keamanan / Gangguan');
  const [incLocation, setIncLocation] = useState('Unit / Koridor Lantai 12');
  const [incDesc, setIncDesc] = useState('');

  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [uRes, pkgRes, tktRes, visRes, facRes, bkRes, annRes, notRes, cfgRes, apRes, camRes, comCamRes, invRes] =
        await Promise.all([
          mobileApiRequest<ResidentUnitRel[]>('/resident/units').catch(() => []),
          mobileApiRequest<PackageItem[]>('/packages').catch(() => []),
          mobileApiRequest<TicketItem[]>('/maintenance/tickets').catch(() => []),
          mobileApiRequest<VisitorItem[]>('/visitors/invitations').catch(() => []),
          mobileApiRequest<FacilityItem[]>('/facilities').catch(() => []),
          mobileApiRequest<BookingItem[]>('/facility-bookings').catch(() => []),
          mobileApiRequest<AnnouncementItem[]>('/announcements').catch(() => []),
          mobileApiRequest<{ items: NotificationItem[]; unreadCount: number }>('/notifications').catch(() => ({
            items: [],
            unreadCount: 0,
          })),
          mobileApiRequest<AppConfigEmergency>('/app-config', { auth: false }).catch(
            (): AppConfigEmergency => ({}),
          ),
          mobileApiRequest<AccessPointLite[]>('/access/points').catch(() => []),
          mobileApiRequest<MobileCameraItem[]>('/cctv/cameras').catch(() => []),
          mobileApiRequest<Array<{ id: string; cameraCode: string; cameraName: string }>>(
            '/cctv/cameras/requestable-common',
          ).catch(() => []),
          mobileApiRequest<MobileInvoiceItem[]>('/billing/invoices').catch(() => []),
        ]);

      if (uRes.length > 0 && !selectedUnitId) {
        setSelectedUnitId(uRes[0]!.unit.id);
      }
      setPackages(pkgRes);
      setTickets(tktRes);
      setVisitors(visRes);
      setFacilities(facRes);
      setBookings(bkRes);
      setAnnouncements(annRes);
      setNotifications(notRes.items);
      setUnreadCount(notRes.unreadCount);
      setAccessPoints(apRes);
      setCameras(camRes);
      setCommonCameras(comCamRes);
      setInvoices(invRes);
      if (cfgRes.emergency) setEmergencyConfig(cfgRes.emergency);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedUnitId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleIssuePickupQr(packageId: string) {
    setBusy(true);
    try {
      const res = await mobileApiRequest<{ pickupQrPayload: string; expiresAtUtc: string }>(
        `/packages/${packageId}/pickup-token`,
        { method: 'POST', body: '{}' },
      );
      setPickupQr({ packageId, payload: res.pickupQrPayload, expiresAt: res.expiresAtUtc });
      await loadAll();
    } catch (err) {
      Alert.alert('Gagal Terbitkan QR Pickup', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTicket() {
    if (ticketDesc.trim().length < 10) {
      Alert.alert('Validasi', 'Deskripsi keluhan minimal 10 karakter.');
      return;
    }
    setBusy(true);
    try {
      await mobileApiRequest('/maintenance/tickets', {
        method: 'POST',
        body: JSON.stringify({
          unitId: selectedUnitId || undefined,
          category: ticketCat,
          priority: 'MEDIUM',
          description: ticketDesc.trim(),
        }),
      });
      setTicketDesc('');
      Alert.alert('Berhasil', 'Tiket maintenance berhasil dibuat.');
      await loadAll();
    } catch (err) {
      Alert.alert('Gagal Membuat Tiket', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateVisitor() {
    if (!selectedUnitId || visitorName.trim().length < 2 || visitorContact.trim().length < 6) {
      Alert.alert('Validasi', 'Lengkapi nama tamu dan nomor telepon (min. 6 digit).');
      return;
    }
    const lobbyAp = accessPoints.find((a) => a.unitId === null) ?? accessPoints[0];
    if (!lobbyAp) {
      Alert.alert('Info', 'Titik akses lobby belum tersedia.');
      return;
    }
    setBusy(true);
    try {
      const now = Date.now();
      const res = await mobileApiRequest<{ visitorQrPayload: string }>('/visitors/invitations', {
        method: 'POST',
        body: JSON.stringify({
          unitId: selectedUnitId,
          visitorName: visitorName.trim(),
          visitorContact: visitorContact.trim(),
          visitorType: 'GUEST',
          allowedAccessPointIds: [lobbyAp.id],
          startsAtUtc: new Date(now - 60_000).toISOString(),
          endsAtUtc: new Date(now + 4 * 3600_000).toISOString(),
          maxUses: 2,
        }),
      });
      setVisitorName('');
      setVisitorContact('');
      setVisitorQr(res.visitorQrPayload);
      Alert.alert('Undangan Terbit', 'QR tamu hanya berlaku untuk area Lobby (tidak otomatis membuka unit).');
      await loadAll();
    } catch (err) {
      Alert.alert('Gagal Mengundang Tamu', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelVisitor(id: string) {
    setBusy(true);
    try {
      await mobileApiRequest(`/visitors/invitations/${id}/cancel`, { method: 'POST', body: '{}' });
      await loadAll();
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal membatalkan undangan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickBookFacility(facilityId: string) {
    if (!selectedUnitId) return;
    setBusy(true);
    try {
      // Book tomorrow 10:00–12:00 WIB (03:00–05:00 UTC)
      const tomorrow = new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 10);
      await mobileApiRequest('/facility-bookings', {
        method: 'POST',
        body: JSON.stringify({
          facilityId,
          unitId: selectedUnitId,
          startsAtUtc: `${tomorrow}T03:00:00.000Z`,
          endsAtUtc: `${tomorrow}T05:00:00.000Z`,
          guestCount: 2,
        }),
      });
      Alert.alert('Booking Tersimpan', `Slot besok (${tomorrow}) 10:00–12:00 WIB berhasil dipesan.`);
      await loadAll();
    } catch (err) {
      Alert.alert('Booking Gagal / Konflik', err instanceof Error ? err.message : 'Slot tidak tersedia.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelBooking(id: string) {
    setBusy(true);
    try {
      await mobileApiRequest(`/facility-bookings/${id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Dibatalkan oleh penghuni melalui AVARA Living' }),
      });
      await loadAll();
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Tidak dapat membatalkan booking.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReportIncident() {
    if (incDesc.trim().length < 10) {
      Alert.alert('Validasi', 'Jelaskan kejadian minimal 10 karakter.');
      return;
    }
    setBusy(true);
    try {
      await mobileApiRequest('/incidents', {
        method: 'POST',
        body: JSON.stringify({
          unitId: selectedUnitId || undefined,
          category: incCategory,
          severity: 'HIGH',
          locationLabel: incLocation,
          description: incDesc.trim(),
        }),
      });
      setIncDesc('');
      Alert.alert('Laporan Terkirim', 'Pos Keamanan AVARA Residence telah menerima notifikasi insiden Anda.');
      await loadAll();
    } catch (err) {
      Alert.alert('Gagal Melapor', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenCameraSession(cameraId: string) {
    setBusy(true);
    try {
      const session = await mobileApiRequest<MobileCameraSession>(`/cctv/cameras/${cameraId}/session`, {
        method: 'POST',
        body: '{}',
      });
      setCameraSession(session);
    } catch (err) {
      Alert.alert('Akses CCTV Dibatasi', err instanceof Error ? err.message : 'Tidak diizinkan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestCommonFootage() {
    const targetCam = commonCameras[0];
    if (!targetCam || footageReason.trim().length < 10) {
      Alert.alert('Validasi', 'Alasan permintaan rekaman minimal 10 karakter.');
      return;
    }
    setBusy(true);
    try {
      const now = Date.now();
      await mobileApiRequest('/cctv/footage-requests', {
        method: 'POST',
        body: JSON.stringify({
          cameraId: targetCam.id,
          rangeStartsAtUtc: new Date(now - 3600_000).toISOString(),
          rangeEndsAtUtc: new Date(now).toISOString(),
          reason: footageReason.trim(),
        }),
      });
      setFootageReason('');
      Alert.alert('Permintaan Terkirim', 'Permintaan rekaman area umum dikirim untuk peninjauan Building Manager.');
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal mengirim permintaan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleInitiateSandboxPay(invoiceId: string) {
    setBusy(true);
    try {
      const res = await mobileApiRequest<{
        checkout: { providerReference: string; virtualAccountNumber?: string; amountIdr: number };
      }>(`/billing/invoices/${invoiceId}/checkout`, {
        method: 'POST',
        body: JSON.stringify({ method: 'VIRTUAL_ACCOUNT_SANDBOX' }),
      });
      setCheckoutInfo(res.checkout);
      Alert.alert('VA Sandbox Terbit', `Virtual Account Sandbox: ${res.checkout.virtualAccountNumber ?? res.checkout.providerReference}`);
      await loadAll();
    } catch (err) {
      Alert.alert('Gagal Pembayaran', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: ServiceTab; label: string }> = [
    { id: 'packages', label: 'Paket' },
    { id: 'maintenance', label: 'Maintenance' },
    { id: 'visitors', label: 'Tamu' },
    { id: 'facilities', label: 'Fasilitas' },
    { id: 'cctv', label: 'CCTV Privat' },
    { id: 'billing', label: 'Tagihan' },
    { id: 'inbox', label: `Inbox (${unreadCount})` },
    { id: 'emergency', label: 'Darurat' },
  ];

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadAll();
            }}
          />
        }
      >
        <Text style={styles.heading}>Building Services</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
          {tabs.map((t) => (
            <Pressable
              key={t.id}
              onPress={() => setTab(t.id)}
              style={[styles.tabPill, tab === t.id && styles.tabPillActive]}
            >
              <Text style={[styles.tabText, tab === t.id && styles.tabTextActive]}>{t.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {loading ? (
          <ActivityIndicator color={colors.brand.navy900} style={{ marginTop: 24 }} />
        ) : (
          <>
            {tab === 'packages' && (
              <View style={styles.section}>
                {pickupQr && (
                  <View style={styles.highlightBox}>
                    <Text style={styles.cardTitle}>QR One-Time Pickup Aktif</Text>
                    <Text style={styles.monoToken}>{pickupQr.payload}</Text>
                    <Text style={styles.meta}>Tunjukkan ke Resepsionis. Berlaku 1x pakai.</Text>
                  </View>
                )}
                {packages.length === 0 ? (
                  <Text style={styles.meta}>Belum ada paket masuk untuk unit Anda.</Text>
                ) : (
                  packages.map((p) => (
                    <View key={p.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.cardTitle}>{p.courier}</Text>
                        <Text style={styles.badge}>{p.status}</Text>
                      </View>
                      <Text style={styles.body}>
                        Penerima: {p.recipientName} · Unit {p.unit.unitCode}
                      </Text>
                      {p.status !== 'PICKED_UP' && (
                        <Pressable
                          disabled={busy}
                          onPress={() => void handleIssuePickupQr(p.id)}
                          style={styles.primaryBtn}
                        >
                          <Text style={styles.primaryBtnText}>Terbitkan QR One-Time Pickup</Text>
                        </Pressable>
                      )}
                    </View>
                  ))
                )}
              </View>
            )}

            {tab === 'maintenance' && (
              <View style={styles.section}>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Buat Laporan Maintenance</Text>
                  <TextInput
                    style={styles.input}
                    value={ticketCat}
                    onChangeText={setTicketCat}
                    placeholder="Kategori (mis. HVAC / AC, Plumbing)"
                  />
                  <TextInput
                    style={[styles.input, { height: 72, textAlignVertical: 'top' }]}
                    multiline
                    value={ticketDesc}
                    onChangeText={setTicketDesc}
                    placeholder="Jelaskan kendala minimal 10 karakter..."
                  />
                  <Pressable disabled={busy} onPress={() => void handleCreateTicket()} style={styles.primaryBtn}>
                    <Text style={styles.primaryBtnText}>Kirim Tiket</Text>
                  </Pressable>
                </View>

                {tickets.map((t) => (
                  <View key={t.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.cardTitle}>{t.ticketNumber}</Text>
                      <Text style={styles.badge}>{t.status}</Text>
                    </View>
                    <Text style={styles.body}>{t.category} — {t.description}</Text>
                  </View>
                ))}
              </View>
            )}

            {tab === 'visitors' && (
              <View style={styles.section}>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Undang Tamu (QR Terbatas Lobby)</Text>
                  <Text style={styles.meta}>
                    Akses masuk gedung tidak otomatis memberikan akses pintu unit (FR-TMP-003).
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={visitorName}
                    onChangeText={setVisitorName}
                    placeholder="Nama Lengkap Tamu"
                  />
                  <TextInput
                    style={styles.input}
                    value={visitorContact}
                    onChangeText={setVisitorContact}
                    placeholder="No. Telepon Tamu"
                    keyboardType="phone-pad"
                  />
                  <Pressable disabled={busy} onPress={() => void handleCreateVisitor()} style={styles.primaryBtn}>
                    <Text style={styles.primaryBtnText}>Terbitkan Undangan QR Tamu</Text>
                  </Pressable>
                  {visitorQr && (
                    <View style={styles.highlightBox}>
                      <Text style={styles.meta}>Token QR Tamu (bagikan ke tamu):</Text>
                      <Text style={styles.monoToken}>{visitorQr}</Text>
                    </View>
                  )}
                </View>

                {visitors.map((v) => (
                  <View key={v.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.cardTitle}>{v.visitorName}</Text>
                      <Text style={styles.badge}>{v.status}</Text>
                    </View>
                    <Text style={styles.meta}>
                      {v.visitorType} · Pemakaian {v.usedCount}/{v.maxUses}
                    </Text>
                    {v.status === 'ACTIVE' && (
                      <Pressable onPress={() => void handleCancelVisitor(v.id)} style={styles.dangerBtn}>
                        <Text style={styles.dangerBtnText}>Batalkan Undangan</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
              </View>
            )}

            {tab === 'facilities' && (
              <View style={styles.section}>
                {facilities.map((f) => (
                  <View key={f.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.cardTitle}>{f.name}</Text>
                      <Text style={styles.badge}>
                        {f.hourlyRateIdr === 0 ? 'GRATIS' : `Rp ${f.hourlyRateIdr.toLocaleString('id-ID')}/jam`}
                      </Text>
                    </View>
                    <Text style={styles.meta}>
                      Kapasitas {f.capacity} · {f.openTime}–{f.closeTime} WIB ·{' '}
                      {f.requiresApproval ? 'Perlu Approval' : 'Konfirmasi Otomatis'}
                    </Text>
                    <Pressable
                      disabled={busy}
                      onPress={() => void handleQuickBookFacility(f.id)}
                      style={styles.primaryBtn}
                    >
                      <Text style={styles.primaryBtnText}>Pesan Besok 10:00–12:00 WIB</Text>
                    </Pressable>
                  </View>
                ))}
                {bookings.map((b) => (
                  <View key={b.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.cardTitle}>{b.facility.name}</Text>
                      <Text style={styles.badge}>{b.status}</Text>
                    </View>
                    <Text style={styles.meta}>
                      Snapshot Biaya: Rp {b.totalAmountSnapshotIdr.toLocaleString('id-ID')}
                    </Text>
                    {(b.status === 'PENDING' || b.status === 'CONFIRMED') && (
                      <Pressable onPress={() => void handleCancelBooking(b.id)} style={styles.dangerBtn}>
                        <Text style={styles.dangerBtnText}>Batalkan Reservasi</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
              </View>
            )}

            {tab === 'cctv' && (
              <View style={styles.section}>
                <View style={styles.dangerBox}>
                  <Text style={styles.dangerTitle}>Protected Demo Mode (FR-CCTV-004..008)</Text>
                  <Text style={styles.dangerBody}>
                    Anda hanya dapat melihat kamera privat unit aktif Anda. CCTV area umum terbatas memerlukan persetujuan Permintaan Rekaman. Semua pemutaran bertanda DEMO FOOTAGE (bukan live stream).
                  </Text>
                </View>

                {cameraSession && (
                  <View style={styles.highlightBox}>
                    <Text style={styles.dangerTitle}>{cameraSession.overlayLabel}</Text>
                    <Text style={styles.cardTitle}>
                      {cameraSession.cameraCode} — {cameraSession.cameraName}
                    </Text>
                    <Text style={styles.meta}>
                      Mode: {cameraSession.integrationMode} · Signed URL TTL {cameraSession.expiresInSeconds}s
                    </Text>
                    <Text numberOfLines={2} style={styles.monoToken}>
                      {cameraSession.streamUrl}
                    </Text>
                  </View>
                )}

                {cameras.length === 0 ? (
                  <Text style={styles.meta}>Tidak ada kamera privat yang dapat diakses pada unit Anda.</Text>
                ) : (
                  cameras.map((cam) => (
                    <View key={cam.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.cardTitle}>{cam.cameraName}</Text>
                        <Text style={styles.badge}>DEMO FOOTAGE</Text>
                      </View>
                      <Text style={styles.meta}>
                        {cam.cameraCode} · Zona: {cam.privacyZone}
                      </Text>
                      <Pressable
                        disabled={busy}
                        onPress={() => void handleOpenCameraSession(cam.id)}
                        style={styles.primaryBtn}
                      >
                        <Text style={styles.primaryBtnText}>Buka Sesi Signed Demo Footage</Text>
                      </Pressable>
                    </View>
                  ))
                )}

                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Ajukan Permintaan Rekaman Area Umum</Text>
                  <TextInput
                    style={[styles.input, { height: 70, textAlignVertical: 'top' }]}
                    multiline
                    value={footageReason}
                    onChangeText={setFootageReason}
                    placeholder="Jelaskan alasan/insiden (minimal 10 karakter)..."
                  />
                  <Pressable disabled={busy} onPress={() => void handleRequestCommonFootage()} style={styles.primaryBtn}>
                    <Text style={styles.primaryBtnText}>Kirim Permintaan Rekaman</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {tab === 'billing' && (
              <View style={styles.section}>
                {checkoutInfo && (
                  <View style={styles.highlightBox}>
                    <Text style={styles.cardTitle}>Virtual Account Sandbox (SIMULATED)</Text>
                    <Text style={styles.monoToken}>
                      {checkoutInfo.virtualAccountNumber ?? checkoutInfo.providerReference}
                    </Text>
                    <Text style={styles.meta}>
                      Ref: {checkoutInfo.providerReference} · Nominal Rp {checkoutInfo.amountIdr.toLocaleString('id-ID')}
                    </Text>
                  </View>
                )}
                {invoices.length === 0 ? (
                  <Text style={styles.meta}>Belum ada tagihan pada akun Anda.</Text>
                ) : (
                  invoices.map((inv) => (
                    <View key={inv.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.cardTitle}>{inv.invoiceNumber}</Text>
                        <Text style={styles.badge}>{inv.status}</Text>
                      </View>
                      <Text style={styles.meta}>
                        Periode {inv.billingPeriod} · Sisa Rp {inv.remainingAmountIdr.toLocaleString('id-ID')} / Total Rp{' '}
                        {inv.totalAmountIdr.toLocaleString('id-ID')}
                      </Text>
                      {inv.items.map((it) => (
                        <Text key={it.id} style={styles.body}>
                          • {it.description}: Rp {it.amountIdr.toLocaleString('id-ID')}
                        </Text>
                      ))}
                      {inv.remainingAmountIdr > 0 && (
                        <Pressable
                          disabled={busy}
                          onPress={() => void handleInitiateSandboxPay(inv.id)}
                          style={styles.primaryBtn}
                        >
                          <Text style={styles.primaryBtnText}>Bayar via Sandbox VA</Text>
                        </Pressable>
                      )}
                    </View>
                  ))
                )}
              </View>
            )}

            {tab === 'inbox' && (
              <View style={styles.section}>
                <Text style={styles.subTitle}>Pengumuman Gedung</Text>
                {announcements.map((a) => (
                  <View key={a.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.cardTitle}>{a.title}</Text>
                      <Text style={styles.badge}>{a.priority}</Text>
                    </View>
                    <Text style={styles.body}>{a.body}</Text>
                  </View>
                ))}
                <Text style={styles.subTitle}>Notifikasi Saya</Text>
                {notifications.map((n) => (
                  <View key={n.id} style={styles.card}>
                    <Text style={styles.cardTitle}>{n.title}</Text>
                    <Text style={styles.body}>{n.body}</Text>
                  </View>
                ))}
              </View>
            )}

            {tab === 'emergency' && (
              <View style={styles.section}>
                <View style={styles.dangerBox}>
                  <Text style={styles.dangerTitle}>Disclaimer Keselamatan Jiwa (FR-EMG-005)</Text>
                  <Text style={styles.dangerBody}>{emergencyConfig.lifeSafetyDisclaimer}</Text>
                  <Text style={styles.dangerContact}>{emergencyConfig.securityDeskExtension}</Text>
                </View>

                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Laporkan Insiden ke Pos Keamanan</Text>
                  <TextInput
                    style={styles.input}
                    value={incCategory}
                    onChangeText={setIncCategory}
                    placeholder="Kategori insiden"
                  />
                  <TextInput
                    style={styles.input}
                    value={incLocation}
                    onChangeText={setIncLocation}
                    placeholder="Lokasi kejadian"
                  />
                  <TextInput
                    style={[styles.input, { height: 72, textAlignVertical: 'top' }]}
                    multiline
                    value={incDesc}
                    onChangeText={setIncDesc}
                    placeholder="Jelaskan kondisi darurat / gangguan keamanan..."
                  />
                  <Pressable disabled={busy} onPress={() => void handleReportIncident()} style={styles.dangerSolidBtn}>
                    <Text style={styles.primaryBtnText}>Kirim Laporan Insiden</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.neutral.canvas },
  container: { padding: layout.spacing.lg, gap: 14, paddingBottom: 40 },
  heading: { color: colors.brand.navy900, fontSize: 20, fontWeight: '700' },
  subTitle: { color: colors.brand.navy900, fontSize: 14, fontWeight: '700', marginTop: 4 },
  tabRow: { gap: 8, paddingVertical: 4 },
  tabPill: {
    minHeight: 40,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.neutral.border,
    backgroundColor: colors.neutral.surface,
  },
  tabPillActive: { backgroundColor: colors.brand.navy900, borderColor: colors.brand.navy900 },
  tabText: { color: colors.neutral.textSecondary, fontSize: 12, fontWeight: '600' },
  tabTextActive: { color: '#FFFFFF' },
  section: { gap: 12 },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: layout.spacing.md,
    gap: 8,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { color: colors.brand.navy900, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  badge: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.brand.navy900,
    backgroundColor: '#EFF4F8',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  body: { color: colors.neutral.textSecondary, fontSize: 13, lineHeight: 18 },
  meta: { color: '#64748B', fontSize: 12 },
  input: {
    borderWidth: 1,
    borderColor: colors.neutral.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    backgroundColor: '#FFFFFF',
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: colors.brand.navy900,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  dangerBtn: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECDCA',
    backgroundColor: '#FEF3F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtnText: { color: '#B42318', fontSize: 12, fontWeight: '700' },
  dangerSolidBtn: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: '#B42318',
    alignItems: 'center',
    justifyContent: 'center',
  },
  highlightBox: {
    backgroundColor: '#ECFDF3',
    borderColor: '#ABEFC6',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  monoToken: { fontFamily: 'monospace', fontSize: 12, fontWeight: '700', color: '#067647' },
  dangerBox: {
    backgroundColor: '#FEF3F2',
    borderColor: '#FECDCA',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 6,
  },
  dangerTitle: { color: '#B42318', fontSize: 14, fontWeight: '700' },
  dangerBody: { color: '#7A271A', fontSize: 12, lineHeight: 18 },
  dangerContact: { color: '#B42318', fontSize: 13, fontWeight: '700', marginTop: 4 },
});

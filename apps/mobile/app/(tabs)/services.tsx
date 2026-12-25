import { Ionicons } from '@expo/vector-icons';
import { colors, layout } from '@avara/ui-tokens';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ImageBackground,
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
import { LIVE_SYNC_INTERVAL_MS, useScreenLiveSync } from '../../src/lib/use-live-sync';

const IMG_HERO = require('../../assets/images/hero-residence.jpg');
const IMG_MEETING = require('../../assets/images/facility-meeting.jpg');
const IMG_BBQ = require('../../assets/images/facility-bbq-lounge.jpg');
const IMG_WELLNESS = require('../../assets/images/facility-wellness.jpg');
const IMG_CCTV_LOBBY = require('../../assets/images/cctv-lobby.jpg');
const IMG_CCTV_UNIT = require('../../assets/images/cctv-unit-living.jpg');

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
  imageUrl?: string | null;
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

const BOOKING_SLOTS = [
  { id: 't10', label: 'Besok 10:00–12:00', dayOffset: 1, startUtc: '03:00:00.000Z', endUtc: '05:00:00.000Z' },
  { id: 't14', label: 'Besok 14:00–16:00', dayOffset: 1, startUtc: '07:00:00.000Z', endUtc: '09:00:00.000Z' },
  { id: 'd2_10', label: 'Lusa 10:00–12:00', dayOffset: 2, startUtc: '03:00:00.000Z', endUtc: '05:00:00.000Z' },
] as const;

const MAINT_CATS = ['HVAC / AC', 'Plumbing', 'Electrical', 'Smart Lock / IoT'];

function facilityImageFor(f: FacilityItem) {
  if (f.imageUrl) {
    const apiBase = process.env.EXPO_PUBLIC_API_URL || 'https://avara-api.vercel.app/api/v1';
    const uri = f.imageUrl.startsWith('http') ? f.imageUrl : `${apiBase}${f.imageUrl}`;
    return { uri };
  }
  const k = `${f.code} ${f.name}`.toLowerCase();
  if (k.includes('bbq') || k.includes('lounge') || k.includes('rooftop') || k.includes('sky')) return IMG_BBQ;
  if (k.includes('yoga') || k.includes('wellness') || k.includes('gym') || k.includes('studio')) return IMG_WELLNESS;
  if (k.includes('meet') || k.includes('board') || k.includes('work')) return IMG_MEETING;
  return IMG_HERO;
}

function cameraImageFor(cam: MobileCameraItem) {
  const k = `${cam.cameraCode} ${cam.cameraName} ${cam.privacyZone}`.toLowerCase();
  if (k.includes('lobby') || cam.privacyZone.startsWith('COMMON')) return IMG_CCTV_LOBBY;
  if (k.includes('12b')) return IMG_HERO;
  return IMG_CCTV_UNIT;
}

function statusPillColors(status: string) {
  if (['PICKED_UP', 'CONFIRMED', 'COMPLETED', 'RESOLVED', 'CLOSED', 'PAID', 'USED'].includes(status)) {
    return { bg: colors.semantic.successBg, fg: colors.semantic.successText };
  }
  if (['REJECTED', 'CANCELLED', 'OVERDUE', 'EMERGENCY'].includes(status)) {
    return { bg: colors.semantic.dangerBg, fg: colors.semantic.dangerText };
  }
  if (['READY_FOR_PICKUP', 'ACTIVE', 'IN_PROGRESS', 'ASSIGNED'].includes(status)) {
    return { bg: colors.semantic.infoBg, fg: colors.semantic.infoText };
  }
  return { bg: colors.semantic.warningBg, fg: colors.semantic.warningText };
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
  const [selectedSlotId, setSelectedSlotId] = useState<string>('t10');

  const [cameras, setCameras] = useState<MobileCameraItem[]>([]);
  const [commonCameras, setCommonCameras] = useState<Array<{ id: string; cameraCode: string; cameraName: string }>>([]);
  const [cameraSession, setCameraSession] = useState<MobileCameraSession | null>(null);
  const [footageReason, setFootageReason] = useState('');

  const [invoices, setInvoices] = useState<MobileInvoiceItem[]>([]);
  const [checkoutInfo, setCheckoutInfo] = useState<{
    providerReference: string;
    virtualAccountNumber?: string;
    amountIdr: number;
  } | null>(null);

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
  const inFlightRef = useRef(false);
  const selectedUnitIdRef = useRef('');

  useEffect(() => {
    selectedUnitIdRef.current = selectedUnitId;
  }, [selectedUnitId]);

  const loadAll = useCallback(async (silent = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const [
        uRes,
        pkgRes,
        tktRes,
        visRes,
        facRes,
        bkRes,
        annRes,
        notRes,
        cfgRes,
        apRes,
        camRes,
        comCamRes,
        invRes,
      ] = await Promise.all([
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

      if (uRes.length > 0 && !selectedUnitIdRef.current) {
        selectedUnitIdRef.current = uRes[0]!.unit.id;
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
      inFlightRef.current = false;
      if (!silent) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  const { isActive } = useScreenLiveSync(
    useCallback(() => {
      void loadAll(true);
    }, [loadAll]),
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  useEffect(() => {
    if (!isActive) return;
    const timer = setInterval(() => {
      void loadAll(true);
    }, LIVE_SYNC_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isActive, loadAll]);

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

  async function handleBookFacility(facilityId: string) {
    if (!selectedUnitId) return;
    const slot = BOOKING_SLOTS.find((s) => s.id === selectedSlotId) ?? BOOKING_SLOTS[0];
    setBusy(true);
    try {
      const targetDate = new Date(Date.now() + slot.dayOffset * 24 * 3600_000).toISOString().slice(0, 10);
      await mobileApiRequest('/facility-bookings', {
        method: 'POST',
        body: JSON.stringify({
          facilityId,
          unitId: selectedUnitId,
          startsAtUtc: `${targetDate}T${slot.startUtc}`,
          endsAtUtc: `${targetDate}T${slot.endUtc}`,
          guestCount: 2,
        }),
      });
      Alert.alert('Booking Tersimpan', `Slot ${slot.label} WIB (${targetDate}) berhasil dipesan.`);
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
      Alert.alert(
        'VA Sandbox Terbit',
        `Virtual Account Sandbox: ${res.checkout.virtualAccountNumber ?? res.checkout.providerReference}`,
      );
      await loadAll();
    } catch (err) {
      Alert.alert('Gagal Pembayaran', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: ServiceTab; label: string; icon: keyof typeof Ionicons.glyphMap }> = [
    { id: 'packages', label: 'Paket', icon: 'cube-outline' },
    { id: 'facilities', label: 'Fasilitas', icon: 'calendar-outline' },
    { id: 'visitors', label: 'Tamu', icon: 'people-outline' },
    { id: 'maintenance', label: 'Maintenance', icon: 'construct-outline' },
    { id: 'cctv', label: 'CCTV Privat', icon: 'videocam-outline' },
    { id: 'billing', label: 'Tagihan', icon: 'card-outline' },
    { id: 'inbox', label: `Inbox (${unreadCount})`, icon: 'notifications-outline' },
    { id: 'emergency', label: 'Darurat', icon: 'warning-outline' },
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
        <View>
          <Text style={styles.overline}>RESIDENT CONCIERGE</Text>
          <Text style={styles.heading}>Layanan Gedung</Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabRow}
        >
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <Pressable
                key={t.id}
                onPress={() => setTab(t.id)}
                style={[styles.tabPill, active && styles.tabPillActive]}
              >
                <Ionicons
                  name={t.icon}
                  size={15}
                  color={active ? colors.brand.gold200 : colors.brand.navy900}
                />
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {loading ? (
          <ActivityIndicator color={colors.brand.navy900} style={{ marginTop: 28 }} />
        ) : (
          <>
            {/* PACKAGES */}
            {tab === 'packages' && (
              <View style={styles.section}>
                {pickupQr && (
                  <View style={styles.qrPassCard}>
                    <Text style={styles.qrOverline}>QR ONE-TIME PICKUP AKTIF</Text>
                    <View style={styles.qrWhiteBox}>
                      <Ionicons name="qr-code" size={68} color={colors.brand.navy900} />
                      <Text style={styles.monoTokenDark}>{pickupQr.payload}</Text>
                    </View>
                    <Text style={styles.qrPassHint}>
                      Tunjukkan ke Resepsionis AVARA Residence. Token berlaku 1 kali serah terima.
                    </Text>
                  </View>
                )}

                {packages.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Ionicons name="cube-outline" size={28} color={colors.neutral.textMuted} />
                    <Text style={styles.meta}>Belum ada paket masuk untuk unit Anda.</Text>
                  </View>
                ) : (
                  packages.map((p) => {
                    const pill = statusPillColors(p.status);
                    return (
                      <View key={p.id} style={styles.card}>
                        <View style={styles.rowBetween}>
                          <View style={styles.rowGap}>
                            <View style={styles.iconGoldCircle}>
                              <Ionicons name="cube" size={18} color={colors.brand.gold600} />
                            </View>
                            <View>
                              <Text style={styles.cardTitle}>{p.courier}</Text>
                              <Text style={styles.meta}>
                                Unit {p.unit.unitCode} · {p.recipientName}
                              </Text>
                            </View>
                          </View>
                          <View style={[styles.badgePill, { backgroundColor: pill.bg }]}>
                            <Text style={[styles.badgePillText, { color: pill.fg }]}>
                              {p.status}
                            </Text>
                          </View>
                        </View>
                        {p.trackingNumber ? (
                          <Text style={styles.monoMeta}>Resi: {p.trackingNumber}</Text>
                        ) : null}
                        {p.status !== 'PICKED_UP' && (
                          <Pressable
                            disabled={busy}
                            onPress={() => void handleIssuePickupQr(p.id)}
                            style={styles.primaryBtn}
                          >
                            <Ionicons name="qr-code-outline" size={16} color={colors.brand.gold200} />
                            <Text style={styles.primaryBtnText}>Terbitkan QR One-Time Pickup</Text>
                          </Pressable>
                        )}
                      </View>
                    );
                  })
                )}
              </View>
            )}

            {/* FACILITIES (HIGH-RES PHOTO CARDS + INTUITIVE SLOT CHIPS) */}
            {tab === 'facilities' && (
              <View style={styles.section}>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Pilih Slot Jadwal Pemesanan</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, paddingTop: 4 }}
                  >
                    {BOOKING_SLOTS.map((slot) => {
                      const active = selectedSlotId === slot.id;
                      return (
                        <Pressable
                          key={slot.id}
                          onPress={() => setSelectedSlotId(slot.id)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {slot.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>

                {facilities.map((f) => (
                  <View key={f.id} style={styles.photoCard}>
                    <ImageBackground
                      source={facilityImageFor(f)}
                      style={styles.photoHero}
                      resizeMode="cover"
                    >
                      <View style={styles.photoScrim}>
                        <View style={styles.rowBetween}>
                          <View style={styles.photoTag}>
                            <Text style={styles.photoTagText}>
                              {f.requiresApproval ? 'PERLU APPROVAL' : 'AUTO-CONFIRM'}
                            </Text>
                          </View>
                          <View style={styles.priceBadge}>
                            <Text style={styles.priceBadgeText}>
                              {f.hourlyRateIdr === 0
                                ? 'GRATIS'
                                : `Rp ${f.hourlyRateIdr.toLocaleString('id-ID')}/jam`}
                            </Text>
                          </View>
                        </View>
                        <View>
                          <Text style={styles.photoTitle}>{f.name}</Text>
                          <Text style={styles.photoSub}>
                            Kapasitas {f.capacity} orang · {f.openTime}–{f.closeTime} WIB
                          </Text>
                        </View>
                      </View>
                    </ImageBackground>

                    <View style={styles.photoBody}>
                      <Pressable
                        disabled={busy}
                        onPress={() => void handleBookFacility(f.id)}
                        style={styles.primaryBtn}
                      >
                        <Ionicons name="calendar" size={16} color={colors.brand.gold200} />
                        <Text style={styles.primaryBtnText}>
                          Pesan ({BOOKING_SLOTS.find((s) => s.id === selectedSlotId)?.label})
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ))}

                {bookings.length > 0 && <Text style={styles.subTitle}>Riwayat Reservasi Anda</Text>}
                {bookings.map((b) => {
                  const pill = statusPillColors(b.status);
                  return (
                    <View key={b.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.cardTitle}>{b.facility.name}</Text>
                        <View style={[styles.badgePill, { backgroundColor: pill.bg }]}>
                          <Text style={[styles.badgePillText, { color: pill.fg }]}>{b.status}</Text>
                        </View>
                      </View>
                      <Text style={styles.meta}>
                        Tarif Snapshot: Rp {b.totalAmountSnapshotIdr.toLocaleString('id-ID')}
                      </Text>
                      {(b.status === 'PENDING' || b.status === 'CONFIRMED') && (
                        <Pressable onPress={() => void handleCancelBooking(b.id)} style={styles.dangerBtn}>
                          <Text style={styles.dangerBtnText}>Batalkan Reservasi</Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {/* VISITORS */}
            {tab === 'visitors' && (
              <View style={styles.section}>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Undang Pengunjung (QR Area Lobby)</Text>
                  <Text style={styles.meta}>
                    Akses masuk Lobby tidak otomatis memberikan akses pintu unit privat.
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={visitorName}
                    onChangeText={setVisitorName}
                    placeholder="Nama Lengkap Tamu"
                    placeholderTextColor={colors.neutral.textMuted}
                  />
                  <TextInput
                    style={styles.input}
                    value={visitorContact}
                    onChangeText={setVisitorContact}
                    placeholder="Nomor Telepon Tamu"
                    placeholderTextColor={colors.neutral.textMuted}
                    keyboardType="phone-pad"
                  />
                  <Pressable
                    disabled={busy}
                    onPress={() => void handleCreateVisitor()}
                    style={styles.primaryBtn}
                  >
                    <Ionicons name="person-add-outline" size={16} color={colors.brand.gold200} />
                    <Text style={styles.primaryBtnText}>Terbitkan Undangan QR Tamu</Text>
                  </Pressable>
                  {visitorQr && (
                    <View style={styles.qrPassCard}>
                      <Text style={styles.qrOverline}>VISITOR QR PASS · LOBBY ONLY</Text>
                      <View style={styles.qrWhiteBox}>
                        <Ionicons name="qr-code" size={62} color={colors.brand.navy900} />
                        <Text style={styles.monoTokenDark}>{visitorQr}</Text>
                      </View>
                    </View>
                  )}
                </View>

                {visitors.map((v) => {
                  const pill = statusPillColors(v.status);
                  return (
                    <View key={v.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.cardTitle}>{v.visitorName}</Text>
                        <View style={[styles.badgePill, { backgroundColor: pill.bg }]}>
                          <Text style={[styles.badgePillText, { color: pill.fg }]}>{v.status}</Text>
                        </View>
                      </View>
                      <Text style={styles.meta}>
                        {v.visitorType} · Kuota {v.usedCount}/{v.maxUses}
                      </Text>
                      {v.status === 'ACTIVE' && (
                        <Pressable onPress={() => void handleCancelVisitor(v.id)} style={styles.dangerBtn}>
                          <Text style={styles.dangerBtnText}>Batalkan Undangan</Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {/* MAINTENANCE */}
            {tab === 'maintenance' && (
              <View style={styles.section}>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Laporkan Kerusakan / Maintenance</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6, paddingVertical: 4 }}
                  >
                    {MAINT_CATS.map((cat) => (
                      <Pressable
                        key={cat}
                        onPress={() => setTicketCat(cat)}
                        style={[styles.chip, ticketCat === cat && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, ticketCat === cat && styles.chipTextActive]}>
                          {cat}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                  <TextInput
                    style={[styles.input, { height: 84, textAlignVertical: 'top', paddingTop: 10 }]}
                    multiline
                    value={ticketDesc}
                    onChangeText={setTicketDesc}
                    placeholder="Jelaskan kendala minimal 10 karakter..."
                    placeholderTextColor={colors.neutral.textMuted}
                  />
                  <Pressable
                    disabled={busy}
                    onPress={() => void handleCreateTicket()}
                    style={styles.primaryBtn}
                  >
                    <Ionicons name="send" size={15} color={colors.brand.gold200} />
                    <Text style={styles.primaryBtnText}>Kirim Tiket Maintenance</Text>
                  </Pressable>
                </View>

                {tickets.map((t) => {
                  const pill = statusPillColors(t.status);
                  return (
                    <View key={t.id} style={styles.timelineCard}>
                      <View style={styles.timelineAccent} />
                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.cardTitle}>{t.ticketNumber}</Text>
                          <View style={[styles.badgePill, { backgroundColor: pill.bg }]}>
                            <Text style={[styles.badgePillText, { color: pill.fg }]}>{t.status}</Text>
                          </View>
                        </View>
                        <Text style={styles.meta}>
                          {t.category} · Prioritas {t.priority}
                        </Text>
                        <Text style={styles.body}>{t.description}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {/* CCTV PRIVAT (REALISTIC THUMBNAILS + PERMANENT DEMO FOOTAGE WATERMARK) */}
            {tab === 'cctv' && (
              <View style={styles.section}>
                <View style={styles.dangerBox}>
                  <Text style={styles.dangerTitle}>Protected Demo Mode · Privasi Ketat</Text>
                  <Text style={styles.dangerBody}>
                    Anda hanya dapat mengakses kamera privat unit aktif Anda. Seluruh media bertanda
                    permanen DEMO FOOTAGE (bukan live stream).
                  </Text>
                </View>

                {cameraSession && (
                  <View style={styles.qrPassCard}>
                    <View style={styles.demoWatermarkPill}>
                      <Text style={styles.demoWatermarkText}>{cameraSession.overlayLabel}</Text>
                    </View>
                    <Text style={styles.photoTitle}>
                      {cameraSession.cameraCode} — {cameraSession.cameraName}
                    </Text>
                    <Text style={styles.photoSub}>
                      Mode: {cameraSession.integrationMode} · Signed TTL {cameraSession.expiresInSeconds}s
                    </Text>
                    <View style={styles.qrWhiteBox}>
                      <Text numberOfLines={2} style={styles.monoTokenDark}>
                        {cameraSession.streamUrl}
                      </Text>
                    </View>
                  </View>
                )}

                {cameras.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Ionicons name="lock-closed-outline" size={26} color={colors.neutral.textMuted} />
                    <Text style={styles.meta}>
                      Tidak ada kamera privat yang dapat diakses pada unit Anda saat ini.
                    </Text>
                  </View>
                ) : (
                  cameras.map((cam) => (
                    <View key={cam.id} style={styles.photoCard}>
                      <ImageBackground
                        source={cameraImageFor(cam)}
                        style={styles.photoHero}
                        resizeMode="cover"
                      >
                        <View style={styles.photoScrim}>
                          <View style={styles.rowBetween}>
                            <View style={styles.photoTag}>
                              <Text style={styles.photoTagText}>{cam.cameraCode}</Text>
                            </View>
                            <View style={styles.demoWatermarkPill}>
                              <Text style={styles.demoWatermarkText}>DEMO FOOTAGE</Text>
                            </View>
                          </View>
                          <View>
                            <Text style={styles.photoTitle}>{cam.cameraName}</Text>
                            <Text style={styles.photoSub}>Zona: {cam.privacyZone}</Text>
                          </View>
                        </View>
                      </ImageBackground>
                      <View style={styles.photoBody}>
                        <Pressable
                          disabled={busy}
                          onPress={() => void handleOpenCameraSession(cam.id)}
                          style={styles.primaryBtn}
                        >
                          <Ionicons name="play-circle" size={18} color={colors.brand.gold200} />
                          <Text style={styles.primaryBtnText}>Buka Sesi Signed Demo Footage</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}

                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Ajukan Permintaan Rekaman Area Umum</Text>
                  <TextInput
                    style={[styles.input, { height: 74, textAlignVertical: 'top', paddingTop: 10 }]}
                    multiline
                    value={footageReason}
                    onChangeText={setFootageReason}
                    placeholder="Jelaskan alasan/insiden (minimal 10 karakter)..."
                    placeholderTextColor={colors.neutral.textMuted}
                  />
                  <Pressable
                    disabled={busy}
                    onPress={() => void handleRequestCommonFootage()}
                    style={styles.primaryBtn}
                  >
                    <Text style={styles.primaryBtnText}>Kirim Permintaan Rekaman</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* BILLING */}
            {tab === 'billing' && (
              <View style={styles.section}>
                {checkoutInfo && (
                  <View style={styles.qrPassCard}>
                    <Text style={styles.qrOverline}>VIRTUAL ACCOUNT SANDBOX (SIMULATED)</Text>
                    <View style={styles.qrWhiteBox}>
                      <Text style={styles.monoTokenDark}>
                        {checkoutInfo.virtualAccountNumber ?? checkoutInfo.providerReference}
                      </Text>
                    </View>
                    <Text style={styles.qrPassHint}>
                      Ref: {checkoutInfo.providerReference} · Rp{' '}
                      {checkoutInfo.amountIdr.toLocaleString('id-ID')}
                    </Text>
                  </View>
                )}

                {invoices.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Ionicons name="receipt-outline" size={26} color={colors.neutral.textMuted} />
                    <Text style={styles.meta}>Belum ada tagihan pada akun Anda.</Text>
                  </View>
                ) : (
                  invoices.map((inv) => {
                    const pill = statusPillColors(inv.status);
                    return (
                      <View key={inv.id} style={styles.card}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.cardTitle}>{inv.invoiceNumber}</Text>
                          <View style={[styles.badgePill, { backgroundColor: pill.bg }]}>
                            <Text style={[styles.badgePillText, { color: pill.fg }]}>
                              {inv.status}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.meta}>
                          Periode {inv.billingPeriod} · Sisa Rp{' '}
                          {inv.remainingAmountIdr.toLocaleString('id-ID')} / Total Rp{' '}
                          {inv.totalAmountIdr.toLocaleString('id-ID')}
                        </Text>
                        <View style={styles.lineItemsBox}>
                          {inv.items.map((it) => (
                            <View key={it.id} style={styles.rowBetween}>
                              <Text style={styles.body}>{it.description}</Text>
                              <Text style={styles.monoMeta}>
                                Rp {it.amountIdr.toLocaleString('id-ID')}
                              </Text>
                            </View>
                          ))}
                        </View>
                        {inv.remainingAmountIdr > 0 && (
                          <Pressable
                            disabled={busy}
                            onPress={() => void handleInitiateSandboxPay(inv.id)}
                            style={styles.primaryBtn}
                          >
                            <Ionicons name="card" size={16} color={colors.brand.gold200} />
                            <Text style={styles.primaryBtnText}>Bayar via Sandbox VA</Text>
                          </Pressable>
                        )}
                      </View>
                    );
                  })
                )}
              </View>
            )}

            {/* INBOX */}
            {tab === 'inbox' && (
              <View style={styles.section}>
                <Text style={styles.subTitle}>Pengumuman Gedung</Text>
                {announcements.map((a) => {
                  const pill = statusPillColors(a.priority);
                  return (
                    <View key={a.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.cardTitle}>{a.title}</Text>
                        <View style={[styles.badgePill, { backgroundColor: pill.bg }]}>
                          <Text style={[styles.badgePillText, { color: pill.fg }]}>{a.priority}</Text>
                        </View>
                      </View>
                      <Text style={styles.body}>{a.body}</Text>
                    </View>
                  );
                })}
                <Text style={styles.subTitle}>Notifikasi Saya</Text>
                {notifications.map((n) => (
                  <View
                    key={n.id}
                    style={[styles.card, !n.readAt && { borderColor: colors.brand.gold200 }]}
                  >
                    <Text style={styles.cardTitle}>{n.title}</Text>
                    <Text style={styles.body}>{n.body}</Text>
                  </View>
                ))}
              </View>
            )}

            {/* EMERGENCY */}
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
                    placeholderTextColor={colors.neutral.textMuted}
                  />
                  <TextInput
                    style={styles.input}
                    value={incLocation}
                    onChangeText={setIncLocation}
                    placeholder="Lokasi kejadian"
                    placeholderTextColor={colors.neutral.textMuted}
                  />
                  <TextInput
                    style={[styles.input, { height: 84, textAlignVertical: 'top', paddingTop: 10 }]}
                    multiline
                    value={incDesc}
                    onChangeText={setIncDesc}
                    placeholder="Jelaskan kondisi darurat / gangguan keamanan..."
                    placeholderTextColor={colors.neutral.textMuted}
                  />
                  <Pressable
                    disabled={busy}
                    onPress={() => void handleReportIncident()}
                    style={styles.dangerSolidBtn}
                  >
                    <Ionicons name="shield" size={16} color="#FFFFFF" />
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
  overline: {
    color: colors.brand.gold600,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.3,
  },
  heading: { color: colors.brand.navy900, fontSize: 22, fontWeight: '800', marginTop: 2 },
  subTitle: { color: colors.brand.navy900, fontSize: 14, fontWeight: '800', marginTop: 4 },
  tabRow: { gap: 8, paddingVertical: 4 },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.neutral.border,
    backgroundColor: colors.neutral.surface,
  },
  tabPillActive: { backgroundColor: colors.brand.navy900, borderColor: colors.brand.navy900 },
  tabText: { color: colors.brand.navy900, fontSize: 12, fontWeight: '700' },
  tabTextActive: { color: '#FFFFFF' },
  section: { gap: 12 },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 16,
    gap: 10,
  },
  emptyCard: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  iconGoldCircle: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: colors.brand.gold100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { color: colors.brand.navy900, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  badgePill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  badgePillText: { fontSize: 10, fontWeight: '800' },
  body: { color: colors.neutral.textPrimary, fontSize: 13, lineHeight: 19 },
  meta: { color: colors.neutral.textSecondary, fontSize: 12, lineHeight: 17 },
  monoMeta: { fontFamily: 'monospace', fontSize: 12, fontWeight: '700', color: colors.brand.navy900 },
  input: {
    borderWidth: 1,
    borderColor: colors.neutral.borderStrong,
    borderRadius: layout.radius.md,
    paddingHorizontal: 13,
    minHeight: 46,
    fontSize: 14,
    color: colors.neutral.textPrimary,
    backgroundColor: colors.neutral.canvas,
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: layout.radius.md,
    backgroundColor: colors.brand.navy900,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  dangerBtn: {
    minHeight: 44,
    borderRadius: layout.radius.md,
    borderWidth: 1,
    borderColor: colors.semantic.dangerBorder,
    backgroundColor: colors.semantic.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtnText: { color: colors.semantic.dangerText, fontSize: 12, fontWeight: '700' },
  dangerSolidBtn: {
    minHeight: 48,
    borderRadius: layout.radius.md,
    backgroundColor: colors.semantic.dangerText,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  qrPassCard: {
    backgroundColor: colors.brand.navy900,
    borderRadius: layout.radius.xl,
    padding: 18,
    gap: 10,
  },
  qrOverline: {
    color: colors.brand.gold500,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  qrWhiteBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    gap: 8,
    borderWidth: 2,
    borderColor: colors.brand.gold200,
  },
  monoTokenDark: {
    fontFamily: 'monospace',
    fontSize: 12,
    fontWeight: '700',
    color: colors.brand.navy900,
    textAlign: 'center',
  },
  qrPassHint: { color: '#CBD5E1', fontSize: 11, textAlign: 'center', lineHeight: 16 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.neutral.borderStrong,
    backgroundColor: colors.neutral.canvas,
  },
  chipActive: { backgroundColor: colors.brand.navy900, borderColor: colors.brand.navy900 },
  chipText: { fontSize: 12, fontWeight: '600', color: colors.brand.navy900 },
  chipTextActive: { color: colors.brand.gold100 },
  photoCard: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.xl,
    overflow: 'hidden',
  },
  photoHero: { width: '100%', height: 170 },
  photoScrim: {
    flex: 1,
    backgroundColor: 'rgba(9, 19, 37, 0.52)',
    padding: 14,
    justifyContent: 'space-between',
  },
  photoTag: {
    backgroundColor: 'rgba(15, 30, 54, 0.85)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  photoTagText: { color: colors.brand.gold100, fontSize: 10, fontWeight: '800' },
  priceBadge: {
    backgroundColor: colors.brand.gold100,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  priceBadgeText: { color: colors.brand.navy900, fontSize: 11, fontWeight: '800' },
  photoTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  photoSub: { color: '#E2E8F0', fontSize: 12, marginTop: 2 },
  photoBody: { padding: 14 },
  demoWatermarkPill: {
    alignSelf: 'flex-start',
    backgroundColor: colors.semantic.dangerText,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  demoWatermarkText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  timelineCard: {
    flexDirection: 'row',
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 14,
    gap: 12,
  },
  timelineAccent: {
    width: 4,
    borderRadius: 2,
    backgroundColor: colors.brand.gold500,
  },
  lineItemsBox: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.neutral.border,
    paddingVertical: 8,
    gap: 6,
  },
  dangerBox: {
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 14,
    gap: 6,
  },
  dangerTitle: { color: colors.semantic.dangerText, fontSize: 13, fontWeight: '800' },
  dangerBody: { color: '#7A271A', fontSize: 12, lineHeight: 18 },
  dangerContact: { color: colors.semantic.dangerText, fontSize: 13, fontWeight: '800', marginTop: 4 },
});

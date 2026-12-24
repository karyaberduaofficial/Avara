import 'dotenv/config';
import path from 'node:path';
import dotenv from 'dotenv';
import argon2 from 'argon2';
import {
  PrismaClient,
  RoleCode,
  AccountStatus,
  OccupancyMode,
  UnitRelationshipType,
  AreaType,
  AuditResult,
  DeviceCategory,
  IntegrationMode,
  DeviceLifecycleStatus,
  AccessMethod,
  CredentialStatus,
  SceneKey,
  AnnouncementPriority,
  InvoiceStatus,
  MaintenanceTicketStatus,
  PackageStatus,
  PrivacyZone,
  TicketPriority,
} from '@prisma/client';
import { PERMISSION_KEYS, ROLE_PERMISSIONS_BASELINE } from '@avara/shared-types';

// Load root monorepo .env when run from apps/api
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const prisma = new PrismaClient();

const ROLE_METADATA: Record<RoleCode, { name: string; description: string }> = {
  SUPER_ADMIN: {
    name: 'Super Admin',
    description: 'Administrator teknis platform. Tidak otomatis mengakses CCTV privat penghuni.',
  },
  BUILDING_MANAGER: {
    name: 'Building Manager',
    description: 'Pengawas operasional gedung, penghuni, fasilitas, perangkat, dan maintenance.',
  },
  RECEPTIONIST: {
    name: 'Receptionist',
    description: 'Pengelola paket, pengambilan paket, komunikasi penghuni, dan registrasi tamu.',
  },
  SECURITY: {
    name: 'Security',
    description: 'Verifikasi tamu, penanganan insiden, dan pemantauan CCTV area umum ditugaskan.',
  },
  TECHNICIAN: {
    name: 'Technician',
    description: 'Pelaksana work order maintenance sesuai penugasan dan dokumentasi perangkat.',
  },
  UNIT_OWNER: {
    name: 'Unit Owner',
    description: 'Pemilik resmi unit apartemen (akses dibatasi saat status TENANT_OCCUPIED).',
  },
  TENANT: {
    name: 'Tenant',
    description: 'Penghuni unit berdasarkan perjanjian sewa (lease) aktif.',
  },
  FAMILY_MEMBER: {
    name: 'Family Member',
    description: 'Anggota keluarga penghuni dengan izin turunan terbatas.',
  },
  GUEST: {
    name: 'Guest',
    description: 'Pengunjung sementara dengan undangan terbatas waktu dan area.',
  },
};

async function main() {
  const seedPassword = process.env.DEMO_SEED_PASSWORD;
  if (!seedPassword || seedPassword.length < 12) {
    throw new Error('DEMO_SEED_PASSWORD environment variable (>= 12 chars) is required for seeding.');
  }

  console.log('Seeding AVARA Residence core database...');

  // 1. Permissions
  const permissionRecords = new Map<string, string>();
  for (const key of PERMISSION_KEYS) {
    const p = await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, description: `Permission ${key}` },
    });
    permissionRecords.set(key, p.id);
  }

  // 2. Roles & RolePermissions
  const roleRecords = new Map<RoleCode, string>();
  for (const roleCode of Object.keys(ROLE_METADATA) as RoleCode[]) {
    const meta = ROLE_METADATA[roleCode];
    const role = await prisma.role.upsert({
      where: { code: roleCode },
      update: { name: meta.name, description: meta.description },
      create: { code: roleCode, name: meta.name, description: meta.description },
    });
    roleRecords.set(roleCode, role.id);

    const baselinePerms = ROLE_PERMISSIONS_BASELINE[roleCode];
    for (const permKey of baselinePerms) {
      const permId = permissionRecords.get(permKey);
      if (permId) {
        await prisma.rolePermission.upsert({
          where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
          update: {},
          create: { roleId: role.id, permissionId: permId },
        });
      }
    }
  }

  // 3. Building, 3 Floors, Common Areas, and 6 Units
  const building = await prisma.building.upsert({
    where: { code: 'AVARA-RES-01' },
    update: {},
    create: {
      code: 'AVARA-RES-01',
      name: 'AVARA Residence',
      timezone: 'Asia/Jakarta',
      address: 'Jl. Mega Kuningan Raya No. 88, Jakarta Selatan',
    },
  });

  const floorSpecs = [
    { floorNumber: 1, name: 'Lantai 1 — Lobby & Concierge' },
    { floorNumber: 8, name: 'Lantai 8 — Residensial' },
    { floorNumber: 12, name: 'Lantai 12 — Residensial Eksekutif' },
  ];
  const floorRecords = new Map<number, string>();
  for (const f of floorSpecs) {
    const rec = await prisma.floor.upsert({
      where: { buildingId_floorNumber: { buildingId: building.id, floorNumber: f.floorNumber } },
      update: { name: f.name },
      create: { buildingId: building.id, floorNumber: f.floorNumber, name: f.name },
    });
    floorRecords.set(f.floorNumber, rec.id);
  }

  const areaSpecs: Array<{ code: string; name: string; areaType: AreaType; floorNum: number; isPublic: boolean }> = [
    { code: 'LOBBY-MAIN', name: 'Main Lobby & Reception', areaType: AreaType.LOBBY, floorNum: 1, isPublic: true },
    { code: 'CONCIERGE-01', name: 'Concierge & Package Room', areaType: AreaType.CONCIERGE, floorNum: 1, isPublic: false },
    { code: 'SEC-POST-01', name: 'Pos Keamanan Utama', areaType: AreaType.SECURITY_POST, floorNum: 1, isPublic: false },
    { code: 'CORRIDOR-08', name: 'Koridor Lantai 8', areaType: AreaType.CORRIDOR, floorNum: 8, isPublic: false },
    { code: 'CORRIDOR-12', name: 'Koridor Lantai 12', areaType: AreaType.CORRIDOR, floorNum: 12, isPublic: false },
    { code: 'FAC-GYM-01', name: 'AVARA Fitness & Gym Center', areaType: AreaType.FACILITY, floorNum: 1, isPublic: false },
  ];
  const areaRecords = new Map<string, string>();
  for (const a of areaSpecs) {
    const rec = await prisma.area.upsert({
      where: { buildingId_code: { buildingId: building.id, code: a.code } },
      update: { name: a.name, areaType: a.areaType },
      create: {
        buildingId: building.id,
        floorId: floorRecords.get(a.floorNum) ?? null,
        code: a.code,
        name: a.name,
        areaType: a.areaType,
        isPublic: a.isPublic,
      },
    });
    areaRecords.set(a.code, rec.id);
  }

  const unitSpecs: Array<{ code: string; floorNum: number; occupancy: OccupancyMode; beds: number; sqm: number }> = [
    { code: '08A', floorNum: 8, occupancy: OccupancyMode.OWNER_OCCUPIED, beds: 2, sqm: 68.5 },
    { code: '08B', floorNum: 8, occupancy: OccupancyMode.VACANT, beds: 2, sqm: 68.5 },
    { code: '08C', floorNum: 8, occupancy: OccupancyMode.UNDER_HANDOVER, beds: 1, sqm: 45.0 },
    { code: '12A', floorNum: 12, occupancy: OccupancyMode.TENANT_OCCUPIED, beds: 3, sqm: 112.0 },
    { code: '12B', floorNum: 12, occupancy: OccupancyMode.OWNER_OCCUPIED, beds: 3, sqm: 112.0 },
    { code: '12C', floorNum: 12, occupancy: OccupancyMode.VACANT, beds: 2, sqm: 84.0 },
  ];
  const unitRecords = new Map<string, string>();
  for (const u of unitSpecs) {
    const rec = await prisma.unit.upsert({
      where: { buildingId_unitCode: { buildingId: building.id, unitCode: u.code } },
      update: { occupancyMode: u.occupancy },
      create: {
        buildingId: building.id,
        floorId: floorRecords.get(u.floorNum)!,
        unitCode: u.code,
        occupancyMode: u.occupancy,
        bedroomCount: u.beds,
        areaSqm: u.sqm,
      },
    });
    unitRecords.set(u.code, rec.id);
  }

  // 4. Demo Accounts (9 fictional accounts covering all 8 operational/resident roles + 1 inactive account for security testing)
  const passwordHash = await argon2.hash(seedPassword, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  const userSpecs: Array<{ email: string; fullName: string; phone: string; role: RoleCode; status: AccountStatus }> = [
    { email: 'superadmin@avara-demo.id', fullName: 'Raka Mahendra', phone: '+628110000001', role: RoleCode.SUPER_ADMIN, status: AccountStatus.ACTIVE },
    { email: 'manager@avara-demo.id', fullName: 'Sinta Wijaya', phone: '+628110000002', role: RoleCode.BUILDING_MANAGER, status: AccountStatus.ACTIVE },
    { email: 'reception@avara-demo.id', fullName: 'Rina Lestari', phone: '+628110000003', role: RoleCode.RECEPTIONIST, status: AccountStatus.ACTIVE },
    { email: 'security@avara-demo.id', fullName: 'Agus Setiawan', phone: '+628110000004', role: RoleCode.SECURITY, status: AccountStatus.ACTIVE },
    { email: 'technician@avara-demo.id', fullName: 'Hendra Gunawan', phone: '+628110000005', role: RoleCode.TECHNICIAN, status: AccountStatus.ACTIVE },
    { email: 'owner.12a@avara-demo.id', fullName: 'Budi Santoso', phone: '+628110000006', role: RoleCode.UNIT_OWNER, status: AccountStatus.ACTIVE },
    { email: 'tenant.12a@avara-demo.id', fullName: 'Nadia Kusuma', phone: '+628110000007', role: RoleCode.TENANT, status: AccountStatus.ACTIVE },
    { email: 'family.12a@avara-demo.id', fullName: 'Arif Kusuma', phone: '+628110000008', role: RoleCode.FAMILY_MEMBER, status: AccountStatus.ACTIVE },
    { email: 'inactive.user@avara-demo.id', fullName: 'Akun Nonaktif Demo', phone: '+628110000009', role: RoleCode.TENANT, status: AccountStatus.INACTIVE },
  ];

  const userRecords = new Map<string, string>();
  for (const u of userSpecs) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { fullName: u.fullName, accountStatus: u.status, passwordHash },
      create: {
        email: u.email,
        fullName: u.fullName,
        phone: u.phone,
        passwordHash,
        accountStatus: u.status,
      },
    });
    userRecords.set(u.email, user.id);

    const roleId = roleRecords.get(u.role)!;
    const existingRole = await prisma.userRole.findFirst({
      where: { userId: user.id, roleId, scopeType: 'BUILDING', scopeId: building.id },
    });
    if (!existingRole) {
      await prisma.userRole.create({
        data: { userId: user.id, roleId, scopeType: 'BUILDING', scopeId: building.id },
      });
    }
  }

  // 5. Unit Relationships & Active Lease for Unit 12A (TENANT_OCCUPIED) and Unit 12B (OWNER_OCCUPIED)
  const unit12A = unitRecords.get('12A')!;
  const unit12B = unitRecords.get('12B')!;
  const ownerId = userRecords.get('owner.12a@avara-demo.id')!;
  const tenantId = userRecords.get('tenant.12a@avara-demo.id')!;
  const familyId = userRecords.get('family.12a@avara-demo.id')!;

  const ensureRel = async (unitId: string, userId: string, relationshipType: UnitRelationshipType) => {
    const existing = await prisma.unitRelationship.findFirst({
      where: { unitId, userId, relationshipType, status: 'ACTIVE' },
    });
    if (!existing) {
      await prisma.unitRelationship.create({
        data: { unitId, userId, relationshipType, status: 'ACTIVE' },
      });
    }
  };

  // Owner owns both 12A (rented to Tenant -> Owner restricted by TENANT_OCCUPIED) and 12B (Owner Occupied)
  await ensureRel(unit12A, ownerId, UnitRelationshipType.UNIT_OWNER);
  await ensureRel(unit12B, ownerId, UnitRelationshipType.UNIT_OWNER);
  await ensureRel(unit12A, tenantId, UnitRelationshipType.TENANT);
  await ensureRel(unit12A, familyId, UnitRelationshipType.FAMILY_MEMBER);

  const existingLease = await prisma.lease.findFirst({
    where: { unitId: unit12A, tenantUserId: tenantId, status: 'ACTIVE' },
  });
  if (!existingLease) {
    await prisma.lease.create({
      data: {
        unitId: unit12A,
        tenantUserId: tenantId,
        startsAt: new Date('2026-01-01T00:00:00.000Z'),
        endsAt: new Date('2027-01-01T00:00:00.000Z'),
        status: 'ACTIVE',
        notes: 'Kontrak sewa tahunan Unit 12A (Demo Seed)',
      },
    });
  }

  // 6. Smart Door Access Devices, Access Points & Credentials (Phase 3 — SIMULATED Mode)
  const lobbyAreaId = areaRecords.get('LOBBY-MAIN')!;
  const nowSeen = new Date();

  const lockSpecs = [
    {
      deviceCode: 'LOCK-LOBBY-01',
      name: 'Access Controller Lobby Utama',
      unitId: null as string | null,
      areaId: lobbyAreaId as string | null,
      hasDoorSensor: true,
      apCode: 'AP-LOBBY-MAIN',
      apName: 'Pintu Utama Lobby AVARA',
      locationLabel: 'Lantai 1 — Main Lobby Gate',
    },
    {
      deviceCode: 'LOCK-12A-01',
      name: 'Smart Lock Unit 12A',
      unitId: unit12A,
      areaId: null,
      hasDoorSensor: false, // Explicitly no physical door sensor -> UI MUST stop at DEVICE_ACKNOWLEDGED
      apCode: 'AP-UNIT-12A',
      apName: 'Pintu Utama Unit 12A',
      locationLabel: 'Lantai 12 — Unit 12A',
    },
    {
      deviceCode: 'LOCK-12B-01',
      name: 'Smart Lock Unit 12B',
      unitId: unit12B,
      areaId: null,
      hasDoorSensor: true,
      apCode: 'AP-UNIT-12B',
      apName: 'Pintu Utama Unit 12B',
      locationLabel: 'Lantai 12 — Unit 12B',
    },
  ];

  const accessPointRecords = new Map<string, string>();
  for (const ls of lockSpecs) {
    const dev = await prisma.device.upsert({
      where: { deviceCode: ls.deviceCode },
      update: {
        hasDoorSensor: ls.hasDoorSensor,
        lifecycleStatus: DeviceLifecycleStatus.ONLINE,
        lastSeenAt: nowSeen,
      },
      create: {
        buildingId: building.id,
        unitId: ls.unitId,
        areaId: ls.areaId,
        deviceCode: ls.deviceCode,
        name: ls.name,
        category: DeviceCategory.ACCESS,
        integrationMode: IntegrationMode.SIMULATED,
        vendor: 'AVARA-SIM',
        model: 'SmartLock-QR-Sim-v1',
        lifecycleStatus: DeviceLifecycleStatus.ONLINE,
        hasDoorSensor: ls.hasDoorSensor,
        lastSeenAt: nowSeen,
      },
    });

    const ap = await prisma.accessPoint.upsert({
      where: { code: ls.apCode },
      update: { hasDoorSensor: ls.hasDoorSensor, deviceId: dev.id },
      create: {
        buildingId: building.id,
        unitId: ls.unitId,
        areaId: ls.areaId,
        deviceId: dev.id,
        code: ls.apCode,
        name: ls.apName,
        locationLabel: ls.locationLabel,
        hasDoorSensor: ls.hasDoorSensor,
      },
    });
    accessPointRecords.set(ls.apCode, ap.id);
  }

  const credSpecs: Array<{
    ref: string;
    userId: string;
    unitId: string | null;
    apCode: string | null;
    method: AccessMethod;
  }> = [
    { ref: 'CRD-QR-TENANT-12A', userId: tenantId, unitId: unit12A, apCode: null, method: AccessMethod.DYNAMIC_QR },
    { ref: 'CRD-NFC-TENANT-12A', userId: tenantId, unitId: unit12A, apCode: 'AP-UNIT-12A', method: AccessMethod.NFC_CARD },
    { ref: 'CRD-QR-FAMILY-12A', userId: familyId, unitId: unit12A, apCode: null, method: AccessMethod.DYNAMIC_QR },
    { ref: 'CRD-QR-OWNER-12B', userId: ownerId, unitId: unit12B, apCode: null, method: AccessMethod.DYNAMIC_QR },
    { ref: 'CRD-QR-OWNER-12A', userId: ownerId, unitId: unit12A, apCode: 'AP-UNIT-12A', method: AccessMethod.DYNAMIC_QR },
    { ref: 'CRD-QR-MANAGER', userId: userRecords.get('manager@avara-demo.id')!, unitId: null, apCode: 'AP-LOBBY-MAIN', method: AccessMethod.DYNAMIC_QR },
  ];

  for (const cs of credSpecs) {
    await prisma.accessCredential.upsert({
      where: { credentialRef: cs.ref },
      update: { status: CredentialStatus.ACTIVE, revokedAt: null },
      create: {
        userId: cs.userId,
        unitId: cs.unitId,
        accessPointId: cs.apCode ? accessPointRecords.get(cs.apCode) ?? null : null,
        method: cs.method,
        credentialRef: cs.ref,
        status: CredentialStatus.ACTIVE,
      },
    });
  }

  // 7. Room Control Devices, Capabilities, Initial States & Scenes (Phase 4 — SIMULATED)
  const roomDevices: Array<{
    code: string;
    name: string;
    unitId: string;
    category: DeviceCategory;
    lifecycle: DeviceLifecycleStatus;
    isSafetyCritical: boolean;
    capabilities: string[];
    initialState: Record<string, unknown>;
  }> = [
    {
      code: 'LAMP-12A-LR',
      name: 'Smart Lamp Ruang Tamu 12A',
      unitId: unit12A,
      category: DeviceCategory.LIGHTING,
      lifecycle: DeviceLifecycleStatus.ONLINE,
      isSafetyCritical: false,
      capabilities: ['SET_POWER', 'SET_BRIGHTNESS'],
      initialState: { power: true, brightness: 80 },
    },
    {
      code: 'AC-12A-MAIN',
      name: 'AC Ruang Utama 12A',
      unitId: unit12A,
      category: DeviceCategory.CLIMATE,
      lifecycle: DeviceLifecycleStatus.ONLINE,
      isSafetyCritical: false,
      capabilities: ['SET_POWER', 'SET_TEMPERATURE'],
      initialState: { power: true, tempC: 23, mode: 'COOL' },
    },
    {
      code: 'CURT-12A-BL',
      name: 'Smart Curtain Balkon 12A',
      unitId: unit12A,
      category: DeviceCategory.CURTAIN,
      lifecycle: DeviceLifecycleStatus.OFFLINE, // Seeded OFFLINE to prove honest offline failure
      isSafetyCritical: false,
      capabilities: ['SET_POSITION'],
      initialState: { position: 50 },
    },
    {
      code: 'SMK-12A-SAF',
      name: 'Smoke & Water Leak Detector 12A',
      unitId: unit12A,
      category: DeviceCategory.SAFETY_SENSOR,
      lifecycle: DeviceLifecycleStatus.ONLINE,
      isSafetyCritical: true, // Strictly protected from resident power-off & scenes (FR-IOT-007)
      capabilities: ['READ_ONLY'],
      initialState: { armed: true, smokeDetected: false, waterLeakDetected: false },
    },
    {
      code: 'LAMP-12B-LR',
      name: 'Smart Lamp Ruang Tamu 12B',
      unitId: unit12B,
      category: DeviceCategory.LIGHTING,
      lifecycle: DeviceLifecycleStatus.ONLINE,
      isSafetyCritical: false,
      capabilities: ['SET_POWER', 'SET_BRIGHTNESS'],
      initialState: { power: false, brightness: 100 },
    },
  ];

  const roomDeviceIds = new Map<string, string>();
  for (const rd of roomDevices) {
    const dev = await prisma.device.upsert({
      where: { deviceCode: rd.code },
      update: {
        name: rd.name,
        isSafetyCritical: rd.isSafetyCritical,
        lifecycleStatus: rd.lifecycle,
        lastSeenAt: rd.lifecycle === DeviceLifecycleStatus.ONLINE ? nowSeen : null,
      },
      create: {
        buildingId: building.id,
        unitId: rd.unitId,
        deviceCode: rd.code,
        name: rd.name,
        category: rd.category,
        integrationMode: IntegrationMode.SIMULATED,
        vendor: 'AVARA-SIM',
        model: `Sim-${rd.category}-v1`,
        lifecycleStatus: rd.lifecycle,
        isSafetyCritical: rd.isSafetyCritical,
        lastSeenAt: rd.lifecycle === DeviceLifecycleStatus.ONLINE ? nowSeen : null,
      },
    });
    roomDeviceIds.set(rd.code, dev.id);

    for (const cap of rd.capabilities) {
      await prisma.deviceCapability.upsert({
        where: { deviceId_capabilityKey: { deviceId: dev.id, capabilityKey: cap } },
        update: {},
        create: { deviceId: dev.id, capabilityKey: cap },
      });
    }

    const stateCount = await prisma.deviceState.count({ where: { deviceId: dev.id } });
    if (stateCount === 0) {
      await prisma.deviceState.create({
        data: { deviceId: dev.id, stateJson: rd.initialState as object },
      });
    }
  }

  // Unit 12A Scenes (FR-IOT-005..007 — Safety sensor strictly excluded)
  const lamp12AId = roomDeviceIds.get('LAMP-12A-LR')!;
  const ac12AId = roomDeviceIds.get('AC-12A-MAIN')!;
  const sceneSpecs: Array<{
    key: SceneKey;
    name: string;
    actions: Array<{ deviceId: string; command: string; payload: Record<string, unknown>; seq: number }>;
  }> = [
    {
      key: SceneKey.WELCOME_HOME,
      name: 'Welcome Home',
      actions: [
        { deviceId: lamp12AId, command: 'SET_POWER', payload: { value: true, brightness: 85 }, seq: 1 },
        { deviceId: ac12AId, command: 'SET_POWER', payload: { value: true, tempC: 23 }, seq: 2 },
      ],
    },
    {
      key: SceneKey.SLEEPING,
      name: 'Sleeping',
      actions: [
        { deviceId: lamp12AId, command: 'SET_POWER', payload: { value: false }, seq: 1 },
        { deviceId: ac12AId, command: 'SET_TEMPERATURE', payload: { tempC: 25 }, seq: 2 },
      ],
    },
    {
      key: SceneKey.LEAVING,
      name: 'Leaving',
      actions: [
        { deviceId: lamp12AId, command: 'SET_POWER', payload: { value: false }, seq: 1 },
        { deviceId: ac12AId, command: 'SET_POWER', payload: { value: false }, seq: 2 },
      ],
    },
  ];

  for (const sc of sceneSpecs) {
    const scene = await prisma.scene.upsert({
      where: { unitId_sceneKey: { unitId: unit12A, sceneKey: sc.key } },
      update: { name: sc.name },
      create: { unitId: unit12A, sceneKey: sc.key, name: sc.name },
    });
    const existingActions = await prisma.sceneAction.count({ where: { sceneId: scene.id } });
    if (existingActions === 0) {
      for (const a of sc.actions) {
        await prisma.sceneAction.create({
          data: {
            sceneId: scene.id,
            deviceId: a.deviceId,
            command: a.command,
            payload: a.payload as object,
            sequence: a.seq,
          },
        });
      }
    }
  }

  // 8. Building Services Seed Data (Phase 5: Facilities, Maintenance History, Sample Package & Announcement)
  const mgrId = userRecords.get('manager@avara-demo.id')!;
  const recId = userRecords.get('reception@avara-demo.id')!;
  const techId = userRecords.get('technician@avara-demo.id')!;

  const facilitySpecs = [
    {
      code: 'FAC-MEETING-01',
      name: 'Executive Meeting Room Lantai 1',
      description: 'Ruang rapat kedap suara dengan layar 4K & video conference untuk penghuni.',
      capacity: 12,
      openTime: '07:00',
      closeTime: '22:00',
      minDurationMinutes: 60,
      maxDurationMinutes: 240,
      hourlyRateIdr: 150000,
      requiresApproval: true,
      cancellationPolicy: 'Pembatalan gratis maksimal 4 jam sebelum jadwal dimulai.',
    },
    {
      code: 'FAC-BBQ-ROOF',
      name: 'Rooftop BBQ & Sky Lounge',
      description: 'Area santai terbuka untuk acara keluarga penghuni dengan pemanggang listrik.',
      capacity: 20,
      openTime: '08:00',
      closeTime: '22:00',
      minDurationMinutes: 60,
      maxDurationMinutes: 240,
      hourlyRateIdr: 200000,
      requiresApproval: false,
      cancellationPolicy: 'Pembatalan gratis maksimal 2 jam sebelum jadwal dimulai.',
    },
    {
      code: 'FAC-GYM-STUDIO',
      name: 'Private Wellness & Yoga Studio',
      description: 'Studio olahraga privat berpendingin ruangan khusus penghuni aktif AVARA Residence.',
      capacity: 6,
      openTime: '06:00',
      closeTime: '22:00',
      minDurationMinutes: 60,
      maxDurationMinutes: 120,
      hourlyRateIdr: 0,
      requiresApproval: false,
      cancellationPolicy: 'Pembatalan bebas hingga 1 jam sebelum sesi dimulai.',
    },
  ];

  for (const fac of facilitySpecs) {
    await prisma.facility.upsert({
      where: { code: fac.code },
      update: { name: fac.name, hourlyRateIdr: fac.hourlyRateIdr, isActive: true },
      create: {
        buildingId: building.id,
        areaId: areaRecords.get('FACILITY-ROOF') ?? null,
        ...fac,
      },
    });
  }

  // Seed 1 historical Maintenance Ticket + Asset Record on AC-12A-MAIN (FR-MNT-009..010)
  let sampleTicket = await prisma.maintenanceTicket.findUnique({
    where: { ticketNumber: 'MNT-20261201-0001' },
  });
  if (!sampleTicket) {
    sampleTicket = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: 'MNT-20261201-0001',
        buildingId: building.id,
        unitId: unit12A,
        deviceId: ac12AId,
        reporterUserId: tenantId,
        category: 'HVAC / AC',
        description: 'Servis berkala & pembersihan filter AC Ruang Utama 12A karena hembusan udara berkurang.',
        priority: TicketPriority.MEDIUM,
        status: MaintenanceTicketStatus.CLOSED,
        resolutionSummary: 'Filter dibersihkan dan tekanan freon diverifikasi normal (135 PSI).',
        closedByUserId: mgrId,
        closedAt: new Date('2026-12-02T09:30:00.000Z'),
      },
    });
  }
  const existingWo = await prisma.workOrder.findUnique({ where: { ticketId: sampleTicket.id } });
  if (!existingWo) {
    await prisma.workOrder.create({
      data: {
        ticketId: sampleTicket.id,
        assignedTechnicianId: techId,
        assignedByUserId: mgrId,
        startedAt: new Date('2026-12-02T07:30:00.000Z'),
        completedAt: new Date('2026-12-02T09:00:00.000Z'),
        notes: 'Pembersihan evaporator & drainase selesai tanpa penggantian komponen.',
      },
    });
    await prisma.maintenanceUpdate.create({
      data: {
        ticketId: sampleTicket.id,
        actorUserId: techId,
        previousStatus: MaintenanceTicketStatus.IN_PROGRESS,
        nextStatus: MaintenanceTicketStatus.RESOLVED,
        note: 'Filter AC telah dibersihkan, suhu output stabil di 22°C.',
      },
    });
    await prisma.maintenanceRecord.create({
      data: {
        deviceId: ac12AId,
        ticketId: sampleTicket.id,
        technicianId: techId,
        failureCategory: 'FILTER_CLOGGED',
        summary: 'Pembersihan filter dan pengecekan tekanan refrigeran berkala.',
        resolvedAt: new Date('2026-12-02T09:00:00.000Z'),
      },
    });
  }

  // Seed 1 active waiting Package for Unit 12A
  const pkgCount = await prisma.packageItem.count({ where: { unitId: unit12A } });
  if (pkgCount === 0) {
    const pkg = await prisma.packageItem.create({
      data: {
        buildingId: building.id,
        unitId: unit12A,
        recipientUserId: tenantId,
        recipientName: 'Nadia Kusuma',
        courier: 'JNE Express',
        trackingNumber: 'JNE-AVR-20261223',
        notes: 'Kotak sedang disimpan di loker concierge B2',
        status: PackageStatus.NOTIFIED,
        receivedByUserId: recId,
      },
    });
    await prisma.packageEvent.create({
      data: {
        packageId: pkg.id,
        actorUserId: recId,
        eventType: 'RECEIVED',
        note: 'Paket diterima di meja resepsionis AVARA Residence.',
      },
    });
  }

  // Seed 1 initial Building Announcement
  const annCount = await prisma.announcement.count();
  if (annCount === 0) {
    await prisma.announcement.create({
      data: {
        buildingId: building.id,
        authorUserId: mgrId,
        title: 'Jadwal Pemeliharaan Berkala Lift Penumpang B',
        body: 'Pemeliharaan rutin Lift Penumpang B dilaksanakan Sabtu pukul 09.00–11.00 WIB. Lift A dan Lift Service tetap beroperasi penuh.',
        priority: AnnouncementPriority.IMPORTANT,
        targetScope: 'ALL',
        targetUnitIds: [],
      },
    });
  }

  // 9. CCTV Demo Cameras & Multi-Item Billing Invoices (Phase 6)
  const cctvSpecs = [
    {
      deviceCode: 'CCTV-LOBBY-01',
      cameraCode: 'CAM-LOBBY-01',
      cameraName: 'Kamera Lobby Utama AVARA',
      privacyZone: PrivacyZone.COMMON_RESTRICTED,
      unitId: null as string | null,
      areaId: lobbyAreaId as string | null,
      streamSourceRef: 'demo/lobby-main-demo.mp4',
    },
    {
      deviceCode: 'CCTV-12A-LR',
      cameraCode: 'CAM-12A-LR',
      cameraName: 'Kamera Privat Ruang Tamu Unit 12A',
      privacyZone: PrivacyZone.PRIVATE_UNIT,
      unitId: unit12A,
      areaId: null,
      streamSourceRef: 'demo/unit-12a-living-demo.mp4',
    },
    {
      deviceCode: 'CCTV-12B-LR',
      cameraCode: 'CAM-12B-LR',
      cameraName: 'Kamera Privat Ruang Tamu Unit 12B',
      privacyZone: PrivacyZone.PRIVATE_UNIT,
      unitId: unit12B,
      areaId: null,
      streamSourceRef: 'demo/unit-12b-living-demo.mp4',
    },
  ];

  for (const cs of cctvSpecs) {
    const dev = await prisma.device.upsert({
      where: { deviceCode: cs.deviceCode },
      update: { name: cs.cameraName, integrationMode: IntegrationMode.DEMO_MEDIA, lifecycleStatus: DeviceLifecycleStatus.ONLINE, lastSeenAt: nowSeen },
      create: {
        buildingId: building.id,
        unitId: cs.unitId,
        areaId: cs.areaId,
        deviceCode: cs.deviceCode,
        name: cs.cameraName,
        category: DeviceCategory.CCTV,
        integrationMode: IntegrationMode.DEMO_MEDIA,
        vendor: 'AVARA-DEMO-MEDIA',
        model: 'Protected-Demo-Cam-v1',
        lifecycleStatus: DeviceLifecycleStatus.ONLINE,
        lastSeenAt: nowSeen,
      },
    });

    await prisma.camera.upsert({
      where: { cameraCode: cs.cameraCode },
      update: {
        cameraName: cs.cameraName,
        privacyZone: cs.privacyZone,
        streamBucket: process.env.MINIO_BUCKET_CCTV_DEMO || 'avara-cctv-demo',
        streamSourceRef: cs.streamSourceRef,
        integrationMode: IntegrationMode.DEMO_MEDIA,
      },
      create: {
        buildingId: building.id,
        deviceId: dev.id,
        areaId: cs.areaId,
        ownerUnitId: cs.unitId,
        cameraCode: cs.cameraCode,
        cameraName: cs.cameraName,
        privacyZone: cs.privacyZone,
        integrationMode: IntegrationMode.DEMO_MEDIA,
        streamBucket: process.env.MINIO_BUCKET_CCTV_DEMO || 'avara-cctv-demo',
        streamSourceRef: cs.streamSourceRef,
      },
    });
  }

  // Seed Multi-Item Invoices (FR-BILL-001..003)
  const inv12A = await prisma.invoice.findUnique({ where: { invoiceNumber: 'INV-202612-12A-001' } });
  if (!inv12A) {
    await prisma.invoice.create({
      data: {
        invoiceNumber: 'INV-202612-12A-001',
        buildingId: building.id,
        unitId: unit12A,
        billedUserId: tenantId,
        billingPeriod: '2026-12',
        dueDate: new Date('2026-12-31T16:59:59.000Z'),
        subtotalIdr: 1500000,
        totalAmountIdr: 1500000,
        status: InvoiceStatus.ISSUED,
        notes: 'Tagihan bulanan IPL & utilitas Unit 12A periode Desember 2026',
        items: {
          create: [
            { itemType: 'IPL', description: 'Iuran Pengelolaan Lingkungan (IPL) Desember 2026', quantity: 1, unitPriceIdr: 1250000, amountIdr: 1250000 },
            { itemType: 'UTILITY', description: 'Pemakaian Air & Kebersihan Area Bersama', quantity: 1, unitPriceIdr: 250000, amountIdr: 250000 },
          ],
        },
      },
    });
  }

  const inv12B = await prisma.invoice.findUnique({ where: { invoiceNumber: 'INV-202612-12B-001' } });
  if (!inv12B) {
    await prisma.invoice.create({
      data: {
        invoiceNumber: 'INV-202612-12B-001',
        buildingId: building.id,
        unitId: unit12B,
        billedUserId: ownerId,
        billingPeriod: '2026-12',
        dueDate: new Date('2026-12-31T16:59:59.000Z'),
        subtotalIdr: 1250000,
        totalAmountIdr: 1250000,
        status: InvoiceStatus.ISSUED,
        notes: 'Tagihan bulanan IPL Unit 12B periode Desember 2026',
        items: {
          create: [
            { itemType: 'IPL', description: 'Iuran Pengelolaan Lingkungan (IPL) Desember 2026', quantity: 1, unitPriceIdr: 1250000, amountIdr: 1250000 },
          ],
        },
      },
    });
  }

  // 10. Initial Append-Only Audit Log Entry
  const auditCount = await prisma.auditLog.count();
  if (auditCount === 0) {
    await prisma.auditLog.create({
      data: {
        actorId: userRecords.get('superadmin@avara-demo.id')!,
        action: 'SYSTEM_SEED_INITIALIZED',
        resourceType: 'BUILDING',
        resourceId: building.id,
        result: AuditResult.SUCCESS,
        metadata: { environment: 'development', unitsSeeded: unitSpecs.length, rolesSeeded: roleRecords.size },
      },
    });
  }

  console.log(`Seed complete: 1 building, ${floorSpecs.length} floors, ${areaSpecs.length} areas, ${unitSpecs.length} units, ${userSpecs.length} demo accounts.`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

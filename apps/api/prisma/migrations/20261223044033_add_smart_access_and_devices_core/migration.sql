-- CreateEnum
CREATE TYPE "IntegrationMode" AS ENUM ('PHYSICAL_INTEGRATION', 'SIMULATED', 'DEMO_MEDIA', 'PLANNED', 'OFFLINE', 'ERROR');

-- CreateEnum
CREATE TYPE "DeviceCategory" AS ENUM ('ACCESS', 'LIGHTING', 'CLIMATE', 'CURTAIN', 'SAFETY_SENSOR', 'CCTV', 'FACILITY');

-- CreateEnum
CREATE TYPE "DeviceLifecycleStatus" AS ENUM ('PROVISIONING', 'ONLINE', 'OFFLINE', 'DEGRADED', 'ERROR', 'MAINTENANCE', 'RETIRED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "AccessMethod" AS ENUM ('DYNAMIC_QR', 'NFC_CARD', 'NFC_HCE', 'EMERGENCY_OVERRIDE');

-- CreateEnum
CREATE TYPE "CredentialStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AccessDecision" AS ENUM ('GRANTED', 'DENIED');

-- CreateEnum
CREATE TYPE "DoorCommandProgress" AS ENUM ('ACCESS_GRANTED', 'UNLOCK_COMMAND_SENT', 'DEVICE_ACKNOWLEDGED', 'DOOR_OPEN_CONFIRMED', 'FAILED', 'TIMEOUT');

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "unit_id" UUID,
    "area_id" UUID,
    "device_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "DeviceCategory" NOT NULL,
    "integration_mode" "IntegrationMode" NOT NULL DEFAULT 'SIMULATED',
    "vendor" TEXT NOT NULL DEFAULT 'AVARA-SIM',
    "model" TEXT NOT NULL DEFAULT 'Virtual-v1',
    "firmware_version" TEXT,
    "lifecycle_status" "DeviceLifecycleStatus" NOT NULL DEFAULT 'ONLINE',
    "is_safety_critical" BOOLEAN NOT NULL DEFAULT false,
    "has_door_sensor" BOOLEAN NOT NULL DEFAULT false,
    "last_seen_at" TIMESTAMPTZ(6),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_points" (
    "id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "unit_id" UUID,
    "area_id" UUID,
    "device_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location_label" TEXT NOT NULL,
    "status" "UnitStatus" NOT NULL DEFAULT 'ACTIVE',
    "has_door_sensor" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "access_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_credentials" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "unit_id" UUID,
    "access_point_id" UUID,
    "method" "AccessMethod" NOT NULL,
    "credential_ref" TEXT NOT NULL,
    "status" "CredentialStatus" NOT NULL DEFAULT 'ACTIVE',
    "starts_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by" UUID,
    "revoke_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "access_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qr_tokens" (
    "id" UUID NOT NULL,
    "credential_id" UUID NOT NULL,
    "access_point_id" UUID NOT NULL,
    "issued_by_user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'RESIDENT_ENTRY',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "max_uses" INTEGER NOT NULL DEFAULT 1,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "revoked_at" TIMESTAMPTZ(6),
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qr_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_events" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "credential_id" UUID,
    "access_point_id" UUID NOT NULL,
    "controller_device_id" UUID,
    "method" "AccessMethod" NOT NULL,
    "decision" "AccessDecision" NOT NULL,
    "progress" "DoorCommandProgress" NOT NULL,
    "has_door_sensor" BOOLEAN NOT NULL DEFAULT false,
    "reason_code" TEXT NOT NULL,
    "device_event_id" TEXT,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "emergency_access_events" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "access_point_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "duration_seconds" INTEGER NOT NULL DEFAULT 30,
    "approved_by" UUID,
    "progress" "DoorCommandProgress" NOT NULL,
    "result" "AuditResult" NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "emergency_access_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "devices_device_code_key" ON "devices"("device_code");

-- CreateIndex
CREATE INDEX "devices_building_id_category_idx" ON "devices"("building_id", "category");

-- CreateIndex
CREATE INDEX "devices_unit_id_idx" ON "devices"("unit_id");

-- CreateIndex
CREATE INDEX "devices_area_id_idx" ON "devices"("area_id");

-- CreateIndex
CREATE UNIQUE INDEX "access_points_code_key" ON "access_points"("code");

-- CreateIndex
CREATE INDEX "access_points_unit_id_idx" ON "access_points"("unit_id");

-- CreateIndex
CREATE INDEX "access_points_area_id_idx" ON "access_points"("area_id");

-- CreateIndex
CREATE UNIQUE INDEX "access_credentials_credential_ref_key" ON "access_credentials"("credential_ref");

-- CreateIndex
CREATE INDEX "access_credentials_user_id_status_idx" ON "access_credentials"("user_id", "status");

-- CreateIndex
CREATE INDEX "access_credentials_unit_id_status_idx" ON "access_credentials"("unit_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "qr_tokens_token_hash_key" ON "qr_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "qr_tokens_credential_id_revoked_at_idx" ON "qr_tokens"("credential_id", "revoked_at");

-- CreateIndex
CREATE INDEX "qr_tokens_expires_at_idx" ON "qr_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "access_events_occurred_at_idx" ON "access_events"("occurred_at" DESC);

-- CreateIndex
CREATE INDEX "access_events_access_point_id_occurred_at_idx" ON "access_events"("access_point_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "access_events_user_id_occurred_at_idx" ON "access_events"("user_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "emergency_access_events_occurred_at_idx" ON "emergency_access_events"("occurred_at" DESC);

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_points" ADD CONSTRAINT "access_points_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_points" ADD CONSTRAINT "access_points_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_points" ADD CONSTRAINT "access_points_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_points" ADD CONSTRAINT "access_points_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_credentials" ADD CONSTRAINT "access_credentials_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_credentials" ADD CONSTRAINT "access_credentials_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_credentials" ADD CONSTRAINT "access_credentials_access_point_id_fkey" FOREIGN KEY ("access_point_id") REFERENCES "access_points"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qr_tokens" ADD CONSTRAINT "qr_tokens_credential_id_fkey" FOREIGN KEY ("credential_id") REFERENCES "access_credentials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qr_tokens" ADD CONSTRAINT "qr_tokens_access_point_id_fkey" FOREIGN KEY ("access_point_id") REFERENCES "access_points"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qr_tokens" ADD CONSTRAINT "qr_tokens_issued_by_user_id_fkey" FOREIGN KEY ("issued_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_credential_id_fkey" FOREIGN KEY ("credential_id") REFERENCES "access_credentials"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_access_point_id_fkey" FOREIGN KEY ("access_point_id") REFERENCES "access_points"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emergency_access_events" ADD CONSTRAINT "emergency_access_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emergency_access_events" ADD CONSTRAINT "emergency_access_events_access_point_id_fkey" FOREIGN KEY ("access_point_id") REFERENCES "access_points"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "PrivacyZone" AS ENUM ('PRIVATE_UNIT', 'COMMON_RESTRICTED', 'COMMON_APPROVED_VIEW', 'PROHIBITED_PRIVATE');

-- CreateEnum
CREATE TYPE "FootageRequestStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'FULFILLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'VOID');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'FAILED', 'REFUNDED');

-- CreateTable
CREATE TABLE "cameras" (
    "id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "area_id" UUID,
    "owner_unit_id" UUID,
    "camera_code" TEXT NOT NULL,
    "camera_name" TEXT NOT NULL,
    "privacy_zone" "PrivacyZone" NOT NULL,
    "integration_mode" "IntegrationMode" NOT NULL DEFAULT 'DEMO_MEDIA',
    "stream_bucket" TEXT NOT NULL DEFAULT 'avara-cctv-demo',
    "stream_source_ref" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cameras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "camera_permissions" (
    "id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "granted_by_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "camera_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cctv_access_logs" (
    "id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "result" "AuditResult" NOT NULL,
    "reason_code" TEXT NOT NULL,
    "ip_address" TEXT,
    "expires_at" TIMESTAMPTZ(6),
    "accessed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cctv_access_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "footage_requests" (
    "id" UUID NOT NULL,
    "request_number" TEXT NOT NULL,
    "building_id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "requester_user_id" UUID NOT NULL,
    "incident_reference" TEXT,
    "range_starts_at" TIMESTAMPTZ(6) NOT NULL,
    "range_ends_at" TIMESTAMPTZ(6) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "FootageRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "reviewed_by_user_id" UUID,
    "review_note" TEXT,
    "reviewed_at" TIMESTAMPTZ(6),
    "fulfilled_bucket" TEXT,
    "fulfilled_object_path" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "footage_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "building_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "billed_user_id" UUID NOT NULL,
    "billing_period" TEXT NOT NULL,
    "due_date" TIMESTAMPTZ(6) NOT NULL,
    "subtotal_idr" INTEGER NOT NULL,
    "total_amount_idr" INTEGER NOT NULL,
    "paid_amount_idr" INTEGER NOT NULL DEFAULT 0,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "notes" TEXT,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_items" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "item_type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit_price_idr" INTEGER NOT NULL,
    "amount_idr" INTEGER NOT NULL,
    "reference_type" TEXT,
    "reference_id" TEXT,

    CONSTRAINT "invoice_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "payer_user_id" UUID,
    "recorded_by_user_id" UUID,
    "method" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'MANUAL',
    "provider_reference" TEXT NOT NULL,
    "amount_idr" INTEGER NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "paid_at" TIMESTAMPTZ(6),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_webhook_logs" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "provider_reference" TEXT,
    "signature_valid" BOOLEAN NOT NULL,
    "http_status" INTEGER NOT NULL,
    "processing_status" TEXT NOT NULL,
    "payload_json" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_webhook_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cameras_device_id_key" ON "cameras"("device_id");

-- CreateIndex
CREATE UNIQUE INDEX "cameras_camera_code_key" ON "cameras"("camera_code");

-- CreateIndex
CREATE INDEX "cameras_privacy_zone_is_active_idx" ON "cameras"("privacy_zone", "is_active");

-- CreateIndex
CREATE INDEX "cameras_owner_unit_id_idx" ON "cameras"("owner_unit_id");

-- CreateIndex
CREATE INDEX "camera_permissions_camera_id_user_id_revoked_at_idx" ON "camera_permissions"("camera_id", "user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "cctv_access_logs_camera_id_accessed_at_idx" ON "cctv_access_logs"("camera_id", "accessed_at" DESC);

-- CreateIndex
CREATE INDEX "cctv_access_logs_user_id_accessed_at_idx" ON "cctv_access_logs"("user_id", "accessed_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "footage_requests_request_number_key" ON "footage_requests"("request_number");

-- CreateIndex
CREATE INDEX "footage_requests_status_created_at_idx" ON "footage_requests"("status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "footage_requests_requester_user_id_created_at_idx" ON "footage_requests"("requester_user_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "invoices_invoice_number_key" ON "invoices"("invoice_number");

-- CreateIndex
CREATE INDEX "invoices_unit_id_billing_period_idx" ON "invoices"("unit_id", "billing_period");

-- CreateIndex
CREATE INDEX "invoices_billed_user_id_status_idx" ON "invoices"("billed_user_id", "status");

-- CreateIndex
CREATE INDEX "invoice_items_invoice_id_idx" ON "invoice_items"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_reference_key" ON "payments"("provider_reference");

-- CreateIndex
CREATE INDEX "payments_invoice_id_created_at_idx" ON "payments"("invoice_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "payment_webhook_logs_received_at_idx" ON "payment_webhook_logs"("received_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "payment_webhook_logs_provider_event_id_key" ON "payment_webhook_logs"("provider", "event_id");

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_owner_unit_id_fkey" FOREIGN KEY ("owner_unit_id") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_permissions" ADD CONSTRAINT "camera_permissions_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_permissions" ADD CONSTRAINT "camera_permissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_permissions" ADD CONSTRAINT "camera_permissions_granted_by_user_id_fkey" FOREIGN KEY ("granted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cctv_access_logs" ADD CONSTRAINT "cctv_access_logs_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cctv_access_logs" ADD CONSTRAINT "cctv_access_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "footage_requests" ADD CONSTRAINT "footage_requests_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "footage_requests" ADD CONSTRAINT "footage_requests_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "footage_requests" ADD CONSTRAINT "footage_requests_requester_user_id_fkey" FOREIGN KEY ("requester_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "footage_requests" ADD CONSTRAINT "footage_requests_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_billed_user_id_fkey" FOREIGN KEY ("billed_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_payer_user_id_fkey" FOREIGN KEY ("payer_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce FR-CCTV-006 at PostgreSQL database level (defense-in-depth alongside Zod & NestJS service)
ALTER TABLE "cameras"
ADD CONSTRAINT "cameras_no_prohibited_private_zone"
CHECK ("privacy_zone" <> 'PROHIBITED_PRIVATE');

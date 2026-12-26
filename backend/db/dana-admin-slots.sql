
-- ============================================================
-- TEMPLE MANAGEMENT SYSTEM
-- DANA ADMIN SLOT SETTINGS
-- Final table definition based on the user's pgAdmin CREATE Script
-- Schema: public
-- ============================================================

CREATE TABLE IF NOT EXISTS public.dana_slot_settings
(
    id TEXT NOT NULL,
    "templeId" TEXT NOT NULL,
    "danaType" TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "slotDate" DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'Open',
    note TEXT,
    "deletedAt" TIMESTAMPTZ,

    CONSTRAINT dana_slot_settings_pkey PRIMARY KEY (id),

    CONSTRAINT dana_slot_settings_temple_date_type_key
        UNIQUE ("templeId", "slotDate", "danaType"),

    CONSTRAINT dana_slot_settings_templeId_fkey
        FOREIGN KEY ("templeId")
        REFERENCES public.temples (id)
        ON DELETE CASCADE,

    CONSTRAINT dana_slot_settings_capacity_check
        CHECK (capacity > 0),

    CONSTRAINT dana_slot_settings_danaType_check
        CHECK ("danaType" IN ('morning', 'midday')),

    CONSTRAINT dana_slot_settings_status_check
        CHECK (status IN ('Open', 'Closed'))
);

-- ============================================================
-- INDEXES CONFIRMED IN PGADMIN
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_dana_slot_settings_date_status
    ON public.dana_slot_settings USING btree ("slotDate", status);

CREATE INDEX IF NOT EXISTS idx_dana_slot_settings_temple_date
    ON public.dana_slot_settings USING btree ("templeId", "slotDate");

-- This file defines schema only.
-- It does not insert or modify Dana slot records.

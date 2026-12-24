
-- ============================================================
-- TEMPLE MANAGEMENT SYSTEM
-- DANA FAMILY / ADMIN BOOKINGS
-- Final table definition based on the user's pgAdmin CREATE Script
-- Schema: public
-- ============================================================

CREATE TABLE IF NOT EXISTS public.dana_bookings
(
    id TEXT NOT NULL,
    reference TEXT NOT NULL,
    "templeId" TEXT NOT NULL,
    "familyId" TEXT,
    "bookingDate" DATE NOT NULL,
    "danaType" TEXT NOT NULL,
    participants INTEGER NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'Pending',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "cancelledAt" TIMESTAMPTZ,
    temporary BOOLEAN NOT NULL DEFAULT FALSE,
    "familyName" TEXT,
    village TEXT,
    contact TEXT,
    "bookingSource" TEXT NOT NULL DEFAULT 'admin',

    CONSTRAINT dana_bookings_pkey PRIMARY KEY (id),
    CONSTRAINT dana_bookings_reference_key UNIQUE (reference),
    CONSTRAINT dana_bookings_familyId_fkey
        FOREIGN KEY ("familyId")
        REFERENCES public.families (id)
        ON DELETE RESTRICT,
    CONSTRAINT dana_bookings_templeId_fkey
        FOREIGN KEY ("templeId")
        REFERENCES public.temples (id)
        ON DELETE RESTRICT,
    CONSTRAINT dana_bookings_bookingSource_check
        CHECK ("bookingSource" IN ('family', 'admin')),
    CONSTRAINT dana_bookings_danaType_check
        CHECK ("danaType" IN ('morning', 'midday')),
    CONSTRAINT dana_bookings_participants_check
        CHECK (participants >= 1 AND participants <= 10),
    CONSTRAINT dana_bookings_status_check
        CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed'))
);

-- Indexes confirmed in pgAdmin.
CREATE INDEX IF NOT EXISTS idx_dana_bookings_family
    ON public.dana_bookings USING btree ("familyId");

CREATE INDEX IF NOT EXISTS idx_dana_bookings_status
    ON public.dana_bookings USING btree (status);

CREATE INDEX IF NOT EXISTS idx_dana_bookings_temple_date
    ON public.dana_bookings USING btree ("templeId", "bookingDate", "danaType");

-- This file defines schema only. It does not insert or modify booking records.

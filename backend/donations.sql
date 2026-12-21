CREATE TABLE IF NOT EXISTS donations (
    id SERIAL PRIMARY KEY,
    donor_name VARCHAR(255) NOT NULL,
    donor_phone VARCHAR(50),
    amount NUMERIC(12,2) NOT NULL,
    purpose VARCHAR(255) NOT NULL,
    payment_method VARCHAR(50) NOT NULL,
    message TEXT,
    status VARCHAR(20) DEFAULT 'pending',
    bank_reference VARCHAR(100),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    -- Proposal FR-21 / FR-09 / AC-17.14.5
    -- temple_id: which temple this donation belongs to (temple isolation)
    temple_id UUID,
    -- donor_user_id: logged-in family user who made it (family = own only)
    -- If your users.id is INTEGER, change UUID -> INTEGER here and below
    donor_user_id UUID,
    -- transaction_ref: gateway / bank reference, for audit (AC-17.14.5)
    transaction_ref TEXT  
);

-- For databases that already have the old table (like your hosted DB),
-- these lines add the new columns safely. Safe to run twice.
ALTER TABLE donations
ADD COLUMN IF NOT EXISTS temple_id UUID,
ADD COLUMN IF NOT EXISTS donor_user_id UUID,
ADD COLUMN IF NOT EXISTS transaction_ref TEXT;

CREATE INDEX IF NOT EXISTS idx_donations_temple_id ON donations(temple_id);
CREATE INDEX IF NOT EXISTS idx_donations_donor_user_id ON donations(donor_user_id);
CREATE INDEX IF NOT EXISTS idx_donations_status ON donations(status);

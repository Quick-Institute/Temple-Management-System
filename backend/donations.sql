CREATE TABLE IF NOT EXISTS donations (
    id SERIAL PRIMARY KEY,
    donor_name VARCHAR(255) NOT NULL,
    donor_phone VARCHAR(50),
    amount NUMERIC(12,2) NOT NULL,
    purpose VARCHAR(255) NOT NULL,
    payment_method VARCHAR(50) NOT NULL,
    message TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
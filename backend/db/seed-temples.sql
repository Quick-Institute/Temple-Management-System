-- ============================================================================
-- The 15 temples the registration form offers.
-- Applied by `npm run seed` (not by the migration): a database that already has
-- its temples must not have them re-inserted behind the migration's back.
-- ============================================================================

-- ----------------------------------------------------------------------------
INSERT INTO temples (code, name, name_si, village, village_si, district, district_si, "postalCode")
VALUES ('GNG-VIH-0001', 'Gangaramaya Viharaya', 'ගංගාරාම විහාරය', 'Hunupitiya', 'හුණුපිටිය', 'Colombo', 'කොළඹ',
        '00200'),
       ('BOD-VIH-0002', 'Sri Maha Bodhi Viharaya', 'ශ්‍රී මහා බෝධි විහාරය', 'Colombo 07', 'කොළඹ 07', 'Colombo', 'කොළඹ',
        '00700'),
       ('KLN-VIH-0003', 'Kelaniya Raja Maha Viharaya', 'කැළණිය රජ මහා විහාරය', 'Kelaniya', 'කැළණිය', 'Gampaha', 'ගම්පහ',
        '11600'),
       ('SMB-VIH-0042', 'Sri Sambodhi Maha Viharaya', 'ශ්‍රී සම්බෝධි මහා විහාරය', 'Kadolkele', 'කදොල්කැලේ', 'Gampaha',
        'ගම්පහ', '11500'),
       ('ASG-VIH-0005', 'Asgiri Maha Viharaya', 'අස්ගිරි මහා විහාරය', 'Asgiriya', 'අස්ගිරිය', 'Kandy', 'මහනුවර',
        '20000'),
       ('DLD-VIH-0006', 'Sri Dalada Maligawa', 'ශ්‍රී දළදා මාළිගාව', 'Kandy', 'මහනුවර', 'Kandy', 'මහනුවර', '20000'),
       ('KLT-VIH-0007', 'Kalutara Chaithya Raja Maha Viharaya', 'කළුතර චෛත්‍ය රජ මහා විහාරය', 'Kalutara', 'කළුතර',
        'Kalutara', 'කළුතර', '12000'),
       ('UNW-VIH-0008', 'Unawatuna Sri Sumangala Viharaya', 'උණවටුන ශ්‍රී සුමංගල විහාරය', 'Unawatuna', 'උණවටුන',
        'Galle', 'ගාල්ල', '80600'),
       ('DEV-VIH-0009', 'Devinuwara Sri Vijayasundararama', 'දෙවිනුවර ශ්‍රී විජයසුන්දරාරාමය', 'Devinuwara', 'දෙවිනුවර',
        'Matara', 'මාතර', '81180'),
       ('MIH-VIH-0010', 'Mihintale Raja Maha Viharaya', 'මිහින්තලා රජ මහා විහාරය', 'Mihintale', 'මිහින්තලය',
        'Anuradhapura', 'අනුරාධපුර', '50300'),
       ('MED-VIH-0011', 'Medirigiriya Raja Maha Viharaya', 'මැදිරිගිරිය රජ මහා විහාරය', 'Medirigiriya', 'මැදිරිගිරිය',
        'Polonnaruwa', 'පොළොන්නරුව', '51500'),
       ('RDG-VIH-0012', 'Ridigama Raja Maha Viharaya', 'රිදීගම රජ මහා විහාරය', 'Ridigama', 'රිදීගම', 'Kurunegala',
        'කුරුණෑගල', '60700'),
       ('EMB-VIH-0013', 'Embilipitiya Sri Sambuddha Viharaya', 'ඇඹිලිපිටිය ශ්‍රී සම්බුද්ධ විහාරය', 'Embilipitiya',
        'ඇඹිලිපිටිය', 'Ratnapura', 'රත්නපුර', '70200'),
       ('MHI-VIH-0014', 'Mahiyangana Raja Maha Viharaya', 'මහියංගන රජ මහා විහාරය', 'Mahiyanganaya', 'මහියංගනය',
        'Badulla', 'බදුල්ල', '90700'),
       ('NAW-VIH-0015', 'Nawala Purana Viharaya', 'නාවල පුරාණ විහාරය', 'Nawala', 'නාවල', 'Colombo', 'කොළඹ', '00560')
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- A temple in the register has a type and the day it came in. The insert above only carries the
-- name and place, so those two are filled here - and only while the temple still has no type, so a
-- temple an administrator has since edited is left exactly as they left it.
UPDATE temples AS t
SET type        = v.type,
    "createdAt" = v.submitted_at + TIME '09:30'
FROM (VALUES ('GNG-VIH-0001', 'Maha Viharaya', DATE '2026-06-12'),
             ('BOD-VIH-0002', 'Maha Viharaya', DATE '2026-06-19'),
             ('KLN-VIH-0003', 'Raja Maha Viharaya', DATE '2026-06-27'),
             ('SMB-VIH-0042', 'Purana Viharaya', DATE '2026-07-04'),
             ('ASG-VIH-0005', 'Raja Maha Viharaya', DATE '2026-07-11'),
             ('DLD-VIH-0006', 'Maha Viharaya', DATE '2026-07-18'),
             ('KLT-VIH-0007', 'Raja Maha Viharaya', DATE '2026-07-26'),
             ('UNW-VIH-0008', 'Purana Viharaya', DATE '2026-08-02'),
             ('DEV-VIH-0009', 'Purana Raja Maha Viharaya', DATE '2026-08-09'),
             ('MIH-VIH-0010', 'Raja Maha Viharaya', DATE '2026-08-16'),
             ('MED-VIH-0011', 'Raja Maha Viharaya', DATE '2026-08-23'),
             ('RDG-VIH-0012', 'Purana Viharaya', DATE '2026-09-01'),
             ('EMB-VIH-0013', 'Maha Viharaya', DATE '2026-09-08'),
             ('MHI-VIH-0014', 'Raja Maha Viharaya', DATE '2026-09-15'),
             ('NAW-VIH-0015', 'Purana Viharaya', DATE '2026-09-23')) AS v(code, type, submitted_at)
WHERE t.code = v.code
  AND t.type IS NULL;

-- ----------------------------------------------------------------------------
-- Every temple the registration flow approves is given its registration id at that point, but these
-- fifteen predate the column and were inserted with NULL. The register prints that id, and the
-- temple-scoped screens (staff list, household registry) scope by it, so a NULL makes a temple look
-- unregistered and its people unreachable. The code IS the registration id for a seeded temple, so
-- backfill it here - the statement is idempotent and also repairs databases seeded before this fix.
-- ----------------------------------------------------------------------------
UPDATE temples
SET "registrationId" = "code"
WHERE "registrationId" IS NULL
  AND "code" IS NOT NULL;
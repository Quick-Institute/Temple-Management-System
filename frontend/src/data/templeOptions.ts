/* ------------------------------------------------------------------
   Option lists for the temple information forms.

   Temple type is deliberately open - the proposal does not fix a list, and temples use many
   names (Maha Viharaya, Purana Viharaya, Rajamaha Viharaya, Pirivena, Aranya Senasana, ...), so
   the field offers suggestions but accepts anything typed. Same for facilities and capacity
   rows, which can be added to.
   ------------------------------------------------------------------ */

import {DISTRICTS} from './temples'
import type {CoAdministratorRole} from './templeStatus'

/**
 * The temple types the project uses. "Other" is kept at the end for a temple that does not match
 * any of them, and the field still accepts a typed value so the list is not a hard limit.
 */
export const TEMPLE_TYPES = [
    'Maha Viharaya',
    'Raja Maha Viharaya',
    'Purana Viharaya',
    'Purana Raja Maha Viharaya',
    'Abhinawaramaya',
    'Viharaya',
    'Aramaya',
    'Pansala',
    'Aranya Senasanaya',
    'Len Viharaya',
    'Tampita Viharaya',
    'Bodhirajaramaya',
    'Pirivena',
    'Dharmayathanaya',
    'Buddhist Meditation Centre',
    'International Buddhist Centre',
    'Other',
]

/**
 * Co-Administrators, per the proposal (10.2.3): the Temple Admin may appoint Co-Administrators
 * to assist. These are the two designations the proposal names, not a limit - a temple may
 * appoint any number. Neither carries platform privileges, and neither is the Super Administrator.
 */
/**
 * The designations the proposal names. A temple can appoint any number of Co-Administrators and
 * the field is creatable, so this is a starting list rather than a closed set.
 */
export const CO_ADMIN_ROLES: CoAdministratorRole[] = [
    'Authorized Religious Representative',
    'Designated Technical Administrator',
]

export const PROVINCES = [
    'Western',
    'Central',
    'Southern',
    'Northern',
    'Eastern',
    'North Western',
    'North Central',
    'Uva',
    'Sabaragamuwa',
]

export const DISTRICTS_EN = DISTRICTS.map((district) => district.en)

/**
 * The province each district belongs to. A district is in exactly one province, so the Add Temple
 * form fills the province in as soon as a district is picked - the two boxes can never disagree.
 */
export const PROVINCE_BY_DISTRICT: Record<string, string> = {
    Colombo: 'Western',
    Gampaha: 'Western',
    Kalutara: 'Western',

    Kandy: 'Central',
    Matale: 'Central',
    'Nuwara Eliya': 'Central',

    Galle: 'Southern',
    Matara: 'Southern',
    Hambantota: 'Southern',

    Jaffna: 'Northern',
    Kilinochchi: 'Northern',
    Mannar: 'Northern',
    Mullaitivu: 'Northern',
    Vavuniya: 'Northern',

    Ampara: 'Eastern',
    Batticaloa: 'Eastern',
    Trincomalee: 'Eastern',

    Kurunegala: 'North Western',
    Puttalam: 'North Western',

    Anuradhapura: 'North Central',
    Polonnaruwa: 'North Central',

    Badulla: 'Uva',
    Monaragala: 'Uva',

    Ratnapura: 'Sabaragamuwa',
    Kegalle: 'Sabaragamuwa',
}

/** The province for a district, or '' when the name is not one of the 25. */
export const provinceForDistrict = (district: string): string => PROVINCE_BY_DISTRICT[district] ?? ''

export const FACILITY_SUGGESTIONS = [
    'Buddha Mandiraya',
    'Sri Maha Bodhiya',
    'Dana Salawa',
    'Daham Pasal hall',
    'Library',
    'Bhikkhu residence',
    'Pilgrim rest hall',
    'Vehicle parking',
    'Wheelchair access',
    'Water & electricity',
    'Crematorium',
    'Funeral parlour',
]

export const DANA_SESSION_SUGGESTIONS = [
    'Morning Dana',
    'Lunch Dana',
    'Evening Dana',
    'Gilampasa offering',
]

export const COMMITTEE_ROLES = [
    'Chief Incumbent',
    'Dayaka Sabha President',
    'Vice President',
    'Secretary',
    'Assistant Secretary',
    'Treasurer',
    'Dana Coordinator',
    'Committee Member',
]
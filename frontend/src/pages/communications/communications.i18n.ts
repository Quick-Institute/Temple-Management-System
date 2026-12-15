/**
 * Communications module language support (FR-17 / FR-18 / §10.2.10).
 *
 * The app-wide language selection belongs to Sudesh's module; this file gives the
 * communications screens their translated strings and, more importantly, keeps the approved
 * Sinhala Buddhist terminology in one reviewed place instead of scattered literals. Screens
 * can adopt it gradually: `t('activities.title')` with the same English fallback it shows today.
 *
 * The religious terms follow FR-18: the original Sinhala term stays as-is, and the English
 * explanation sits beside it without replacing it.
 */

export type CommunicationsLanguage = 'en' | 'si'

const STORAGE_KEY = 'tms.language'

export const getCommunicationsLanguage = (): CommunicationsLanguage => {
    try {
        const value = window.localStorage.getItem(STORAGE_KEY)
        return value === 'si' ? 'si' : 'en'
    } catch {
        return 'en'
    }
}

export const setCommunicationsLanguage = (language: CommunicationsLanguage): void => {
    try {
        window.localStorage.setItem(STORAGE_KEY, language)
        window.dispatchEvent(new Event('tms.language'))
    } catch {
        /* private mode: the choice applies to this session only */
    }
}

/** Approved Sinhala Buddhist religious and cultural terms (review list per §10.2.10). */
export const religiousTerms: Record<string, { sinhala: string; explanation: string }> = {
    pirith: { sinhala: 'පිරිත්', explanation: 'Pirith — protective chanting of Buddhist scriptures' },
    dana: { sinhala: 'දානය', explanation: 'Dana — the act of giving; an almsgiving offering' },
    almsGiving: { sinhala: 'සංඝදානය', explanation: 'Sangha Dana — alms offered to the monks' },
    bodhiPooja: { sinhala: 'බෝධි පූජාව', explanation: 'Bodhi Pooja — devotional offering at the Bodhi tree' },
    bana: { sinhala: 'බණ', explanation: 'Bana — a sermon preached by the monks' },
    sil: { sinhala: 'සිල්', explanation: 'Sil — observing the eight precepts on full-moon days' },
    poya: { sinhala: 'පොහොය', explanation: 'Poya — the full-moon observance day' },
    katina: { sinhala: 'කතින', explanation: 'Katina — the robe-offering ceremony after the rains retreat' },
    vesak: { sinhala: 'වෙසක්', explanation: 'Vesak — the full-moon commemorating the birth, enlightenment and passing away of the Buddha' },
    poson: { sinhala: 'පොසොන්', explanation: 'Poson — the full-moon commemorating the arrival of Buddhism in Sri Lanka' },
    wewPirith: { sinhala: 'වැව් පිරිත්', explanation: 'Wew Pirith — Pirith chanting held at the temple pond' },
}

const strings = {
    en: {
        'activities.title': 'Temple Activities & Events',
        'activities.subtitle': 'Religious programmes, Dana arrangements and community gatherings — open to every family.',
        'activities.upcoming': 'Upcoming',
        'activities.past': 'Past',
        'activities.viewDetails': 'View details',
        'activities.empty': 'New temple events will appear here as soon as they are published.',
        'announcements.title': 'Announcements',
        'announcements.published': 'Published',
        'announcements.archived': 'Archived',
        'notifications.title': 'Notifications',
        'notifications.sent': 'Sent',
        'notifications.delivered': 'Delivered',
        'notifications.pending': 'Pending',
        'notifications.failed': 'Failed',
        'notifications.scheduleForLater': 'Schedule for later',
        'status.pendingApproval': 'Pending Approval',
        'status.approved': 'Approved',
        'status.rejected': 'Rejected',
    },
    si: {
        'activities.title': 'පන්සලේ ක්‍රියාකාරකම් සහ උත්සව',
        'activities.subtitle': 'ආගමික වැඩසටහන්, දාන මෙහෙවර් සහ ප්‍රජා රැස්වීම් — සෑම පවුලකටම විවෘත.',
        'activities.upcoming': 'ඉදිරි',
        'activities.past': 'පසුගිය',
        'activities.viewDetails': 'විස්තර බලන්න',
        'activities.empty': 'ප්‍රකාශයට පත් වූ විගසින් නව පන්සල් සිදුවීම් මෙහි දිස්වේ.',
        'announcements.title': 'නිවේදන',
        'announcements.published': 'ප්‍රකාශිත',
        'announcements.archived': 'සංරක්ෂිත',
        'notifications.title': 'දැනුම්දීම්',
        'notifications.sent': 'යවන ලදී',
        'notifications.delivered': 'ලැබී ඇත',
        'notifications.pending': 'රැඳී සිටින',
        'notifications.failed': 'අසාර්ථක විය',
        'notifications.scheduleForLater': 'පසුවට කාලසටහන් කරන්න',
        'status.pendingApproval': 'අනුමැතිය අපේක්ෂිත',
        'status.approved': 'අනුමත',
        'status.rejected': 'ප්‍රතික්ෂේපිත',
    },
} as const

export type CommunicationsKey = keyof (typeof strings)['en']

/** Translates a module string, falling back to English and then to the key itself. */
export const t = (key: CommunicationsKey, language: CommunicationsLanguage = getCommunicationsLanguage()): string => {
    const pack = strings[language] as Record<string, string | undefined>
    const english = strings.en as Record<string, string | undefined>
    return pack[key] ?? english[key] ?? key
}

import {useEffect, useSyncExternalStore} from 'react'
import {authApi, type ProfileCompletionState} from '../services/authApi'
import {authService} from '../services/authService'

/*
 * Profile completion for accounts created with Google or Facebook - stored on the server, not in the
 * browser.
 *
 * A provider gives back a name and a verified email address and nothing else. The fields this project
 * needs for a temple account (phone, temple, address, NIC ...) are asked once, on the portal, and the
 * answers live on the account row: `profile_completed` plus the columns the registration form writes.
 *
 * This module used to keep a draft in localStorage. That made the "saved" state a property of one
 * browser rather than of the account - a second device, a cleared cache or a private window started
 * from zero, and nothing on the server knew the person had ever filled it in. Now:
 *
 *   - GET  /api/auth/profile-completion    what the server holds for this account
 *   - PUT  /api/auth/profile-completion    validated as a registration, then saved
 *
 * The only thing held in memory is what the form is currently showing. Nothing is written to
 * localStorage, and the provider's name and email are never editable - they are what the provider
 * verified.
 */

/** How a provider is named on the portal. The API sends the same names in `providerLabel`. */
export type SocialProvider = 'Google' | 'Facebook'

export type CompletionRole = 'temple-admin' | 'committee-member' | 'family-user'

export type ProfileDraft = {
    /** Which provider created the account; null for an email/password account. */
    provider: SocialProvider | null
    /** Name and email exactly as the provider returned them; read-only on the portal. */
    providerName: string
    providerEmail: string
    /** Everything below is what the provider could not give us. */
    role: CompletionRole | ''
    phone: string
    templeCode: string
    village: string
    district: string
    postalCode: string
    address: string
    nic: string
    committee: string
    designation: string
    /** Only used when the provider returned a single name and the portal has to ask for a surname. */
    lastName: string
    agreedToTerms: boolean
    /** True when the visitor pressed "skip for now". Local: the server only records completion. */
    skipped: boolean
    updatedAt: string
}

export type CompletionStatus = 'complete' | 'incomplete' | 'skipped'

export type CompletionField =
    | 'role'
    | 'phone'
    | 'templeCode'
    | 'village'
    | 'district'
    | 'postalCode'
    | 'address'
    | 'nic'
    | 'committee'
    | 'designation'
    | 'lastName'
    | 'agreedToTerms'

/* ------------------------------------------------------------------ */
/* What each role still needs - mirrors the register forms.            */
/* The backend enforces the same list (utils/profileCompletion.ts).    */
/* ------------------------------------------------------------------ */

export const REQUIRED_BY_ROLE: Record<CompletionRole, CompletionField[]> = {
    'temple-admin': ['role', 'phone', 'designation', 'agreedToTerms'],
    'committee-member': ['role', 'phone', 'templeCode', 'village', 'district', 'committee', 'designation', 'agreedToTerms'],
    'family-user': ['role', 'phone', 'templeCode', 'village', 'district', 'postalCode', 'address', 'nic', 'designation', 'agreedToTerms'],
}

/** Fields every portal asks for, whatever the role. */
export const COMMON_FIELDS: CompletionField[] = ['role', 'phone']

/** i18n keys, so the portal and the reminder banner label fields the same way. */
export const FIELD_LABEL_KEY: Record<CompletionField, string> = {
    role: 'complete.fieldRole',
    phone: 'complete.fieldPhone',
    templeCode: 'complete.fieldTemple',
    village: 'complete.fieldVillage',
    district: 'complete.fieldDistrict',
    postalCode: 'complete.fieldPostalCode',
    address: 'complete.fieldAddress',
    nic: 'complete.fieldNic',
    committee: 'complete.fieldCommittee',
    designation: 'complete.fieldDesignation',
    lastName: 'complete.fieldLastName',
    agreedToTerms: 'complete.fieldTerms',
}

const EMPTY_DRAFT: ProfileDraft = {
    provider: null,
    providerName: '',
    providerEmail: '',
    role: '',
    phone: '',
    templeCode: '',
    village: '',
    district: '',
    postalCode: '',
    address: '',
    nic: '',
    committee: '',
    designation: '',
    lastName: '',
    agreedToTerms: false,
    skipped: false,
    updatedAt: '',
}

/* ------------------------------------------------------------------ */
/* Store                                                              */
/* ------------------------------------------------------------------ */

type State = {
    /** idle: nothing asked yet; loading: the GET is in flight; ready: the answer is below. */
    phase: 'idle' | 'loading' | 'ready' | 'failed'
    draft: ProfileDraft | null
    error: string
    /** The token the answer belongs to, so signing in as somebody else re-reads. */
    forToken: string | null
}

let state: State = {phase: 'idle', draft: null, error: '', forToken: null}
const listeners = new Set<() => void>()

const setState = (next: Partial<State>) => {
    state = {...state, ...next}
    listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

const snapshot = (): State => state

/** The API's answer, in the shape the portal renders. */
const toDraft = (answer: ProfileCompletionState): ProfileDraft => ({
    ...EMPTY_DRAFT,
    provider: answer.provider === 'google' ? 'Google' : answer.provider === 'facebook' ? 'Facebook' : null,
    providerName: `${answer.providerName.first ?? ''} ${answer.providerName.last ?? ''}`.trim(),
    providerEmail: answer.providerEmail,
    /* Only the three roles a provider may hold; a privileged role is never offered here. */
    role: (['temple-admin', 'committee-member', 'family-user'] as CompletionRole[]).includes(
        answer.profile.role as CompletionRole,
    )
        ? (answer.profile.role as CompletionRole)
        : '',
    phone: answer.profile.phone ?? '',
    templeCode: answer.profile.templeCode ?? '',
    village: answer.profile.village ?? '',
    district: answer.profile.district ?? '',
    postalCode: answer.profile.postalCode ?? '',
    address: answer.profile.address ?? '',
    nic: answer.profile.nic ?? '',
    committee: answer.profile.committee ?? '',
    designation: answer.profile.designation ?? '',
    agreedToTerms: false,
    updatedAt: new Date().toISOString(),
})

/* ------------------------------------------------------------------ */
/* Reads                                                              */
/* ------------------------------------------------------------------ */

export const requiredFields = (draft: ProfileDraft): CompletionField[] =>
    draft.role ? REQUIRED_BY_ROLE[draft.role] : COMMON_FIELDS

const isFilled = (draft: ProfileDraft, field: CompletionField): boolean => {
    if (field === 'agreedToTerms') return draft.agreedToTerms === true
    return String(draft[field] ?? '').trim().length > 0
}

export const missingFields = (draft: ProfileDraft | null): CompletionField[] => {
    /* An account that never went through a provider has nothing to complete here. */
    if (!draft || !draft.provider) return []
    return requiredFields(draft).filter((field) => !isFilled(draft, field))
}

export const draftStatus = (draft: ProfileDraft | null): CompletionStatus => {
    if (!draft || !draft.provider) return 'complete'
    if (missingFields(draft).length > 0) return draft.skipped ? 'skipped' : 'incomplete'
    return 'complete'
}

export const isProfileReady = (draft: ProfileDraft | null): boolean => draftStatus(draft) === 'complete'

/**
 * A provider account that has not finished the portal has no role of its own yet.
 *
 * A Google or Facebook sign-up is stored as `family-user` because the column is not nullable, and
 * only the portal can change it. Until the portal is saved that value is a placeholder: the shell
 * must not print it as the person's role, and the rail must not offer that role's screens.
 */
export const isRoleUnconfirmed = (draft: ProfileDraft | null): boolean =>
    Boolean(draft?.provider) && draftStatus(draft) !== 'complete'

/* ------------------------------------------------------------------ */
/* Writes                                                             */
/* ------------------------------------------------------------------ */

/** Re-reads the account's completion state from the API. */
export const refreshProfileCompletion = async (): Promise<void> => {
    const token = authService.token()
    if (!token) {
        setState({phase: 'ready', draft: null, error: '', forToken: null})
        return
    }

    setState({phase: state.draft ? state.phase : 'loading', error: ''})

    try {
        const answer = await authApi.profileCompletion(token)
        setState({phase: 'ready', draft: toDraft(answer), error: '', forToken: token})
    } catch (error) {
        setState({
            phase: 'failed',
            draft: null,
            error: error instanceof Error ? error.message : 'Could not load your details.',
            forToken: token,
        })
    }
}

/** Local edit of one field. Nothing is sent until `save`. */
export const patchDraft = (patch: Partial<ProfileDraft>): void => {
    const current = state.draft
    if (!current) return
    /* Editing any field means the visitor is working on it again - drop the "skipped" flag. */
    setState({draft: {...current, ...patch, skipped: false, updatedAt: new Date().toISOString()}})
}

/** "Skip for now": the portal is left as it is, and the banner keeps reminding. */
export const markSkipped = (): void => {
    if (!state.draft) return
    setState({draft: {...state.draft, skipped: true}})
}

export type SaveOutcome = {
    status: CompletionStatus
    missing: CompletionField[]
    /** Per-field messages from the API, keyed exactly like the form's fields. */
    errors: Record<string, string>
    message?: string
}

/**
 * Sends the answers to the server.
 *
 * The API validates them as a registration and answers with what it still needs, so the screen never
 * has to guess whether it is complete: the server's list is the answer, and it is the same list the
 * banner reads.
 */
export const saveDraft = async (): Promise<SaveOutcome> => {
    const token = authService.token()
    const draft = state.draft
    if (!token || !draft) {
        return {status: 'incomplete', missing: [], errors: {}, message: 'Sign in again to save your details.'}
    }

    try {
        const answer = await authApi.saveProfileCompletion(token, {
            role: draft.role,
            phone: draft.phone,
            templeCode: draft.templeCode,
            village: draft.village,
            district: draft.district,
            postalCode: draft.postalCode,
            address: draft.address,
            nic: draft.nic,
            committee: draft.committee,
            designation: draft.designation,
            ...(draft.lastName ? {lastName: draft.lastName} : {}),
            agreedToTerms: draft.agreedToTerms,
        })

        setState({
            phase: 'ready',
            error: '',
            draft: {
                ...draft,
                /* The account row decided what is still missing, not this screen. */
                skipped: answer.missing.length > 0,
            },
        })

        /* A saved profile may change the role (and therefore the shell) - refresh the session user. */
        authService.replace(answer.user)

        return {
            status: answer.completed ? 'complete' : 'skipped',
            missing: answer.missing as CompletionField[],
            errors: {},
            message: answer.message,
        }
    } catch (error) {
        const apiError = error as { errors?: Record<string, string>; message?: string }
        return {
            status: draftStatus(state.draft),
            missing: missingFields(state.draft),
            errors: apiError.errors ?? {},
            message: apiError.message,
        }
    }
}

/** Signing out, or switching accounts: nothing about the previous person may remain. */
export const clearDraft = (): void => {
    setState({phase: 'idle', draft: null, error: '', forToken: null})
}

/* ------------------------------------------------------------------ */
/* Hook                                                               */
/* ------------------------------------------------------------------ */

export type ProfileCompletion = {
    draft: ProfileDraft | null
    status: CompletionStatus
    /** True when the account came from a provider and still has gaps. */
    needsAttention: boolean
    missing: CompletionField[]
    /** Fields this role still has to fill, filled or not. */
    required: CompletionField[]
    loading: boolean
    error: string
    patch: (patch: Partial<ProfileDraft>) => void
    skip: () => void
    save: () => Promise<SaveOutcome>
    reset: () => Promise<void>
}

export const useProfileCompletion = (): ProfileCompletion => {
    const current = useSyncExternalStore(subscribe, snapshot, snapshot)
    const draft = current.draft
    const status = draftStatus(draft)

    /* One read per account per page load; every component shares the same answer. */
    useEffect(() => {
        const token = authService.token()
        if (!token) return
        if (current.phase !== 'idle' && current.forToken === token) return
        void refreshProfileCompletion()
    }, [current.phase, current.forToken])

    return {
        draft,
        status,
        needsAttention: status !== 'complete',
        missing: missingFields(draft),
        required: draft ? requiredFields(draft) : [],
        loading: current.phase === 'loading',
        error: current.error,
        patch: patchDraft,
        skip: markSkipped,
        save: saveDraft,
        reset: refreshProfileCompletion,
    }
}
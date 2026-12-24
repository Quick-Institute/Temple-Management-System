import type {SocialProviderKey} from '../services/authApi'

/*
 * The sign-in providers this application knows, in the order their buttons appear.
 *
 * The backend is the authority on which of them are usable: `GET /api/auth/social/providers` answers
 * with the enabled ones, and a provider whose credentials are missing never reaches a screen. This list
 * only says how to draw them - the label, the icon and the wording.
 */

export type SocialProviderMeta = {
    key: SocialProviderKey
    /** The provider's own name, used in sentences: "Continue with Google". */
    label: string
}

export const SOCIAL_PROVIDERS: SocialProviderMeta[] = [
    {key: 'google', label: 'Google'},
    {key: 'facebook', label: 'Facebook'},
]

export const providerMeta = (key: SocialProviderKey): SocialProviderMeta =>
    SOCIAL_PROVIDERS.find((provider) => provider.key === key) ?? {key, label: key}

/** The button's own label: "Continue with Google". */
export const continueWith = (key: SocialProviderKey): string =>
    `Continue with ${providerMeta(key).label}`
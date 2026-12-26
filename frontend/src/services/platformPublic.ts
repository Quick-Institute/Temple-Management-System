/*
 * The platform settings a browser needs before anybody has signed in.
 *
 * One tiny public route (`GET /api/platform-settings/public`) answers with three things that are
 * otherwise hard-coded in this bundle:
 *
 *   passwordPolicy   what the register and reset screens check as you type
 *   defaultLanguage  what a first visit starts in, when nothing is stored yet
 *   supportEmail/Phone  the contacts the legal pages print
 *
 * It is read once at start-up and cached. A failure is silent on purpose: every caller falls back
 * to the values that shipped in the build, so a settings endpoint that is down cannot stop somebody
 * signing in.
 */

import {type PasswordPolicy, platformSettingsApi, type PublicPlatformSettings} from './platformSettingsApi'

const BUILT_IN: PublicPlatformSettings = {
    defaultLanguage: 'en',
    supportEmail: 'contact@inquicksolutions.com',
    supportPhone: '+94 11 727 5300',
    passwordPolicy: {
        minLength: 8,
        requireUppercase: true,
        requireNumber: true,
        requireSymbol: true,
    },
    emailEnabled: true,
}

let cached: PublicPlatformSettings = BUILT_IN
let started: Promise<PublicPlatformSettings> | null = null
const listeners = new Set<() => void>()

/** For the few pieces of UI that are already on screen when the answer arrives. */
export const subscribePublicSettings = (listener: () => void): (() => void) => {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

const publish = (next: PublicPlatformSettings): PublicPlatformSettings => {
    cached = next
    for (const listener of listeners) listener()
    return cached
}

/** The last answer, or the values this build shipped with. Never throws, never blocks a render. */
export const publicSettings = (): PublicPlatformSettings => cached

export const loadPublicSettings = (): Promise<PublicPlatformSettings> => {
    if (!started) {
        started = platformSettingsApi
            .publicSettings()
            .then((answer) => publish({
                defaultLanguage: answer.defaultLanguage,
                supportEmail: answer.supportEmail,
                supportPhone: answer.supportPhone,
                passwordPolicy: answer.passwordPolicy,
                emailEnabled: answer.emailEnabled,
            }))
            .catch(() => publish(BUILT_IN))
    }
    return started
}

/** For the tests and the settings page after a save: forget what was read. */
export const resetPublicSettings = (): void => {
    started = null
    publish(BUILT_IN)
}

/** The contacts the legal pages print. */
export const supportContacts = (): { email: string; phone: string } => ({
    email: cached.supportEmail,
    phone: cached.supportPhone,
})

export const passwordPolicy = (): PasswordPolicy => cached.passwordPolicy
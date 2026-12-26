/**
 * A GET that several screens ask for at the same moment is sent once.
 *
 * The dashboard mounts the shell, its header and half a dozen hooks together, so `/auth/me`,
 * `/auth/profile-completion`, `/temple-records/mine` and the notification count were each requested
 * two or three times per navigation. The API counts reads per minute per address, and that burst was
 * enough to turn a plain page refresh into a wall of 429s (and, once a read failed, into a screen
 * falling back to demo ids whose notifications answer 403).
 *
 * Identical GETs now share one in-flight request and one result for a few seconds. Writes go
 * straight through and clear what was cached, so a screen never shows a value it has just changed.
 */

/** How long a good answer is worth reusing. Short on purpose: this is burst control, not a cache. */
const TTL_MS = 3000

type Settled = { at: number; response: Response }

const settled = new Map<string, Settled>()
const pending = new Map<string, Promise<Response>>()

/** The token is part of the key: two accounts must never read each other's answer. */
const keyOf = (url: string, init: RequestInit): string => {
    const authorization = new Headers(init.headers).get('Authorization') ?? ''
    return `${(init.method ?? 'GET').toUpperCase()} ${url} ${authorization}`
}

/**
 * Forgets every read that is still remembered.
 *
 * A refresh button must reach the server: three seconds of remembered answers would otherwise make
 * it look broken - the click would return the same body it already had in hand. Screens that offer
 * one call this before asking again.
 */
export const dropSharedReads = (): void => {
    settled.clear()
}

/**
 * `fetch`, except that concurrent identical GETs collapse into one request.
 *
 * A caller may opt out with `cache: 'no-store'`, and any non-GET request is passed through untouched
 * after dropping the cached reads - what was true before a write is not true after it.
 */
export const fetchShared = (url: string, init: RequestInit = {}): Promise<Response> => {
    const method = (init.method ?? 'GET').toUpperCase()

    if (method !== 'GET' || init.cache === 'no-store') {
        if (method !== 'GET') settled.clear()
        return fetch(url, init)
    }

    const key = keyOf(url, init)

    const cached = settled.get(key)
    if (cached && Date.now() - cached.at < TTL_MS) {
        return Promise.resolve(cached.response.clone())
    }

    const inFlight = pending.get(key)
    if (inFlight) return inFlight.then((response) => response.clone())

    const request = fetch(url, init).then((response) => {
        pending.delete(key)
        /* Only a good answer is replayed; a 4xx/5xx must be retried, not served from memory. */
        if (response.ok) settled.set(key, {at: Date.now(), response: response.clone()})
        else settled.delete(key)
        return response
    }, (error: unknown) => {
        pending.delete(key)
        throw error
    })

    pending.set(key, request)
    return request.then((response) => response.clone())
}
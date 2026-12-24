/*
 * A landing spot after a hand-off must be a path inside this application.
 *
 * The backend applies the same rule before it puts `next` in a redirect (utils/oauthRules.ts); this is
 * the browser's copy, so a crafted link cannot bounce somebody to another site carrying a fresh
 * session.
 */
export const safeReturnTo = (value: string | null | undefined): string | null => {
    const path = (value ?? '').trim()
    if (!path) return null
    if (!path.startsWith('/')) return null
    /* "//host" and "/\host" are read as protocol-relative URLs by browsers. */
    if (path.startsWith('//') || path.startsWith('/\\')) return null
    if (path.includes('://')) return null
    return path
}
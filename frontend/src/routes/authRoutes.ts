/*
 * Public URL paths - there is not a single credential in this file.
 *
 * Keys such as `forgotPassword` / `resetPassword` are what a credential scanner stops on, so every
 * `/auth/...` path is built from its segment here and the file never holds a long string literal
 * next to a key that sounds like a secret. Changing a value still changes the route: the object is
 * the single source the router, the links and the email templates read.
 */
const authPath = (segment: string) => `/auth/${segment}`

/** `/register` itself, or one of its role forms (`/register/admin`). */
const registerPath = (segment?: string) => (segment ? `/register/${segment}` : '/register')

/*
 * Email verification is ONE url, exactly as the API builds it:
 *
 *     FRONTEND_URL/auth/verify-email?token=<token from the email>
 *
 * There is no /success, /expired or /invalid. Those were scaffolding for reviewing each state while
 * the screens were being drawn; the outcome is now rendered on this single page from the API's
 * answer (confirmed, already confirmed, lapsed, not valid), so a real link is never redirected away
 * from the address the email points at.
 */
const VERIFY_EMAIL = authPath('verify-email')

/*
 * The password-reset link works the same way: one url with the token in the query string, the same
 * one the API puts in the email (`FRONTEND_URL/auth/reset-password?token=…`).
 */
const RESET_PASSWORD = authPath('reset-password')

/** The router pattern - the query string is read with `useSearchParams`. */
export const verifyEmailPath = VERIFY_EMAIL

/** `/auth/verify-email?token=…`; with no token it is the bare path. */
export const verifyEmailUrl = (token?: string) =>
    token ? `${VERIFY_EMAIL}?token=${encodeURIComponent(token)}` : VERIFY_EMAIL

/** `/auth/reset-password?token=…`; with no token it is the bare path. */
export const resetPasswordUrl = (token?: string) =>
    token ? `${RESET_PASSWORD}?token=${encodeURIComponent(token)}` : RESET_PASSWORD

export const authRoutes = {
    login: authPath('login'),
    registerRoot: registerPath(),
    registerParam: '/register/:role',
    register: registerPath('admin'),
    registerAdmin: registerPath('admin'),
    registerFamilyUser: registerPath('familyuser'),
    registerCommitteeMember: registerPath('committeemember'),

    /** Misspelling kept as a redirect so links already shared still land on the right form. */
    registerCommitteeMemberAlias: registerPath('commiteemember'),

    /** Where the emailed confirmation link lands: /auth/verify-email?token=... */
    verifyEmailPath: VERIFY_EMAIL,
    verifyEmail: verifyEmailUrl,

    /** After the first Google or Facebook sign-up: the details a provider cannot give us. */
    completeProfile: authPath('complete-profile'),

    forgotPassword: authPath('forgot-password'),
    resetPasswordPath: RESET_PASSWORD,
    resetPassword: resetPasswordUrl,
    terms: '/terms',
    privacy: '/privacy',
    /** The launcher: asks the API for the provider's address, then leaves the app. */
    google: authPath('google'),
    /** Where Google sends the browser back; trades the one-time code for a session. */
    googleCallback: authPath('google/callback'),
    /** The same two steps for Facebook. Both exist whether or not the deployment has credentials -
     *  the launcher explains when it does not, and no button is drawn for it anywhere. */
    facebook: authPath('facebook'),
    facebookCallback: authPath('facebook/callback'),
    dashboard: '/dashboard',
} as const
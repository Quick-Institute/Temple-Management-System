import pool from "../config/database.js";
import type {ProviderKey} from "../services/socialProviders.js";

/*
 * Data access for provider sign-in (Google and Facebook).
 *
 * Three tables, each with one job:
 *
 *   public.oauth_accounts       which provider account belongs to which user
 *   public.oauth_states         one row per sign-in attempt (CSRF state, OIDC nonce, PKCE verifier)
 *   public.oauth_exchange_codes the single-use code that becomes an application session
 *
 * Every value that could be replayed is stored as a SHA-256 hash, never as itself. A database dump
 * therefore cannot be used to finish somebody else's sign-in.
 */

/* One union for the model and the provider registry, so a third provider is added in one place. */
export type OAuthProvider = ProviderKey;
export type OAuthMode = "login" | "link";

export type OAuthAccountRow = {
    id: string;
    userId: string;
    provider: OAuthProvider;
    providerAccountId: string;
    providerEmail: string | null;
    providerEmailVerified: boolean;
    createdAt: Date;
    lastLoginAt: Date | null;
};

export type OAuthStateRow = {
    stateHash: string;
    /* Which provider this attempt belongs to: a Google state cannot finish a Facebook callback. */
    provider: OAuthProvider;
    nonce: string;
    /* PKCE is Google-only; a Facebook attempt stores null and never sends one. */
    codeVerifier: string | null;
    mode: OAuthMode;
    userId: string | null;
    returnTo: string | null;
    remember: boolean;
    createdAt: Date;
    expiresAt: Date;
    consumedAt: Date | null;
};

const ACCOUNT_COLUMNS = `"id", "userId", "provider", "providerAccountId", "providerEmail",
                          "providerEmailVerified", "createdAt", "lastLoginAt"`;

/** OAuth is optional for a deployment that has not installed its existing OAuth tables. */
export const storageAvailable = async (): Promise<boolean> => {
    const {rows} = await pool.query<{
        accounts: string | null;
        states: string | null;
        exchangeCodes: string | null;
        userReferences: boolean;
    }>(
        `SELECT to_regclass('public.oauth_accounts')::text                                  AS accounts,
                to_regclass('public.oauth_states')::text                                    AS states,
                to_regclass('public.oauth_exchange_codes')::text                            AS "exchangeCodes",
                (SELECT COUNT(*) = 3
                 FROM (VALUES ('oauth_accounts'), ('oauth_states'), ('oauth_exchange_codes')) AS required(table_name)
                 WHERE EXISTS (SELECT 1
                               FROM pg_constraint c
                                        JOIN pg_attribute source_column
                                             ON source_column.attrelid = c.conrelid AND source_column.attname = 'userId'
                                        JOIN pg_attribute target_column
                                             ON target_column.attrelid = c.confrelid AND target_column.attname = 'id'
                               WHERE c.conrelid = to_regclass('public.' || required.table_name)
                                 AND c.confrelid = to_regclass('public.users')
                                 AND c.contype = 'f'
                                 AND c.conkey = ARRAY [source_column.attnum]::smallint[]
                                 AND c.confkey = ARRAY [target_column.attnum]::smallint[])) AS "userReferences"`
    );
    const row = rows[0];
    return Boolean(row?.accounts && row.states && row.exchangeCodes && row.userReferences);
};

/* ------------------------------------------------------------------ states */

export const createState = async (input: {
    stateHash: string;
    provider: OAuthProvider;
    nonce: string;
    codeVerifier?: string | null;
    mode: OAuthMode;
    userId?: string | null;
    returnTo?: string | null;
    remember?: boolean;
    ttlSeconds: number;
}): Promise<void> => {
    await pool.query(
        `INSERT INTO public.oauth_states
         ("stateHash", "provider", "nonce", "codeVerifier", "mode", "userId", "returnTo", "remember", "expiresAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW() + ($9 || ' seconds')::interval)`,
        [
            input.stateHash,
            input.provider,
            input.nonce,
            input.codeVerifier ?? null,
            input.mode,
            input.userId ?? null,
            input.returnTo ?? null,
            input.remember === true,
            String(Math.max(60, Math.floor(input.ttlSeconds))),
        ]
    );
};

/**
 * Takes the attempt row and marks it used in one statement.
 *
 * The conditions are the whole CSRF defence: the row must exist, must not have been used before, and
 * must not have expired. Two callbacks racing for the same state cannot both win - the second finds
 * `consumedAt` already set and gets nothing back.
 */
export const consumeState = async (stateHash: string): Promise<OAuthStateRow | undefined> => {
    const {rows} = await pool.query<OAuthStateRow>(
        `UPDATE public.oauth_states
         SET "consumedAt" = NOW()
         WHERE "stateHash" = $1
           AND "consumedAt" IS NULL
           AND "expiresAt" > NOW()
         RETURNING *`,
        [stateHash]
    );
    return rows[0];
};

/** Housekeeping: drops attempts and exchange codes that can no longer be used. */
export const pruneExpired = async (): Promise<void> => {
    await pool.query(
        `DELETE
         FROM public.oauth_states
         WHERE "expiresAt" < NOW() - INTERVAL '1 day'`
    );
    await pool.query(
        `DELETE
         FROM public.oauth_exchange_codes
         WHERE "expiresAt" < NOW() - INTERVAL '1 day'`
    );
};

/* ---------------------------------------------------------------- accounts */

export const findByProviderSubject = async (
    provider: OAuthProvider,
    providerAccountId: string
): Promise<OAuthAccountRow | undefined> => {
    const {rows} = await pool.query<OAuthAccountRow>(
        `SELECT ${ACCOUNT_COLUMNS}
         FROM public.oauth_accounts
         WHERE "provider" = $1
           AND "providerAccountId" = $2`,
        [provider, providerAccountId]
    );
    return rows[0];
};

export const findByUser = async (
    userId: string,
    provider: OAuthProvider
): Promise<OAuthAccountRow | undefined> => {
    const {rows} = await pool.query<OAuthAccountRow>(
        `SELECT ${ACCOUNT_COLUMNS}
         FROM public.oauth_accounts
         WHERE "userId" = $1
           AND "provider" = $2`,
        [userId, provider]
    );
    return rows[0];
};

/** Any link on the account, for the profile portal - it shows whichever provider created it. */
export const findAnyForUser = async (userId: string): Promise<OAuthAccountRow | undefined> => {
    const {rows} = await pool.query<OAuthAccountRow>(
        `SELECT ${ACCOUNT_COLUMNS}
         FROM public.oauth_accounts
         WHERE "userId" = $1
         ORDER BY "createdAt"
         LIMIT 1`,
        [userId]
    );
    return rows[0];
};

/**
 * Attaches a provider account to a user.
 *
 * Two unique constraints do the safety work: the same Google account cannot be attached twice, and a
 * user cannot hold two links to the same provider. The query returns rowCount 0 instead of throwing
 * when either is violated, so the caller can answer with a clear refusal.
 */
export const link = async (input: {
    userId: string;
    provider: OAuthProvider;
    providerAccountId: string;
    providerEmail: string | null;
    providerEmailVerified: boolean;
}): Promise<OAuthAccountRow | undefined> => {
    const {rows} = await pool.query<OAuthAccountRow>(
        `INSERT INTO public.oauth_accounts
         ("userId", "provider", "providerAccountId", "providerEmail", "providerEmailVerified", "lastLoginAt")
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT DO NOTHING
         RETURNING ${ACCOUNT_COLUMNS}`,
        [
            input.userId,
            input.provider,
            input.providerAccountId,
            input.providerEmail,
            input.providerEmailVerified,
        ]
    );
    return rows[0];
};

export const touchLastLogin = async (id: string): Promise<void> => {
    await pool.query(`UPDATE public.oauth_accounts
                      SET "lastLoginAt" = NOW()
                      WHERE "id" = $1`, [id]);
};

/** Signing out everywhere, or removing a provider: the link goes, the application account stays. */
export const unlink = async (userId: string, provider: OAuthProvider): Promise<boolean> => {
    const {rowCount} = await pool.query(
        `DELETE
         FROM public.oauth_accounts
         WHERE "userId" = $1
           AND "provider" = $2`,
        [userId, provider]
    );
    return (rowCount ?? 0) > 0;
};

/* ---------------------------------------------------------- exchange codes */

export const createExchangeCode = async (input: {
    codeHash: string;
    userId: string;
    remember: boolean;
    ttlSeconds: number;
}): Promise<void> => {
    await pool.query(
        `INSERT INTO public.oauth_exchange_codes ("codeHash", "userId", "remember", "expiresAt")
         VALUES ($1, $2, $3, NOW() + ($4 || ' seconds')::interval)`,
        [input.codeHash, input.userId, input.remember, String(Math.max(30, Math.floor(input.ttlSeconds)))]
    );
};

/**
 * Redeems the code once. A second POST with the same code finds `consumedAt` set and gets nothing,
 * so a code lifted from a browser history entry is worthless after the first use.
 */
export const consumeExchangeCode = async (
    codeHash: string
): Promise<{ userId: string; remember: boolean } | undefined> => {
    const {rows} = await pool.query<{ userId: string; remember: boolean }>(
        `UPDATE public.oauth_exchange_codes
         SET "consumedAt" = NOW()
         WHERE "codeHash" = $1
           AND "consumedAt" IS NULL
           AND "expiresAt" > NOW()
         RETURNING "userId", "remember"`,
        [codeHash]
    );
    return rows[0];
};
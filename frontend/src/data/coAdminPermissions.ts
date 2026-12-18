/* ------------------------------------------------------------------
   Co-Administrator permissions - the matrix the Temple Admin fills in.

   The list must match backend/src/models/TempleRecord.ts CO_ADMIN_MODULES
   exactly: the server drops any name it does not know, so a typo here would
   silently grant nothing. The stored object only ever contains "view" or
   "full"; a module that is absent means "none".
   ------------------------------------------------------------------ */

export const CO_ADMIN_MODULES = [
    'announcements',
    'events',
    'dana',
    'donations',
    'families',
    'members',
    'reports',
    'templeProfile',
] as const

export type CoAdminModule = (typeof CO_ADMIN_MODULES)[number]

/** What one cell of the table can say. */
export type CoAdminLevel = 'none' | 'view' | 'full'

/** What is stored: only the two levels that actually grant something. */
export type CoAdminPermissions = Partial<Record<CoAdminModule, Exclude<CoAdminLevel, 'none'>>>

export const CO_ADMIN_LEVELS: CoAdminLevel[] = ['none', 'view', 'full']

/** The i18n key for a module's row label. */
export const moduleLabelKey = (module: CoAdminModule) => `coAdmin.module.${module}`

/** The level a module currently has - `none` when the object does not mention it. */
export const levelOf = (permissions: CoAdminPermissions | null | undefined, module: CoAdminModule): CoAdminLevel =>
    permissions?.[module] ?? 'none'

/** How many modules a Co-Administrator can reach at all - the number on the card badge. */
export const grantedCount = (permissions: CoAdminPermissions | null | undefined): number =>
    CO_ADMIN_MODULES.filter((module) => levelOf(permissions, module) !== 'none').length

/** One module set to one level, dropped instead of stored when the level is "none". */
export const withLevel = (
    permissions: CoAdminPermissions,
    module: CoAdminModule,
    level: CoAdminLevel,
): CoAdminPermissions => {
    const next: CoAdminPermissions = {...permissions}
    if (level === 'none') delete next[module]
    else next[module] = level
    return next
}

/** Anything the API sent, trimmed to known modules and known levels. */
export const toPermissions = (raw: unknown): CoAdminPermissions => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const source = raw as Record<string, unknown>
    const clean: CoAdminPermissions = {}
    for (const module of CO_ADMIN_MODULES) {
        const value = source[module]
        if (value === 'view' || value === 'full') clean[module] = value
    }
    return clean
}
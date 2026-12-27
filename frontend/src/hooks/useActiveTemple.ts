import {useCallback, useEffect, useSyncExternalStore} from 'react'
import {useAuth} from '../context/AuthContext'
import {useTemples} from '../data/templeStore.tsx'
import {assignedTemplesFor} from '../data/templeAccess'
import type {TempleRecord, TempleStatus} from '../data/templeStatus'
import {authService} from '../services/authService'
import {templeApi} from '../services/templeApi'
import {toTempleRecord} from '../services/templeRecord'

const STORAGE_KEY = 'tms.activeTemple'
const EMPTY: MyTemple[] = []

/**
 * One temple this account may work on, in the shape the top bar switcher lists it.
 *
 * Deliberately narrow: this is what `GET /api/temple-records/mine` answers with. The full record -
 * address, incumbent, banking, capacity - is read separately by `loadRecord()` below, so the
 * switcher lists the temples that exist in the database without dragging the whole record along.
 */
export type MyTemple = {
    id: string
    name: string
    /** Assigned when the temple is approved; null while the request waits. */
    registrationId: string | null
    status: TempleStatus
    village: string
    district: string
    /** Resolved by the API from the signed-in account's assignment, never inferred from a label. */
    isCoAdmin: boolean
}

/* ---------------------------------------------------------------------------
 * The chosen temple
 *
 * The id lives in a tiny module-level store so every screen that reads it - the top bar switcher,
 * the dashboard, Temple Information - updates the moment it changes. It is also written to
 * localStorage, so the choice survives a reload.
 * ------------------------------------------------------------------------- */

let selectedId: string | null = readStored()
const listeners = new Set<() => void>()

function readStored(): string | null {
    try {
        return window.localStorage.getItem(STORAGE_KEY)
    } catch {
        return null
    }
}

const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

const selectTemple = (id: string) => {
    selectedId = id
    try {
        window.localStorage.setItem(STORAGE_KEY, id)
    } catch {
        /* private mode - the choice still applies for this session */
    }
    listeners.forEach((listener) => listener())
}

/* ---------------------------------------------------------------------------
 * The temples this account administers
 *
 * Read once from the API and shared by every subscriber, so the top bar and the pages agree and a
 * page load costs one request. The answer is kept per session token: signing in as somebody else
 * loads their temples, and signing out empties the list.
 * ------------------------------------------------------------------------- */

type Mine = {
    /** The session the answer belongs to. */
    token: string | null
    status: 'idle' | 'loading' | 'ready' | 'error'
    temples: MyTemple[]
}

const IDLE: Mine = {token: null, status: 'idle', temples: EMPTY}
let mine: Mine = IDLE
const mineListeners = new Set<() => void>()
let mineInFlight: string | null = null

const publishMine = (next: Mine) => {
    mine = next
    mineListeners.forEach((listener) => listener())
}

const subscribeMine = (listener: () => void) => {
    mineListeners.add(listener)
    return () => mineListeners.delete(listener)
}

/** The summary row as the shell reads it. */
const toMineTemple = (row: {
    id: string
    name: string
    registrationId: string | null
    status: TempleStatus
    village: string | null
    district: string | null
    access?: { isCoAdmin?: boolean }
}): MyTemple => ({
    id: row.id,
    name: row.name,
    registrationId: row.registrationId,
    status: row.status,
    village: row.village ?? '',
    district: row.district ?? '',
    isCoAdmin: row.access?.isCoAdmin === true,
})

/**
 * GET /api/temple-records/mine, once per session token.
 *
 * `force` re-reads after a write that changes which temples exist or who may work on them -
 * approving a request, restoring a deleted temple, adding one.
 */
const loadMine = (token: string | null, force = false) => {
    if (!token) {
        if (mine !== IDLE) publishMine(IDLE)
        return
    }
    if (!force && mine.token === token && (mine.status === 'ready' || mine.status === 'loading')) return
    if (mineInFlight === token) return

    mineInFlight = token
    publishMine({token, status: 'loading', temples: mine.token === token ? mine.temples : EMPTY})
    templeApi
        .mine({limit: 50})
        .then((answer) => {
            if (mine.token !== token) return
            publishMine({token, status: 'ready', temples: answer.temples.map(toMineTemple)})
        })
        .catch(() => {
            /* Offline, or a session the API will not answer for: the seeded fallback carries the shell. */
            if (mine.token === token) publishMine({token, status: 'error', temples: EMPTY})
        })
        .finally(() => {
            if (mineInFlight === token) mineInFlight = null
        })
}

/* ---------------------------------------------------------------------------
 * The full record behind the chosen temple
 *
 * The switcher only needs a name and a status; the dashboards and the family screens read the
 * address, the incumbent, the capacity rows. That record is fetched for the chosen id and cached,
 * so switching back and forth does not re-read it.
 * ------------------------------------------------------------------------- */

type LoadedRecord = { id: string | null; status: 'idle' | 'loading' | 'ready' | 'error'; record: TempleRecord | null }

const NO_RECORD: LoadedRecord = {id: null, status: 'idle', record: null}
const records = new Map<string, TempleRecord>()
let loaded: LoadedRecord = NO_RECORD
const recordListeners = new Set<() => void>()
let recordInFlight: string | null = null

const publishRecord = (next: LoadedRecord) => {
    loaded = next
    recordListeners.forEach((listener) => listener())
}

const subscribeRecord = (listener: () => void) => {
    recordListeners.add(listener)
    return () => recordListeners.delete(listener)
}

const loadRecord = (id: string | null, token: string | null) => {
    if (!id || !token) {
        if (loaded !== NO_RECORD) publishRecord(NO_RECORD)
        return
    }

    const cached = records.get(id)
    if (cached) {
        if (loaded.id !== id) publishRecord({id, status: 'ready', record: cached})
        return
    }
    if (recordInFlight === id) return

    recordInFlight = id
    publishRecord({id, status: 'loading', record: null})
    templeApi
        .get(id)
        .then((result) => {
            const record = toTempleRecord(result.temple)
            records.set(id, record)
            if (loaded.id === id) publishRecord({id, status: 'ready', record})
        })
        .catch(() => {
            /* The seeded record (if any) still answers the screens; nothing else to say here. */
            if (loaded.id === id) publishRecord({id, status: 'error', record: null})
        })
        .finally(() => {
            if (recordInFlight === id) recordInFlight = null
        })
}

/**
 * Ask the API again - after a temple is added, approved, restored, or its owners change.
 *
 * Everything cached is dropped first: the temple that was just restored has to come back into the
 * switcher, and a record that changed status must not be served from the old answer.
 */
export const refreshMyTemples = () => {
    records.clear()
    if (loaded !== NO_RECORD) publishRecord(NO_RECORD)
    loadMine(authService.token(), true)
}

/**
 * Which temple the signed-in account is working on, and which ones it may switch between.
 *
 * The API is the authority: a Temple Admin who administers two temples gets both rows, and the top
 * bar's switcher appears because of that alone - `canSwitch` is simply "more than one". The seeded
 * demo records are only the fallback for a session the API will not answer for (signed out,
 * offline, or an account with no temples in the database), so the demo screens behave as before.
 */
export const useActiveTemple = (): {
    /** Temples this account may work on; more than one means the switcher shows. */
    temples: MyTemple[]
    /** The chosen temple, as a full record: the API's, or the seeded one while it loads. */
    temple: TempleRecord | undefined
    /** Choose another temple; the choice survives a reload. */
    setTempleId: (id: string) => void
    /** Truthy when the account holds more than one temple - the top bar switcher. */
    canSwitch: boolean
    /** How the API answer is going, for a screen that wants to say "still loading". */
    live: Mine['status']
} => {
    const {user, token} = useAuth()
    const {records: seededRecords} = useTemples()
    const stored = useSyncExternalStore(subscribe, () => selectedId, () => null)
    const state = useSyncExternalStore(subscribeMine, () => mine, () => IDLE)
    const liveRecord = useSyncExternalStore(subscribeRecord, () => loaded, () => NO_RECORD)

    /* One read per session token, shared by every screen that mounts this hook. */
    useEffect(() => {
        loadMine(token)
    }, [token])

    /*
     * The rules that say which records an account may touch live in data/templeAccess.ts; they are
     * only consulted for the fallback, because the server already scopes /mine by ownership.
     */
    const seeded: MyTemple[] = assignedTemplesFor(user, seededRecords).map((record) => ({
        id: record.id,
        name: record.name,
        registrationId: record.registrationId,
        status: record.status,
        village: record.village,
        district: record.district,
        isCoAdmin: false,
    }))

    const temples = state.temples.length ? state.temples : seeded

    /*
     * The account's own temple comes first. A demo Temple Admin can be listed as the owner of
     * several records, and picking whichever row arrived first used to open the wrong temple - the
     * Family Registry then queried a temple that has no households and looked empty.
     */
    const ownTempleName = (user?.templeName ?? '').trim().toLowerCase()
    const chosen = temples.find((record) => record.id === stored)
        ?? (ownTempleName
            ? temples.find((record) => record.name.trim().toLowerCase() === ownTempleName)
            : undefined)
        ?? temples.find((record) => record.status === 'Active')
        ?? temples[0]

    /* The record behind the choice: read once per id, and only while somebody is signed in. */
    useEffect(() => {
        loadRecord(chosen?.id ?? null, token)
    }, [chosen?.id, token])

    const seededTemple = seededRecords.find((record) => record.id === chosen?.id)
        ?? seededRecords.find((record) => record.status === 'Active')
        ?? seededRecords[0]

    /*
     * What the screens get while the full record is still on its way.
     *
     * The seeded demo record supplies the parts the list endpoint does not carry (address,
     * incumbent, capacity) so the layout keeps its shape - but the identity always comes from the
     * API once the API has answered. That matters: the demo ids are `t-rec-1`, `t-rec-2`, ..., and a
     * page that sent one of those to /api/temple-records/<id> got 404 while
     * /api/temples/<id>/notifications answered 403, filling the console with two errors per visit.
     * The seeded record is still the whole story when nobody is signed in or the API is unreachable.
     */
    const fallbackTemple: TempleRecord | undefined = chosen && state.temples.length
        ? {
            ...(seededTemple ?? ({} as TempleRecord)),
            id: chosen.id,
            name: chosen.name,
            registrationId: chosen.registrationId ?? '',
            status: chosen.status,
            village: chosen.village || seededTemple?.village || '',
            district: chosen.district || seededTemple?.district || '',
        }
        : seededTemple

    const temple = (liveRecord.record
        && (!chosen || liveRecord.record.id === chosen.id))
        ? liveRecord.record
        : fallbackTemple

    const setTempleId = useCallback((id: string) => selectTemple(id), [])

    return {temples, temple, setTempleId, canSwitch: temples.length > 1, live: state.status}
}
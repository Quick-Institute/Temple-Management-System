// Centralized API Client for Temple Management System
//
// Relative by default so the browser talks to its own origin: the Vite dev server proxies `/api`
// to the Express app (vite.config.ts). Set VITE_API_URL only when the API lives elsewhere.
const API_BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

/* The JWT kept by the sign-in flow, so these calls are made as the signed-in user. */
const authToken = () => {
    try {
        return window.localStorage.getItem('tms.session.token') ?? window.sessionStorage.getItem('tms.session.token');
    } catch {
        return null;
    }
};

export interface ApiFamilyRecord {
    id: string;
    familyCode: string;
    templeId: string;
    templeName?: string;
    templeCode?: string;
    firstName: string;
    lastName: string;
    name: string;
    alias?: string;
    nic: string;
    email?: string;
    phone: string;
    address: string;
    village: string;
    district: string;
    postalCode?: string;
    ward: string;
    status: string;
    enrollmentMode: string;
    enrollmentType: string;
    certificateNumber?: string;
    familyQrPass?: string;
    deactivateReason?: string;
    deactivateNotes?: string;
    danaTurnNotes?: string;
    clericalNotes?: string;
    members?: Array<{ id?: string; name: string; role: string; age?: number; gender?: string }>;
    createdAt?: string;
    updatedAt?: string;
}

export interface ApiUserRecord {
    id: number;
    templeId?: string;
    templeName?: string;
    templeCode?: string;
    firstName: string;
    lastName: string;
    name: string;
    alias?: string;
    email: string;
    phone?: string;
    nic?: string;
    committeeName: string;
    customCommitteeName?: string;
    designation: string;
    customDesignation?: string;
    role: string;
    status: string;
    isPermanent: boolean;
    avatar?: string;
    avatarBg?: string;
    avatarColor?: string;
    permFamily: boolean;
    permDana: boolean;
    permNotices: boolean;
    permFinance: boolean;
    deactivateReason?: string;
    deactivateNotes?: string;
    deactivatedAt?: string;
}

export interface DuplicateCheckResult {
    duplicate: boolean;
    matchType?: string;
    name?: string;
    familyCode?: string;
    phone?: string;
    templeName?: string;
    templeCode?: string;
    village?: string;
    message?: string;
}

export interface ApiIncomingTransferRecord {
    id: string;
    familyId?: string;
    name: string;
    firstName: string;
    lastName: string;
    nic: string;
    email: string;
    phone: string;
    originTempleName: string;
    originTempleCode: string;
    dispatchedBy: string;
    dispatchedDate: string;
    certificateNumber: string;
    transferReason: string;
    clergyRemarks?: string;
    newAddress: string;
    newVillage: string;
    district: string;
    postalCode: string;
    ward: string;
    danaSeniority: string;
    members: Array<{ id?: string; name: string; role: string; age: number; gender: 'Male' | 'Female' }>;
}

// Generic Fetch Wrapper
async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${API_BASE_URL}${endpoint}`;
    const token = authToken();
    const headers = {
        'Content-Type': 'application/json',
        ...(token ? {Authorization: `Bearer ${token}`} : {}),
        ...(options.headers || {}),
    };

    const response = await fetch(url, {
        ...options,
        headers,
    });

    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;

    if (!response.ok) {
        const errorMsg = (data?.message as string) || `Request failed with status ${response.status}`;
        throw new Error(errorMsg);
    }

    return data as T;
}

// ==========================================
// FAMILIES API (FR-23, FR-31, FR-37, FR-16, FR-35, FR-36)
// ==========================================
export const familiesApi = {
    checkDuplicate: (params: { nic?: string; phone?: string; email?: string }) => {
        const searchParams = new URLSearchParams();
        if (params.nic) searchParams.append('nic', params.nic);
        if (params.phone) searchParams.append('phone', params.phone);
        if (params.email) searchParams.append('email', params.email);
        return request<DuplicateCheckResult>(`/families/check-duplicate?${searchParams.toString()}`);
    },

    getAll: (params?: {
        q?: string;
        ward?: string;
        status?: string;
        templeCode?: string;
        templeName?: string;
        templeId?: string
    }) => {
        const searchParams = new URLSearchParams();
        if (params?.q) searchParams.append('q', params.q);
        if (params?.ward) searchParams.append('ward', params.ward);
        if (params?.status) searchParams.append('status', params.status);
        if (params?.templeCode) searchParams.append('templeCode', params.templeCode);
        if (params?.templeName) searchParams.append('templeName', params.templeName);
        if (params?.templeId) searchParams.append('templeId', params.templeId);
        return request<{
            success: boolean;
            count: number;
            data: ApiFamilyRecord[]
        }>(`/families?${searchParams.toString()}`);
    },

    getById: (id: string) => {
        return request<{ success: boolean; data: ApiFamilyRecord }>(`/families/${encodeURIComponent(id)}`);
    },

    getMyFamily: () => {
        return request<{ success: boolean; data: ApiFamilyRecord }>('/families/my-family');
    },

    updateMyFamily: (data: Record<string, unknown>) => {
        return request<{ success: boolean; message: string; data: ApiFamilyRecord }>('/families/my-family', {
            method: 'PUT',
            body: JSON.stringify(data),
        });
    },

    create: (data: Record<string, unknown>) => {
        return request<{ success: boolean; message: string; data: ApiFamilyRecord }>('/families', {
            method: 'POST',
            body: JSON.stringify(data),
        });
    },

    update: (id: string, data: Record<string, unknown>) => {
        return request<{ success: boolean; message: string }>(`/families/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify(data),
        });
    },

    updateStatus: (id: string, data: { status: string; deactivateReason?: string; deactivateNotes?: string }) => {
        return request<{ success: boolean; message: string }>(`/families/${encodeURIComponent(id)}/status`, {
            method: 'PATCH',
            body: JSON.stringify(data),
        });
    },

    transfer: (id: string, data: Record<string, unknown>) => {
        return request<{ success: boolean; message: string; certificateNumber?: string }>(
            `/families/${encodeURIComponent(id)}/transfer`,
            {
                method: 'POST',
                body: JSON.stringify(data),
            }
        );
    },

    getIncomingTransfers: (params?: { templeCode?: string; templeName?: string; templeId?: string }) => {
        const searchParams = new URLSearchParams();
        if (params?.templeCode) searchParams.append('templeCode', params.templeCode);
        if (params?.templeName) searchParams.append('templeName', params.templeName);
        if (params?.templeId) searchParams.append('templeId', params.templeId);
        return request<{ success: boolean; count: number; data: ApiIncomingTransferRecord[] }>(
            `/families/incoming-transfers?${searchParams.toString()}`
        );
    },

    acceptIncomingTransfer: (transferId: string, data: Record<string, unknown>) => {
        return request<{ success: boolean; message: string; data: ApiFamilyRecord }>(
            `/families/incoming-transfers/${encodeURIComponent(transferId)}/accept`,
            {
                method: 'POST',
                body: JSON.stringify(data),
            }
        );
    },

    rejectIncomingTransfer: (transferId: string, data: Record<string, unknown> = {}) => {
        return request<{ success: boolean; message: string }>(
            `/families/incoming-transfers/${encodeURIComponent(transferId)}/reject`,
            {
                method: 'POST',
                body: JSON.stringify(data),
            }
        );
    },

    delete: (id: string) => {
        return request<{ success: boolean; message: string }>(`/families/${encodeURIComponent(id)}`, {
            method: 'DELETE',
        });
    },

    getTempleQr: (templeCode: string) => {
        return request<{ success: boolean; templeCode: string; templeName: string; qrUrl: string; flyerTitle: string }>(
            `/families/temple-qr/${encodeURIComponent(templeCode)}`
        );
    },
};

// ==========================================
// USERS & ROLES API (FR-01, FR-08, FR-09, FR-16)
// ==========================================
export const usersApi = {
    getAll: (params?: {
        q?: string;
        committee?: string;
        status?: string;
        templeCode?: string;
        templeName?: string;
        templeId?: string
    }) => {
        const searchParams = new URLSearchParams();
        if (params?.q) searchParams.append('q', params.q);
        if (params?.committee) searchParams.append('committee', params.committee);
        if (params?.status) searchParams.append('status', params.status);
        if (params?.templeCode) searchParams.append('templeCode', params.templeCode);
        if (params?.templeName) searchParams.append('templeName', params.templeName);
        if (params?.templeId) searchParams.append('templeId', params.templeId);
        return request<{ success: boolean; count: number; data: ApiUserRecord[] }>(`/users?${searchParams.toString()}`);
    },

    getById: (id: number | string) => {
        return request<{ success: boolean; data: ApiUserRecord }>(`/users/${id}`);
    },

    create: (data: Record<string, unknown>) => {
        return request<{ success: boolean; message: string; data: ApiUserRecord }>('/users', {
            method: 'POST',
            body: JSON.stringify(data),
        });
    },

    update: (id: number | string, data: Record<string, unknown>) => {
        return request<{ success: boolean; message: string; data: ApiUserRecord }>(`/users/${id}`, {
            method: 'PUT',
            body: JSON.stringify(data),
        });
    },

    updateStatus: (id: number | string, data: {
        status: string;
        deactivateReason?: string;
        deactivateNotes?: string
    }) => {
        return request<{ success: boolean; message: string; data: ApiUserRecord }>(`/users/${id}/status`, {
            method: 'PATCH',
            body: JSON.stringify(data),
        });
    },

    delete: (id: number | string) => {
        return request<{ success: boolean; message: string }>(`/users/${id}`, {
            method: 'DELETE',
        });
    },
};

// ==========================================
// AUDIT LOGS API (FR-14)
// ==========================================
export const auditApi = {
    getAll: (params?: {
        targetType?: string;
        action?: string;
        templeId?: string;
        templeCode?: string;
        templeName?: string;
        q?: string;
        limit?: number;
    }) => {
        const searchParams = new URLSearchParams();
        if (params?.targetType) searchParams.append('targetType', params.targetType);
        if (params?.action) searchParams.append('action', params.action);
        if (params?.templeId) searchParams.append('templeId', params.templeId);
        if (params?.templeCode) searchParams.append('templeCode', params.templeCode);
        if (params?.templeName) searchParams.append('templeName', params.templeName);
        if (params?.q) searchParams.append('q', params.q);
        if (params?.limit) searchParams.append('limit', String(params.limit));
        const qs = searchParams.toString();
        /*
         * Authenticated and temple-scoped by the server: a Super Administrator reads the whole
         * platform, a Temple Admin or Co-Administrator only the temples they administer (403
         * NOT_ALLOWED otherwise). `scope` says which of the two this answer is.
         */
        return request<{
            success: boolean;
            count: number;
            scope: 'platform' | 'temple';
            data: Record<string, unknown>[]
        }>(`/audit-logs${qs ? `?${qs}` : ''}`);
    },
};

// ==========================================
// REGISTERED TEMPLES API (Transfer Destination Lookup)
// ==========================================
export interface ApiTempleSummary {
    id: string;
    registrationId?: string | null;
    name: string;
    type?: string | null;
    status: string;
    village?: string | null;
    district?: string | null;
}

export interface ApiTempleDetail extends ApiTempleSummary {
    address?: string | null;
    chiefIncumbent?: string | null;
    postalCode?: string | null;
    committee?: Array<{ role: string; name: string; phone?: string | null }>;
}

/** One row of `GET /api/temple-directory` - public fields of an approved temple. */
interface TempleDirectoryListRow {
    id: string;
    registrationId: string | null;
    name: string;
    type: string | null;
    village: string | null;
    district: string | null;
    province: string | null;
    phone: string | null;
    website: string | null;
    description: string | null;
}

interface TempleDirectoryListResponse {
    success: boolean;
    count: number;
    total: number;
    temples: TempleDirectoryListRow[];
}

interface TempleRecordsListResponse {
    success: boolean;
    count: number;
    total: number;
    page: number;
    limit: number;
    pages: number;
    temples: ApiTempleSummary[];
}

export const templesApi = {
    /**
     * Every approved temple, for the pickers that need to name one (a transfer destination, a filter,
     * a dropdown).
     *
     * Reads the PUBLIC directory (`GET /api/temple-directory`) rather than the register: the register
     * is scoped to the caller's own temple now, so a Temple Admin asking it for "all temples" would
     * get exactly one - their own. The directory returns approved temples and public fields only,
     * which is all these lists ever needed (proposal §14.4 rule 9).
     */
    getActiveList: async (): Promise<ApiTempleSummary[]> => {
        const firstPage = await request<TempleDirectoryListResponse>('/temple-directory?limit=100&page=1');
        const rows = [...(firstPage.temples || [])];
        const total = firstPage.total ?? rows.length;

        if (rows.length < total) {
            const pages = Math.ceil(total / 100);
            const rest = await Promise.all(
                Array.from({length: Math.max(pages - 1, 0)}, (_, index) =>
                    request<TempleDirectoryListResponse>(`/temple-directory?limit=100&page=${index + 2}`)
                )
            );
            for (const page of rest) {
                if (page.temples?.length) rows.push(...page.temples);
            }
        }

        /* The directory has no status column: every row in it is approved by definition. */
        return rows.map((row) => ({
            id: row.id,
            registrationId: row.registrationId,
            name: row.name,
            type: row.type,
            status: 'Active',
            village: row.village,
            district: row.district,
        }));
    },

    /** Fetches a single temple record with chiefIncumbent and committee details. */
    getById: (id: string) => {
        return request<{
            success: boolean;
            temple: ApiTempleDetail
        }>(`/temple-records/${encodeURIComponent(id)}`, {cache: 'no-store'});
    },

    /** Fetches temples owned by the currently authenticated temple-admin user. */
    getMyTemples: async (): Promise<ApiTempleSummary[]> => {
        if (!authToken()) return [];
        const firstPage = await request<TempleRecordsListResponse>('/temple-records/mine?limit=50&page=1', {cache: 'no-store'});
        return firstPage.temples || [];
    },
};

export interface ScopedTempleInfo {
    id: string;
    registrationId?: string | null;
    name: string;
    status?: string;
    address?: string | null;
    village?: string | null;
    district?: string | null;
    postalCode?: string | null;
    chiefIncumbent?: string | null;
    committee?: Array<{ role: string; name: string; phone?: string | null }>;
}

/**
 * Checks whether the frontend seed-based `useActiveTemple()` hook fell back to an unrelated
 * seeded temple because the signed-in user's DB temple is missing from the local seed array.
 */
export function isHookTempleMismatched(
    authUser: { role?: string; templeName?: string | null } | null | undefined,
    hookTemple: { name?: string | null } | null | undefined
): boolean {
    if (!authUser || authUser.role === 'superAdmin') return false;
    const expectedName = (authUser.templeName || '').trim().toLowerCase();
    if (!expectedName || expectedName === 'temple not set') return false;
    const hookName = (hookTemple?.name || '').trim().toLowerCase();
    return Boolean(hookName && hookName !== expectedName);
}

/**
 * Resolves the authoritative temple for the signed-in user from the PostgreSQL backend API
 * (`/api/temple-records/mine` or `/api/temple-records`), preventing fallback to unrelated
 * hardcoded demo temples while still respecting multi-temple switching when owned.
 */
export async function resolveScopedTempleForUser(
    authUser: { role?: string; templeName?: string | null } | null | undefined,
    hookTemple: ScopedTempleInfo | null | undefined,
    explicitTempleCode?: string | null
): Promise<ScopedTempleInfo | null> {
    const cleanExplicitCode = (explicitTempleCode || '').trim();

    const loadDetail = async (summary: ApiTempleSummary): Promise<ScopedTempleInfo> => {
        try {
            const detailRes = await templesApi.getById(summary.id);
            if (detailRes.temple) return detailRes.temple;
        } catch {
            // Fall back to summary row
        }
        return summary;
    };

    if (cleanExplicitCode) {
        try {
            const activeTemples = await templesApi.getActiveList();
            const codeMatch = activeTemples.find(
                (item) =>
                    (item.registrationId || '').trim().toLowerCase() === cleanExplicitCode.toLowerCase() ||
                    (item.id || '').trim().toLowerCase() === cleanExplicitCode.toLowerCase()
            );
            if (codeMatch) return await loadDetail(codeMatch);
        } catch {
            // Fall back to public QR endpoint
        }
        try {
            const qrInfo = await familiesApi.getTempleQr(cleanExplicitCode);
            if (qrInfo?.templeName) {
                return {
                    id: '',
                    registrationId: qrInfo.templeCode || cleanExplicitCode,
                    name: qrInfo.templeName,
                };
            }
        } catch {
            // Preserve explicit code fallback below
        }
        return {
            id: '',
            registrationId: cleanExplicitCode,
            name: cleanExplicitCode,
        };
    }

    if (!authUser || authUser.role === 'superAdmin') {
        return hookTemple ?? null;
    }

    const matchesTemple = (
        candidate: { id?: string | null; registrationId?: string | null; name?: string | null },
        target: { id?: string | null; registrationId?: string | null; name?: string | null } | null | undefined
    ) => {
        if (!target) return false;
        const cId = (candidate.id || '').trim().toLowerCase();
        const tId = (target.id || '').trim().toLowerCase();
        const cCode = (candidate.registrationId || '').trim().toLowerCase();
        const tCode = (target.registrationId || '').trim().toLowerCase();
        const cName = (candidate.name || '').trim().toLowerCase();
        const tName = (target.name || '').trim().toLowerCase();
        return Boolean((cId && tId && cId === tId) || (cCode && tCode && cCode === tCode) || (cName && tName && cName === tName));
    };

    try {
        const myTemples = await templesApi.getMyTemples();
        if (myTemples.length > 0) {
            const chosen =
                myTemples.find((item) => matchesTemple(item, hookTemple)) ||
                myTemples.find((item) => item.status === 'Active') ||
                myTemples[0];
            return await loadDetail(chosen);
        }

        const expectedName = (authUser.templeName || '').trim().toLowerCase();
        if (expectedName && expectedName !== 'temple not set') {
            const activeTemples = await templesApi.getActiveList();
            const matched = activeTemples.find((item) => (item.name || '').trim().toLowerCase() === expectedName);
            if (matched) return await loadDetail(matched);
            return {
                id: '',
                registrationId: '',
                name: authUser.templeName!.trim(),
            };
        }
    } catch {
        // Offline / API error fallback below
    }

    if (isHookTempleMismatched(authUser, hookTemple) && authUser.templeName) {
        return {
            id: '',
            registrationId: '',
            name: authUser.templeName.trim(),
        };
    }

    return hookTemple ?? null;
}


// ==========================================
// DANA FAMILY BOOKING API
// ==========================================

export type ApiDanaType = 'morning' | 'midday';

export type ApiDanaStatus =
    | 'Pending'
    | 'Approved'
    | 'Rejected'
    | 'Cancelled'
    | 'Completed';

export interface ApiDanaAvailability {
    templeId: string;
    bookingDate: string;
    danaType: ApiDanaType;
    capacity: number;
    booked: number;
    available: number;
    startTime: string;
    endTime: string;
}

export interface ApiDanaBooking {
    id: string;
    reference: string;
    templeId: string;
    familyId: string;
    bookingDate: string;
    danaType: ApiDanaType;
    participants: number;
    notes: string | null;
    status: ApiDanaStatus;
    /*
     * Answered by the server on GET /dana/bookings/mine: whether the approved cancellation rule
     * still allows this booking to be cancelled, and when that window closes (BRULE-21). The screen
     * shows the Cancel button from this, so it never offers one the API will refuse.
     */
    canCancel?: boolean;
    cancelDeadline?: string | null;
}

export const danaApi = {
    getAvailability: (bookingDate: string, danaType: ApiDanaType) => {
        const params = new URLSearchParams({bookingDate, danaType});

        return request<{
            success: boolean;
            availability: ApiDanaAvailability | null;
        }>(`/dana/availability?${params.toString()}`);
    },


    createBooking: (data: {
        bookingDate: string;
        danaType: ApiDanaType;
        participants: number;
        notes?: string;
        contactNumber: string;
    }) => {
        return request<{
            success: boolean;
            message: string;
            booking: ApiDanaBooking;
        }>('/dana/bookings', {
            method: 'POST',
            body: JSON.stringify(data),
        });
    },


    getMyBookings: () => {
        return request<{
            success: boolean;
            count: number;
            bookings: ApiDanaBooking[];
        }>('/dana/bookings/mine');
    },

    cancelBooking: (bookingId: string) => {
        return request<{
            success: boolean;
            message: string;
            booking: ApiDanaBooking;
        }>(`/dana/bookings/${encodeURIComponent(bookingId)}/cancel`, {
            method: 'PATCH',
        });
    },
};

/* -------------------------------------------------------------------------- */
/* DANA ADMIN MANAGEMENT API                                                  */

/* -------------------------------------------------------------------------- */

export interface ApiDanaAdminSlot {
    id: string;
    templeId: string;
    slotDate: string;
    danaType: ApiDanaType;
    capacity: number;
    startTime: string;
    endTime: string;
    status: 'Open' | 'Closed';
    note: string | null;
    updatedAt: string;
}

export interface ApiDanaAdminBooking {
    id: string;
    reference: string;
    templeId: string;
    familyId: string | null;
    familyName: string;
    contactNumber: string;
    registeredContact: string;
    bookingContact: string;
    bookingSource: 'family' | 'admin';
    village: string | null;
    temporary: boolean;
    email: string | null;
    bookingDate: string;
    danaType: ApiDanaType;
    participants: number;
    notes: string | null;
    status: ApiDanaStatus;
    createdAt: string;
}

export const danaAdminApi = {
    getSlots: (params: {
        templeId: string;
        fromDate: string;
        toDate: string;
    }) => {
        const searchParams = new URLSearchParams(params);

        return request<{
            success: boolean;
            slots: ApiDanaAdminSlot[];
        }>(`/dana-admin/slots?${searchParams.toString()}`);
    },

    saveSlot: (data: {
        templeId: string;
        slotDate: string;
        danaType: ApiDanaType;
        capacity: number;
        startTime: string;
        endTime: string;
        note?: string | null;
    }) => {
        return request<{
            success: boolean;
            message: string;
            slot: ApiDanaAdminSlot;
        }>('/dana-admin/slots', {
            method: 'POST',
            body: JSON.stringify(data),
        });
    },

    updateSlotStatus: (
        slotId: string,
        data: { templeId: string; status: 'Open' | 'Closed' }
    ) => {
        return request<{
            success: boolean;
            message: string;
        }>(`/dana-admin/slots/${encodeURIComponent(slotId)}/status`, {
            method: 'PATCH',
            body: JSON.stringify(data),
        });
    },


    updateSlotCapacity: (
        slotId: string,
        data: { templeId: string; capacity: number }
    ) => {
        return request<{
            success: boolean;
            message: string;
        }>(`/dana-admin/slots/${encodeURIComponent(slotId)}/capacity`, {
            method: 'PATCH',
            body: JSON.stringify(data),
        });
    },


    deleteSlot: (slotId: string, templeId: string) => {
        const searchParams = new URLSearchParams({templeId});

        return request<{
            success: boolean;
            message: string;
        }>(`/dana-admin/slots/${encodeURIComponent(slotId)}?${searchParams.toString()}`, {
            method: 'DELETE',
        });
    },

    getBookings: (params: {
        templeId: string;
        fromDate: string;
        toDate: string;
    }) => {
        const searchParams = new URLSearchParams(params);

        return request<{
            success: boolean;
            bookings: ApiDanaAdminBooking[];
        }>(`/dana-admin/bookings?${searchParams.toString()}`);
    },

    updateBookingStatus: (
        bookingId: string,
        data: { templeId: string; status: ApiDanaStatus }
    ) => {
        return request<{
            success: boolean;
            message: string;
            booking: ApiDanaAdminBooking;
        }>(`/dana-admin/bookings/${encodeURIComponent(bookingId)}/status`, {
            method: 'PATCH',
            body: JSON.stringify(data),
        });
    },


    createBooking: (data: {
        templeId: string;
        familyId?: string | null;
        familyName: string;
        contactNumber: string;
        village?: string | null;
        bookingDate: string;
        danaType: ApiDanaType;
        participants: number;
        notes?: string | null;
    }) => {
        return request<{
            success: boolean;
            message: string;
            booking: ApiDanaAdminBooking;
        }>('/dana-admin/bookings', {
            method: 'POST',
            body: JSON.stringify(data),
        });
    },

    updateBookingParticipants: (
        bookingId: string,
        data: {
            templeId: string;
            participants: number;
        }
    ) => {
        return request<{
            success: boolean;
            message: string;
            booking: ApiDanaAdminBooking;
        }>(`/dana-admin/bookings/${encodeURIComponent(bookingId)}/participants`, {
            method: 'PATCH',
            body: JSON.stringify(data),
        });
    },

};

// ==========================================
// DONATIONS API
// ==========================================

/**
 * One row as GET/POST /api/donations returns it: the snake_case columns of the `donations` table.
 * `amount` comes back as a string because PostgreSQL NUMERIC is stringified, so callers use Number().
 */
export interface ApiDonation {
    id: number;
    donor_name: string;
    donor_phone: string | null;
    amount: number | string;
    purpose: string;
    payment_method: string;
    message: string | null;
    created_at: string;
}

/*
 * Neither call needs a session: the public donation form posts here and the admin list reads it.
 * `request` still attaches the token when one is present, which is harmless.
 */
export const donationsApi = {
    list: () => request<ApiDonation[]>('/donations'),

    create: (data: {
        donor_name: string;
        donor_phone?: string;
        amount: number;
        purpose: string;
        payment_method: string;
        message?: string;
    }) => request<ApiDonation>('/donations', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
};
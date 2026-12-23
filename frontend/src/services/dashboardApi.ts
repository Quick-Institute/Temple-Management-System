// Read-only dashboard endpoints (/api/dashboard/*) and the formatting the dashboard cards share.

const API_BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
const ZONE = 'Asia/Colombo';

export interface FeedItem {
    id: string;
    kind: 'booking' | 'event' | 'family' | 'temple' | 'user' | 'notice';
    title: string;
    detail: string;
    at: string;
}

export interface FamilyDashboardData {
    temple: { name: string; location: string } | null;
    upcomingDanaCount: number;
    memberCount: number;
    eventsThisMonth: number;
    nextBooking: {
        date: string;
        type: 'morning' | 'midday';
        status: string;
        templeName: string;
        startTime: string | null;
        endTime: string | null;
    } | null;
    events: { id: string; title: string; templeName: string; startAt: string; endAt: string | null }[];
    notifications: FeedItem[];
}

type Counted = { total: number; month: number };

export interface TempleDashboardData {
    temple: {
        name: string;
        location: string;
        registrationId: string | null;
        status: string;
        chiefIncumbent: string | null;
        contact: string | null;
    };
    /** null means this account may not see that module (or it cannot be counted per temple yet). */
    summary: {
        families: Counted | null;
        dana: Counted | null;
        donations: Counted | null;
        events: { total: number; week: number } | null;
    };
    schedule: {
        id: string;
        kind: 'dana' | 'event';
        type: string;
        time: string | null;
        title: string;
        location: string;
        bookings: number;
    }[];
    bookings: { id: string; date: string; family: string; type: string; startTime: string | null; status: string }[];
    notifications: FeedItem[];
}

export interface SuperAdminDashboardData {
    summary: { temples: Counted; users: Counted; donors: Counted; programmes: Counted };
    workflow: { pending: number; approved: number; rejected: number; suspended: number };
    trends: { month: string; registered: number; approved: number }[];
    roles: { family: number; admin: number; coadmin: number; other: number };
    registrations: { id: string; date: string; temple: string; location: string | null; status: string }[];
    activities: FeedItem[];
}

async function get<T>(path: string, signal: AbortSignal): Promise<T> {
    const token = window.localStorage.getItem('tms.session.token') ?? window.sessionStorage.getItem('tms.session.token');
    const response = await fetch(`${API_BASE_URL}${path}`, {
        signal,
        headers: token ? {Authorization: `Bearer ${token}`} : {},
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.message || `Request failed with status ${response.status}`);
    return body.data as T;
}

export const dashboardApi = {
    family: (signal: AbortSignal) => get<FamilyDashboardData>('/dashboard/family', signal),
    temple: (templeId: string | undefined, signal: AbortSignal) =>
        get<TempleDashboardData>(`/dashboard/temple${templeId ? `?templeId=${encodeURIComponent(templeId)}` : ''}`, signal),
    superAdmin: (signal: AbortSignal) => get<SuperAdminDashboardData>('/dashboard/super-admin', signal),
};

/* ------------------------------- formatting ------------------------------- */

/** "14:30" -> "02:30 PM". */
export const clock = (time: string | null | undefined): string => {
    if (!time) return '—';
    const [hour, minute] = time.split(':').map(Number);
    return `${String(hour % 12 || 12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
};

/** A date ("2026-12-23") or timestamp split into the pieces a date block prints. */
export const dateParts = (value: string) => {
    const date = new Date(value.length === 10 ? `${value}T12:00:00+05:30` : value);
    const part = (options: Intl.DateTimeFormatOptions) =>
        new Intl.DateTimeFormat('en-GB', {timeZone: ZONE, ...options}).format(date);
    return {day: part({day: '2-digit'}), month: part({month: 'short'}).slice(0, 3), year: part({year: 'numeric'})};
};

export const shortDate = (value: string): string => {
    const {day, month, year} = dateParts(value);
    return `${day} ${month} ${year}`;
};

export const timeOfDay = (value: string): string =>
    new Intl.DateTimeFormat('en-US', {timeZone: ZONE, hour: '2-digit', minute: '2-digit'}).format(new Date(value));

/** Time for today, "Yesterday", otherwise the date. */
export const when = (value: string): string => {
    const day = (date: Date) => new Intl.DateTimeFormat('en-CA', {timeZone: ZONE}).format(date);
    const date = new Date(value);
    if (day(date) === day(new Date())) return timeOfDay(value);
    if (day(date) === day(new Date(Date.now() - 86_400_000))) return 'Yesterday';
    const parts = dateParts(value);
    return `${parts.day} ${parts.month}`;
};

import {type FormEvent, useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {useTranslation} from 'react-i18next'
import {useSearchParams} from 'react-router-dom'
import {
    Bell,
    CalendarClock,
    CalendarDays,
    CalendarPlus,
    CalendarRange,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    CircleDot,
    Clock3,
    Eye,
    FileText,
    Filter,
    ImagePlus,
    List,
    MapPin,
    MoreHorizontal,
    Pencil,
    PencilLine,
    Plus,
    Search,
    Send,
    Tag,
    Users,
    X
} from 'lucide-react'
import '../communications-ui.css'
import './activities-polish.css'
import {
    type AnnouncementRecipient,
    type AudienceType,
    type CommunicationEvent,
    type CommunicationNotification,
    communicationsApi,
    type EventAudience,
    type EventListSort,
    type EventRegistration
} from '../../../services/communicationsApi'
import {useActiveTemple} from '../../../hooks/useActiveTemple'
import {usePermissions} from '../../../hooks/usePermissions'
import {eventDisplayStatus, eventPhase, filterAndSortEvents} from './eventSorting.mjs'

type EventStatus = 'Published' | 'Draft' | 'Scheduled' | 'Cancelled' | 'Completed'
type TempleEvent = {
    id: string;
    templeId: string;
    templeName?: string;
    title: string;
    description: string;
    category: string;
    venue: string
    startAt: string;
    endAt: string;
    createdAt: string;
    audience: string;
    organizer: string
    responsible: string;
    status: EventStatus;
    image: string;
    publishAt?: string | null
    audienceType: AudienceType;
    audienceVillage: string;
    audienceUserIds: string[]
    registrationRequired?: boolean;
    capacity?: number | null;
    waitlistEnabled?: boolean;
    registrationDeadline?: string | null
}
const fmtDate = (s: string) => new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
}).format(new Date(s))
const fmtTime = (s: string) => new Intl.DateTimeFormat('en', {hour: 'numeric', minute: '2-digit'}).format(new Date(s))
const fmtEndTime = (s: string) => s ? fmtTime(s) : '—'
const statusClass = (s: EventStatus) => s === 'Published' ? 'is-published' : s === 'Scheduled' ? 'is-scheduled' : s === 'Draft' ? 'is-draft' : s === 'Completed' ? 'is-completed' : 'is-cancelled'
const audienceName = (value: unknown) => value === 'public' ? 'Public' : value === 'committee' ? 'Committee' : value === 'village' ? 'Village' : value === 'specific_families' ? 'Selected families' : 'All Temple Community'
const blank = (): Omit<TempleEvent, 'id' | 'templeId'> => ({
    title: '',
    description: '',
    category: 'Religious Ceremony',
    venue: '',
    startAt: '',
    endAt: '',
    createdAt: '',
    audience: 'All Temple Community',
    audienceType: 'all_families',
    audienceVillage: '',
    audienceUserIds: [],
    organizer: 'Temple Committee',
    responsible: '',
    status: 'Draft',
    image: '',
    registrationRequired: true,
    capacity: null,
    waitlistEnabled: true,
    registrationDeadline: null
})
const audiencePayload = (type: AudienceType, village: string, userIds: string[]): EventAudience => type === 'village' ? {
    type,
    village
} : type === 'specific_families' ? {type, userIds} : ({type})
const toTempleEvent = (event: CommunicationEvent, templeId: string, templeName?: string): TempleEvent => ({
    id: event.id,
    templeId,
    templeName,
    title: event.title,
    description: event.description || '',
    category: event.category || 'Event',
    venue: event.venue || '',
    startAt: event.startAt,
    endAt: event.endAt || '',
    createdAt: event.createdAt,
    audience: audienceName(event.audience.type),
    audienceType: event.audience.type,
    audienceVillage: event.audience.village || '',
    audienceUserIds: event.audience.userIds || [],
    organizer: 'Temple Committee',
    responsible: '',
    status: (event.status[0].toUpperCase() + event.status.slice(1)) as EventStatus,
    image: '',
    publishAt: event.publishAt,
    registrationRequired: event.registrationRequired,
    capacity: event.capacity,
    waitlistEnabled: event.waitlistEnabled,
    registrationDeadline: event.registrationDeadline
})
const localInput = (s: string) => {
    if (!s) return '';
    const d = new Date(s);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export default function ActivitiesPage() {
    const {t} = useTranslation()
    const [searchParams] = useSearchParams()
    const requestedEventId = searchParams.get('eventId')
    const {temple, temples} = useActiveTemple()
    const templeId = temple?.id
    const eventScopeKey = temples.map(item => `${item.id}:${item.name}:${item.status}`).join('|')
    const eventScope = useRef({temple, temples, key: eventScopeKey})
    useEffect(() => {
        eventScope.current = {temple, temples, key: eventScopeKey}
    }, [temple, temples, eventScopeKey])
    const {canEdit, role} = usePermissions()
    const roleCanManageEvents = canEdit('manageEvents')
    const [eventManagementAccess, setEventManagementAccess] = useState<{
        templeId: string;
        allowed: boolean
    } | null>(null)
    const canManageEvents = roleCanManageEvents || Boolean(eventManagementAccess?.templeId === temple?.id && eventManagementAccess.allowed)
    const canParticipate = role === 'family'
    const [events, setEvents] = useState<TempleEvent[]>([])
    const [loading, setLoading] = useState(true)
    const [search, setSearch] = useState('')
    const [tab, setTab] = useState('All Events')
    const [category, setCategory] = useState('All Categories')
    const [status, setStatus] = useState('All Statuses')
    const [audience, setAudience] = useState('All Audiences')
    const [fromDate, setFromDate] = useState('')
    const [toDate, setToDate] = useState('')
    const [sort, setSort] = useState<EventListSort>('newest_created')
    const [view, setView] = useState<'list' | 'calendar'>('list')
    const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
    const [selected, setSelected] = useState<TempleEvent | null>(null)
    const [formOpen, setFormOpen] = useState(false)
    const [editing, setEditing] = useState<TempleEvent | null>(null)
    const [form, setForm] = useState(blank())
    const [eventImagePreview, setEventImagePreview] = useState('')
    const [eventImageName, setEventImageName] = useState('')
    const [audienceRecipients, setAudienceRecipients] = useState<AnnouncementRecipient[]>([])
    const [audienceVillages, setAudienceVillages] = useState<string[]>([])
    const [audienceOptionsLoading, setAudienceOptionsLoading] = useState(false)
    const [audienceOptionsError, setAudienceOptionsError] = useState('')
    const [publishAt, setPublishAt] = useState('')
    const [saving, setSaving] = useState(false)
    const [pendingAction, setPendingAction] = useState<string | null>(null)
    const [adminRegistrations, setAdminRegistrations] = useState<EventRegistration[]>([])
    const [adminAttendance, setAdminAttendance] = useState<Array<{
        id: string;
        participantUserId: string | null;
        participantName: string;
        status: string
    }>>([])
    const [adminHistory, setAdminHistory] = useState<Array<Record<string, unknown>>>([])
    const [adminManagementLoading, setAdminManagementLoading] = useState(false)
    const [adminManagementError, setAdminManagementError] = useState('')
    const [managementRetry, setManagementRetry] = useState(0)
    const adminLoadedFor = useRef<string | null>(null)
    const [menu, setMenu] = useState<string | null>(null)
    const [toast, setToast] = useState('')
    const [familyRegistrations, setFamilyRegistrations] = useState<Record<string, {
        status: string;
        createdAt: string
    }>>({})
    const [familyReminders, setFamilyReminders] = useState<Record<string, number>>({})
    const [familyNotifications, setFamilyNotifications] = useState<CommunicationNotification[]>([])
    const [familyPanel] = useState<'participation' | 'notifications' | null>(null)
    const [reminderMinutes, setReminderMinutes] = useState(1440)
    const load = useCallback(async (signal?: AbortSignal) => {
        const {temple: currentTemple, key} = eventScope.current
        if (key !== eventScopeKey) return
        if (!templeId || !currentTemple) {
            setEvents([]);
            setEventManagementAccess(null);
            setLoading(false);
            return
        }
        setLoading(true)
        try {
            const response = await communicationsApi.events.listWithPermissions(currentTemple.id, sort, signal)
            if (signal?.aborted) return
            const selectedAccess = response.permissions?.canManageEvents === true
            setEventManagementAccess({templeId, allowed: selectedAccess})
            const mapped = (response.data || []).map(row => toTempleEvent(row, currentTemple.id, currentTemple.name))
            setEvents(mapped)
            setSelected(current =>
                current ? mapped.find(event => event.id === current.id) ?? null : null
            )
            const mayManageEvents = roleCanManageEvents || selectedAccess
            if (!mayManageEvents) {
                const inbox = await communicationsApi.notifications.mine(templeId, {
                    page: 1,
                    pageSize: 50,
                    category: 'event',
                    sort: 'newest'
                }, signal)
                if (signal?.aborted) return
                setFamilyNotifications(inbox.data.filter(n => n.channel === 'in_app' && (n.relatedEntityType || '').startsWith('event')))
                if (canParticipate) {
                    const activity = await communicationsApi.events.myActivity(templeId)
                    if (signal?.aborted) return
                    setFamilyRegistrations(Object.fromEntries(activity.registrations.map(row => [String(row.eventId), {
                        status: String(row.status),
                        createdAt: String(row.createdAt)
                    }])))
                    setFamilyReminders(Object.fromEntries(activity.reminders.map(row => [String(row.eventId), Number(row.minutesBefore)])))
                } else {
                    setFamilyRegistrations({});
                    setFamilyReminders({})
                }
            }
        } catch (error) {
            if (!signal?.aborted) setToast(error instanceof Error ? error.message : t('activities.error.load'))
        } finally {
            if (!signal?.aborted) setLoading(false)
        }
    }, [templeId, eventScopeKey, roleCanManageEvents, canParticipate, sort, t])
    useEffect(() => {
        const controller = new AbortController()
        const timer = window.setTimeout(() => void load(controller.signal), 0)
        return () => {
            window.clearTimeout(timer);
            controller.abort()
        }
    }, [load])
    useEffect(() => {
        if (loading || !requestedEventId) return
        const requestedEvent = events.find(event => event.id === requestedEventId)
        if (!requestedEvent) return
        const timer = window.setTimeout(() => setSelected(requestedEvent), 0)
        return () => window.clearTimeout(timer)
    }, [events, loading, requestedEventId])
    const selectedEventId = selected?.id

    useEffect(() => {
        if (!canManageEvents || !temple?.id || !selectedEventId) return

        const requestKey = `${selected?.templeId || temple.id}:${selectedEventId}:${managementRetry}`
        if (adminLoadedFor.current === requestKey) return
        let active = true
        const controller = new AbortController()

        const timer = window.setTimeout(() => {
            if (adminLoadedFor.current === requestKey) return
            adminLoadedFor.current = requestKey
            setAdminManagementLoading(true)
            setAdminManagementError('')

            void Promise.all([
                communicationsApi.events.registrations(selected?.templeId || temple.id, selectedEventId, controller.signal),
                communicationsApi.events.attendance(selected?.templeId || temple.id, selectedEventId, controller.signal),
                communicationsApi.events.history(selected?.templeId || temple.id, selectedEventId, controller.signal)
            ])
                .then(([registrations, attendance, history]) => {
                    if (active) {
                        setAdminRegistrations(registrations)
                        setAdminAttendance(attendance)
                        setAdminHistory(history)
                    }
                })
                .catch(error => {
                    if (active) {
                        adminLoadedFor.current = null
                        setAdminManagementError(
                            error instanceof Error ? error.message : t('activities.participants.loadError')
                        )
                    }
                })
                .finally(() => {
                    if (active) setAdminManagementLoading(false)
                })
        }, 0)

        return () => {
            active = false
            window.clearTimeout(timer)
            controller.abort()
            if (adminLoadedFor.current === requestKey) adminLoadedFor.current = null
        }
    }, [canManageEvents, temple?.id, selected?.templeId, selectedEventId, managementRetry, t])

    useEffect(() => {
        if (!selected) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setSelected(null)
        }
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        window.addEventListener('keydown', onKeyDown)
        return () => {
            document.body.style.overflow = previousOverflow;
            window.removeEventListener('keydown', onKeyDown)
        }
    }, [selected])
    const [now, setNow] = useState(() => new Date())
    useEffect(() => {
        const timer = window.setInterval(() => setNow(new Date()), 30_000);
        return () => window.clearInterval(timer)
    }, [])
    const phase = useCallback((e: TempleEvent) => eventPhase(e, now), [now])
    const displayStatus = (e: TempleEvent): EventStatus => eventDisplayStatus(e, now) as EventStatus
    const counts = {
        total: events.length,
        upcoming: events.filter(e => e.status !== 'Cancelled' && new Date(e.startAt) > now).length,
        published: events.filter(e => displayStatus(e) === 'Published').length,
        draft: events.filter(e => e.status === 'Draft').length,
        cancelled: events.filter(e => e.status === 'Cancelled').length,
        completed: events.filter(e => phase(e) === 'Completed').length
    }
    const filtered = useMemo(() => filterAndSortEvents(events, {
        search,
        tab,
        category,
        status,
        audience,
        fromDate,
        toDate
    }, sort, now), [events, search, tab, category, status, audience, fromDate, toDate, sort, now])
    const categories = [...new Set(events.map(e => e.category))]
    const loadAudienceOptions = () => {
        if (!canManageEvents || !temple?.id) return;
        setAudienceOptionsLoading(true);
        setAudienceOptionsError('');
        void Promise.all([communicationsApi.events.recipients(temple.id), communicationsApi.events.villages(temple.id)]).then(([recipients, villages]) => {
            setAudienceRecipients(recipients);
            setAudienceVillages(villages)
        }).catch(error => setAudienceOptionsError(error instanceof Error ? error.message : t('activities.audienceOptionsError'))).finally(() => setAudienceOptionsLoading(false))
    }
    const openCreate = () => {
        setEditing(null);
        setForm(blank());
        setPublishAt('');
        setEventImagePreview('');
        setEventImageName('');
        setFormOpen(true);
        loadAudienceOptions()
    }
    const openEdit = (e: TempleEvent) => {
        setEventImagePreview('');
        setEventImageName('');
        setEditing(e);
        setForm({
            ...blank(), ...e,
            startAt: localInput(e.startAt),
            endAt: localInput(e.endAt || ''),
            registrationDeadline: localInput(e.registrationDeadline || '')
        });
        setPublishAt(localInput(e.publishAt || ''));
        setFormOpen(true);
        setMenu(null);
        loadAudienceOptions()
    }
    const save = (ev: FormEvent) => {
        ev.preventDefault()
        const submitter = (ev.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
        const requestedStatus = submitter?.value === 'draft' ? 'Draft' : form.status === 'Scheduled' ? 'Scheduled' : form.status === 'Draft' ? 'Draft' : 'Published'
        if (!form.title.trim() || !form.startAt || !form.venue.trim()) {
            setToast(t('activities.validation.required'));
            return
        }
        if (form.endAt && new Date(form.endAt) <= new Date(form.startAt)) {
            setToast(t('activities.validation.end'));
            return
        }
        if (requestedStatus === 'Scheduled' && (!publishAt || new Date(publishAt) <= new Date())) {
            setToast(t('activities.validation.publication'));
            return
        }
        if (form.registrationDeadline && new Date(form.registrationDeadline) >= new Date(form.startAt)) {
            setToast(t('activities.validation.registrationDeadline'));
            return
        }
        if (form.audienceType === 'village' && !form.audienceVillage) {
            setToast(t('activities.validation.village'));
            return
        }
        if (form.audienceType === 'specific_families' && !form.audienceUserIds.length) {
            setToast(t('activities.validation.families'));
            return
        }
        if (!temple?.id || saving) return
        const payload = {
            title: form.title.trim(),
            description: form.description,
            category: form.category,
            venue: form.venue.trim(),
            startAt: new Date(form.startAt).toISOString(),
            endAt: form.endAt ? new Date(form.endAt).toISOString() : null,
            isRecurring: false,
            recurrenceRule: {},
            audience: audiencePayload(form.audienceType, form.audienceVillage, form.audienceUserIds),
            status: requestedStatus.toLowerCase() as 'draft' | 'published' | 'scheduled' | 'cancelled' | 'completed',
            publishAt: requestedStatus === 'Scheduled' ? new Date(publishAt).toISOString() : null,
            registrationRequired: form.registrationRequired ?? true,
            capacity: form.capacity ?? null,
            waitlistEnabled: form.waitlistEnabled ?? true,
            registrationDeadline: form.registrationDeadline ? new Date(form.registrationDeadline).toISOString() : null
        }
        setSaving(true)
        void (editing ? communicationsApi.events.update(editing.templeId, editing.id, payload) : communicationsApi.events.create(temple.id, payload)).then(() => {
            setFormOpen(false);
            setToast(editing ? t('activities.notice.updated') : t('activities.notice.created'));
            load()
        }).catch(error => setToast(error instanceof Error ? error.message : t('activities.error.save'))).finally(() => setSaving(false))
    }
    const updateStatus = (e: TempleEvent, s: EventStatus) => {
        if (!e.templeId || pendingAction) return;
        const cancellationReason = s === 'Cancelled' ? window.prompt('Cancellation reason') : undefined;
        if (s === 'Cancelled' && !cancellationReason?.trim()) return;
        if (s === 'Cancelled' && !window.confirm(`Cancel “${e.title}”?`)) return;
        setPendingAction(`status:${e.id}`);
        void communicationsApi.events.update(e.templeId, e.id, {status: s.toLowerCase() as 'draft' | 'published' | 'scheduled' | 'cancelled' | 'completed', ...(cancellationReason ? {cancellationReason} : {})} as never).then(() => {
            setMenu(null);
            setToast(`Event ${s.toLowerCase()}`);
            load()
        }).catch(error => setToast(error instanceof Error ? error.message : 'Unable to update event.')).finally(() => setPendingAction(null))
    }
    const remove = (e: TempleEvent) => {
        if (!e.templeId || pendingAction || !window.confirm(`Delete "${e.title}"?`)) return;
        setPendingAction(`delete:${e.id}`);
        void communicationsApi.events.remove(e.templeId, e.id).then(() => {
            setMenu(null);
            setToast('Event deleted');
            load()
        }).catch(error => setToast(error instanceof Error ? error.message : 'Unable to delete event.')).finally(() => setPendingAction(null))
    }
    const refreshFamily = () => {
        if (!temple?.id) return;
        void Promise.all([communicationsApi.events.myActivity(temple.id), communicationsApi.notifications.mine(temple.id, {
            page: 1,
            pageSize: 50,
            category: 'event',
            sort: 'newest'
        })]).then(([activity, inbox]) => {
            setFamilyRegistrations(Object.fromEntries(activity.registrations.map(row => [String(row.eventId), {
                status: String(row.status),
                createdAt: String(row.createdAt)
            }])));
            setFamilyReminders(Object.fromEntries(activity.reminders.map(row => [String(row.eventId), Number(row.minutesBefore)])));
            setFamilyNotifications(inbox.data.filter(n => n.channel === 'in_app' && (n.relatedEntityType || '').startsWith('event')))
        }).catch(error => setToast(error instanceof Error ? error.message : 'Unable to refresh participation.'))
    }
    const reminderFamily = (e: TempleEvent) => {
        if (!e.templeId || pendingAction) return;
        setPendingAction(e.id);
        const op = familyReminders[e.id] !== undefined ? communicationsApi.events.removeReminder(e.templeId, e.id) : communicationsApi.events.reminder(e.templeId, e.id, reminderMinutes);
        void op.then(() => {
            setToast(familyReminders[e.id] !== undefined ? 'Reminder removed.' : 'Reminder saved.');
            refreshFamily()
        }).catch(error => setToast(error instanceof Error ? error.message : 'Unable to update reminder.')).finally(() => setPendingAction(null))
    }
    const readNotification = (notification: CommunicationNotification) => {
        if (!temple?.id || notification.readAt || notification.status === 'read') return;
        void communicationsApi.notifications.markRead(temple.id, notification.id).then(updated => setFamilyNotifications(old => old.map(item => item.id === updated.id ? updated : item))).catch(error => setToast(error instanceof Error ? error.message : 'Unable to update notification.'))
    }
    const markAttendance = (attendanceId: string, status: 'attended' | 'absent') => {
        if (!temple?.id || !selected || pendingAction) return;
        setPendingAction(`attendance:${attendanceId}`);
        void communicationsApi.events.updateAttendance(selected.templeId, selected.id, attendanceId, status).then(() => communicationsApi.events.attendance(selected.templeId, selected.id)).then(rows => {
            setAdminAttendance(rows);
            setToast(t('activities.participants.attendanceUpdated'))
        }).catch(error => setToast(error instanceof Error ? error.message : t('activities.participants.attendanceError'))).finally(() => setPendingAction(null))
    }
    const addRegistrationToAttendance = (row: EventRegistration) => {
        if (!temple?.id || !selected || pendingAction) return;
        setPendingAction(`registration:${row.id}`);
        void communicationsApi.events.createAttendance(selected.templeId, selected.id, {
            participantUserId: row.userId,
            participantName: row.participantName || t('activities.participants.unnamed'),
            participantEmail: row.participantEmail || null
        }).then(() => communicationsApi.events.attendance(selected.templeId, selected.id)).then(rows => {
            setAdminAttendance(rows);
            setToast(t('activities.participants.attendanceAdded'))
        }).catch(error => setToast(error instanceof Error ? error.message : t('activities.participants.attendanceAddError'))).finally(() => setPendingAction(null))
    }
    const exportCalendar = (e: TempleEvent) => {
        const stamp = (v: string) => new Date(v).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
        const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Temple Management System//Events//EN', 'BEGIN:VEVENT', `UID:${e.id}@tms`, `DTSTAMP:${stamp(new Date().toISOString())}`, `DTSTART:${stamp(e.startAt)}`, `DTEND:${stamp(e.endAt)}`, `SUMMARY:${e.title.replace(/[,;]/g, ' ')}`, `LOCATION:${e.venue.replace(/[,;]/g, ' ')}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
        const url = URL.createObjectURL(new Blob([body], {type: 'text/calendar'}));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${e.title.replace(/[^a-z0-9]+/gi, '-')}.ics`;
        anchor.click();
        URL.revokeObjectURL(url)
    }
    const days = Array.from({length: new Date(month.getFullYear(), month.getMonth(), 1).getDay()}, () => 0).concat(Array.from({length: new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()}, (_, i) => i + 1))
    const eventsOn = (day: number) => events.filter(e => {
        const d = new Date(e.startAt);
        return d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth() && d.getDate() === day && e.status !== 'Cancelled'
    })
    return <main
        className={`communications-page communications-activities activities-admin activities-dashboard ${canParticipate ? "activities-family-view" : "activities-admin-view"}`}>
        <style>{`
.activities-dashboard{--event-ink:#17384d;--event-muted:#6c8291;--event-blue:#087eae;--event-line:#dceaf0;--event-bg:#f1f9fc;width:100%;max-width:none;min-width:0;color:var(--event-ink);font-family:Inter,"Segoe UI",Arial,sans-serif;background:var(--event-bg);}
.activities-dashboard,.activities-dashboard *{box-sizing:border-box;font-family:inherit;font-weight:400;}
.activities-dashboard h1,.activities-dashboard h2,.activities-dashboard h3,.activities-dashboard h4,.activities-dashboard strong,.activities-dashboard b{font-weight:500!important;}
.activities-dashboard .activities-top{display:flex;align-items:center;gap:18px;padding:20px 24px;margin:0 0 16px;border:1px solid #cce5ef;border-radius:18px;background:linear-gradient(110deg,#e8f6fc 0%,#e8fbfa 100%);box-shadow:0 2px 8px rgba(25,80,105,.04);}
.activities-dashboard .activities-heading-icon{width:58px;height:58px;flex:0 0 58px;display:grid;place-items:center;border:1px solid #cde8f1;border-radius:15px;background:#fff;color:var(--event-blue);}
.activities-dashboard .activities-heading-copy{min-width:0;flex:1}.activities-dashboard .activities-eyebrow{font-size:11px;letter-spacing:1.5px;color:#28718e;}
.activities-dashboard .activities-heading-copy h1{margin:3px 0 4px;font-size:clamp(23px,2vw,30px);line-height:1.2;letter-spacing:-.4px;color:#17384d;}
.activities-dashboard .activities-heading-copy p{margin:0;color:var(--event-muted);font-size:14px;line-height:1.5}.activities-dashboard .activities-heading-actions{display:flex;gap:9px;flex-wrap:wrap;justify-content:flex-end}
.activities-dashboard .activities-btn{min-height:40px;border-radius:11px;padding:9px 15px;font-size:13px;border:1px solid var(--event-line);box-shadow:none}.activities-dashboard .activities-btn.primary{background:#087eae;color:#fff;border-color:#087eae}.activities-dashboard .activities-btn.secondary{background:#fff;color:#176181}
.activities-dashboard .activities-summary-refresh{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin:0 0 16px;}
.activities-dashboard .activities-summary-refresh .activities-stat{min-width:0;min-height:76px;display:flex;align-items:center;gap:10px;padding:11px 12px;border:1px solid #dfeaf0;border-radius:14px;background:#fff;box-shadow:0 2px 6px rgba(25,74,100,.035);}
.activities-dashboard .activities-summary-refresh .activities-stat-icon{width:38px;height:38px;min-width:38px;display:grid;place-items:center;border-radius:12px;}
.activities-dashboard .activities-stat-icon.blue{color:#087eae;background:#e8f5fb}.activities-dashboard .activities-stat-icon.green{color:#159b68;background:#e8f8f0}.activities-dashboard .activities-stat-icon.amber{color:#c58b16;background:#fff6df}.activities-dashboard .activities-stat-icon.rose{color:#ce5267;background:#fff0f2}
.activities-dashboard .activities-summary-refresh .activities-stat-copy{min-width:0;flex:1;display:flex;flex-direction:column;align-items:flex-start}.activities-dashboard .activities-summary-refresh .activities-stat small{font-size:11px;line-height:1.3;color:#718493;white-space:normal}.activities-dashboard .activities-summary-refresh .activities-stat strong{margin-top:3px;font-size:21px;line-height:1.05;color:#17384d;font-weight:500!important}.activities-dashboard .activities-summary-refresh .activities-stat em{display:none}.activities-dashboard .activities-stat-arrow{display:none}
.activities-dashboard .activities-workspace-refresh{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(300px,.9fr);align-items:start;gap:14px}.activities-dashboard .activities-main-panel,.activities-dashboard .activities-detail-card,.activities-dashboard .activities-mini-card{min-width:0;border:1px solid var(--event-line);border-radius:16px;background:#fff;box-shadow:0 2px 8px rgba(25,74,100,.035)}.activities-dashboard .activities-main-panel{overflow:hidden}
.activities-dashboard .activities-panel-head-refresh{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px}.activities-dashboard .activities-panel-head h2,.activities-dashboard .activities-detail-head h2{margin:0 0 3px;font-size:16px;line-height:1.35;color:#17384d}.activities-dashboard .activities-panel-head p,.activities-dashboard .activities-detail-head p{margin:0;color:#758895;font-size:12px;line-height:1.45}
.activities-dashboard .activities-tabs{display:flex;flex-wrap:wrap;gap:7px;padding:0 18px 13px}.activities-dashboard .activities-tabs button{min-height:34px;padding:7px 13px;border:1px solid #dceaf0;border-radius:999px;background:#fff;color:#34596d;font-size:12px}.activities-dashboard .activities-tabs button.active{background:#087eae;border-color:#087eae;color:#fff}
.activities-dashboard .activities-filters-refresh{display:grid;grid-template-columns:minmax(150px,1.45fr) repeat(3,minmax(100px,1fr)) repeat(2,minmax(110px,1fr)) 38px;gap:8px;align-items:end;padding:13px 16px;border-top:1px solid #edf3f6;border-bottom:1px solid #edf3f6;background:#f9fcfd}.activities-dashboard .activities-filters-refresh>*{min-width:0;max-width:100%}.activities-dashboard .activities-filters-refresh label{display:flex;flex-direction:column;gap:5px;color:#718493;font-size:10px}.activities-dashboard .activities-filters-refresh input,.activities-dashboard .activities-filters-refresh select{width:100%;min-width:0;height:37px;padding:0 9px;border:1px solid #dce7ed;border-radius:9px;background:#fff;color:#345366;font-size:11px}.activities-dashboard .activities-search{display:flex!important;flex-direction:row!important;align-items:center;gap:7px;padding:0 9px;height:37px;border:1px solid #dce7ed;border-radius:9px;background:#fff;color:#77909d}.activities-dashboard .activities-search input{height:33px;padding:0 3px;border:0;outline:0}.activities-dashboard .activities-filter-icon{height:37px;width:38px;border:1px solid #dce7ed;border-radius:9px;background:#fff;color:#176181}
.activities-dashboard .activities-event-list{padding:10px 14px 14px}.activities-dashboard .activities-event-row{display:flex;align-items:center;gap:11px;padding:10px;border:1px solid #e5edf1;border-radius:12px;margin:0 0 8px;background:#fff}.activities-dashboard .activities-event-copy{min-width:0;flex:1}.activities-dashboard .activities-event-copy>strong{font-size:13px;line-height:1.35;color:#17384d}.activities-dashboard .activities-event-meta{display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:5px;font-size:10px;color:#718493}.activities-dashboard .activities-event-end{display:flex;align-items:center;gap:6px}.activities-dashboard .activities-icon-btn{width:34px;height:34px;border:1px solid #dceaf0;border-radius:9px;background:#fff;color:#176181}
.activities-dashboard .activities-side{display:flex;flex-direction:column;gap:13px;min-width:0}.activities-dashboard .activities-detail-card{overflow:hidden}.activities-dashboard .activities-detail-head{display:flex;align-items:center;justify-content:space-between;padding:15px 17px;border-bottom:1px solid #edf3f6}.activities-dashboard .activities-detail-card>h3{margin:10px 16px;font-size:16px;line-height:1.35;color:#17384d}.activities-dashboard .activities-detail-facts{margin:0 16px 12px;padding:8px 14px;border:1px solid #e3edf1;border-radius:12px;background:#fbfdfe}.activities-dashboard .activities-detail-facts p{display:grid;grid-template-columns:17px 72px minmax(0,1fr);gap:5px;align-items:start;margin:5px 0;font-size:11px;color:#345366}.activities-dashboard .activities-description-block{margin-top:8px;padding-top:8px;border-top:1px solid #e7eef2}.activities-dashboard .activities-detail-facts .activities-description-block h4{margin:0 0 4px;font-size:13px;color:#17384d}.activities-dashboard .activities-detail-facts .activities-detail-description{margin:0;color:#617987;font-size:12px;line-height:1.5}.activities-dashboard .activities-detail-facts p svg{width:15px;height:15px;color:#087eae}.activities-dashboard .activities-detail-facts p span{overflow-wrap:anywhere}.activities-dashboard .activities-detail-card>h4{margin:12px 16px 5px;font-size:13px;color:#17384d}.activities-dashboard .activities-detail-description{margin:0 16px 14px;color:#617987;font-size:12px;line-height:1.55}.activities-dashboard .activities-detail-placeholder{min-height:210px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;padding:22px;text-align:center;color:#8295a1}.activities-dashboard .activities-detail-placeholder strong{font-size:13px;color:#345366}.activities-dashboard .activities-detail-placeholder span{font-size:11px;line-height:1.5}
.activities-dashboard .activities-detail-actions{display:flex;flex-wrap:wrap;gap:8px;padding:12px 15px;border-top:1px solid #edf3f6}.activities-dashboard .activities-detail-actions button{min-height:36px;padding:8px 11px;border:1px solid #d7e8ef;border-radius:9px;background:#f7fbfd;color:#176181;font-size:11px}.activities-dashboard .activities-detail-actions button.danger{border-color:#f3dadd;background:#fff8f8;color:#c44c59}.activities-dashboard .activities-status{font-size:10px;padding:4px 8px;border-radius:999px}.activities-dashboard .activities-category-pill{display:inline-block;margin:9px 16px 0;padding:4px 8px;border-radius:999px;background:#e8f5fb;color:#087eae;font-size:10px}
.activities-dashboard .activities-toast,.activities-dashboard [role=alert]{overflow-wrap:anywhere}.activities-dashboard button{transition:background-color .15s ease,border-color .15s ease,box-shadow .15s ease}.activities-dashboard button:focus-visible,.activities-dashboard input:focus-visible,.activities-dashboard select:focus-visible{outline:2px solid #48a9cf;outline-offset:2px}
@media(max-width:1200px){.activities-dashboard .activities-summary-refresh{grid-template-columns:repeat(3,minmax(0,1fr))}.activities-dashboard .activities-filters-refresh{grid-template-columns:repeat(3,minmax(0,1fr))}.activities-dashboard .activities-filters-refresh .activities-search{grid-column:span 2}}
@media(max-width:1000px){.activities-dashboard .activities-workspace-refresh{grid-template-columns:minmax(0,1fr)}.activities-dashboard .activities-side{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.activities-dashboard .activities-detail-card{grid-column:1/-1}}
@media(max-width:680px){.activities-dashboard .activities-top{align-items:flex-start;flex-wrap:wrap;padding:14px}.activities-dashboard .activities-heading-actions{width:100%;justify-content:flex-start}.activities-dashboard .activities-summary-refresh{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.activities-dashboard .activities-summary-refresh .activities-stat{min-height:68px;padding:9px}.activities-dashboard .activities-summary-refresh .activities-stat-icon{width:32px;height:32px;min-width:32px}.activities-dashboard .activities-summary-refresh .activities-stat strong{font-size:19px}.activities-dashboard .activities-filters-refresh{grid-template-columns:repeat(2,minmax(0,1fr));padding:10px}.activities-dashboard .activities-filters-refresh .activities-search{grid-column:1/-1}.activities-dashboard .activities-side{display:flex}.activities-dashboard .activities-event-row{align-items:flex-start;flex-wrap:wrap}.activities-dashboard .activities-event-end{margin-left:auto}}

/* Full-width event workspace and accessible event-details dialog */
.activities-dashboard{padding:0!important;background:transparent!important;max-width:none!important;margin:0!important;}
.activities-dashboard .activities-workspace-refresh{display:block!important;width:100%;}
.activities-dashboard .activities-main-panel{width:100%;min-width:0;}
.activities-dashboard .activities-filters-refresh{grid-template-columns:minmax(160px,1.45fr) repeat(3,minmax(100px,.9fr)) minmax(115px,1fr) repeat(2,minmax(125px,1fr)) 38px;align-items:center;gap:8px;padding:12px 16px;}
.activities-dashboard .activities-filters-refresh>*{min-width:0;}
.activities-dashboard .activities-filters-refresh label:not(.activities-search){min-width:0;}
.activities-dashboard .activities-filters-refresh label:not(.activities-search) input{min-width:0;}
.activities-dashboard .activities-event-list{width:100%;padding:12px 16px 16px;}
.activities-dashboard .activities-event-row{width:100%;}
.activities-dashboard .activities-event-modal-backdrop{position:fixed;z-index:1000;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(13,39,54,.48);backdrop-filter:blur(3px);}
.activities-dashboard .activities-event-modal{width:min(760px,100%);max-height:min(88vh,900px);max-height:min(88dvh,900px);overflow:auto;overscroll-behavior:contain;border:1px solid #d7e8ef;border-radius:18px;background:#fff;box-shadow:0 24px 80px rgba(13,48,68,.24);}
.activities-dashboard .activities-event-modal .activities-detail-card{border:0;border-radius:0;box-shadow:none;overflow:visible;}
.activities-dashboard .activities-event-modal .activities-detail-head{position:sticky;top:0;z-index:3;background:rgba(255,255,255,.97);backdrop-filter:blur(8px);}
.activities-dashboard .activities-event-modal .activities-detail-banner{height:158px;margin:12px 16px 9px;border-radius:12px;background-position:center;background-size:cover;}
.activities-dashboard .activities-event-modal .activities-detail-card>h3{font-size:22px;line-height:1.3;margin:8px 18px 10px;}
.activities-dashboard .activities-event-modal .activities-detail-facts{margin:0 16px;padding:8px 13px;border:1px solid #e3edf1;border-radius:11px;background:#f9fcfd;}
.activities-dashboard .activities-event-modal .activities-detail-facts p{grid-template-columns:19px 96px minmax(0,1fr);font-size:14px;line-height:1.4;gap:8px;margin:6px 0;}
.activities-dashboard .activities-event-modal .activities-detail-card>h4{margin:12px 18px 5px;font-size:15px;}
.activities-dashboard .activities-event-modal .activities-detail-description{margin:0 18px 12px;font-size:14px;line-height:1.55;}
.activities-dashboard .activities-event-modal .activities-detail-actions{position:sticky;bottom:0;background:rgba(255,255,255,.97);padding:10px 16px;gap:7px;backdrop-filter:blur(8px);}
.activities-dashboard .activities-event-modal .activities-mini-card{margin:10px 16px;border-radius:11px;}
.activities-dashboard .activities-upcoming-refresh{margin-top:14px;width:100%;}
@media(max-width:1100px){.activities-dashboard .activities-filters-refresh{grid-template-columns:repeat(4,minmax(0,1fr));}.activities-dashboard .activities-filters-refresh .activities-search{grid-column:span 2;}}
@media(max-width:760px){.activities-dashboard .activities-filters-refresh{grid-template-columns:repeat(2,minmax(0,1fr));padding:11px;}.activities-dashboard .activities-filters-refresh .activities-search{grid-column:1/-1;}.activities-dashboard .activities-filters-refresh label:not(.activities-search){grid-column:span 1;}.activities-dashboard .activities-event-list{padding:9px;}.activities-dashboard .activities-event-row{align-items:flex-start;flex-wrap:wrap;padding:10px;}.activities-dashboard .activities-event-main{flex:1 1 100%;min-width:0;}.activities-dashboard .activities-event-end{width:100%;justify-content:flex-end;margin-left:0;}.activities-dashboard .activities-event-modal-backdrop{align-items:flex-end;padding:0;}.activities-dashboard .activities-event-modal{width:100%;max-height:92vh;max-height:92dvh;border-radius:18px 18px 0 0;border-bottom:0;}.activities-dashboard .activities-event-modal .activities-detail-banner{height:132px;margin:10px 12px 8px;}.activities-dashboard .activities-event-modal .activities-detail-facts{margin:0 12px;padding:7px 10px;}.activities-dashboard .activities-event-modal .activities-detail-facts p{grid-template-columns:18px 82px minmax(0,1fr);font-size:13px;gap:7px;margin:5px 0;}.activities-dashboard .activities-event-modal .activities-detail-card>h3{font-size:19px;margin:7px 14px 9px;}.activities-dashboard .activities-event-modal .activities-detail-description{margin:0 14px 11px;font-size:13px;line-height:1.5;}.activities-dashboard .activities-event-modal .activities-detail-actions{flex-wrap:wrap;}.activities-dashboard .activities-event-modal .activities-detail-actions button{flex:1 1 130px;min-height:34px;padding:7px 10px;font-size:12px;}}

/* Minimal Create Event form: compact, vertical, low-colour, responsive. */
.activities-dashboard .activities-form-modal--refined{
  width:min(820px,calc(100vw - 28px));max-height:min(92vh,920px);max-height:min(92dvh,920px);
  overflow:hidden;border:1px solid #dce4e9;border-radius:14px;background:#fff;
  box-shadow:0 18px 55px rgba(20,45,60,.18);
}
.activities-dashboard .activities-form-modal--refined .activities-form-header{
  position:sticky;top:0;z-index:4;display:flex;align-items:center;gap:12px;
  padding:15px 20px;border-bottom:1px solid #e8edf0;background:#fff;
}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-icon{display:none;}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-copy .activities-eyebrow{font-size:11px;letter-spacing:.8px;color:#647987;}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-copy h2{margin:2px 0;font-size:23px;line-height:1.25;font-weight:500;color:#172b3a;}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-copy p{margin:0;font-size:13px;color:#71808a;}
.activities-dashboard .activities-form-modal--refined .activities-form-header>button{margin-left:auto;width:36px;height:36px;border:0;border-radius:8px;background:#f7f9fa;color:#45545e;}
.activities-dashboard .activities-form-modal--refined form{display:flex;flex-direction:column;max-height:calc(min(92vh,920px) - 75px);max-height:calc(min(92dvh,920px) - 75px);}
.activities-dashboard .activities-form-modal--refined .activities-form-content{
  display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:14px 20px;overflow:auto;
}
.activities-dashboard .activities-form-modal--refined .activities-form-main,
.activities-dashboard .activities-form-modal--refined .activities-form-aside{display:contents;}
.activities-dashboard .activities-form-modal--refined .activities-form-section{
  min-width:0;margin:0;border:1px solid #e5eaed;border-radius:10px;background:#fff;box-shadow:none;overflow:hidden;
}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title{
  display:flex;align-items:center;gap:8px;padding:9px 12px;border-bottom:1px solid #edf0f2;background:#f8fafb;color:#405765;
}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title svg{width:17px;height:17px;color:#247da2;}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title h3{margin:0;font-size:13px;font-weight:500;color:#263d4a;}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body{
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 14px;padding:12px;
}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body label{
  display:flex;min-width:0;flex-direction:column;gap:5px;color:#344955;font-size:12px;font-weight:500;
}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body label.wide{grid-column:1/-1;}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body input:not([type=checkbox]),
.activities-dashboard .activities-form-modal--refined .activities-form-section-body select,
.activities-dashboard .activities-form-modal--refined .activities-form-section-body textarea{
  width:100%;min-width:0;min-height:40px;padding:9px 11px;border:1px solid #d6dfe4;border-radius:8px;
  background:#fff;color:#243946;font:400 14px/1.4 Inter,"Segoe UI",Arial,sans-serif;box-shadow:none;
}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body textarea{min-height:82px;resize:vertical;}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body input:focus,
.activities-dashboard .activities-form-modal--refined .activities-form-section-body select:focus,
.activities-dashboard .activities-form-modal--refined .activities-form-section-body textarea:focus{outline:2px solid rgba(36,125,162,.18);border-color:#6b9eb5;}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body small{font-size:10px;line-height:1.35;color:#7a8991;}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body .activities-form-counter{text-align:right;}
/* Display the sections in a natural top-to-bottom form order. */
.activities-dashboard .activities-form-modal--refined .activities-form-main>section:nth-child(1){order:1;}
.activities-dashboard .activities-form-modal--refined .activities-form-aside>section:nth-child(1){order:2;}
.activities-dashboard .activities-form-modal--refined .activities-form-main>section:nth-child(2){order:3;}
.activities-dashboard .activities-form-modal--refined .activities-form-main>section:nth-child(3){order:4;}
.activities-dashboard .activities-form-modal--refined .activities-form-aside>section:nth-child(2){order:5;}
.activities-dashboard .activities-form-modal--refined .activities-form-note{order:6;margin:0;padding:9px 12px;border:1px solid #e5eaed;border-radius:9px;background:#fafcfd;color:#61727c;}
.activities-dashboard .activities-form-modal--refined .activities-form-note svg{color:#4d879f;}
.activities-dashboard .activities-form-modal--refined .activities-form-note p{margin:0;font-size:11px;}
.activities-dashboard .activities-form-modal--refined .activities-form-footer{
  position:sticky;bottom:0;z-index:4;display:flex;align-items:center;gap:8px;padding:12px 20px;
  border-top:1px solid #e8edf0;background:#fff;
}
.activities-dashboard .activities-form-modal--refined .activities-form-footer-spacer{flex:1;}
.activities-dashboard .activities-form-modal--refined .activities-form-footer button{min-height:38px;padding:8px 14px;border-radius:8px;font-size:12px;}
.activities-dashboard .activities-form-modal--refined .activities-form-publish-btn{background:#087eae;}
@media(max-width:600px){
  .activities-dashboard .activities-form-modal--refined{width:100%;max-height:96vh;max-height:96dvh;border-radius:12px 12px 0 0;}
  .activities-dashboard .activities-form-modal--refined form{max-height:calc(96vh - 70px);max-height:calc(96dvh - 70px);}
  .activities-dashboard .activities-form-modal--refined .activities-form-header{padding:12px 14px;}
  .activities-dashboard .activities-form-modal--refined .activities-form-content{padding:10px 12px;gap:8px;}
  .activities-dashboard .activities-form-modal--refined .activities-form-section-body{grid-template-columns:minmax(0,1fr);gap:9px;padding:10px;}
  .activities-dashboard .activities-form-modal--refined .activities-form-section-body label.wide{grid-column:auto;}
  .activities-dashboard .activities-form-modal--refined .activities-form-footer{padding:10px 12px;flex-wrap:wrap;}
  .activities-dashboard .activities-form-modal--refined .activities-form-footer-spacer{display:none;}
  .activities-dashboard .activities-form-modal--refined .activities-form-footer button{flex:1;}
}


/* Announcement-inspired Create Event form: compact, clear and responsive. */
.activities-dashboard .activities-form-modal--refined{width:min(900px,calc(100vw - 28px));max-height:min(94vh,960px);max-height:min(94dvh,960px);border:1px solid #dce8ed;border-radius:16px;background:#fff;overflow:hidden;box-shadow:0 22px 70px rgba(15,52,70,.2)}
.activities-dashboard .activities-form-modal--refined{display:flex;flex-direction:column;min-height:0}
.activities-dashboard .activities-form-modal--refined form{display:flex;flex:1 1 auto;flex-direction:column;min-width:0;min-height:0;width:100%;max-height:none;overflow:hidden}
.activities-dashboard .activities-form-modal--refined .activities-form-header{padding:16px 22px;gap:13px;background:#fff;border-bottom:1px solid #e7eef2}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-icon{display:grid;place-items:center;width:46px;height:46px;border-radius:12px;background:#eaf6fb;color:#087eae}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-copy h2{font-size:24px;font-weight:600;color:#17384a}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-copy p{font-size:14px;color:#647985}
.activities-dashboard .activities-form-modal--refined .activities-form-content--announcement-style{display:flex;flex:1 1 auto;flex-direction:column;gap:12px;min-width:0;min-height:0;width:100%;box-sizing:border-box;padding:14px 20px;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain}
.activities-dashboard .activities-form-modal--refined .activities-form-section{border:1px solid #dfeaf0;border-radius:12px;background:#fff;overflow:hidden}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title{display:flex;align-items:center;gap:11px;padding:10px 14px;background:#f0f8fc;border-bottom:1px solid #e2eef4;color:#087eae}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title>div{min-width:0}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title h3{margin:0;color:#183b4d;font-size:15px;font-weight:600;line-height:1.35}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title p{margin:2px 0 0;color:#6b808b;font-size:12px;line-height:1.4;font-weight:400}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px;padding:13px 14px}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body label{display:flex;flex-direction:column;gap:6px;min-width:0;color:#315064;font-size:13px;font-weight:600}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body label.wide{grid-column:1/-1}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body input:not([type=checkbox]):not([type=radio]),.activities-dashboard .activities-form-modal--refined .activities-form-section-body select,.activities-dashboard .activities-form-modal--refined .activities-form-section-body textarea{width:100%;min-width:0;min-height:42px;padding:9px 12px;border:1px solid #cfdce3;border-radius:9px;background:#fff;color:#203b4a;font:400 14px/1.45 Inter,"Segoe UI",Arial,sans-serif;box-shadow:none}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body textarea{min-height:94px;resize:vertical}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body input:focus,.activities-dashboard .activities-form-modal--refined .activities-form-section-body select:focus,.activities-dashboard .activities-form-modal--refined .activities-form-section-body textarea:focus{outline:2px solid rgba(8,126,174,.16);border-color:#3997ba}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body small{color:#728691;font-size:11px;font-weight:400;line-height:1.35}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body .activities-form-counter{text-align:right}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body .activities-form-check{display:flex;flex-direction:row;align-items:center;gap:9px;grid-column:1/-1;font-weight:500}
.activities-dashboard .activities-form-modal--refined .activities-form-check input{width:17px;height:17px;accent-color:#087eae}
.activities-dashboard .activities-form-modal--refined .activities-publish-options{grid-template-columns:repeat(3,minmax(0,1fr))}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice{display:flex;flex-direction:row!important;align-items:flex-start;gap:9px!important;min-height:62px;padding:10px;border:1px solid #d8e3e9;border-radius:9px;background:#fff;cursor:pointer}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice input{width:17px;height:17px;margin:2px 0 0;accent-color:#087eae;flex:0 0 auto}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice span{display:flex;flex-direction:column;gap:3px;min-width:0}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice strong{font-size:13px;color:#244456;font-weight:600}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice small{font-size:11px;color:#71838d;font-weight:400}
.activities-dashboard .activities-form-modal--refined .activities-form-note{display:flex;align-items:flex-start;gap:9px;margin:0;padding:10px 12px;border:1px solid #e0ebef;border-radius:9px;background:#f8fbfc;color:#617782}
.activities-dashboard .activities-form-modal--refined .activities-form-note svg{flex:0 0 auto;color:#1683a9}
.activities-dashboard .activities-form-modal--refined .activities-form-note p{display:flex;flex-direction:column;gap:2px;margin:0;font-size:12px}
.activities-dashboard .activities-form-modal--refined .activities-form-note p strong{font-weight:600;color:#315064}
.activities-dashboard .activities-form-modal--refined .activities-form-footer{position:sticky;bottom:0;z-index:4;display:flex;flex:0 0 auto;align-items:center;gap:9px;padding:12px 20px;border-top:1px solid #e7eef2;background:#fff}
.activities-dashboard .activities-form-modal--refined .activities-form-footer-spacer{flex:1}
.activities-dashboard .activities-form-modal--refined .activities-form-footer button{min-height:40px;padding:9px 16px;border-radius:9px;font-size:13px}
.activities-dashboard .activities-form-modal--refined .activities-form-publish-btn{background:#087eae}
@media(max-width:640px){.activities-dashboard .activities-form-modal--refined{width:100%;max-height:96vh;max-height:96dvh;border-radius:14px 14px 0 0}.activities-dashboard .activities-form-modal--refined form{max-height:none}.activities-dashboard .activities-form-modal--refined .activities-form-header{padding:12px 14px}.activities-dashboard .activities-form-modal--refined .activities-form-heading-icon{width:40px;height:40px}.activities-dashboard .activities-form-modal--refined .activities-form-heading-copy h2{font-size:21px}.activities-dashboard .activities-form-modal--refined .activities-form-content--announcement-style{padding:10px;gap:9px}.activities-dashboard .activities-form-modal--refined .activities-form-section-body{grid-template-columns:minmax(0,1fr);gap:10px;padding:11px}.activities-dashboard .activities-form-modal--refined .activities-form-section-body label.wide{grid-column:auto}.activities-dashboard .activities-form-modal--refined .activities-publish-options{grid-template-columns:1fr}.activities-dashboard .activities-form-modal--refined .activities-form-footer{padding:10px 12px;flex-wrap:wrap}.activities-dashboard .activities-form-modal--refined .activities-form-footer-spacer{display:none}.activities-dashboard .activities-form-modal--refined .activities-form-footer button{flex:1}}

.activities-dashboard .activities-form-modal--refined{width:min(1040px,calc(100vw - 32px));max-height:min(94vh,1040px);max-height:min(94dvh,1040px);display:flex;flex-direction:column;border-radius:18px;border-color:#dce8f2;box-shadow:0 18px 52px rgba(24,55,80,.16)}
.activities-dashboard .activities-form-modal--refined .activities-form-header{position:relative;flex:0 0 auto;padding:20px 28px;border-bottom:1px solid #e4edf5}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-icon{display:grid;width:54px;height:54px;flex:0 0 54px;place-items:center;border:1px solid #d8eafa;border-radius:14px;background:#edf7ff;color:#0879cc}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-icon svg{width:30px;height:30px}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-copy .activities-eyebrow{color:#0879cc;font-size:12px;font-weight:600;letter-spacing:.2px}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-copy h2{margin:1px 0 3px;color:#102b55;font-size:27px;font-weight:600}
.activities-dashboard .activities-form-modal--refined .activities-form-heading-copy p{color:#405977;font-size:14px}
.activities-dashboard .activities-form-modal--refined .activities-form-header>button{background:transparent;color:#243b59}
.activities-dashboard .activities-form-modal--refined form{flex:1;min-height:0;max-height:none}
.activities-dashboard .activities-form-modal--refined .activities-form-content{flex:1;min-height:0;align-content:start;gap:12px;padding:16px 28px;overscroll-behavior:contain}
.activities-dashboard .activities-form-modal--refined .activities-form-section{border-color:#e2ebf4;border-radius:14px;box-shadow:0 1px 2px rgba(26,65,98,.04)}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title{gap:12px;min-height:54px;padding:9px 16px;border:0;background:#e9f4ff;color:#17365e}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title svg{width:23px;height:23px;flex:0 0 23px;color:#0879cc}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title h3{color:#102b55;font-size:16px;font-weight:600}
.activities-dashboard .activities-form-modal--refined .activities-form-section-title p{margin:2px 0 0;color:#405977;font-size:12px;line-height:1.35}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body{gap:13px 18px;padding:14px 16px}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body label{gap:6px;color:#173052;font-size:13px;font-weight:500}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body input:not([type=checkbox]),.activities-dashboard .activities-form-modal--refined .activities-form-section-body select,.activities-dashboard .activities-form-modal--refined .activities-form-section-body textarea{min-height:42px;border-color:#cdd9e7;border-radius:10px;padding:10px 12px}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body textarea{min-height:96px}
.activities-dashboard .activities-form-modal--refined .activities-form-section-body .activities-form-counter{font-size:11px;color:#61758d}
.activities-dashboard .activities-form-modal--refined .activities-form-check-row{display:flex!important;grid-column:1/-1;flex-direction:row!important;align-items:center;gap:10px!important}
.activities-dashboard .activities-form-modal--refined .activities-form-check-row input{width:42px;height:23px;accent-color:#0879cc}
.activities-dashboard .activities-form-modal--refined .activities-publish-options{grid-template-columns:repeat(3,minmax(0,1fr))}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice{min-height:48px;flex-direction:row!important;align-items:center;gap:10px!important;padding:10px 12px;border:1px solid #d4deea;border-radius:10px;background:#fff;color:#172b46}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice:has(input:checked){border-color:#1680d5;background:#f4faff}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice input{width:18px;height:18px;accent-color:#0879cc}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice span{display:flex;flex-direction:column;gap:2px}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice strong{font-size:13px;font-weight:500;color:#172b46}
.activities-dashboard .activities-form-modal--refined .activities-publish-choice small{font-size:11px;color:#64758a}
.activities-dashboard .activities-form-modal--refined .activities-form-note{display:none}
.activities-dashboard .activities-form-modal--refined .activities-form-footer{position:relative;flex:0 0 auto;padding:14px 28px;border-top-color:#e4edf5}
.activities-dashboard .activities-form-modal--refined .activities-form-footer button{min-height:42px;padding:10px 18px;border-radius:10px;font-size:13px}
.activities-dashboard .activities-form-modal--refined .activities-form-draft-btn{margin-left:auto}
.activities-dashboard .activities-form-modal--refined .activities-form-publish-btn{background:#0874ce;color:#fff}
@media(max-width:680px){.activities-dashboard .activities-form-modal--refined{width:100%;max-height:96vh;max-height:96dvh;border-radius:16px 16px 0 0}.activities-dashboard .activities-form-modal--refined .activities-form-header{padding:14px 16px}.activities-dashboard .activities-form-modal--refined .activities-form-heading-icon{width:44px;height:44px;flex-basis:44px}.activities-dashboard .activities-form-modal--refined .activities-form-heading-copy h2{font-size:22px}.activities-dashboard .activities-form-modal--refined .activities-form-content{padding:12px 14px;gap:10px}.activities-dashboard .activities-form-modal--refined .activities-form-section-body{grid-template-columns:minmax(0,1fr);gap:11px;padding:12px}.activities-dashboard .activities-form-modal--refined .activities-form-section-body label.wide{grid-column:auto}.activities-dashboard .activities-form-modal--refined .activities-publish-options{grid-template-columns:1fr}.activities-dashboard .activities-form-modal--refined .activities-form-footer{padding:11px 14px;flex-wrap:wrap}.activities-dashboard .activities-form-modal--refined .activities-form-footer-spacer{display:none}.activities-dashboard .activities-form-modal--refined .activities-form-draft-btn{margin-left:0}.activities-dashboard .activities-form-modal--refined .activities-form-footer button{flex:1}}


/* Create Event form — styled to match the supplied reference only. */
.activities-dashboard .activities-create-backdrop{padding:12px;background:rgba(12,35,54,.48);backdrop-filter:blur(2px)}
.activities-dashboard .activities-form-modal--reference{display:flex;flex-direction:column;width:min(1160px,calc(100vw - 24px));max-height:min(97vh,1280px);max-height:min(97dvh,1280px);overflow:hidden;border:1px solid #dce7f1;border-radius:18px;background:#fff;box-shadow:0 22px 70px rgba(16,43,73,.22)}
.activities-dashboard .activities-form-modal--reference .activities-form-header{position:relative;display:flex;align-items:center;gap:15px;flex:0 0 auto;padding:18px 30px;border-bottom:1px solid #e4edf5;background:#fff}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-icon{display:grid;place-items:center;width:62px;height:62px;flex:0 0 62px;border:1px solid #d8eafa;border-radius:15px;background:#edf7ff;color:#0879cc}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy .activities-eyebrow{color:#0879cc;font-size:13px;font-weight:650;letter-spacing:0}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy h2{margin:1px 0 3px;color:#102b55;font-size:27px;font-weight:700}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy p{margin:0;color:#405977;font-size:15px}
.activities-dashboard .activities-form-modal--reference .activities-form-header>button{margin-left:auto;width:38px;height:38px;border:0;background:transparent;color:#243b59}
.activities-dashboard .activities-form-modal--reference form{display:flex;flex:1;flex-direction:column;min-height:0;overflow:hidden}
.activities-dashboard .activities-reference-form-content{display:flex;flex:1;flex-direction:column;gap:12px;min-height:0;padding:12px 30px;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain}
.activities-dashboard .activities-reference-section{flex:0 0 auto;overflow:hidden;border:1px solid #e0eaf3;border-radius:14px;background:#fff}
.activities-dashboard .activities-reference-section-title{display:flex;align-items:center;gap:12px;min-height:54px;padding:8px 16px;background:#e8f3ff;color:#0879cc}
.activities-dashboard .activities-reference-section-title>svg{width:27px;height:27px;flex:0 0 27px;stroke-width:2.4}
.activities-dashboard .activities-reference-section-title h3{margin:0;color:#102b55;font-size:17px;font-weight:700;line-height:1.25}
.activities-dashboard .activities-reference-section-title h3 span{font-size:14px;font-weight:500}
.activities-dashboard .activities-reference-section-title p{margin:2px 0 0;color:#405977;font-size:13px;line-height:1.3}
.activities-dashboard .activities-reference-section-body{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px 22px;padding:11px 16px 13px}
.activities-dashboard .activities-reference-section-body>label{display:flex;flex-direction:column;gap:5px;min-width:0;color:#173052;font-size:14px;font-weight:650}
.activities-dashboard .activities-reference-section-body>label.wide{grid-column:1/-1}
.activities-dashboard .activities-reference-section-body .required{color:#dc3434}
.activities-dashboard .activities-reference-input-wrap{display:flex;align-items:center;gap:10px;min-width:0;min-height:41px;padding:0 12px;border:1px solid #cbd8e6;border-radius:10px;background:#fff;color:#314c68}
.activities-dashboard .activities-reference-input-wrap>svg{width:20px;height:20px;flex:0 0 20px;stroke-width:2.3}
.activities-dashboard .activities-reference-input-wrap input,.activities-dashboard .activities-reference-input-wrap select,.activities-dashboard .activities-reference-input-wrap textarea{width:100%;min-width:0;min-height:39px;padding:7px 0;border:0!important;outline:0!important;background:transparent!important;color:#203b55;font:400 14px/1.4 Inter,"Segoe UI",Arial,sans-serif;box-shadow:none!important}
.activities-dashboard .activities-reference-input-wrap textarea{min-height:82px;resize:vertical}
.activities-dashboard .activities-reference-input-wrap.textarea-wrap{align-items:flex-start;padding-top:9px}
.activities-dashboard .activities-reference-input-wrap.textarea-wrap>svg{margin-top:3px}
.activities-dashboard .activities-reference-counter{align-self:flex-end;color:#63758b;font-size:12px;font-weight:400}
.activities-dashboard .activities-reference-section-body>label:not(.activities-reference-toggle) input:not([type=checkbox]),.activities-dashboard .activities-reference-section-body>label:not(.activities-reference-toggle)>select{width:100%;min-height:41px;padding:8px 11px;border:1px solid #cbd8e6;border-radius:10px;background:#fff;color:#203b55;font:400 14px Inter,"Segoe UI",Arial,sans-serif}
.activities-dashboard .activities-reference-toggle{display:flex!important;flex-direction:row!important;align-items:center;gap:10px!important;min-height:32px;cursor:pointer;font-weight:500!important}
.activities-dashboard .activities-reference-toggle input{position:absolute;width:1px;height:1px;opacity:0}
.activities-dashboard .activities-reference-switch{position:relative;width:48px;height:27px;flex:0 0 48px;border-radius:99px;background:#cbd5df;transition:background .15s}
.activities-dashboard .activities-reference-switch:after{content:"";position:absolute;top:3px;left:3px;width:21px;height:21px;border-radius:50%;background:#fff;box-shadow:0 1px 3px #0002;transition:transform .15s}
.activities-dashboard .activities-reference-toggle input:checked+.activities-reference-switch{background:#0879cc}
.activities-dashboard .activities-reference-toggle input:checked+.activities-reference-switch:after{transform:translateX(21px)}
.activities-dashboard .activities-reference-upload{position:relative;display:flex!important;align-items:center;justify-content:center;gap:5px;min-height:100px;padding:12px;border:2px dashed #8bbbe5;border-radius:13px;background:#f8fcff;text-align:center;cursor:pointer}
.activities-dashboard .activities-reference-upload>svg{width:35px;height:35px;color:#0879cc}
.activities-dashboard .activities-reference-upload>span{color:#203b55;font-size:15px;font-weight:500}
.activities-dashboard .activities-reference-upload>span strong{color:#0879cc}
.activities-dashboard .activities-reference-upload>small{color:#63758b;font-size:12px;font-weight:400}
.activities-dashboard .activities-reference-upload input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.activities-dashboard .activities-reference-upload img{max-height:130px;max-width:100%;object-fit:contain}
.activities-dashboard .activities-reference-image-name{font-size:11px;color:#63758b;font-weight:400}
.activities-dashboard .activities-reference-publish{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 16px}
.activities-dashboard .activities-reference-publish-choice{display:flex!important;flex-direction:row!important;align-items:center;gap:11px!important;min-height:49px;padding:9px 13px;border:1px solid #d1dce8;border-radius:11px;background:#fff;cursor:pointer}
.activities-dashboard .activities-reference-publish-choice input{width:19px;height:19px;margin:0;accent-color:#0879cc}
.activities-dashboard .activities-reference-publish-choice span{color:#172b46;font-size:14px;font-weight:600}
.activities-dashboard .activities-reference-publish-choice:has(input:checked){border-color:#1680d5;background:#f4faff}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer{position:relative;flex:0 0 auto;gap:10px;padding:13px 30px;border-top:1px solid #e4edf5;background:#fff}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer button{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:45px;padding:10px 20px;border-radius:11px;font-size:14px;font-weight:650}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer .activities-form-publish-btn{background:#0874ce;color:#fff}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer .activities-form-footer-spacer{flex:1}
@media(max-width:680px){.activities-dashboard .activities-form-modal--reference{width:100%;max-height:97vh;max-height:97dvh;border-radius:15px 15px 0 0}.activities-dashboard .activities-form-modal--reference .activities-form-header{padding:13px 15px;gap:10px}.activities-dashboard .activities-form-modal--reference .activities-form-heading-icon{width:46px;height:46px;flex-basis:46px}.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy h2{font-size:21px}.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy p{font-size:12px}.activities-dashboard .activities-reference-form-content{padding:10px;gap:9px}.activities-dashboard .activities-reference-section-body{grid-template-columns:minmax(0,1fr);gap:10px;padding:11px}.activities-dashboard .activities-reference-section-body>label.wide{grid-column:auto}.activities-dashboard .activities-reference-publish{grid-template-columns:1fr}.activities-dashboard .activities-form-modal--reference .activities-reference-footer{padding:10px 12px}.activities-dashboard .activities-form-modal--reference .activities-reference-footer button{flex:1;padding:9px 12px}}

/* Compact spacing + Communications announcement visual language. */
.activities-dashboard .activities-form-modal--reference{
  width:min(1080px,calc(100vw - 28px));max-height:min(94vh,1080px);max-height:min(94dvh,1080px);
  border-color:#dce9ed;border-radius:15px;box-shadow:0 18px 56px rgba(27,62,77,.16);
  color:#244451;font-family:Inter,"Segoe UI",Arial,sans-serif;
}
.activities-dashboard .activities-form-modal--reference,
.activities-dashboard .activities-form-modal--reference *{font-family:Inter,"Segoe UI",Arial,sans-serif;}
.activities-dashboard .activities-form-modal--reference .activities-form-header{gap:12px;padding:13px 22px;border-bottom-color:#e5eef1;}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-icon{width:46px;height:46px;flex-basis:46px;border-color:#dcebef;border-radius:12px;background:#f1f8fb;color:#1682a5;}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-icon svg{width:25px;height:25px;}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy .activities-eyebrow{font-size:11px;font-weight:600;color:#1682a5;letter-spacing:.15px;}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy h2{font-size:23px;font-weight:600;color:#203e4c;}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy p{font-size:13px;color:#637b85;}
.activities-dashboard .activities-reference-form-content{gap:8px;padding:10px 22px;}
.activities-dashboard .activities-reference-section{border-color:#deeaee;border-radius:11px;}
.activities-dashboard .activities-reference-section-title{min-height:46px;gap:10px;padding:7px 13px;background:#f1f8fb;color:#1682a5;}
.activities-dashboard .activities-reference-section-title>svg{width:22px;height:22px;flex-basis:22px;stroke-width:2;}
.activities-dashboard .activities-reference-section-title h3{font-size:14px;font-weight:600;color:#294957;}
.activities-dashboard .activities-reference-section-title h3 span{font-size:12px;font-weight:400;}
.activities-dashboard .activities-reference-section-title p{margin-top:1px;font-size:11px;color:#71858d;}
.activities-dashboard .activities-reference-section-body{gap:8px 16px;padding:9px 13px 10px;}
.activities-dashboard .activities-reference-section-body>label{gap:4px;font-size:12px;font-weight:600;color:#315665;}
.activities-dashboard .activities-reference-input-wrap{min-height:38px;gap:8px;padding:0 10px;border-color:#cbdde2;border-radius:9px;color:#52717d;}
.activities-dashboard .activities-reference-input-wrap>svg{width:17px;height:17px;flex-basis:17px;stroke-width:2;}
.activities-dashboard .activities-reference-input-wrap input,.activities-dashboard .activities-reference-input-wrap select,.activities-dashboard .activities-reference-input-wrap textarea{min-height:36px;font-size:13px;color:#294957;}
.activities-dashboard .activities-reference-input-wrap textarea{min-height:70px;}
.activities-dashboard .activities-reference-section-body>label:not(.activities-reference-toggle) input:not([type=checkbox]),
.activities-dashboard .activities-reference-section-body>label:not(.activities-reference-toggle)>select{min-height:38px;padding:7px 10px;border-color:#cbdde2;border-radius:9px;font-size:13px;color:#294957;}
.activities-dashboard .activities-reference-counter{font-size:10px;color:#81939a;}
.activities-dashboard .activities-reference-switch{width:42px;height:24px;flex-basis:42px;background:#cbd9dd;}
.activities-dashboard .activities-reference-switch:after{width:18px;height:18px;}
.activities-dashboard .activities-reference-toggle input:checked+.activities-reference-switch{background:#1682a5;}
.activities-dashboard .activities-reference-toggle input:checked+.activities-reference-switch:after{transform:translateX(18px);}
.activities-dashboard .activities-reference-upload{min-height:76px;gap:4px;padding:9px;border-color:#a9d5e1;border-radius:10px;background:#f5fafc;}
.activities-dashboard .activities-reference-upload>svg{width:27px;height:27px;color:#1682a5;}
.activities-dashboard .activities-reference-upload>span{font-size:13px;color:#345663;}
.activities-dashboard .activities-reference-upload>span strong{color:#1682a5;}
.activities-dashboard .activities-reference-upload>small{font-size:10px;color:#7a9098;}
.activities-dashboard .activities-reference-publish{gap:8px 10px;}
.activities-dashboard .activities-reference-publish-choice{min-height:42px;gap:9px!important;padding:8px 10px;border-color:#d4e2e6;border-radius:9px;}
.activities-dashboard .activities-reference-publish-choice input{width:17px;height:17px;accent-color:#1682a5;}
.activities-dashboard .activities-reference-publish-choice span{font-size:12px;font-weight:500;color:#31515e;}
.activities-dashboard .activities-reference-publish-choice:has(input:checked){border-color:#75b9c9;background:#f2f9fb;}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer{gap:8px;padding:10px 22px;border-top-color:#e5eef1;}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer button{min-height:38px;padding:8px 15px;border-radius:9px;font-size:12px;font-weight:600;}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer .activities-form-publish-btn{background:#1682a5;color:#fff;}
@media(max-width:680px){
 .activities-dashboard .activities-form-modal--reference{max-height:96vh;max-height:96dvh;border-radius:13px 13px 0 0;}
 .activities-dashboard .activities-form-modal--reference .activities-form-header{padding:11px 13px;}
 .activities-dashboard .activities-form-modal--reference .activities-form-heading-icon{width:40px;height:40px;flex-basis:40px;}
 .activities-dashboard .activities-form-modal--reference .activities-form-heading-copy h2{font-size:20px;}
 .activities-dashboard .activities-reference-form-content{padding:8px 10px;gap:7px;}
 .activities-dashboard .activities-reference-section-body{gap:8px;padding:9px;}
 .activities-dashboard .activities-form-modal--reference .activities-reference-footer{padding:9px 11px;}
}


/* Final alignment with the Announcement form visual system. */
.activities-dashboard .activities-form-modal--reference{
  width:min(1080px,calc(100vw - 28px));
  max-height:min(96vh,1120px);max-height:min(96dvh,1120px);
  border:1px solid #dce9ed;border-radius:14px;
  box-shadow:0 18px 56px rgba(27,62,77,.16);
  color:#294957;font-family:Inter,"Segoe UI",Arial,sans-serif;
}
.activities-dashboard .activities-form-modal--reference .activities-form-header{
  min-height:108px;padding:22px 28px;gap:14px;
  border-bottom:0;background:#fff;
}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy h2{
  margin:0 0 5px;font-size:27px;line-height:1.25;
  font-weight:600!important;letter-spacing:-.45px;color:#203e4c;
}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy p{
  margin:0;font-size:16px;line-height:1.45;color:#637b85;
}
.activities-dashboard .activities-form-modal--reference .activities-form-header>button{
  align-self:flex-start;margin:0 0 0 auto;width:36px;height:36px;
  color:#526b75;
}
.activities-dashboard .activities-reference-form-content{
  gap:18px;padding:0 28px 18px;
}
.activities-dashboard .activities-reference-section{
  overflow:visible;border:0;border-radius:0;background:transparent;
}
.activities-dashboard .activities-reference-section-title{
  min-height:74px;gap:0;padding:15px 19px;
  border:1px solid #e0edf1;border-radius:15px;
  background:#f3f9fc;color:#294957;
}
.activities-dashboard .activities-reference-section-title>svg{display:none}
.activities-dashboard .activities-reference-section-title h3{
  font-size:17px;line-height:1.35;font-weight:600!important;color:#203e4c;
}
.activities-dashboard .activities-reference-section-title h3 span{
  font-size:15px;font-weight:400!important;color:#526d78;
}
.activities-dashboard .activities-reference-section-title p{
  margin:4px 0 0;font-size:14px;line-height:1.4;color:#637b85;
}
.activities-dashboard .activities-reference-section-body{
  gap:18px 20px;padding:20px 0 0;
}
.activities-dashboard .activities-reference-section-body>label{
  display:block;min-width:0;color:#315665;font-size:13px;
  line-height:1.35;font-weight:600!important;letter-spacing:.15px;
}
.activities-dashboard .activities-reference-section-body>label.wide{grid-column:1/-1}
.activities-dashboard .activities-reference-section-body .required{
  display:inline;color:#d84b55;font-size:13px;font-weight:700!important;
  margin-left:3px;vertical-align:baseline;
}
.activities-dashboard .activities-reference-input-wrap{
  display:flex;margin-top:9px;min-height:55px;gap:10px;padding:0 15px;
  border:1px solid #cbdde2;border-radius:15px;background:#fff;color:#52717d;
}
.activities-dashboard .activities-reference-input-wrap>svg{
  width:18px;height:18px;flex:0 0 18px;stroke-width:1.9;
}
.activities-dashboard .activities-reference-input-wrap input,
.activities-dashboard .activities-reference-input-wrap select,
.activities-dashboard .activities-reference-input-wrap textarea{
  min-height:53px;font:400 16px/1.45 Inter,"Segoe UI",Arial,sans-serif;
  color:#203e4c;
}
.activities-dashboard .activities-reference-input-wrap textarea{min-height:170px;padding:13px 0}
.activities-dashboard .activities-reference-input-wrap.textarea-wrap{
  margin-top:10px;min-height:190px;padding:10px 15px;align-items:flex-start;
}
.activities-dashboard .activities-reference-section-body>label:not(.activities-reference-toggle) input:not([type=checkbox]),
.activities-dashboard .activities-reference-section-body>label:not(.activities-reference-toggle)>select{
  display:block;margin-top:9px;width:100%;min-height:55px;padding:0 15px;
  border:1px solid #cbdde2;border-radius:15px;background:#fff;
  color:#203e4c;font:400 16px/1.45 Inter,"Segoe UI",Arial,sans-serif;
}
.activities-dashboard .activities-reference-counter{
  display:block;margin-top:7px;text-align:right;color:#81939a;
  font-size:13px;font-weight:400!important;letter-spacing:0;
}
.activities-dashboard .activities-reference-toggle{
  display:flex!important;align-items:center;gap:12px!important;
  min-height:40px;margin-top:0;color:#315665;font-size:14px;
  font-weight:500!important;letter-spacing:0;
}
.activities-dashboard .activities-reference-upload{
  min-height:145px;margin-top:9px;border:2px dashed #b8dce6;
  border-radius:15px;background:#f5fafc;
}
.activities-dashboard .activities-reference-upload>svg{color:#1682a5}
.activities-dashboard .activities-reference-upload>span{font-size:16px;color:#294957}
.activities-dashboard .activities-reference-upload>small{font-size:13px;color:#7a9098}
.activities-dashboard .activities-reference-image-name{display:block;margin-top:7px}
.activities-dashboard .activities-reference-publish{
  gap:12px 14px;padding-top:18px;
}
.activities-dashboard .activities-reference-publish-choice{
  min-height:54px;padding:12px 15px;border:1px solid #d4e2e6;
  border-radius:13px;background:#fff;
}
.activities-dashboard .activities-reference-publish-choice span{
  font-size:15px;font-weight:500!important;color:#203e4c;
}
.activities-dashboard .activities-reference-publish-choice:has(input:checked){
  border-color:#75b9c9;background:#f2f9fb;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer{
  min-height:72px;padding:12px 28px;border-top:1px solid #e5eef1;background:#fff;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer button{
  min-height:44px;padding:10px 20px;border-radius:12px;
  font-size:14px;font-weight:600!important;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer .activities-form-publish-btn{
  background:#1682a5;color:#fff;
}
@media(max-width:680px){
  .activities-dashboard .activities-form-modal--reference{width:100%;max-height:97vh;max-height:97dvh;border-radius:14px 14px 0 0}
  .activities-dashboard .activities-form-modal--reference .activities-form-header{min-height:88px;padding:18px 17px}
  .activities-dashboard .activities-form-modal--reference .activities-form-heading-copy h2{font-size:23px}
  .activities-dashboard .activities-form-modal--reference .activities-form-heading-copy p{font-size:14px}
  .activities-dashboard .activities-reference-form-content{gap:14px;padding:0 17px 14px}
  .activities-dashboard .activities-reference-section-title{min-height:65px;padding:12px 14px}
  .activities-dashboard .activities-reference-section-body{grid-template-columns:minmax(0,1fr);gap:14px;padding-top:14px}
  .activities-dashboard .activities-reference-section-body>label.wide{grid-column:auto}
  .activities-dashboard .activities-reference-publish{grid-template-columns:1fr}
  .activities-dashboard .activities-form-modal--reference .activities-reference-footer{padding:10px 15px}
}


/* Create Event controls matched to the existing Announcement form dimensions and typography. */
.activities-dashboard .activities-form-modal--reference{
  width:min(900px,calc(100vw - 28px));
  max-height:min(94vh,960px);max-height:min(94dvh,960px);
  border:1px solid #dce8ed;border-radius:16px;background:#fff;
  overflow:hidden;box-shadow:0 22px 70px rgba(15,52,70,.2);
  color:#203b4a;font-family:Inter,"Segoe UI",Arial,sans-serif;
}
.activities-dashboard .activities-form-modal--reference,
.activities-dashboard .activities-form-modal--reference *{
  font-family:Inter,"Segoe UI",Arial,sans-serif;
}
.activities-dashboard .activities-form-modal--reference .activities-form-header{
  min-height:0;padding:16px 22px;gap:13px;
  background:#fff;border-bottom:1px solid #e7eef2;
}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-icon{
  display:grid;place-items:center;width:46px;height:46px;flex:0 0 46px;
  border-radius:12px;background:#eaf6fb;color:#087eae;border:0;
}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-icon svg{
  width:24px;height:24px;
}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy h2{
  margin:0;font-size:24px;line-height:1.3;font-weight:600;color:#17384a;
}
.activities-dashboard .activities-form-modal--reference .activities-form-heading-copy p{
  margin:3px 0 0;font-size:14px;line-height:1.4;color:#647985;
}
.activities-dashboard .activities-reference-form-content{
  display:flex;flex:1 1 auto;flex-direction:column;gap:12px;
  min-width:0;min-height:0;width:100%;box-sizing:border-box;
  padding:14px 20px;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;
}
.activities-dashboard .activities-reference-section{
  border:1px solid #dfeaf0;border-radius:12px;background:#fff;overflow:hidden;
}
.activities-dashboard .activities-reference-section-title{
  display:flex;align-items:center;gap:11px;padding:10px 14px;
  background:#f0f8fc;border:0;border-bottom:1px solid #e2eef4;color:#087eae;
}
.activities-dashboard .activities-reference-section-title>svg{
  display:block;width:21px;height:21px;flex:0 0 21px;
}
.activities-dashboard .activities-reference-section-title>div{min-width:0}
.activities-dashboard .activities-reference-section-title h3{
  margin:0;color:#183b4d;font-size:15px;font-weight:600;line-height:1.35;
}
.activities-dashboard .activities-reference-section-title h3 span{
  font-size:14px;font-weight:500;
}
.activities-dashboard .activities-reference-section-title p{
  margin:2px 0 0;color:#6b808b;font-size:12px;line-height:1.4;font-weight:400;
}
.activities-dashboard .activities-reference-section-body{
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));
  gap:12px 16px;padding:13px 14px;
}
.activities-dashboard .activities-reference-section-body>label{
  display:flex;flex-direction:column;gap:6px;min-width:0;
  color:#315064;font-size:13px;line-height:1.35;font-weight:600;
}
.activities-dashboard .activities-reference-section-body>label.wide{grid-column:1/-1}
.activities-dashboard .activities-reference-section-body .required{
  display:inline;color:#d64b55;font-size:13px;font-weight:700;margin-left:3px;
}
.activities-dashboard .activities-reference-input-wrap{
  display:flex;align-items:center;gap:10px;min-width:0;min-height:42px;
  margin-top:0;padding:0 12px;border:1px solid #cfdce3;border-radius:9px;
  background:#fff;color:#203b4a;
}
.activities-dashboard .activities-reference-input-wrap>svg{
  width:18px;height:18px;flex:0 0 18px;stroke-width:2;
}
.activities-dashboard .activities-reference-input-wrap input,
.activities-dashboard .activities-reference-input-wrap select,
.activities-dashboard .activities-reference-input-wrap textarea{
  width:100%;min-width:0;min-height:40px;padding:8px 0;
  border:0!important;outline:0!important;background:transparent!important;
  color:#203b4a;font:400 14px/1.45 Inter,"Segoe UI",Arial,sans-serif;
  box-shadow:none!important;
}
.activities-dashboard .activities-reference-input-wrap textarea{
  min-height:94px;padding:9px 0;resize:vertical;
}
.activities-dashboard .activities-reference-input-wrap.textarea-wrap{
  min-height:112px;align-items:flex-start;padding:8px 12px;
}
.activities-dashboard .activities-reference-input-wrap.textarea-wrap>svg{margin-top:3px}
.activities-dashboard .activities-reference-section-body>label:not(.activities-reference-toggle) input:not([type=checkbox]):not([type=radio]),
.activities-dashboard .activities-reference-section-body>label:not(.activities-reference-toggle)>select{
  width:100%;min-width:0;min-height:42px;margin-top:0;padding:9px 12px;
  border:1px solid #cfdce3;border-radius:9px;background:#fff;color:#203b4a;
  font:400 14px/1.45 Inter,"Segoe UI",Arial,sans-serif;box-shadow:none;
}
.activities-dashboard .activities-reference-section-body input:focus,
.activities-dashboard .activities-reference-section-body select:focus,
.activities-dashboard .activities-reference-section-body textarea:focus{
  outline:2px solid rgba(8,126,174,.16);border-color:#3997ba;
}
.activities-dashboard .activities-reference-counter{
  display:block;align-self:flex-end;margin-top:0;text-align:right;
  color:#728691;font-size:11px;line-height:1.35;font-weight:400;
}
.activities-dashboard .activities-reference-toggle{
  display:flex!important;flex-direction:row!important;align-items:center;gap:9px!important;
  grid-column:1/-1;min-height:36px;color:#315064;font-size:13px;font-weight:500!important;
}
.activities-dashboard .activities-reference-switch{width:42px;height:23px;flex:0 0 42px}
.activities-dashboard .activities-reference-upload{
  min-height:112px;gap:6px;padding:12px;border:1px dashed #b8dce6;
  border-radius:9px;background:#f5fafc;
}
.activities-dashboard .activities-reference-upload>svg{width:28px;height:28px;color:#087eae}
.activities-dashboard .activities-reference-upload>span{font-size:14px;color:#244456;font-weight:500}
.activities-dashboard .activities-reference-upload>small{font-size:11px;color:#71838d}
.activities-dashboard .activities-reference-image-name{font-size:11px;color:#71838d}
.activities-dashboard .activities-reference-publish{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.activities-dashboard .activities-reference-publish-choice{
  display:flex;flex-direction:row!important;align-items:flex-start;gap:9px!important;
  min-height:48px;padding:10px;border:1px solid #d8e3e9;border-radius:9px;
  background:#fff;cursor:pointer;
}
.activities-dashboard .activities-reference-publish-choice input{
  width:17px;height:17px;margin:2px 0 0;accent-color:#087eae;flex:0 0 auto;
}
.activities-dashboard .activities-reference-publish-choice span{
  color:#244456;font-size:13px;line-height:1.35;font-weight:600;
}
.activities-dashboard .activities-reference-publish-choice:has(input:checked){
  border-color:#3997ba;background:#f4faff;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer{
  display:flex;flex:0 0 auto;align-items:center;gap:9px;
  padding:12px 20px;border-top:1px solid #e7eef2;background:#fff;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer button{
  min-height:40px;padding:9px 16px;border-radius:9px;font-size:13px;font-weight:600;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-footer .activities-form-publish-btn{
  background:#087eae;color:#fff;
}
@media(max-width:640px){
  .activities-dashboard .activities-form-modal--reference{
    width:100%;max-height:96vh;max-height:96dvh;border-radius:14px 14px 0 0;
  }
  .activities-dashboard .activities-form-modal--reference .activities-form-header{padding:12px 14px}
  .activities-dashboard .activities-form-modal--reference .activities-form-heading-icon{width:40px;height:40px;flex-basis:40px}
  .activities-dashboard .activities-form-modal--reference .activities-form-heading-copy h2{font-size:21px}
  .activities-dashboard .activities-form-modal--reference .activities-form-heading-copy p{font-size:13px}
  .activities-dashboard .activities-reference-form-content{padding:10px;gap:9px}
  .activities-dashboard .activities-reference-section-body{grid-template-columns:minmax(0,1fr);gap:10px;padding:11px}
  .activities-dashboard .activities-reference-section-body>label.wide{grid-column:auto}
  .activities-dashboard .activities-reference-publish{grid-template-columns:1fr}
  .activities-dashboard .activities-form-modal--reference .activities-reference-footer{padding:10px 12px;flex-wrap:wrap}
  .activities-dashboard .activities-form-modal--reference .activities-reference-footer button{flex:1}
}


/* Final Create Event form corrections: inline required marks and compact publication choices. */
.activities-dashboard .activities-form-modal--reference .activities-reference-field-heading{
  display:inline-flex;align-items:baseline;justify-content:flex-start;gap:4px;
  width:auto;max-width:100%;min-width:0;line-height:1.35;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-field-heading .required{
  display:inline;flex:0 0 auto;margin:0;color:#d64b55;font-size:13px;font-weight:700;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-field-heading .optional{
  display:inline;flex:0 0 auto;margin-left:3px;color:#71838d;font-size:12px;font-weight:400;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-publish{
  display:grid;grid-template-columns:repeat(3,minmax(0,1fr));align-items:stretch;
  gap:9px;padding-top:12px;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-publish-choice{
  display:flex!important;flex-direction:row!important;align-items:center!important;
  justify-content:flex-start;gap:9px!important;min-width:0;min-height:43px;
  margin:0;padding:8px 11px;border:1px solid #d5e0e6;border-radius:9px;
  background:#fff;cursor:pointer;color:#203b4a;font-size:13px;line-height:1.35;
  font-weight:500;white-space:normal;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-publish-choice input{
  display:block;appearance:auto;-webkit-appearance:radio;
  flex:0 0 17px;width:17px;height:17px;min-width:17px;min-height:17px;
  margin:0;accent-color:#087eae;cursor:pointer;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-publish-choice span{
  display:block;min-width:0;color:#244456;font-size:13px;line-height:1.35;font-weight:500;
  overflow-wrap:anywhere;
}
.activities-dashboard .activities-form-modal--reference .activities-reference-publish-choice:has(input:checked){
  border-color:#3997ba;background:#f3f9fc;
}
@media(max-width:640px){
  .activities-dashboard .activities-form-modal--reference .activities-reference-publish{
    grid-template-columns:1fr;gap:7px;
  }
  .activities-dashboard .activities-form-modal--reference .activities-reference-publish-choice{
    min-height:40px;padding:7px 10px;
  }
}

/* Family Member UI only: requested header, summary, filters and view-toggle adjustments */
.activities-dashboard.activities-family-view .activities-summary-refresh{
  grid-template-columns:repeat(auto-fit,minmax(220px,1fr));
  width:100%;gap:12px;
}
.activities-dashboard.activities-family-view .activities-filters-refresh{
  grid-template-columns:minmax(220px,1.5fr) repeat(auto-fit,minmax(135px,1fr)) 42px;
  width:100%;gap:12px;align-items:end;padding:14px 18px;
}
.activities-dashboard.activities-family-view .activities-view-toggle button.active{
  background:#087eae!important;border-color:#087eae!important;color:#fff!important;
  box-shadow:0 2px 6px rgba(8,126,174,.16);
}
.activities-dashboard.activities-family-view .activities-view-toggle button:not(.active){
  color:#176181;
}
@media(max-width:760px){
  .activities-dashboard.activities-family-view .activities-summary-refresh{
    grid-template-columns:repeat(2,minmax(0,1fr));
  }
  .activities-dashboard.activities-family-view .activities-filters-refresh{
    grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:11px;
  }
  .activities-dashboard.activities-family-view .activities-filters-refresh .activities-search{
    grid-column:1/-1;
  }
}


/* Event details: tighter rows and a readable description inside the details box. */
.activities-dashboard .activities-event-modal .activities-detail-card>h3{
  margin:6px 18px 8px;
}
.activities-dashboard .activities-event-modal .activities-detail-facts{
  display:flex;
  flex-direction:column;
  gap:3px;
  margin:0 16px 12px;
  padding:10px 14px;
}
.activities-dashboard .activities-event-modal .activities-detail-facts>p{
  display:grid;
  grid-template-columns:19px 96px minmax(0,1fr);
  align-items:center;
  column-gap:8px;
  margin:3px 0;
  font-size:14px;
  line-height:1.4;
}
.activities-dashboard .activities-event-modal .activities-detail-facts>p svg{
  width:16px;
  height:16px;
  flex:none;
}
.activities-dashboard .activities-event-modal .activities-description-block{
  display:block;
  width:100%;
  margin:7px 0 0;
  padding:9px 0 1px;
  border-top:1px solid #e3edf1;
}
.activities-dashboard .activities-event-modal .activities-detail-facts .activities-description-block h4{
  margin:0 0 5px;
  color:#17384d;
  font-size:15px;
  line-height:1.4;
}
.activities-dashboard .activities-event-modal .activities-detail-facts .activities-description-block .activities-detail-description{
  display:block;
  margin:0;
  color:#617987;
  font-size:14px;
  line-height:1.65;
  white-space:pre-wrap;
  overflow-wrap:anywhere;
}
@media(max-width:760px){
  .activities-dashboard .activities-event-modal .activities-detail-facts{
    margin:0 12px 10px;
    padding:9px 11px;
    gap:2px;
  }
  .activities-dashboard .activities-event-modal .activities-detail-facts>p{
    grid-template-columns:18px 82px minmax(0,1fr);
    column-gap:7px;
    margin:3px 0;
    font-size:13px;
  }
  .activities-dashboard .activities-event-modal .activities-description-block{
    margin-top:6px;
    padding-top:8px;
  }
  .activities-dashboard .activities-event-modal .activities-detail-facts .activities-description-block h4{
    font-size:14px;
  }
  .activities-dashboard .activities-event-modal .activities-detail-facts .activities-description-block .activities-detail-description{
    font-size:13px;
    line-height:1.6;
  }
}

/* Compact family registration row; keep the action button only. */
.activities-dashboard .activities-event-modal .family-registration-box{
  display:flex;
  align-items:center;
  flex-wrap:wrap;
  gap:6px;
  margin:0 14px;
  padding:4px 0;
  min-height:0;
  line-height:1.3;
}
.activities-dashboard .activities-event-modal .family-registration-box > button{
  min-height:34px;
  margin:0;
  padding:7px 12px;
  line-height:1.2;
}
.activities-dashboard .activities-event-modal .family-registration-box > span{
  margin:0;
  line-height:1.3;
}
@media(max-width:760px){
  .activities-dashboard .activities-event-modal .family-registration-box{
    margin:0 12px;
    padding:3px 0;
    gap:5px;
  }
}

`}</style>
        <header className="activities-top">
            <div className="activities-heading-icon"><CalendarDays size={28}/></div>
            <div className="activities-heading-copy"><span className="activities-eyebrow">COMMUNICATIONS</span>
                <h1>Activities &amp; Events</h1>
                <p>{canManageEvents ? 'Plan, organize and manage temple activities, religious events and community programmes.' : 'Explore upcoming temple activities, religious events and community programmes.'}</p>
            </div>
            <div className="activities-heading-actions">
                {canManageEvents && (
                    <>
                        <button className="activities-btn primary" onClick={openCreate}>
                            <Plus size={18}/>
                            Create Event
                        </button>
                    </>
                )}
            </div>
        </header>

        <section className="activities-stats activities-summary-refresh" aria-label="Event summary">
            {[
                ...(canManageEvents ? [
                    {
                        label: 'Total Events',
                        value: counts.total,
                        hint: 'All temple programmes',
                        Icon: CalendarDays,
                        color: 'blue'
                    },
                    {
                        label: 'Upcoming',
                        value: counts.upcoming,
                        hint: 'Scheduled to take place',
                        Icon: CalendarClock,
                        color: 'green'
                    },
                    {
                        label: 'Published',
                        value: counts.published,
                        hint: 'Visible to the audience',
                        Icon: Bell,
                        color: 'blue'
                    },
                    {label: 'Draft', value: counts.draft, hint: 'Pending publication', Icon: CircleDot, color: 'amber'},
                    {label: 'Cancelled', value: counts.cancelled, hint: 'Cancelled programmes', Icon: X, color: 'rose'},
                    {
                        label: 'Completed',
                        value: counts.completed,
                        hint: 'Successfully completed',
                        Icon: CheckCircle2,
                        color: 'green'
                    }
                ] : [
                    {
                        label: 'Upcoming Events',
                        value: counts.upcoming,
                        hint: 'Coming up next',
                        Icon: CalendarDays,
                        color: 'blue'
                    },
                    {
                        label: 'Ongoing Now',
                        value: events.filter(e => phase(e) === 'Ongoing').length,
                        hint: 'Happening today',
                        Icon: Bell,
                        color: 'blue'
                    },
                    {
                        label: 'Completed',
                        value: events.filter(e => phase(e) === 'Completed').length,
                        hint: 'Past temple events',
                        Icon: CheckCircle2,
                        color: 'green'
                    },
                    {
                        label: 'This Month', value: events.filter(e => {
                            const d = new Date(e.startAt);
                            return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
                        }).length, hint: 'Events this month', Icon: CalendarDays, color: 'amber'
                    }
                ])
            ].map(({label, value, hint, Icon, color}) => <article className={`activities-stat ${color}`} key={label}>
                <span className={`activities-stat-icon ${color}`}><Icon size={21}/></span>
                <div className="activities-stat-copy"><small>{label}</small><strong>{value}</strong><em>{hint}</em>
                </div>
                <ChevronRight className="activities-stat-arrow" size={20}/></article>)}
        </section>

        <div className="activities-workspace activities-workspace-refresh">
            <section className="activities-main-panel">
                <div className="activities-panel-head activities-panel-head-refresh">
                    <div><h2>{canManageEvents ? 'Manage Events' : 'Temple Events'}</h2>
                        <p>{canManageEvents ? 'Browse and manage all temple programmes' : 'Browse events available to your account'}</p>
                    </div>
                    <div className="activities-view-toggle">
                        <button className={view === 'calendar' ? 'active' : ''} onClick={() => setView('calendar')}>
                            <CalendarRange size={15}/> Calendar
                        </button>
                        <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}><List
                            size={15}/> List
                        </button>
                    </div>
                </div>
                {!canManageEvents && familyPanel === 'notifications' && <section className="family-notification-panel">
                    <header><strong>Event Notifications</strong></header>
                    {familyNotifications.length ? familyNotifications.map(n => <button
                        className={`family-notification ${n.readAt || n.status === 'read' ? 'read' : ''}`} key={n.id}
                        onClick={() => {
                            readNotification(n);
                            const item = events.find(e => e.id === n.relatedEntityId);
                            if (item) setSelected(item)
                        }}>
                        <b>{n.title}</b><small>{n.message}</small><small>{new Date(n.createdAt).toLocaleString()}</small>
                    </button>) : <p>No event notifications.</p>}</section>}
                {!canManageEvents && familyPanel === 'participation' && <section className="family-my-participation">
                    <header><strong>My
                        Participation</strong><span>{Object.keys(familyRegistrations).length} registrations</span>
                    </header>
                    {Object.entries(familyRegistrations).length ? Object.entries(familyRegistrations).map(([id, registration]) => {
                        const event = events.find(item => item.id === id);
                        return <div key={id}>
                            <span><b>{event?.title || 'Event'}</b><small>{event ? fmtDate(event.startAt) : 'Event'} · {registration.status}</small></span>{event &&
                            <button onClick={() => setSelected(event)}>Details</button>}</div>
                    }) : <p>No registration history.</p>}</section>}
                <div className="activities-tabs">{['All Events', 'Upcoming', 'Ongoing', 'Completed'].map(x => <button
                    key={x} className={tab === x ? 'active' : ''}
                    onClick={() => setTab(x)}>{x}{x === 'All Events' ? ` (${events.length})` : x === 'Upcoming' ? ` (${counts.upcoming})` : ''}</button>)}</div>
                <div className="activities-filters activities-filters-refresh">
                    <label className="activities-search"><Search size={17}/><input value={search}
                                                                                   onChange={e => setSearch(e.target.value)}
                                                                                   placeholder="Search events..."/>{search &&
                        <button onClick={() => setSearch('')} aria-label="Clear search"><X size={15}/></button>}</label>
                    <select value={category} onChange={e => setCategory(e.target.value)}>
                        <option>All Categories</option>
                        {categories.map(x => <option key={x}>{x}</option>)}</select>
                    {canManageEvents && <><select value={status} onChange={e => setStatus(e.target.value)}>
                        <option>All Statuses</option>
                        {['Published', 'Scheduled', 'Draft', 'Cancelled', 'Completed'].map(x => <option
                            key={x}>{x}</option>)}</select>
                        <select value={audience} onChange={e => setAudience(e.target.value)}>
                            <option>All Audiences</option>
                            {(['all_families', 'committee', 'village', 'public', 'specific_families'] as AudienceType[]).map(type =>
                                <option key={type}
                                        value={audienceName(type)}>{t(`activities.audience.${type === 'all_families' ? 'allFamilies' : type === 'specific_families' ? 'specificFamilies' : type}`)}</option>)}
                        </select></>}
                    <label>Sort by<select value={sort} onChange={e => setSort(e.target.value as EventListSort)}>
                        <option value="newest_created">Newest Created</option>
                        <option value="oldest_created">Oldest Created</option>
                        <option value="nearest_event_date">Nearest Event Date</option>
                        <option value="latest_event_date">Latest Event Date</option>
                    </select></label>
                    <label>{t('activities.from')}<input aria-label={t('activities.from')} type="date" value={fromDate}
                                                        onChange={e => setFromDate(e.target.value)}/></label>
                    <label>{t('activities.to')}<input aria-label={t('activities.to')} type="date"
                                                      min={fromDate || undefined} value={toDate}
                                                      onChange={e => setToDate(e.target.value)}/></label>
                    <button className="activities-filter-icon" onClick={() => {
                        setCategory('All Categories');
                        setStatus('All Statuses');
                        setAudience('All Audiences');
                        setSearch('');
                        setFromDate('');
                        setToDate('')
                    }} aria-label="Clear filters"><Filter size={17}/></button>
                </div>
                {loading && events.length === 0 ?
                    <div className="activities-empty" aria-busy="true"><CalendarDays size={30}/><strong>Loading
                        activities…</strong></div> : <>{view === 'list' ? <div className="activities-event-table-wrap">
                        <table className={`activities-event-table ${canManageEvents ? 'admin' : 'user'}`}>
                            <thead>
                            <tr>
                                <th scope="col">TITLE</th>
                                {canManageEvents ? <>
                                    <th scope="col">CREATED</th>
                                    <th scope="col">COMMUNITY</th>
                                </> : <>
                                    <th scope="col">EVENT DATE &amp; TIME</th>
                                    <th scope="col">VENUE</th>
                                </>}
                                <th scope="col">STATUS</th>
                                <th scope="col">ACTIONS</th>
                            </tr>
                            </thead>
                            <tbody>{filtered.map(e => <tr key={e.id}
                                                          className={selected?.id === e.id ? 'selected' : ''}>
                                <td>
                                    <div className="activities-event-table-title-cell"><span
                                        className="activities-event-thumb"
                                        style={e.image ? {backgroundImage: `url(${e.image})`} : undefined}
                                        aria-hidden="true"/>
                                        <div className="activities-event-table-title-copy">
                                            <button type="button" className="activities-event-table-title"
                                                    onClick={() => setSelected(e)}>{e.title}</button>
                                            {e.description &&
                                                <p className="activities-event-table-description">{e.description}</p>}
                                        </div>
                                    </div>
                                </td>
                                {canManageEvents ? <>
                                    <td>
                                        <time
                                            dateTime={e.createdAt}>{fmtDate(e.createdAt)}<span>{fmtTime(e.createdAt)}</span>
                                        </time>
                                    </td>
                                    <td>{e.audience}</td>
                                </> : <>
                                    <td>
                                        <time
                                            dateTime={e.startAt}>{fmtDate(e.startAt)}<span>{fmtTime(e.startAt)}{e.endAt ? ` – ${fmtTime(e.endAt)}` : ''}</span>
                                        </time>
                                    </td>
                                    <td>{e.venue}</td>
                                </>}
                                <td><span
                                    className={`activities-status ${statusClass(eventDisplayStatus(e, now) as EventStatus)}`}>{eventDisplayStatus(e, now)}</span>
                                </td>
                                <td>
                                    <div
                                        className={`activities-event-table-actions ${canManageEvents ? 'admin' : 'user'}`}>
                                        {canManageEvents ? <>
                                            <button type="button" className="activities-icon-btn"
                                                    onClick={() => setSelected(e)} title="View details"
                                                    aria-label={`View ${e.title}`}><Eye size={17}/></button>
                                            <button type="button" className="activities-icon-btn"
                                                    onClick={() => openEdit(e)} title="Edit"
                                                    aria-label={`Edit ${e.title}`}><Pencil size={17}/></button>
                                            <div className="activities-menu-wrap">
                                                <button type="button" className="activities-icon-btn"
                                                        onClick={() => setMenu(menu === e.id ? null : e.id)}
                                                        aria-label={`More actions for ${e.title}`} title="More actions">
                                                    <MoreHorizontal size={18}/></button>
                                                {menu === e.id && <div className="activities-menu">
                                                    <button disabled={Boolean(pendingAction)}
                                                            onClick={() => openEdit(e)}>Edit event
                                                    </button>
                                                    {eventDisplayStatus(e, now) !== 'Published' && eventDisplayStatus(e, now) !== 'Completed' && eventDisplayStatus(e, now) !== 'Cancelled' &&
                                                        <button disabled={Boolean(pendingAction)}
                                                                onClick={() => updateStatus(e, 'Published')}>{pendingAction === `status:${e.id}` ? 'Saving…' : 'Publish event'}</button>}{eventDisplayStatus(e, now) === 'Published' &&
                                                    <button disabled={Boolean(pendingAction)}
                                                            onClick={() => updateStatus(e, 'Cancelled')}>{pendingAction === `status:${e.id}` ? 'Saving…' : 'Cancel event'}</button>}{e.status === 'Published' && Boolean(e.endAt) && new Date(e.endAt) <= now &&
                                                    <button disabled={Boolean(pendingAction)}
                                                            onClick={() => updateStatus(e, 'Completed')}>{pendingAction === `status:${e.id}` ? 'Saving…' : 'Mark completed'}</button>}
                                                    <button className="danger" disabled={Boolean(pendingAction)}
                                                            onClick={() => remove(e)}>{pendingAction === `delete:${e.id}` ? 'Deleting…' : 'Delete event'}</button>
                                                </div>}</div>
                                        </> : <button type="button"
                                                      className="activities-btn primary activities-event-more-details"
                                                      onClick={() => setSelected(e)}>More Details</button>}
                                    </div>
                                </td>
                            </tr>)}</tbody>
                        </table>
                        {!filtered.length &&
                            <div className="activities-empty"><CalendarDays size={30}/><strong>No events
                                found</strong><span>Try changing your search or filters.</span></div>}
                    </div> : <div className="activities-calendar">
                        <div className="activities-calendar-head">
                            <button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
                                <ChevronLeft/></button>
                            <strong>{month.toLocaleDateString('en', {month: 'long', year: 'numeric'})}</strong>
                            <button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
                                <ChevronRight/></button>
                            <button className="today"
                                    onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today
                            </button>
                        </div>
                        <div
                            className="activities-calendar-grid">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(x =>
                            <b key={x}>{x}</b>)}{days.map((day, i) => <div className={day ? '' : 'empty'}
                                                                           key={`${day}-${i}`}>{day > 0 && <>
                            <span>{day}</span>{eventsOn(day).slice(0, 2).map(e => <button key={e.id}
                                                                                          className={selected?.id === e.id ? 'selected' : ''}
                                                                                          onClick={() => setSelected(e)}>{e.title}</button>)}</>}</div>)}</div>
                    </div>}</>}
                <footer className="activities-list-footer">
                    <span>Showing {filtered.length} of {events.length} events</span><span>{loading ? 'Refreshing events…' : temple?.name || 'Select a temple'}</span>
                </footer>
            </section>

            {selected && <div className="activities-event-modal-backdrop" role="presentation" onMouseDown={event => {
                if (event.target === event.currentTarget) setSelected(null)
            }}>
                <aside className="activities-event-modal" role="dialog" aria-modal="true"
                       aria-labelledby="activities-event-dialog-title">
                    <section className="activities-detail-card">
                        <div className="activities-detail-head">
                            <div><h2 id="activities-event-dialog-title">Event Details</h2>
                                <p>{selected ? 'Selected event information' : 'Choose an event to view details'}</p>
                            </div>
                            {selected &&
                                <button onClick={() => setSelected(null)} aria-label="Close details"><X size={18}/>
                                </button>}</div>
                        {selected ? <>
                            <div className="activities-detail-banner"
                                 style={{backgroundImage: selected.image ? `url(${selected.image})` : undefined}}>
                                <span
                                    className={`activities-status ${statusClass(eventDisplayStatus(selected, now) as EventStatus)}`}>{eventDisplayStatus(selected, now)}</span>
                                <span className="activities-detail-banner-icon"><CalendarDays size={23}/></span>
                            </div>
                            <span className="activities-category-pill">{selected.category}</span>
                            <h3>{selected.title}</h3>
                            <div className="activities-detail-facts">
                                <div className="activities-description-block">
                                    <h4>Description</h4>
                                    <p className="activities-detail-description">{selected.description || 'No description provided.'}</p>
                                </div>
                                <p><CalendarDays/><b>Date</b><span>{fmtDate(selected.startAt)}</span></p>
                                <p>
                                    <Clock3/><b>Time</b><span>{fmtTime(selected.startAt)} – {fmtEndTime(selected.endAt)}</span>
                                </p>
                                <p><MapPin/><b>Venue</b><span>{selected.venue}</span></p>
                                <p><Users/><b>Audience</b><span>{selected.audience}</span></p>
                                {canManageEvents &&
                                    <p><Users/><b>Responsible</b><span>{selected.responsible || 'Not assigned'}</span>
                                    </p>}
                                <p><CalendarRange/><b>Organizer</b><span>{selected.organizer}</span></p>
                            </div>
                            {canManageEvents ? <div className="activities-detail-actions">
                                <button className="activities-detail-button-semibold" disabled={Boolean(pendingAction)}
                                        onClick={() => openEdit(selected)}><Pencil size={15}/> Edit Event
                                </button>
                                {eventDisplayStatus(selected, now) === 'Published'
                                    ? <button disabled={Boolean(pendingAction)}
                                              className="danger activities-detail-button-semibold"
                                              onClick={() => updateStatus(selected, 'Cancelled')}><X
                                        size={15}/> {pendingAction === `status:${selected.id}` ? 'Saving…' : 'Cancel Event'}
                                    </button>
                                    : <button disabled={Boolean(pendingAction)} className="primary"
                                              onClick={() => updateStatus(selected, 'Published')}><CheckCircle2
                                        size={15}/> {pendingAction === `status:${selected.id}` ? 'Saving…' : 'Publish Event'}
                                    </button>}
                            </div> : <>
                                {canParticipate && familyRegistrations[selected.id]?.status === 'registered' &&
                                    <div className="family-reminder-setting">
                                        <label htmlFor="event-reminder-minutes">Personal reminder</label>
                                        <select id="event-reminder-minutes"
                                                value={familyReminders[selected.id] ?? reminderMinutes}
                                                onChange={event => setReminderMinutes(Number(event.target.value))}>
                                            <option value={0}>At event time</option>
                                            <option value={15}>15 minutes before</option>
                                            <option value={60}>1 hour before</option>
                                            <option value={1440}>1 day before</option>
                                            <option value={2880}>2 days before</option>
                                        </select>
                                        <button disabled={pendingAction === selected.id}
                                                className="activities-btn primary"
                                                onClick={() => reminderFamily(selected)}>{pendingAction === selected.id ? 'Please wait…' : familyReminders[selected.id] === undefined ? 'Set reminder' : 'Update reminder'}</button>
                                        {familyReminders[selected.id] !== undefined &&
                                            <button disabled={pendingAction === selected.id}
                                                    className="activities-btn secondary"
                                                    onClick={() => reminderFamily(selected)}>Remove reminder</button>}
                                    </div>}
                                <div className="activities-detail-actions">
                                    <button className="primary activities-detail-button-semibold"
                                            onClick={() => exportCalendar(selected)}><CalendarPlus size={15}/> Add to My
                                        Calendar
                                    </button>
                                </div>
                            </>}
                        </> : <div className="activities-detail-placeholder"><Eye size={34}/><strong>No event
                            selected</strong><span>Select an event from the list to see its full details here.</span>
                        </div>}
                    </section>
                    {canManageEvents && selected && <>
                        {adminManagementLoading ? <section className="activities-mini-card activities-management-state"
                                                           aria-busy="true">{t('activities.participants.loading')}</section> : adminManagementError ?
                            <section className="activities-mini-card activities-management-state is-error" role="alert">
                                <p>{adminManagementError}</p>
                                <button className="activities-btn secondary"
                                        onClick={() => setManagementRetry(value => value + 1)}>{t('activities.participants.retry')}</button>
                            </section> : <>
                                <section className="activities-mini-card">
                                    <div className="activities-panel-head">
                                        <div><h2>{t('activities.participants.title')}</h2>
                                            <p>{t('activities.participants.counts', {
                                                registered: adminRegistrations.filter(row => row.status === 'registered').length,
                                                waitlisted: adminRegistrations.filter(row => row.status === 'waitlisted').length,
                                                withdrawn: adminRegistrations.filter(row => row.status === 'cancelled').length,
                                                attended: adminAttendance.filter(row => row.status === 'attended').length
                                            })}</p></div>
                                    </div>
                                    <p className="activities-waitlist-note">{t('activities.participants.fifo')}</p>{adminRegistrations.length ? adminRegistrations.map(row => {
                                        const attendance = adminAttendance.find(record => record.participantUserId === row.userId);
                                        const registrationLabel = row.status === 'cancelled' ? t('activities.participants.withdrawn') : row.status === 'waitlisted' ? t('activities.participants.waitlisted') : t('activities.participants.registered');
                                        const registrationClass = row.status === 'cancelled' ? 'is-cancelled' : row.status === 'waitlisted' ? 'is-scheduled' : 'is-published';
                                        return <div className="activities-participant-row" key={row.id}><span
                                            className="activities-participant-person"><strong>{row.participantName || row.userId || t('activities.participants.unnamed')}</strong><small>{row.participantEmail || t('activities.participants.noEmail')}</small></span><span
                                            className={`activities-status ${registrationClass}`}>{registrationLabel}</span>{attendance &&
                                            <span
                                                className={`activities-status ${attendance.status === 'attended' ? 'is-completed' : 'is-draft'}`}>{attendance.status === 'attended' ? t('activities.participants.attended') : attendance.status === 'absent' ? t('activities.participants.absent') : t('activities.participants.attendancePending')}</span>}{row.status === 'registered' && !attendance &&
                                            <button className="activities-btn secondary" disabled={Boolean(pendingAction)}
                                                    onClick={() => addRegistrationToAttendance(row)}>{pendingAction === `registration:${row.id}` ? t('activities.participants.saving') : t('activities.participants.addAttendance')}</button>}
                                        </div>
                                    }) :
                                    <p className="family-history-note">{t('activities.participants.noRegistrations')}</p>}
                                </section>
                                <section className="activities-mini-card">
                                    <div className="activities-panel-head">
                                        <div><h2>{t('activities.participants.attendanceTitle')}</h2>
                                            <p>{t('activities.participants.attendanceCounts', {
                                                attended: adminAttendance.filter(row => row.status === 'attended').length,
                                                absent: adminAttendance.filter(row => row.status === 'absent').length
                                            })}</p></div>
                                    </div>
                                    {adminAttendance.length ? adminAttendance.map(row => <div
                                            className="activities-participant-row" key={row.id}><span
                                            className="activities-participant-person"><strong>{row.participantName}</strong><small>{row.status === 'attended' ? t('activities.participants.attended') : row.status === 'absent' ? t('activities.participants.absent') : t('activities.participants.attendancePending')}</small></span><span
                                            className="activities-detail-actions"><button disabled={Boolean(pendingAction)}
                                                                                          onClick={() => markAttendance(row.id, 'attended')}>{pendingAction === `attendance:${row.id}` ? t('activities.participants.saving') : t('activities.participants.markAttended')}</button><button
                                            disabled={Boolean(pendingAction)}
                                            onClick={() => markAttendance(row.id, 'absent')}>{t('activities.participants.markAbsent')}</button></span>
                                        </div>) :
                                        <p className="family-history-note">{t('activities.participants.noAttendance')}</p>}
                                </section>
                                <section className="activities-mini-card">
                                    <div className="activities-panel-head">
                                        <div><h2>{t('activities.participants.historyTitle')}</h2></div>
                                    </div>
                                    {adminHistory.length ? adminHistory.map(row => <div
                                            className="activities-upcoming-row" key={String(row.id)}>
                                            <span><strong>{String(row.action)}</strong><small>{new Date(String(row.createdAt)).toLocaleString()} · {t('activities.participants.actor', {actor: String(row.userId || 'system')})} · {JSON.stringify(row.changes || {})}</small></span>
                                        </div>) :
                                        <p className="family-history-note">{t('activities.participants.noHistory')}</p>}
                                </section>
                            </>}
                    </>}

                </aside>
            </div>}
        </div>

        <section className="activities-mini-card activities-upcoming-refresh">
            <div className="activities-panel-head">
                <div><h2>{canManageEvents || !canParticipate ? 'Upcoming Events' : 'My Upcoming Events'}</h2>
                    <p>{canManageEvents || !canParticipate ? 'Available temple programmes' : 'Events you are registered to attend'}</p>
                </div>
            </div>
            {events.filter(e => e.status !== 'Cancelled' && new Date(e.startAt) > now && (canManageEvents || !canParticipate || familyRegistrations[e.id]?.status === 'registered')).sort((a, b) => a.startAt.localeCompare(b.startAt)).slice(0, 4).map(e =>
                <button className="activities-upcoming-row" key={e.id} onClick={() => setSelected(e)}><span
                    className="activities-date-tile"><b>{new Date(e.startAt).getDate()}</b><small>{new Date(e.startAt).toLocaleDateString('en', {month: 'short'})}</small></span><span><strong>{e.title}</strong><small>{fmtTime(e.startAt)} · {e.venue}</small></span>
                </button>)}</section>

        {formOpen && <div className="activities-modal-backdrop activities-create-backdrop" onMouseDown={e => {
            if (e.target === e.currentTarget && !saving) setFormOpen(false)
        }}>
            <section className="activities-form-modal activities-form-modal--reference" role="dialog" aria-modal="true"
                     aria-labelledby="activity-form-heading">
                <header className="activities-form-header">
                    <div className="activities-form-heading-copy">
                        <h2 id="activity-form-heading">{editing ? t('activities.edit') : 'Create Event'}</h2>
                        <p>{editing ? 'Update the programme information and save your changes.' : 'Add a new activity or event for the temple community.'}</p>
                    </div>
                    <button type="button" disabled={saving} onClick={() => setFormOpen(false)}
                            aria-label={t('activities.closeDetails')}><X size={23}/></button>
                </header>
                <form onSubmit={save}>
                    <div className="activities-reference-form-content">
                        <section className="activities-reference-section">
                            <div className="activities-reference-section-title"><FileText/>
                                <div><h3>Event Information</h3><p>Add a clear title and the event details.</p></div>
                            </div>
                            <div className="activities-reference-section-body">
                                <label className="wide"><span
                                    className="activities-reference-field-heading">Event Title <span
                                    className="required">*</span></span>
                                    <div className="activities-reference-input-wrap"><PencilLine/><input required
                                                                                                         maxLength={200}
                                                                                                         value={form.title}
                                                                                                         onChange={e => setForm({
                                                                                                             ...form,
                                                                                                             title: e.target.value
                                                                                                         })}
                                                                                                         placeholder="e.g. Monthly Pirith Chanting Ceremony"/>
                                    </div>
                                    <small className="activities-reference-counter">{form.title.length}/200
                                        characters</small>
                                </label>
                                <label className="wide"><span
                                    className="activities-reference-field-heading">Description <span
                                    className="required">*</span></span>
                                    <div className="activities-reference-input-wrap textarea-wrap"><List/><textarea
                                        required rows={3} maxLength={10000} value={form.description}
                                        onChange={e => setForm({...form, description: e.target.value})}
                                        placeholder="Describe the event, purpose, and key details..."/></div>
                                    <small
                                        className="activities-reference-counter">{form.description.length.toLocaleString()}/10,000
                                        characters</small>
                                </label>
                            </div>
                        </section>

                        <section className="activities-reference-section">
                            <div className="activities-reference-section-title"><CalendarRange/>
                                <div><h3>Classification and Audience</h3><p>Choose the category and who should see this
                                    event.</p></div>
                            </div>
                            <div className="activities-reference-section-body">
                                <label><span className="activities-reference-field-heading">Category <span
                                    className="required">*</span></span>
                                    <div className="activities-reference-input-wrap"><Tag/><select required
                                                                                                   value={form.category}
                                                                                                   onChange={e => setForm({
                                                                                                       ...form,
                                                                                                       category: e.target.value
                                                                                                   })}>{['Religious Ceremony', 'Dana & Almsgiving', 'Meditation', 'Festival', 'Community', 'Meeting'].map(x =>
                                        <option key={x}>{x}</option>)}</select></div>
                                </label>
                                <label><span className="activities-reference-field-heading">Audience <span
                                    className="required">*</span></span>
                                    <div className="activities-reference-input-wrap"><Users/><select required
                                                                                                     value={form.audienceType}
                                                                                                     onChange={e => {
                                                                                                         const audienceType = e.target.value as AudienceType;
                                                                                                         setForm({
                                                                                                             ...form,
                                                                                                             audienceType,
                                                                                                             audience: audienceName(audienceType)
                                                                                                         })
                                                                                                     }}>
                                        <option value="all_families">All Temple Community</option>
                                        <option value="committee">{t('activities.audience.committee')}</option>
                                        <option value="village">{t('activities.audience.village')}</option>
                                        <option value="public">{t('activities.audience.public')}</option>
                                        <option
                                            value="specific_families">{t('activities.audience.specificFamilies')}</option>
                                    </select></div>
                                </label>
                                {form.audienceType === 'village' && <label className="wide"><span
                                    className="activities-reference-field-heading">{t('activities.village')} <span
                                    className="required">*</span></span><select required value={form.audienceVillage}
                                                                                onChange={e => setForm({
                                                                                    ...form,
                                                                                    audienceVillage: e.target.value
                                                                                })}
                                                                                disabled={audienceOptionsLoading || Boolean(audienceOptionsError)}>
                                    <option value="">{t('activities.audience.selectVillage')}</option>
                                    {audienceVillages.map(village => <option key={village}
                                                                             value={village}>{village}</option>)}
                                </select></label>}
                                {form.audienceType === 'specific_families' &&
                                    <fieldset className="activities-audience-family-picker wide">
                                        <legend>{t('activities.audience.selectFamilies')} <span
                                            className="required">*</span></legend>
                                        {audienceOptionsLoading ?
                                            <p aria-busy="true">{t('activities.audience.loading')}</p> : audienceOptionsError ?
                                                <div className="activities-audience-error" role="alert">
                                                    <span>{audienceOptionsError}</span>
                                                    <button type="button" className="activities-btn secondary"
                                                            onClick={loadAudienceOptions}>{t('activities.audience.retry')}</button>
                                                </div> : audienceRecipients.length ? <div
                                                        className="activities-audience-family-list">{audienceRecipients.map(recipient =>
                                                        <label key={recipient.id}><input type="checkbox"
                                                                                         checked={form.audienceUserIds.includes(recipient.id)}
                                                                                         onChange={event => setForm({
                                                                                             ...form,
                                                                                             audienceUserIds: event.target.checked ? [...form.audienceUserIds, recipient.id] : form.audienceUserIds.filter(id => id !== recipient.id)
                                                                                         })}/><span><strong>{recipient.name}</strong>{recipient.village &&
                                                            <small>{recipient.village}</small>}</span></label>)}</div> :
                                                    <p>{t('activities.audience.noFamilies')}</p>}{!audienceOptionsLoading && !audienceOptionsError && form.audienceUserIds.length > 0 &&
                                        <small>{t('activities.audience.selectedCount', {count: form.audienceUserIds.length})}</small>}
                                    </fieldset>}
                            </div>
                        </section>

                        <section className="activities-reference-section">
                            <div className="activities-reference-section-title"><CalendarClock/>
                                <div><h3>Schedule and Venue</h3><p>Set the event date, time, and location.</p></div>
                            </div>
                            <div className="activities-reference-section-body">
                                <label><span className="activities-reference-field-heading">Start Date &amp; Time <span
                                    className="required">*</span></span>
                                    <div className="activities-reference-input-wrap"><CalendarDays/><input required
                                                                                                           type="datetime-local"
                                                                                                           value={form.startAt}
                                                                                                           onChange={e => setForm({
                                                                                                               ...form,
                                                                                                               startAt: e.target.value
                                                                                                           })}/></div>
                                </label>
                                <label><span className="activities-reference-field-heading">End Date &amp; Time <span
                                    className="optional">(Optional)</span></span>
                                    <div className="activities-reference-input-wrap"><CalendarDays/><input
                                        type="datetime-local" min={form.startAt || undefined} value={form.endAt}
                                        onChange={e => setForm({...form, endAt: e.target.value})}/></div>
                                </label>
                                <label><span className="activities-reference-field-heading">Location / Venue <span
                                    className="required">*</span></span>
                                    <div className="activities-reference-input-wrap"><MapPin/><input required
                                                                                                     maxLength={200}
                                                                                                     value={form.venue}
                                                                                                     onChange={e => setForm({
                                                                                                         ...form,
                                                                                                         venue: e.target.value
                                                                                                     })}
                                                                                                     placeholder="e.g. Main Temple Hall"/>
                                    </div>
                                </label>
                            </div>
                        </section>

                        <section className="activities-reference-section">
                            <div className="activities-reference-section-title"><ImagePlus/>
                                <div><h3>Event Image <span>(Optional)</span></h3><p>Upload an image for the event.</p>
                                </div>
                            </div>
                            <div className="activities-reference-section-body activities-reference-image-body">
                                <label className="activities-reference-upload wide">
                                    {eventImagePreview ?
                                        <img src={eventImagePreview} alt="Selected event preview"/> : <>
                                            <ImagePlus/><span>Drop image here or <strong>browse</strong></span><small>JPG,
                                            PNG (Max 5 MB)</small></>}
                                    <input type="file" accept="image/png,image/jpeg" onChange={e => {
                                        const file = e.target.files?.[0];
                                        if (!file) return;
                                        if (file.size > 5 * 1024 * 1024) {
                                            setToast('Image must be 5 MB or smaller.');
                                            e.currentTarget.value = '';
                                            return;
                                        }
                                        const reader = new FileReader();
                                        reader.onload = () => {
                                            if (typeof reader.result === 'string') {
                                                setEventImagePreview(reader.result);
                                                setEventImageName(file.name)
                                            }
                                        };
                                        reader.readAsDataURL(file)
                                    }}/>
                                </label>
                                {eventImageName &&
                                    <small className="activities-reference-image-name wide">{eventImageName} · Preview
                                        only</small>}
                            </div>
                        </section>

                        <section className="activities-reference-section">
                            <div className="activities-reference-section-title"><Bell/>
                                <div><h3>Publish Options</h3><p>Choose when to make the event visible.</p></div>
                            </div>
                            <div className="activities-reference-section-body activities-reference-publish">
                                <label className="activities-reference-publish-choice"><input type="radio"
                                                                                              name="eventPublication"
                                                                                              checked={form.status === 'Published'}
                                                                                              onChange={() => setForm({
                                                                                                  ...form,
                                                                                                  status: 'Published'
                                                                                              })}/><span>Publish Now</span></label>
                                <label className="activities-reference-publish-choice"><input type="radio"
                                                                                              name="eventPublication"
                                                                                              checked={form.status === 'Draft'}
                                                                                              onChange={() => setForm({
                                                                                                  ...form,
                                                                                                  status: 'Draft'
                                                                                              })}/><span>Save as Draft</span></label>
                                <label className="activities-reference-publish-choice"><input type="radio"
                                                                                              name="eventPublication"
                                                                                              checked={form.status === 'Scheduled'}
                                                                                              onChange={() => setForm({
                                                                                                  ...form,
                                                                                                  status: 'Scheduled'
                                                                                              })}/><span>Schedule for Later</span></label>
                                {form.status === 'Scheduled' &&
                                    <label className="wide"><span className="activities-reference-field-heading">Publish Date &amp; Time <span
                                        className="required">*</span></span><input required type="datetime-local"
                                                                                   min={localInput(new Date().toISOString())}
                                                                                   value={publishAt}
                                                                                   onChange={e => setPublishAt(e.target.value)}/></label>}
                            </div>
                        </section>
                    </div>
                    <footer className="activities-form-footer activities-reference-footer">
                        <button type="button" disabled={saving} className="activities-btn secondary"
                                onClick={() => setFormOpen(false)}>{t('activities.cancel')}</button>
                        <span className="activities-form-footer-spacer"/>
                        <button disabled={saving || audienceOptionsLoading && form.audienceType !== 'all_families'}
                                className="activities-btn primary activities-form-publish-btn" type="submit"
                                value="publish"><Send
                            size={17}/>{saving ? t('activities.saving') : editing ? t('activities.saveChanges') : 'Create Event'}
                        </button>
                    </footer>
                </form>
            </section>
        </div>}
        {toast && <div className="activities-toast" role="status">{toast}
            <button onClick={() => setToast('')}><X size={14}/></button>
        </div>}
    </main>
}
import {useCallback, useEffect, useRef, useState} from 'react'
import {Link} from 'react-router-dom'
import {useTranslation} from 'react-i18next'
import {
    Bell,
    BellCheck,
    CalendarDays,
    Check,
    CheckCheck,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Filter,
    History,
    Inbox,
    Megaphone,
    RefreshCw,
    RotateCcw,
    X
} from 'lucide-react'
import {refreshMyTemples, useActiveTemple} from '../../../hooks/useActiveTemple'
import {usePermissions} from '../../../hooks/usePermissions'
import {
    dispatchNotificationsChanged,
    NOTIFICATIONS_CHANGED_EVENT,
    type NotificationsChangedDetail
} from '../../../hooks/useNotifications'
import {notificationDestination} from '../../../hooks/notificationDestination.mjs'
import {notificationAccessState} from './notificationAccessState.mjs'
import {
    type CommunicationNotification,
    communicationsApi,
    type NotificationCategoryAnalytics,
    type NotificationDispatchAttempt,
    type NotificationManagementSummary,
    type NotificationRecipientReport
} from '../../../services/communicationsApi'
import {templeApi} from '../../../services/templeApi'
import {isNotificationRead, type NotificationCategory, type NotificationReadFilter} from './notificationFilters'
import '../communications-ui.css'

const NotificationsPage = () => {
    const {t, i18n} = useTranslation()
    const {temple, temples, live: templeLookupState} = useActiveTemple()
    const {role} = usePermissions()
    // The selected temple's API authorization is authoritative for this view. A frontend role alone
    // cannot establish an active Co-Admin assignment.
    const [manager, setManager] = useState<boolean | null>(null)
    const [permissionCheckAttempt, setPermissionCheckAttempt] = useState(0)
    const templeId = temple?.id
    const authoritativeCoAdmin = Boolean(templeId && temples.find(item => item.id === templeId)?.isCoAdmin)
    const [managerTempleId, setManagerTempleId] = useState<string | null>(null)
    const managerReady = managerTempleId === (templeId ?? null)
    const requestVersion = useRef(0)
    const currentTempleId = useRef(templeId)
    const loadedAdminKey = useRef<string | null>(null)
    const [items, setItems] = useState<CommunicationNotification[]>([])
    const [summary, setSummary] = useState<NotificationManagementSummary | null>(null)
    const [analytics, setAnalytics] = useState<NotificationCategoryAnalytics | null>(null)
    const [analyticsOpen, setAnalyticsOpen] = useState(true)
    const [categoryDetail, setCategoryDetail] = useState<'announcements' | 'events' | 'dana' | 'system' | null>(null)
    const categoryDetailOpener = useRef<HTMLButtonElement | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [readFilter, setReadFilter] = useState<NotificationReadFilter>('all')
    const [category, setCategory] = useState<NotificationCategory>('all')
    const [query, setQuery] = useState('')
    const [adminStatus, setAdminStatus] = useState('all')
    const [fromDate, setFromDate] = useState('')
    const [toDate, setToDate] = useState('')
    const [sort, setSort] = useState<'newest' | 'oldest'>('newest')
    const [page, setPage] = useState(1)
    const [userPage, setUserPage] = useState(1)
    const [userPageCount, setUserPageCount] = useState(1)
    const [userTotal, setUserTotal] = useState(0)
    const [userUnread, setUserUnread] = useState(0)
    const [selected, setSelected] = useState<CommunicationNotification | null>(null)
    const [userDetail, setUserDetail] = useState<CommunicationNotification | null>(null)
    const [userSourceAvailable, setUserSourceAvailable] = useState(false)
    const [userSourceUnavailable, setUserSourceUnavailable] = useState(false)
    const [userDetailBusy, setUserDetailBusy] = useState(false)
    const [attempts, setAttempts] = useState<NotificationDispatchAttempt[]>([])
    const [attemptsLoading, setAttemptsLoading] = useState(false)
    const [attemptsError, setAttemptsError] = useState(false)
    const [attemptsReload, setAttemptsReload] = useState(0)
    const [recipientReport, setRecipientReport] = useState<NotificationRecipientReport | null>(null)
    const [recipientReportLoading, setRecipientReportLoading] = useState(false)
    const [recipientReportError, setRecipientReportError] = useState('')
    const [recipientPage, setRecipientPage] = useState(1)
    const [recipientSearch, setRecipientSearch] = useState('')
    const [recipientStatus, setRecipientStatus] = useState<'all' | 'read' | 'unread'>('all')
    const [recipientReportOpen, setRecipientReportOpen] = useState(false)
    const [busy, setBusy] = useState(false)
    const [wideLayout, setWideLayout] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches)
    const adminOpener = useRef<HTMLButtonElement | null>(null)
    const userOpener = useRef<HTMLButtonElement | null>(null)
    const adminDrawerRef = useRef<HTMLElement | null>(null)
    const userDialogRef = useRef<HTMLElement | null>(null)
    const adminQueryKey = JSON.stringify([templeId, page, query, category, adminStatus, fromDate, toDate, sort])

    useEffect(() => {
        currentTempleId.current = templeId
    }, [templeId])

    useEffect(() => {
        const onNotificationsChanged = (event: Event) => {
            const detail = (event as CustomEvent<NotificationsChangedDetail>).detail
            if (!detail || detail.templeId !== currentTempleId.current) return
            if (detail.notifications) {
                const byId = new Map(detail.notifications.map(item => [item.id, item]))
                setItems(current => current.map(item => byId.get(item.id) ?? item))
                setUserDetail(current => current ? byId.get(current.id) ?? current : null)
            }
            if (detail.unread !== undefined) setUserUnread(detail.unread)
        }
        window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged)
        return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged)
    }, [])

    useEffect(() => {
        const media = window.matchMedia('(min-width: 1024px)')
        const update = () => setWideLayout(media.matches)
        update()
        media.addEventListener('change', update)
        return () => media.removeEventListener('change', update)
    }, [])

    const statusLabel = (status: CommunicationNotification['status']) =>
        t(`communications.notifications.status.${status}`, {defaultValue: status})
    const statusTone = (status: CommunicationNotification['status']) => status === 'failed'
        ? 'bg-rose-100 text-rose-800'
        : status === 'read'
            ? 'bg-slate-100 text-slate-700'
            : status === 'sent' || status === 'delivered'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-900'
    const formatDate = (value: string | null | undefined) => {
        if (!value) return t('communications.notifications.dateUnavailable')
        const date = new Date(value)
        if (Number.isNaN(date.getTime())) return t('communications.notifications.dateUnavailable')
        return new Intl.DateTimeFormat(i18n.resolvedLanguage || undefined, {
            dateStyle: 'medium',
            timeStyle: 'short'
        }).format(date)
    }

    const loadUser = useCallback(async () => {
        const version = ++requestVersion.current
        const requestTempleId = templeId
        setError('')
        setSummary(null)
        if (!templeId) {
            setLoading(false)
            return
        }
        setLoading(true)
        try {
            const answer = await communicationsApi.notifications.mine(templeId, {
                page: userPage, pageSize: 12, search: query, status: readFilter,
                category, sort,
            })
            if (version !== requestVersion.current || currentTempleId.current !== requestTempleId) return
            const pageCount = Math.max(1, answer.pagination.pageCount)
            if (userPage > pageCount) {
                setUserPage(pageCount)
                return
            }
            setItems(answer.data)
            setUserPageCount(pageCount)
            setUserTotal(answer.total)
            setUserUnread(answer.unread)
        } catch (failure) {
            if (version !== requestVersion.current || currentTempleId.current !== requestTempleId) return
            setError(failure instanceof Error ? failure.message : t('communications.notifications.loadError'))
        } finally {
            if (version === requestVersion.current && currentTempleId.current === requestTempleId) setLoading(false)
        }
    }, [templeId, userPage, query, readFilter, category, sort, t])

    const loadAdmin = useCallback(async () => {
        const version = ++requestVersion.current
        const requestTempleId = templeId
        setError('')
        setItems([])
        setSummary(null)
        setSelected(null)
        if (!templeId) {
            setLoading(false);
            return
        }
        setLoading(true)
        try {
            const answer = await communicationsApi.notifications.management(templeId, {
                page, pageSize: 20, search: query, category, status: adminStatus,
                from: fromDate, to: toDate, sort,
            })
            if (version !== requestVersion.current || currentTempleId.current !== requestTempleId) return
            const pageCount = Math.max(1, answer.pagination.pageCount)
            loadedAdminKey.current = adminQueryKey
            if (page > pageCount) {
                setPage(pageCount)
                return
            }
            setSummary(answer)
            setItems(answer.recent as CommunicationNotification[])
        } catch (failure) {
            if (version !== requestVersion.current || currentTempleId.current !== requestTempleId) return
            setError(failure instanceof Error ? failure.message : t('communications.notifications.loadError'))
        } finally {
            if (version === requestVersion.current && currentTempleId.current === requestTempleId) setLoading(false)
        }
    }, [templeId, page, query, category, adminStatus, fromDate, toDate, sort, adminQueryKey, t])

    useEffect(() => {
        if (manager !== true || !templeId) return
        let active = true
        void communicationsApi.notifications.analytics(templeId).then(value => {
            if (active && currentTempleId.current === templeId) setAnalytics(value)
        }).catch(() => {
            if (active) setAnalytics(null)
        })
        return () => {
            active = false
        }
    }, [manager, templeId])

    const selectAdminNotification = (item: CommunicationNotification, opener?: HTMLButtonElement) => {
        if (opener) adminOpener.current = opener
        setSelected({...item})
        setAttempts([])
        setAttemptsError(false)
        setAttemptsLoading(Boolean(item.relatedEntityId && item.relatedSourceExists && (item.relatedEntityType?.startsWith('announcement') || item.relatedEntityType?.startsWith('event'))))
        setAttemptsReload(value => value + 1)
        setRecipientReport(null)
        setRecipientReportError('')
        setRecipientPage(1)
        setRecipientReportOpen(false)
    }

    const loadRecipientReport = useCallback(async () => {
        const sourceType = selected?.relatedEntityType?.startsWith('announcement') ? 'announcement' : selected?.relatedEntityType?.startsWith('event') ? 'event' : null
        if (!templeId || !selected?.relatedEntityId || !sourceType) return
        setRecipientReportLoading(true)
        setRecipientReportError('')
        try {
            const answer = await communicationsApi.notifications.recipients(templeId, sourceType, selected.relatedEntityId, {
                page: recipientPage,
                pageSize: 12,
                search: recipientSearch,
                status: recipientStatus
            })
            setRecipientReport(answer)
        } catch (failure) {
            setRecipientReportError(failure instanceof Error ? failure.message : t('communications.notifications.loadError'))
        } finally {
            setRecipientReportLoading(false)
        }
    }, [templeId, selected, recipientPage, recipientSearch, recipientStatus, t])

    useEffect(() => {
        if (!recipientReportOpen) return
        const timer = window.setTimeout(() => void loadRecipientReport(), 250)
        return () => window.clearTimeout(timer)
    }, [recipientReportOpen, loadRecipientReport])

    const closeAdminDetails = useCallback(() => {
        setSelected(null)
        requestAnimationFrame(() => adminOpener.current?.focus())
    }, [])

    useEffect(() => {
        if (!categoryDetail) return
        const priorOverflow = document.body.style.overflow
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setCategoryDetail(null);
                requestAnimationFrame(() => categoryDetailOpener.current?.focus())
            }
        }
        document.body.style.overflow = 'hidden'
        window.addEventListener('keydown', closeOnEscape)
        return () => {
            document.body.style.overflow = priorOverflow;
            window.removeEventListener('keydown', closeOnEscape)
        }
    }, [categoryDetail])

    useEffect(() => {
        if (!selected) return
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                closeAdminDetails();
                return
            }
            if (event.key !== 'Tab') return
            const focusable = adminDrawerRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
            if (!focusable?.length) return
            const first = focusable[0]
            const last = focusable[focusable.length - 1]
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus()
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus()
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => {
            document.body.style.overflow = previousOverflow;
            window.removeEventListener('keydown', onKeyDown)
        }
    }, [selected, closeAdminDetails])

    const closeUserDetail = useCallback((restoreFocus = true) => {
        setUserDetail(null)
        if (restoreFocus) requestAnimationFrame(() => userOpener.current?.focus())
    }, [])

    useEffect(() => {
        let active = true
        if (!templeId) {
            const version = ++requestVersion.current
            Promise.resolve().then(() => {
                if (active && version === requestVersion.current) {
                    setManager(false)
                    setManagerTempleId(null)
                    setItems([])
                    setSummary(null)
                    setSelected(null)
                    setUserDetail(null)
                    setUserSourceAvailable(false)
                    setUserTotal(0)
                    setUserUnread(0)
                }
            })
            return
        }
        // The API role `committee-member` also backs Co-Admin accounts. Do not use the demo temple
        // fallback as an authorization target while `/temple-records/mine` is unresolved or failed.
        const assignmentState = notificationAccessState({role, templeLookupState})
        if (role === 'committeeRepresentative' && assignmentState === 'error') {
            // Recheck directly before reporting an assignment failure. This avoids a stale hook/cache
            // error hiding the real notification API permission result, while still requiring the API's
            // active Co-Admin assignment and the management endpoint's own authorization.
            const version = ++requestVersion.current
            void templeApi.mine({limit: 50}).then(answer => {
                if (!active || version !== requestVersion.current || currentTempleId.current !== templeId) return
                const assigned = answer.temples.find(row => row.status === 'Active' && row.access?.isCoAdmin === true)
                if (!assigned) {
                    setManager(false)
                    setManagerTempleId(templeId)
                    setError('')
                    setItems([])
                    setSummary(null)
                    return
                }
                if (assigned.id !== templeId) {
                    setManager(null)
                    setManagerTempleId(templeId)
                    setError('Your verified temple assignment changed. Refresh the page and try again.')
                    return
                }
                return communicationsApi.notifications.management(assigned.id, {
                    page: 1, pageSize: 20, search: '', category: 'all', status: 'all',
                    from: '', to: '', sort: 'newest',
                }).then(result => {
                    if (!active || version !== requestVersion.current) return
                    setManager(true)
                    setManagerTempleId(assigned.id)
                    setError('')
                    loadedAdminKey.current = JSON.stringify([assigned.id, 1, '', 'all', 'all', '', '', 'newest'])
                    setSummary(result)
                    setItems(result.recent as CommunicationNotification[])
                }).catch(failure => {
                    if (!active || version !== requestVersion.current) return
                    const status = (failure as Error & { status?: number }).status
                    const access = notificationAccessState({
                        role,
                        apiStatus: status,
                        templeLookupState: 'ready',
                        assignedCoAdmin: true
                    })
                    setManager(access === 'personal' ? false : null)
                    setManagerTempleId(assigned.id)
                    setError(access === 'personal' ? '' : failure instanceof Error ? failure.message : 'Notifications could not be loaded.')
                })
            }).catch(failure => {
                if (!active || version !== requestVersion.current) return
                setManager(null)
                setManagerTempleId(templeId)
                setError(failure instanceof Error ? failure.message : 'Your temple assignment could not be verified.')
            }).finally(() => {
                if (active && version === requestVersion.current) setLoading(false)
            })
            return () => {
                active = false
            }
        }
        if (assignmentState === 'waiting') {
            const version = ++requestVersion.current
            void Promise.resolve().then(() => {
                if (!active || version !== requestVersion.current) return
                setManager(null)
                setManagerTempleId(templeId)
                setItems([])
                setSummary(null)
                setSelected(null)
                setUserDetail(null)
                setUserSourceAvailable(false)
                setAttempts([])
                setUserTotal(0)
                setUserUnread(0)
                setError(assignmentState === 'error'
                    ? 'Your temple assignment could not be verified. Retry after the temple access service is available.'
                    : '')
                setLoading(templeLookupState !== 'error')
            })
            return () => {
                active = false
            }
        }
        const version = ++requestVersion.current
        void communicationsApi.notifications.management(templeId, {
            page: 1, pageSize: 20, search: '', category: 'all', status: 'all',
            from: '', to: '', sort: 'newest',
        }).then(answer => {
            if (!active || version !== requestVersion.current || currentTempleId.current !== templeId) return
            setManager(true)
            setManagerTempleId(templeId)
            setError('')
            setSelected(null)
            setUserDetail(null)
            setUserSourceAvailable(false)
            setAttempts([])
            loadedAdminKey.current = JSON.stringify([templeId, 1, '', 'all', 'all', '', '', 'newest'])
            setSummary(answer)
            setItems(answer.recent as CommunicationNotification[])
        }).catch(failure => {
            if (!active || version !== requestVersion.current || currentTempleId.current !== templeId) return
            const status = (failure as Error & { status?: number }).status
            const accessState = notificationAccessState({
                role,
                apiStatus: status,
                templeLookupState,
                assignedCoAdmin: authoritativeCoAdmin
            })
            if (accessState === 'personal') {
                setManagerTempleId(templeId)
                setManager(false)
                setItems([])
                setSummary(null)
                setSelected(null)
                setUserDetail(null)
                setUserSourceAvailable(false)
                setAttempts([])
                setUserTotal(0)
                setUserUnread(0)
            } else {
                setManager(null)
                setManagerTempleId(templeId)
                setError(failure instanceof Error ? failure.message : 'Notifications could not be loaded.')
            }
        }).finally(() => {
            if (active && version === requestVersion.current) setLoading(false)
        })
        return () => {
            active = false
        }
    }, [templeId, permissionCheckAttempt, role, templeLookupState, authoritativeCoAdmin, t])

    useEffect(() => {
        if (!managerReady || manager !== true || loadedAdminKey.current === adminQueryKey) return
        const timer = window.setTimeout(() => void loadAdmin(), query ? 250 : 0)
        return () => {
            window.clearTimeout(timer);
            requestVersion.current += 1
        }
    }, [managerReady, manager, loadAdmin, query, adminQueryKey])

    useEffect(() => {
        if (!managerReady || manager !== false) return
        const timer = window.setTimeout(() => void loadUser(), query ? 250 : 0)
        return () => {
            window.clearTimeout(timer);
            requestVersion.current += 1
        }
    }, [managerReady, manager, loadUser, query])

    useEffect(() => {
        if (!managerReady || manager !== true || !templeId || !selected?.relatedEntityId || !selected.relatedSourceExists) {
            return
        }
        const sourceType = selected.relatedEntityType?.startsWith('announcement') ? 'announcement' : selected.relatedEntityType?.startsWith('event') ? 'event' : null
        if (!sourceType) return
        let active = true
        void communicationsApi.notifications.dispatchAttempts(templeId, sourceType, selected.relatedEntityId)
            .then(value => {
                if (active) setAttempts(value)
            })
            .catch(() => {
                if (active) {
                    setAttempts([]);
                    setAttemptsError(true)
                }
            })
            .finally(() => {
                if (active) setAttemptsLoading(false)
            })
        return () => {
            active = false
        }
    }, [managerReady, manager, templeId, selected?.id, selected?.relatedEntityId, selected?.relatedEntityType, selected?.relatedSourceExists, attemptsReload])

    const userPageItems = items

    const markUnread = async (item: CommunicationNotification) => {
        if (!templeId || item.channel !== 'in_app' || !isNotificationRead(item)) return
        const operationTempleId = templeId
        setBusy(true)
        setError('')
        try {
            const updated = await communicationsApi.notifications.markUnread(templeId, item.id)
            if (currentTempleId.current !== operationTempleId) return
            setItems(current => current.map(row => row.id === item.id ? updated : row))
            setUserDetail(current => current?.id === item.id ? updated : current)
            setUserUnread(current => current + 1)
            dispatchNotificationsChanged({templeId, notifications: [updated], unread: userUnread + 1})
            setNotice(t('communications.notifications.markedUnread'))
        } catch (failure) {
            if (currentTempleId.current !== operationTempleId) return
            setError(failure instanceof Error ? failure.message : t('communications.notifications.updateError'))
        } finally {
            setBusy(false)
        }
    }

    const openUserNotification = async (item: CommunicationNotification, opener?: HTMLButtonElement) => {
        if (userDetailBusy) return
        if (opener) userOpener.current = opener
        const operationTempleId = templeId
        setUserDetailBusy(true)
        setError('')
        setNotice('')
        setUserSourceAvailable(false)
        setUserSourceUnavailable(false)
        try {
            let current = item
            if (!isNotificationRead(item)) {
                if (!templeId) throw new Error(t('communications.notifications.selectTemple'))
                current = await communicationsApi.notifications.markRead(templeId, item.id)
                if (currentTempleId.current !== operationTempleId) return
                setItems(rows => rows.map(row => row.id === item.id ? current : row))
                setUserUnread(count => Math.max(0, count - 1))
                dispatchNotificationsChanged({templeId, notifications: [current], unread: Math.max(0, userUnread - 1)})
            }
            setUserDetail(current)
            const isAnnouncement = current.relatedEntityType?.startsWith('announcement')
            const isEvent = current.relatedEntityType?.startsWith('event')
            if (isAnnouncement || isEvent) {
                if (!templeId || !current.relatedEntityId) {
                    setUserSourceUnavailable(true)
                } else {
                    try {
                        const sources = isAnnouncement
                            ? await communicationsApi.announcements.list(templeId)
                            : await communicationsApi.events.list(templeId)
                        if (currentTempleId.current !== operationTempleId) return
                        const available = sources.some(source => source.id === current.relatedEntityId)
                        setUserSourceAvailable(available)
                        setUserSourceUnavailable(!available)
                    } catch {
                        if (currentTempleId.current !== operationTempleId) return
                        setUserSourceUnavailable(true)
                    }
                }
            }
        } catch (failure) {
            if (currentTempleId.current !== operationTempleId) return
            setError(failure instanceof Error ? failure.message : t('communications.notifications.updateError'))
        } finally {
            setUserDetailBusy(false)
        }
    }

    useEffect(() => {
        if (!userDetail) return
        const manageDrawerKeys = (event: KeyboardEvent) => {
            if (event.key === 'Escape') closeUserDetail()
            if (event.key === 'Tab') {
                const focusable = userDialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
                if (!focusable?.length) return
                const first = focusable[0]
                const last = focusable[focusable.length - 1]
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus()
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus()
                }
            }
        }
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        window.addEventListener('keydown', manageDrawerKeys)
        return () => {
            document.body.style.overflow = previousOverflow
            window.removeEventListener('keydown', manageDrawerKeys)
        }
    }, [userDetail, closeUserDetail])

    useEffect(() => {
        if (!selected || wideLayout) return
        const manageDrawerKeys = (event: KeyboardEvent) => {
            if (event.key === 'Escape') closeAdminDetails()
            if (event.key === 'Tab') {
                const focusable = adminDrawerRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
                if (!focusable?.length) return
                const first = focusable[0]
                const last = focusable[focusable.length - 1]
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus()
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus()
                }
            }
        }
        window.addEventListener('keydown', manageDrawerKeys)
        return () => window.removeEventListener('keydown', manageDrawerKeys)
    }, [selected, closeAdminDetails, wideLayout])

    const markAllRead = async () => {
        if (!templeId) return
        if (!userUnread) return
        const operationTempleId = templeId
        setBusy(true)
        setError('')
        try {
            const answer = await communicationsApi.notifications.markAllRead(templeId)
            if (currentTempleId.current !== operationTempleId) return
            const byId = new Map(answer.data.map(item => [item.id, item]))
            setItems(current => current.map(item => byId.get(item.id) ?? item))
            setUserUnread(0)
            setNotice(t('communications.notifications.markAllComplete', {count: answer.count}))
            dispatchNotificationsChanged({templeId, notifications: answer.data, unread: 0})
        } catch (failure) {
            if (currentTempleId.current !== operationTempleId) return
            setError(failure instanceof Error ? failure.message : t('communications.notifications.updateError'))
        } finally {
            setBusy(false)
        }
    }

    const clearAdminFilters = () => {
        setQuery('')
        setCategory('all')
        setAdminStatus('all')
        setFromDate('')
        setToDate('')
        setSort('newest')
        setPage(1)
    }

    const statusOptions = ['all', 'read', 'unread', 'failed', 'sent', 'delivered', 'pending', 'processing']
    const alerts = <>
        {notice && <div role="status"
                        className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} aria-label={t('communications.notifications.dismiss')}>
                <X size={16}/></button>
        </div>}
        {error && <div role="alert"
                       className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <span>{error}</span>
            <div className="flex items-center gap-3">
                <button type="button" className="font-semibold underline"
                        onClick={() => void (manager ? loadAdmin() : loadUser())}>{t('communications.notifications.retry')}</button>
                <button type="button" onClick={() => setError('')}
                        aria-label={t('communications.notifications.dismissError')}><X size={16}/></button>
            </div>
        </div>}
        {!templeId && <div
            className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">{t('communications.notifications.selectTemple')}</div>}
    </>

    const pager = (current: number, pages: number, setCurrent: (page: number) => void) => pages > 1 && (
        <nav aria-label={t('communications.notifications.pagination')}
             className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
            <span className="text-sm text-slate-500">{t('communications.notifications.pageOf', {
                page: current,
                pages
            })}</span>
            <div className="flex gap-2">
                <button type="button" aria-label={t('communications.notifications.previousPage')}
                        disabled={current <= 1} onClick={() => setCurrent(current - 1)}
                        className="rounded-lg border p-2 disabled:opacity-40"><ChevronLeft size={17}/></button>
                <button type="button" aria-label={t('communications.notifications.nextPage')}
                        disabled={current >= pages} onClick={() => setCurrent(current + 1)}
                        className="rounded-lg border p-2 disabled:opacity-40"><ChevronRight size={17}/></button>
            </div>
        </nav>
    )

    if (!managerReady || manager === null) {
        return <main className="communications-page w-full min-w-0 space-y-6 p-4 sm:p-6 lg:p-8">{error ?
            <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
                <p>{error}</p>
                <button type="button" onClick={() => {
                    setError('');
                    refreshMyTemples()
                    setPermissionCheckAttempt(attempt => attempt + 1)
                }} className="mt-3 font-semibold underline">{t('communications.notifications.retry')}</button>
            </div> : <div aria-busy="true" aria-label={t('communications.notifications.loading')}
                          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
                <div className="h-8 animate-pulse rounded bg-slate-100"/>
                <div className="h-24 animate-pulse rounded bg-slate-100"/>
            </div>}</main>
    }

    if (manager) {
        const pageCount = summary?.pagination.pageCount ?? 1
        return <main className="temple-portal communications-page w-full space-y-4">
            <header
                className="relative overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-r from-sky-50 via-sky-100 to-cyan-50 p-4 shadow-sm sm:p-5">
                <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
                    <div className="flex min-w-0 items-center gap-4">
                        <span
                            className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-sky-100 bg-white text-sky-700 shadow-sm"><History
                            size={27}/></span>
                        <div className="min-w-0">
                            <p className="text-xs font-bold uppercase tracking-[.16em] text-sky-800">{t('communications.notifications.adminEyebrow')}</p>
                            <h1 className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">{t('communications.notifications.systemTitle')}</h1>
                            <p className="mt-2 text-sm leading-6 text-slate-600">{temple?.name} · {t('communications.notifications.systemLead')}</p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span
                            className="inline-flex min-h-11 w-fit items-center gap-2 rounded-xl border border-sky-200 bg-white px-4 text-sm font-semibold text-sky-800"><Inbox
                            size={17}/>{t('communications.notifications.adminView')}</span>
                        <button type="button" disabled={loading} onClick={() => void loadAdmin()}
                                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-sky-700 px-4 text-sm font-semibold text-white shadow-sm hover:bg-sky-800 disabled:opacity-50">
                            <RefreshCw size={16}/>{t('communications.notifications.refresh')}</button>
                    </div>
                </div>
            </header>
            {alerts}
            {summary && <section aria-label={t('communications.notifications.records')}
                                 className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                    {
                        label: t('communications.notifications.recipientTotal', {defaultValue: 'Total recipient notifications'}),
                        value: summary.totals.all,
                        icon: Inbox,
                        style: 'bg-sky-50 text-sky-700'
                    },
                    {
                        label: t('communications.notifications.read'),
                        value: summary.totals.read,
                        icon: BellCheck,
                        style: 'bg-emerald-50 text-emerald-700'
                    },
                    {
                        label: t('communications.notifications.unread'),
                        value: summary.totals.unread,
                        icon: Bell,
                        style: 'bg-cyan-50 text-cyan-700'
                    },
                    {
                        label: t('communications.notifications.readRate', {defaultValue: 'Read rate'}),
                        value: `${summary.totals.readRate}%`,
                        icon: CheckCheck,
                        style: 'bg-violet-50 text-violet-700'
                    },
                ].map(({label, value, icon: Icon, style}) => <article key={label}
                                                                      className="flex min-h-24 min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition-shadow hover:shadow-md">
                    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${style}`}><Icon size={19}/></span>
                    <div className="min-w-0"><p
                        className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p
                        className="mt-1 text-xl font-bold tabular-nums text-slate-900">{value}</p></div>
                </article>)}
            </section>}
            {analytics && <section aria-labelledby="activity-category-heading"
                                   className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                        <button type="button" id="activity-category-heading"
                                aria-expanded={analyticsOpen} aria-controls="notification-category-analytics"
                                onClick={() => setAnalyticsOpen(open => !open)}
                                className="flex items-center gap-2 text-left text-base font-bold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                            {t('communications.notifications.activityByCategory', {defaultValue: 'Notification category analytics'})}
                            <ChevronDown size={17} aria-hidden="true"
                                         className={`shrink-0 transition-transform ${analyticsOpen ? 'rotate-180' : ''}`}/>
                        </button>
                        <p className="mt-1 text-xs text-slate-500">{t('communications.notifications.categoryHelp', {defaultValue: 'Recipient notification records grouped by source.'})}</p>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-medium text-slate-500">
                        <span className="inline-flex items-center gap-1.5"><span
                            className="h-2 w-2 rounded-full bg-emerald-500"/>{t('communications.notifications.read')}</span>
                        <span className="inline-flex items-center gap-1.5"><span
                            className="h-2 w-2 rounded-full bg-slate-200"/>{t('communications.notifications.unread')}</span>
                    </div>
                </div>
                {analyticsOpen && <div id="notification-category-analytics" className="grid gap-3 sm:grid-cols-2">
                    {([
                        {
                            key: 'announcements',
                            label: t('communications.notifications.categoryAnnouncements'),
                            data: analytics.announcements,
                            source: analytics.announcements.sourceTotal,
                            filter: 'announcement' as NotificationCategory,
                            available: true
                        },
                        {
                            key: 'events',
                            label: t('communications.notifications.categoryActivities'),
                            data: analytics.events,
                            source: analytics.events.sourceTotal,
                            filter: 'event' as NotificationCategory,
                            available: true
                        },
                        {
                            key: 'dana',
                            label: t('communications.notifications.danaBookings', {defaultValue: 'Dana Bookings'}),
                            data: analytics.dana,
                            source: null,
                            filter: 'all' as NotificationCategory,
                            available: analytics.dana.integrationAvailable
                        },
                        {
                            key: 'system',
                            label: t('communications.notifications.categorySystem'),
                            data: analytics.system,
                            source: null,
                            filter: 'other' as NotificationCategory,
                            available: true
                        },
                    ]).map((item) => {
                        const total = item.available ? item.data.total : 0
                        const read = item.available ? item.data.read : 0
                        const unread = item.available ? item.data.unread : 0
                        const readPercent = total ? Math.round(read / total * 100) : 0
                        return <button key={item.key} type="button" disabled={!item.available}
                                       ref={item.key === categoryDetail ? categoryDetailOpener : undefined}
                                       onClick={(event) => {
                                           categoryDetailOpener.current = event.currentTarget;
                                           setCategoryDetail(item.key as 'announcements' | 'events' | 'dana' | 'system')
                                       }}
                                       className="group min-w-0 rounded-xl border border-slate-200 px-3.5 py-3 text-left transition-colors hover:border-sky-200 hover:bg-sky-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-default disabled:hover:border-slate-200 disabled:hover:bg-white sm:px-4">
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-semibold text-slate-800">{item.label}</p>
                                    <p className="mt-1 text-[11px] text-slate-500">{item.available ? `${item.source === null ? '-' : item.source} ${t('communications.notifications.sourceRecords', {defaultValue: 'source records'})}` : t('communications.notifications.danaUnavailable', {defaultValue: 'Integration unavailable'})}</p>
                                </div>
                                <div className="shrink-0 text-right">
                                    <p className="text-lg font-bold leading-5 tabular-nums text-slate-900">{item.available ? total : '-'}</p>
                                    <p className="mt-1 text-[10px] text-slate-500">{t('communications.notifications.recipientRecords', {defaultValue: 'recipients'})}</p>
                                </div>
                            </div>
                            {item.available ? <>
                                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="img"
                                         aria-label={`${read} ${t('communications.notifications.read')}, ${unread} ${t('communications.notifications.unread')}`}>
                                        <div className="flex h-full w-full"><span
                                            className="h-full rounded-l-full bg-emerald-500"
                                            style={{width: `${readPercent}%`}}/><span
                                            className="h-full flex-1 bg-slate-200"/></div>
                                    </div>
                                    <div
                                        className="mt-2 flex items-center justify-between gap-2 text-[11px] tabular-nums text-slate-500">
                                        <span>{read} {t('communications.notifications.read')} · {unread} {t('communications.notifications.unread')}</span>
                                        <span className="font-semibold text-slate-700">{readPercent}%</span>
                                    </div>
                                </> :
                                <p className="mt-3 rounded-lg bg-amber-50 px-2.5 py-2 text-xs font-medium text-amber-800">{t('communications.notifications.danaUnavailable', {defaultValue: 'Integration unavailable'})}</p>}
                            <span
                                className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 group-hover:text-sky-900">{t('communications.notifications.viewCategoryDetails', {defaultValue: 'View details'})}<span
                                aria-hidden="true">→</span></span>
                        </button>
                    })}
                </div>}
            </section>}
            {analytics && categoryDetail && (() => {
                const details = {
                    announcements: {
                        label: t('communications.notifications.categoryAnnouncements'),
                        data: analytics.announcements,
                        source: analytics.announcements.sourceTotal,
                        filter: 'announcement' as NotificationCategory
                    },
                    events: {
                        label: t('communications.notifications.categoryActivities'),
                        data: analytics.events,
                        source: analytics.events.sourceTotal,
                        filter: 'event' as NotificationCategory
                    },
                    dana: {
                        label: t('communications.notifications.danaBookings', {defaultValue: 'Dana Bookings'}),
                        data: analytics.dana,
                        source: null,
                        filter: 'all' as NotificationCategory
                    },
                    system: {
                        label: t('communications.notifications.categorySystem'),
                        data: analytics.system,
                        source: null,
                        filter: 'other' as NotificationCategory
                    },
                }[categoryDetail]
                const available = categoryDetail !== 'dana' || analytics.dana.integrationAvailable
                return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4"
                            onMouseDown={(event) => {
                                if (event.target === event.currentTarget) {
                                    setCategoryDetail(null);
                                    requestAnimationFrame(() => categoryDetailOpener.current?.focus())
                                }
                            }}>
                    <section role="dialog" aria-modal="true" aria-labelledby="category-detail-title"
                             className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
                        <header className="flex items-start justify-between gap-4">
                            <div><p
                                className="text-xs font-bold uppercase tracking-wide text-slate-500">{t('communications.notifications.categoryLabel', {defaultValue: 'Category'})}</p>
                                <h2 id="category-detail-title"
                                    className="mt-1 text-xl font-bold text-slate-900">{details.label}</h2></div>
                            <button type="button" autoFocus onClick={() => {
                                setCategoryDetail(null);
                                requestAnimationFrame(() => categoryDetailOpener.current?.focus())
                            }} aria-label={t('communications.notifications.closeDetails')}
                                    className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-600">
                                <X size={18}/></button>
                        </header>
                        {available ?
                            <dl className="mt-5 grid grid-cols-2 gap-3">{[[t('communications.notifications.sourceRecords', {defaultValue: 'Source records'}), details.source === null ? '-' : details.source], [t('communications.notifications.recipientRecords', {defaultValue: 'Recipient records'}), details.data.total], [t('communications.notifications.read'), details.data.read], [t('communications.notifications.unread'), details.data.unread], [t('communications.notifications.readRate', {defaultValue: 'Read rate'}), `${details.data.total ? Math.round(details.data.read / details.data.total * 100) : 0}%`]].map(([label, value]) =>
                                <div key={String(label)} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                                    <dt className="text-xs text-slate-500">{label}</dt>
                                    <dd className="mt-1 text-lg font-bold tabular-nums text-slate-900">{value}</dd>
                                </div>)}</dl> :
                            <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{t('communications.notifications.danaUnavailable', {defaultValue: 'Dana Booking notification integration is not available.'})}</p>}
                        <footer className="mt-6 flex flex-wrap justify-end gap-2">
                            <button type="button" onClick={() => {
                                if (available && categoryDetail !== 'dana') {
                                    setCategory(details.filter);
                                    setPage(1);
                                    setCategoryDetail(null);
                                    requestAnimationFrame(() => categoryDetailOpener.current?.focus())
                                }
                            }} disabled={!available || categoryDetail === 'dana'}
                                    className="min-h-10 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{t('communications.notifications.viewCategoryRecords', {defaultValue: 'View category records'})}</button>
                            <button type="button" onClick={() => {
                                setCategoryDetail(null);
                                requestAnimationFrame(() => categoryDetailOpener.current?.focus())
                            }}
                                    className="min-h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700">{t('communications.notifications.closeDetails')}</button>
                        </footer>
                    </section>
                </div>
            })()}
            <section id="notification-history"
                     className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <header
                    className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
                    <div className="min-w-0">
                        <h2 className="font-bold text-slate-900">{t('communications.notifications.recent')}</h2>
                        <p className="mt-0.5 text-xs text-slate-500">{summary?.pagination.total ?? 0} {t('communications.notifications.matchingRecords')}</p>
                    </div>
                    <button type="button" disabled={loading} onClick={() => void loadAdmin()}
                            className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50">
                        <RefreshCw size={14}/>{t('communications.notifications.refresh')}</button>
                </header>
                <details className="group border-b border-slate-100">
                    <summary
                        className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:px-5 [&::-webkit-details-marker]:hidden">
                        <Filter size={16} className="text-slate-500"/>
                        <span>{t('communications.notifications.historyFilters')}</span>
                        <span
                            className="ml-auto text-xs font-normal text-slate-500">{t('communications.notifications.filterHint', {defaultValue: 'Search and refine'})}</span>
                        <span className="ml-2 text-slate-400 transition-transform group-open:rotate-180"
                              aria-hidden="true">⌄</span>
                    </summary>
                    <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3 sm:px-5">
                        <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-6">
                            <input value={query} onChange={event => {
                                setQuery(event.target.value);
                                setPage(1)
                            }} aria-label={t('communications.notifications.search')}
                                   placeholder={t('communications.notifications.search')}
                                   className="h-10 min-h-10 w-full box-border rounded-lg border border-slate-200 bg-white px-3 text-sm xl:col-span-3"/>
                            <select aria-label={t('communications.notifications.categoryFilter')} value={category}
                                    onChange={event => {
                                        setCategory(event.target.value as NotificationCategory);
                                        setPage(1)
                                    }}
                                    className="h-10 min-h-10 w-full box-border rounded-lg border border-slate-200 bg-white px-3 text-sm">
                                <option value="all">{t('communications.notifications.categoryAll')}</option>
                                <option
                                    value="announcement">{t('communications.notifications.categoryAnnouncements')}</option>
                                <option value="event">{t('communications.notifications.categoryActivities')}</option>
                                <option value="other">{t('communications.notifications.categoryOther')}</option>
                            </select>
                            <select aria-label={t('communications.notifications.statusFilter')} value={adminStatus}
                                    onChange={event => {
                                        setAdminStatus(event.target.value);
                                        setPage(1)
                                    }}
                                    className="h-10 min-h-10 w-full box-border rounded-lg border border-slate-200 bg-white px-3 text-sm">{statusOptions.map(value =>
                                <option key={value}
                                        value={value}>{value === 'all' ? t('communications.notifications.all') : statusLabel(value as CommunicationNotification['status'])}</option>)}</select>
                            <select aria-label={t('communications.notifications.sort')} value={sort}
                                    onChange={event => {
                                        setSort(event.target.value as 'newest' | 'oldest');
                                        setPage(1)
                                    }}
                                    className="h-10 min-h-10 w-full box-border rounded-lg border border-slate-200 bg-white px-3 text-sm">
                                <option value="newest">{t('communications.notifications.newest')}</option>
                                <option value="oldest">{t('communications.notifications.oldest')}</option>
                            </select>
                        </div>
                        <div className="mt-2 grid min-w-0 grid-cols-1 items-end gap-2 sm:grid-cols-2 xl:w-1/2">
                            <label
                                className="grid min-w-0 gap-1 text-[11px] font-semibold text-slate-500">{t('communications.notifications.dateFrom')}<input
                                type="date" value={fromDate} onChange={event => {
                                setFromDate(event.target.value);
                                setPage(1)
                            }}
                                className="h-10 min-h-10 w-full min-w-0 box-border rounded-lg border border-slate-200 bg-white px-2 text-sm font-normal text-slate-800"/></label>
                            <label
                                className="grid min-w-0 gap-1 text-[11px] font-semibold text-slate-500">{t('communications.notifications.dateTo')}<input
                                type="date" value={toDate} onChange={event => {
                                setToDate(event.target.value);
                                setPage(1)
                            }}
                                className="h-10 min-h-10 w-full min-w-0 box-border rounded-lg border border-slate-200 bg-white px-2 text-sm font-normal text-slate-800"/></label>
                        </div>
                        <div className="mt-2 flex justify-end">
                            <button type="button" onClick={clearAdminFilters}
                                    className="inline-flex h-10 min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                                <RotateCcw size={14}/>{t('communications.notifications.clearFilters')}</button>
                        </div>
                    </div>
                </details>
                <div className="min-w-0">
                    {loading ? <div aria-busy="true" aria-label={t('communications.notifications.loading')}
                                    className="space-y-3 p-5">
                        <div className="h-16 animate-pulse rounded-xl bg-slate-100"/>
                        <div className="h-16 animate-pulse rounded-xl bg-slate-100"/>
                    </div> : error ?
                        <div role="status" className="p-8 text-center"><p className="text-sm text-rose-700">{error}</p>
                            <button type="button" onClick={() => void loadAdmin()}
                                    className="mt-3 font-semibold text-sky-800 underline">{t('communications.notifications.retry')}</button>
                        </div> : items.length === 0 ?
                            <div className="p-10 text-center"><BellCheck size={28} className="mx-auto text-slate-500"/>
                                <h3 className="mt-3 font-semibold text-slate-800">{t('communications.notifications.nothing')}</h3>
                                <p className="mt-1 text-sm text-slate-500">{summary?.totals.all ? t('communications.notifications.adjustFilters') : t('communications.notifications.adminEmpty')}</p>
                            </div> : <ul className="divide-y divide-slate-100">{items.map(item => {
                                const isAnnouncement = item.relatedEntityType?.startsWith('announcement');
                                const isEvent = item.relatedEntityType?.startsWith('event');
                                const TypeIcon = isAnnouncement ? Megaphone : isEvent ? CalendarDays : Bell;
                                return <li key={item.id}
                                           className="flex flex-col gap-3 p-4 transition-colors hover:bg-slate-50 sm:grid sm:grid-cols-[2.75rem_minmax(0,1fr)_auto] sm:items-start sm:gap-4 sm:px-5 sm:py-4">
                                    <span
                                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-800 sm:mt-0.5"><TypeIcon
                                        size={19}/></span>
                                    <div className="min-w-0">
                                        <div
                                            className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                                            <strong
                                                className="min-w-0 break-words font-semibold leading-5 text-slate-900">{item.title || t('communications.notifications.noTitle')}</strong>
                                            <time
                                                className="shrink-0 text-xs leading-5 text-slate-500 sm:text-right">{item.sentAt ? `${t('communications.notifications.sentLabel', {defaultValue: 'Sent'})} · ${formatDate(item.sentAt)}` : `${t('communications.notifications.createdLabel', {defaultValue: 'Created'})} · ${formatDate(item.createdAt)}`}</time>
                                        </div>
                                        <p className="mt-1 line-clamp-2 break-words text-sm leading-5 text-slate-600">{item.message}</p>
                                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                            <span
                                                className="rounded-md bg-slate-100 px-2 py-1 font-medium">{isAnnouncement ? t('communications.notifications.categoryAnnouncements') : isEvent ? t('communications.notifications.categoryActivities') : t('communications.notifications.categoryOther')}</span><span
                                            className={`rounded-full px-2.5 py-1 font-semibold ${statusTone(item.status)}`}>{statusLabel(item.status)}</span>
                                        </div>
                                    </div>
                                    <button type="button"
                                            onClick={event => selectAdminNotification(item, event.currentTarget)}
                                            className="inline-flex min-h-10 shrink-0 items-center justify-center self-start rounded-lg bg-sky-800 px-4 text-sm font-semibold text-white hover:bg-sky-900">{t('communications.notifications.viewCategoryDetails', {defaultValue: 'View details'})}</button>
                                </li>
                            })}</ul>}
                    {pager(page, pageCount, setPage)}
                </div>
                {selected &&
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-0 sm:p-5"
                         onMouseDown={event => {
                             if (event.target === event.currentTarget) closeAdminDetails()
                         }}>
                        <aside ref={adminDrawerRef} role="dialog" aria-modal="true"
                               aria-labelledby="admin-notification-title" aria-live="polite"
                               className="flex max-h-screen w-full max-w-3xl flex-col overflow-y-auto bg-white p-5 shadow-2xl sm:max-h-[90vh] sm:rounded-2xl sm:p-7">
                            {selected && <header className="flex items-start gap-4 border-b border-slate-200 pb-4">
                                <div className="min-w-0 flex-1"><p
                                    className="text-xs font-bold uppercase tracking-[.14em] text-sky-800">{t('communications.notifications.adminDetails')}</p>
                                    <h2 id="admin-notification-title"
                                        className="mt-2 break-words text-xl font-bold text-slate-900">{selected.title || t('communications.notifications.noTitle')}</h2>
                                    <p className="mt-1 text-xs text-slate-500">{selected.sentAt ? `${t('communications.notifications.sentLabel', {defaultValue: 'Sent'})} · ${formatDate(selected.sentAt)}` : `${t('communications.notifications.createdLabel', {defaultValue: 'Created'})} · ${formatDate(selected.createdAt)}`}</p>
                                    <span
                                        className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone(selected.status)}`}>{statusLabel(selected.status)}</span>
                                </div>
                                <button type="button" autoFocus onClick={closeAdminDetails}
                                        aria-label={t('communications.notifications.closeDetails')}
                                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50">
                                    <X size={18}/></button>
                            </header>}
                            {selected && <div className="min-h-0 flex-1 overflow-y-auto py-5">
                                <section><h3
                                    className="text-sm font-semibold text-slate-900">{t('communications.notifications.description', {defaultValue: 'Notification message'})}</h3>
                                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">{selected.message || t('communications.notifications.noMessage')}</p>
                                </section>
                                <dl className="mt-5 grid gap-x-6 gap-y-4 border-t border-slate-100 pt-5 text-sm sm:grid-cols-2">
                                    <div>
                                        <dt className="text-xs font-semibold text-slate-500">{t('communications.notifications.categoryLabel', {defaultValue: 'Category'})}</dt>
                                        <dd className="mt-1 text-slate-800">{selected.relatedEntityType?.startsWith('announcement') ? t('communications.notifications.categoryAnnouncements') : selected.relatedEntityType?.startsWith('event') ? t('communications.notifications.categoryActivities') : t('communications.notifications.categoryOther')}</dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs font-semibold text-slate-500">{t('announcements.audience')}</dt>
                                        <dd className="mt-1 text-slate-800">{selected.audienceType ? t(`announcements.audienceTitle.${selected.audienceType === 'all_families' ? 'temple' : selected.audienceType === 'specific_families' ? 'specific' : selected.audienceType}`) : t('communications.notifications.noSource')}{selected.audienceVillage ? ` · ${t('communications.notifications.village')}: ${selected.audienceVillage}` : ''}</dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs font-semibold text-slate-500">{t('communications.notifications.statusLabel', {defaultValue: 'Notification status'})}</dt>
                                        <dd className="mt-1 text-slate-800">{statusLabel(selected.status)}</dd>
                                    </div>
                                    <div className="sm:col-span-2">
                                        <dt className="text-xs font-semibold text-slate-500">{t('communications.notifications.source')}</dt>
                                        <dd className="mt-1 text-slate-800">{selected.relatedSourceExists && recipientReport?.source.title ? recipientReport.source.title : t('communications.notifications.noSource')}</dd>
                                    </div>
                                </dl>
                                {selected.relatedEntityType && selected.relatedEntityId && selected.relatedSourceExists &&
                                    <div className="mt-5 flex flex-wrap gap-2"><Link
                                        to={notificationDestination(selected.relatedEntityType, selected.relatedEntityId)}
                                        className="inline-flex min-h-10 items-center rounded-xl bg-sky-800 px-4 text-sm font-semibold text-white hover:bg-sky-900">{t('communications.notifications.related')}</Link>{(selected.relatedEntityType.startsWith('announcement') || selected.relatedEntityType.startsWith('event')) &&
                                        <button type="button" onClick={() => setRecipientReportOpen(open => !open)}
                                                className="inline-flex min-h-10 items-center rounded-xl border border-sky-200 px-4 text-sm font-semibold text-sky-900 hover:bg-sky-50">{t('communications.notifications.recipientReport', {defaultValue: 'View Recipient Report'})}</button>}
                                    </div>}
                                {selected && <section className="mt-5 border-t border-slate-100 pt-5"><h3
                                    className="text-sm font-bold text-slate-900">{t('communications.notifications.recipientAnalytics', {defaultValue: 'Recipient analytics'})}</h3>{recipientReport ?
                                    <div
                                        className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">{[[t('communications.notifications.totalRecipients', {defaultValue: 'Total recipients'}), recipientReport.counts.total], [t('communications.notifications.read'), recipientReport.counts.read], [t('communications.notifications.unread'), recipientReport.counts.unread], [t('communications.notifications.readRate', {defaultValue: 'Read rate'}), `${recipientReport.counts.readRate}%`]].map(([label, value]) =>
                                        <div key={String(label)}
                                             className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p
                                            className="text-xs text-slate-500">{label}</p><p
                                            className="mt-1 text-lg font-bold tabular-nums text-slate-900">{value}</p>
                                        </div>)}</div> :
                                    <p className="mt-2 text-sm text-slate-500">{recipientReportLoading ? t('communications.notifications.loading') : t('communications.notifications.analyticsUnavailable', {defaultValue: 'Recipient statistics are unavailable until a report is loaded.'})}</p>}
                                </section>}
                            </div>}
                            {selected && recipientReportOpen &&
                                <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4"><h3
                                    className="font-bold text-slate-900">{t('communications.notifications.recipientReport', {defaultValue: 'Recipient report'})}</h3>{recipientReportLoading ?
                                    <p aria-busy="true"
                                       className="mt-3 text-sm text-slate-500">{t('communications.notifications.loading')}</p> : recipientReportError ?
                                        <div role="alert" className="mt-3 text-sm text-rose-700">{recipientReportError}
                                            <button type="button" onClick={() => void loadRecipientReport()}
                                                    className="ml-2 underline">{t('communications.notifications.retry')}</button>
                                        </div> : recipientReport && <><p
                                        className="mt-2 text-sm text-slate-600">{t('communications.notifications.targetRecipients', {defaultValue: 'Target recipients'})}: {recipientReport.latestDispatchAttempt?.eligibleRecipients ?? 'Unavailable'} · {t('communications.notifications.notificationRecords', {defaultValue: 'Records'})}: {recipientReport.counts.total} · {t('communications.notifications.read')}: {recipientReport.counts.read} · {t('communications.notifications.unread')}: {recipientReport.counts.unread} · {recipientReport.counts.readRate}%</p>
                                        <div className="mt-3 grid gap-2"><input
                                            aria-label={t('communications.notifications.searchRecipients', {defaultValue: 'Search recipients'})}
                                            value={recipientSearch} onChange={event => {
                                            setRecipientSearch(event.target.value);
                                            setRecipientPage(1)
                                        }}
                                            placeholder={t('communications.notifications.searchRecipients', {defaultValue: 'Search recipient name'})}
                                            className="min-h-10 rounded-lg border px-3 text-sm"/><select
                                            value={recipientStatus} onChange={event => {
                                            setRecipientStatus(event.target.value as 'all' | 'read' | 'unread');
                                            setRecipientPage(1)
                                        }} className="min-h-10 rounded-lg border px-3 text-sm">
                                            <option
                                                value="all">{t('communications.notifications.allRecipients', {defaultValue: 'All'})}</option>
                                            <option value="read">{t('communications.notifications.read')}</option>
                                            <option value="unread">{t('communications.notifications.unread')}</option>
                                        </select></div>
                                        {recipientReport.recipients.data.length ?
                                            <ul className="mt-3 divide-y text-sm">{recipientReport.recipients.data.map((recipient, index) =>
                                                <li key={`${recipient.recipientName}-${index}`} className="py-2"><span
                                                    className="font-medium">{recipient.recipientName || 'Recipient'}</span><span
                                                    className="float-right text-slate-500">{recipient.readStatus === 'read' ? `Read · ${recipient.readAt ? formatDate(recipient.readAt) : ''}` : 'Unread'}</span>
                                                </li>)}</ul> :
                                            <p className="py-4 text-center text-sm text-slate-500">{t('communications.notifications.noRecipients', {defaultValue: 'No recipient records match.'})}</p>}{pager(recipientPage, recipientReport.recipients.pagination.pageCount, setRecipientPage)}</>}
                                </section>}
                            {selected && selected.relatedEntityId && selected.relatedSourceExists && (attemptsLoading || attempts.length > 0 || attemptsError || attemptsReload > 0) &&
                                <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><h3
                                    className="text-sm font-bold text-slate-800">{t('communications.notifications.dispatchHistory')}</h3>{attemptsLoading ?
                                    <p className="mt-3 text-sm text-slate-500">{t('communications.notifications.loading')}</p> : attemptsError ?
                                        <div role="alert" className="mt-3 text-sm text-rose-700">
                                            <p>{t('communications.notifications.loadError')}</p>
                                            <button type="button" onClick={() => {
                                                setAttemptsError(false);
                                                setAttemptsLoading(true);
                                                setAttemptsReload(value => value + 1)
                                            }}
                                                    className="mt-2 font-semibold underline">{t('communications.notifications.retry')}</button>
                                        </div> : attempts.length ?
                                            <ol className="mt-3 space-y-3">{attempts.map(attempt => <li key={attempt.id}
                                                                                                        className="border-t border-slate-100 pt-3 text-xs text-slate-600">
                                                <p className="font-semibold text-slate-800">{t('communications.notifications.attempt')} {attempt.attemptNumber} · {t('communications.notifications.attemptStatus.' + attempt.status)}</p>
                                                <p>{formatDate(attempt.startedAt)} · {attempt.eligibleRecipients} {t('communications.notifications.eligible')} · {attempt.createdNotifications} {t('communications.notifications.createdCount')} · {attempt.duplicatesSkipped} {t('communications.notifications.duplicates')}</p>{attempt.failureReason &&
                                                <p className="mt-1 break-words text-red-700">{attempt.failureReason}</p>}
                                            </li>)}</ol> :
                                            <p className="mt-3 text-sm text-slate-500">{t('communications.notifications.noAttempts')}</p>}
                                </section>}
                        </aside>
                    </div>}
            </section>
        </main>
    }

    const quickFilters = [
        {key: 'all', label: t('communications.notifications.categoryAll')},
        {key: 'unread', label: t('communications.notifications.unread')},
        {key: 'announcement', label: t('communications.notifications.categoryAnnouncements')},
        {key: 'event', label: t('communications.notifications.categoryActivities')},
        {key: 'other', label: t('communications.notifications.categoryOther')},
    ] as const

    const userDetailCategory = userDetail?.relatedEntityType?.startsWith('announcement')
        ? t('communications.notifications.categoryAnnouncements')
        : userDetail?.relatedEntityType?.startsWith('event')
            ? t('communications.notifications.categoryActivities')
            : t('communications.notifications.categoryOther')

    const userDetailModal = userDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
             onMouseDown={event => {
                 if (event.target === event.currentTarget) closeUserDetail()
             }}>
            <section ref={userDialogRef} role="dialog" aria-modal="true"
                     aria-labelledby="user-notification-detail-title"
                     className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
                <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                    <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-800"><Bell
                        size={19}/></span>
                        <div className="min-w-0">
                            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{t('communications.notifications.details')}</p>
                            <p className="mt-0.5 text-xs text-slate-500">{t('communications.notifications.receivedLabel', {defaultValue: 'Received'})} · {formatDate(userDetail.sentAt || userDetail.createdAt)}</p>
                        </div>
                    </div>
                    <button type="button" onClick={() => closeUserDetail()}
                            aria-label={t('communications.notifications.closeDetails')}
                            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                        <X size={17}/>
                    </button>
                </header>
                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
                    <div className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 to-white p-4">
                        <div className="flex flex-wrap items-center gap-2">
                        <span
                            className="inline-flex rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-800">{userDetailCategory}</span>
                            <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${isNotificationRead(userDetail) ? 'bg-emerald-50 text-emerald-800' : 'bg-sky-100 text-sky-800'}`}>
              {isNotificationRead(userDetail) ? <Check size={13}/> :
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-700"/>}
                                {isNotificationRead(userDetail) ? t('communications.notifications.read') : t('communications.notifications.unread')}
            </span>
                        </div>
                        <h2 id="user-notification-detail-title"
                            className="mt-3 break-words text-xl font-bold leading-snug text-slate-900">{userDetail.title || t('communications.notifications.noTitle')}</h2>
                    </div>
                    <section aria-label={t('communications.notifications.description', {defaultValue: 'Message'})}>
                        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">{t('communications.notifications.description', {defaultValue: 'Message'})}</h3>
                        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">{userDetail.message || t('communications.notifications.noMessage')}</p>
                    </section>
                    {userSourceUnavailable && <p role="status"
                                                 className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                        {t('communications.notifications.relatedUnavailable', {defaultValue: 'The related item is unavailable or you do not have permission to view it.'})}
                    </p>}
                </div>
                <footer className="flex flex-wrap gap-2 border-t border-slate-100 bg-white p-4">
                    {isNotificationRead(userDetail) &&
                        <button type="button" disabled={busy} onClick={() => void markUnread(userDetail)}
                                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">{t('communications.notifications.markUnread')}</button>}
                    {userSourceAvailable && userDetail.relatedEntityType && userDetail.relatedEntityId &&
                        <Link onClick={() => closeUserDetail(false)}
                              to={notificationDestination(userDetail.relatedEntityType, userDetail.relatedEntityId)}
                              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-sky-800 px-4 text-sm font-semibold text-white transition hover:bg-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2">{t('communications.notifications.related')}
                            <ChevronRight size={16}/></Link>}
                    <button type="button" onClick={() => closeUserDetail()}
                            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">{t('communications.notifications.closeDetails')}</button>
                </footer>
            </section>
        </div>
    )

    return <main className="temple-portal communications-page w-full space-y-5">
        <header
            className="flex min-w-0 flex-col items-start gap-[18px] rounded-[18px] border border-[#cce5ef] bg-gradient-to-r from-[#e8f6fc] to-[#e8fbfa] px-[14px] py-[14px] shadow-[0_2px_8px_rgba(25,80,105,0.04)] sm:flex-row sm:items-center sm:px-6 sm:py-5">
            <span
                className="grid h-[58px] w-[58px] shrink-0 place-items-center rounded-[15px] border border-[#cde8f1] bg-white text-[#087eae]"><Bell
                size={28}/></span>
            <div className="min-w-0 flex-1">
                <span
                    className="text-[11px] tracking-[1.5px] text-[#28718e]">{t('communications.notifications.eyebrow')}</span>
                <h1 className="mt-[3px] text-[clamp(23px,2vw,30px)] font-semibold leading-[1.2] tracking-[-0.4px] text-[#17384d]">{t('communications.notifications.title')}</h1>
                <p className="text-sm leading-[1.5] text-[#6c8291]">{t('communications.notifications.lead', {defaultValue: 'View messages and updates from your temple.'})}</p>
                <div role="group" aria-label={t('communications.notifications.personalSummary')}
                     className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="font-medium text-[#17384d]">{t('communications.notifications.totalMine')}: <strong
                        className="font-semibold tabular-nums">{userTotal}</strong></span>
                    <span aria-hidden="true" className="h-3 border-l border-[#c3d7e0]"/>
                    <span className="font-medium text-emerald-700">{t('communications.notifications.read')}: <strong
                        className="font-semibold tabular-nums">{Math.max(0, userTotal - userUnread)}</strong></span>
                    <span aria-hidden="true" className="h-3 border-l border-[#c3d7e0]"/>
                    <span className="font-medium text-sky-800">{t('communications.notifications.unread')}: <strong
                        className="font-semibold tabular-nums">{userUnread}</strong></span>
                </div>
            </div>
            <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
                <button type="button" disabled={loading} onClick={() => void loadUser()}
                        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50">
                    <RefreshCw size={16}/>{t('communications.notifications.refresh')}</button>
                {userUnread > 0 && <button type="button" disabled={busy} onClick={() => void markAllRead()}
                                           className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-sky-800 px-4 text-sm font-semibold text-white transition hover:bg-sky-900 disabled:opacity-50">
                    <CheckCheck size={16}/>{t('communications.notifications.markAllRead')}</button>}
            </div>
        </header>

        {alerts}
        {userDetailModal}

        <section className="grid min-w-0 gap-4">
            <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="space-y-4 border-b border-slate-100 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div><h2 className="font-bold text-slate-900">{t('communications.notifications.mine')}</h2><p
                            className="mt-1 text-sm text-slate-500">{t('communications.notifications.unreadHint')}</p>
                        </div>
                        <span
                            className="text-xs font-medium text-slate-500">{userTotal} {t('communications.notifications.matchingRecords', {defaultValue: 'notifications'})}</span>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
                        <input value={query} onChange={event => {
                            setQuery(event.target.value);
                            setUserPage(1)
                        }} aria-label={t('communications.notifications.search')}
                               placeholder={t('communications.notifications.search')}
                               className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-100"/>
                        <select aria-label={t('communications.notifications.statusFilter')} value={readFilter}
                                onChange={event => {
                                    setReadFilter(event.target.value as NotificationReadFilter);
                                    setUserPage(1)
                                }}
                                className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100">
                            <option value="all">{t('communications.notifications.all')}</option>
                            <option value="unread">{t('communications.notifications.unread')}</option>
                            <option value="read">{t('communications.notifications.read')}</option>
                        </select>
                        <select aria-label={t('communications.notifications.categoryFilter')} value={category}
                                onChange={event => {
                                    setCategory(event.target.value as NotificationCategory);
                                    setUserPage(1)
                                }}
                                className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100">
                            <option value="all">{t('communications.notifications.categoryAll')}</option>
                            <option
                                value="announcement">{t('communications.notifications.categoryAnnouncements')}</option>
                            <option value="event">{t('communications.notifications.categoryActivities')}</option>
                            <option value="other">{t('communications.notifications.categoryOther')}</option>
                        </select>
                        <select aria-label={t('communications.notifications.sort')} value={sort} onChange={event => {
                            setSort(event.target.value as 'newest' | 'oldest');
                            setUserPage(1)
                        }}
                                className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100">
                            <option value="newest">{t('communications.notifications.newest')}</option>
                            <option value="oldest">{t('communications.notifications.oldest')}</option>
                        </select>
                    </div>
                    <div role="group" aria-label={t('communications.notifications.categoryFilter')}
                         className="flex gap-2 overflow-x-auto pb-1">
                        {quickFilters.map(filter => {
                            const active = filter.key === 'all' ? readFilter === 'all' && category === 'all'
                                : filter.key === 'unread' ? readFilter === 'unread' && category === 'all'
                                    : readFilter === 'all' && category === filter.key
                            return <button key={filter.key} type="button" aria-pressed={active} onClick={() => {
                                setReadFilter(filter.key === 'unread' ? 'unread' : 'all');
                                setCategory(filter.key === 'announcement' || filter.key === 'event' || filter.key === 'other' ? filter.key : 'all');
                                setUserPage(1)
                            }}
                                           className={`min-h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition ${active ? 'border-sky-800 bg-sky-800 text-white shadow-sm' : 'border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800'}`}>{filter.label}</button>
                        })}
                    </div>
                </div>

                {loading ? <div aria-busy="true" aria-label={t('communications.notifications.loading')}
                                className="space-y-3 p-5">
                        <div className="h-20 animate-pulse rounded-xl bg-slate-100"/>
                        <div className="h-20 animate-pulse rounded-xl bg-slate-100"/>
                    </div>
                    : error ?
                        <div role="status" className="p-8 text-center"><p className="text-sm text-rose-700">{error}</p>
                            <button type="button" onClick={() => void loadUser()}
                                    className="mt-3 font-semibold text-sky-800 underline">{t('communications.notifications.retry')}</button>
                        </div>
                        : userPageItems.length === 0 ?
                            <div className="p-10 text-center"><BellCheck size={30} className="mx-auto text-sky-700"/><h3
                                className="mt-3 font-semibold text-slate-800">{t('communications.notifications.nothing')}</h3>
                                <p className="mt-1 text-sm text-slate-500">{(userTotal || query || readFilter !== 'all' || category !== 'all') ? t('communications.notifications.adjustFilters') : t('communications.notifications.empty')}</p>
                            </div>
                            : <div role="table" aria-label={t('communications.notifications.mine')} className="w-full">
                                <div role="rowgroup"
                                     className="hidden border-b border-slate-200 bg-slate-50/80 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 xl:block xl:px-5">
                                    <div role="row"
                                         className="grid grid-cols-[minmax(240px,2.2fr)_minmax(110px,.95fr)_minmax(132px,1.1fr)_minmax(100px,.85fr)_minmax(120px,.9fr)] items-center gap-4">
                                        <span
                                            role="columnheader">{t('communications.notifications.notificationColumn', {defaultValue: 'Notification'})}</span>
                                        <span role="columnheader"
                                              className="text-center">{t('communications.notifications.categoryLabel', {defaultValue: 'Category'})}</span>
                                        <span role="columnheader"
                                              className="text-center">{t('communications.notifications.receivedLabel', {defaultValue: 'Received'})}</span>
                                        <span role="columnheader"
                                              className="text-center">{t('communications.notifications.statusLabel', {defaultValue: 'Read status'})}</span>
                                        <span role="columnheader"
                                              className="text-right">{t('communications.notifications.actions', {defaultValue: 'Actions'})}</span>
                                    </div>
                                </div>
                                <div role="rowgroup" className="divide-y divide-slate-100">
                                    {userPageItems.map(item => {
                                        const isRead = isNotificationRead(item)
                                        const isAnnouncement = item.relatedEntityType?.startsWith('announcement')
                                        const isEvent = item.relatedEntityType?.startsWith('event')
                                        const CategoryIcon = isAnnouncement ? Megaphone : isEvent ? CalendarDays : Bell
                                        const categoryLabel = isAnnouncement ? t('communications.notifications.categoryAnnouncements') : isEvent ? t('communications.notifications.categoryActivities') : t('communications.notifications.categoryOther')
                                        const notificationTitle = item.title || t('communications.notifications.noTitle')
                                        return <div role="row" key={item.id}
                                                    className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 transition-colors sm:px-5 xl:min-h-[76px] xl:grid-cols-[minmax(240px,2.2fr)_minmax(110px,.95fr)_minmax(132px,1.1fr)_minmax(100px,.85fr)_minmax(120px,.9fr)] xl:gap-4 xl:py-2.5 ${!isRead ? 'bg-sky-50/40 hover:bg-sky-50' : 'bg-white hover:bg-slate-50/80'}`}>
                                            <div role="cell"
                                                 className="col-span-2 flex min-w-0 items-center gap-3 xl:col-span-1">
                                                <span
                                                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-800"><CategoryIcon
                                                    size={17}/></span>
                                                <div className="min-w-0 flex-1 text-left">
                                                    <p title={item.title || undefined}
                                                       className="truncate text-sm font-semibold leading-5 text-slate-800">{notificationTitle}</p>
                                                    <p className="mt-0.5 line-clamp-2 min-h-8 break-words text-xs leading-4 text-slate-500">{item.message}</p>
                                                    <div
                                                        className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] leading-4 text-slate-500 xl:hidden">
                                                        <span>{categoryLabel}</span><span aria-hidden="true">·</span>
                                                        <time>{t('communications.notifications.receivedLabel', {defaultValue: 'Received'})} · {formatDate(item.createdAt)}</time>
                                                    </div>
                                                </div>
                                            </div>
                                            <span role="cell"
                                                  className="hidden text-center text-xs font-medium text-slate-600 xl:block">{categoryLabel}</span>
                                            <time role="cell"
                                                  className="hidden text-center text-xs leading-5 text-slate-600 xl:block">{formatDate(item.createdAt)}</time>
                                            <span role="cell"
                                                  className="flex items-center justify-start xl:justify-center">
                        <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${isRead ? 'bg-emerald-50 text-emerald-800' : 'bg-sky-100 text-sky-800'}`}>{isRead ? t('communications.notifications.read') : t('communications.notifications.unread')}</span>
                      </span>
                                            <span role="cell" className="justify-self-end"><button type="button"
                                                                                                   aria-label={`${t('communications.notifications.viewCategoryDetails', {defaultValue: 'View details'})}: ${notificationTitle}`}
                                                                                                   disabled={userDetailBusy}
                                                                                                   onClick={event => void openUserNotification(item, event.currentTarget)}
                                                                                                   className="inline-flex min-h-9 w-28 items-center justify-center gap-1 rounded-lg bg-sky-800 px-3 text-xs font-semibold text-white transition hover:bg-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"><span>{t('communications.notifications.viewCategoryDetails', {defaultValue: 'View details'})}</span><ChevronRight
                                                size={14}/></button></span>
                                        </div>
                                    })}
                                </div>
                            </div>}
                {(query || readFilter !== 'all' || category !== 'all' || sort !== 'newest') &&
                    <div className="flex justify-end border-t border-slate-100 px-4 py-3">
                        <button type="button" onClick={() => {
                            setQuery('');
                            setReadFilter('all');
                            setCategory('all');
                            setSort('newest');
                            setUserPage(1)
                        }}
                                className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                            <RotateCcw size={14}/>{t('communications.notifications.clearFilters')}</button>
                    </div>}
                {pager(userPage, userPageCount, setUserPage)}
            </div>

        </section>
    </main>
}

export default NotificationsPage
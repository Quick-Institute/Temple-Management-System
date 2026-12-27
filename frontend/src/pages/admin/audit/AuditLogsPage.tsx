import {useCallback, useEffect, useMemo, useState} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {
    Activity,
    ArrowLeft,
    ArrowRightLeft,
    Building2,
    CheckCircle2,
    Clock,
    Download,
    Eye,
    Filter,
    Lock,
    RefreshCw,
    Search,
    ShieldAlert,
    ShieldCheck,
    UserCog,
    X,
} from 'lucide-react';
import {AppShell} from '../../../layouts/AppShell';
import TempleFooterWave from '../../../components/TempleFooterWave';
import {useAuth} from '../../../context/AuthContext';
import {useActiveTemple} from '../../../hooks/useActiveTemple';
import {usePermissions} from '../../../hooks/usePermissions';
import {adminRoutes} from '../../../routes/adminRoutes';
import {
    type ApiTempleSummary,
    isHookTempleMismatched,
    resolveScopedTempleForUser,
    type ScopedTempleInfo,
    templesApi,
} from '../../../services/api';
import {type AuditTrailRecord, fetchUnifiedAuditLogs} from '../../../services/auditLogger';
import {ApiRequestError} from '../../../services/authApi';

const ACTION_BADGE_STYLES: Record<string, string> = {
    Created: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    Reactivated: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    'Transfer Approved': 'border-sky-200 bg-sky-50 text-sky-700',
    Transferred: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    'Role Updated': 'border-purple-200 bg-accent-purple-50 text-accent-purple',
    RoleChanged: 'border-purple-200 bg-accent-purple-50 text-accent-purple',
    Updated: 'border-line bg-cream text-ink-soft',
    Deactivated: 'border-amber-200 bg-accent-gold-50 text-status-amber',
    Deleted: 'border-rose-200 bg-lotus-50 text-status-rose',
};

const TARGET_BADGE_STYLES: Record<string, string> = {
    Family: 'border-sky-200 bg-accent-blue-50 text-accent-blue',
    User: 'border-emerald-200 bg-accent-green-50 text-accent-green',
    Transfer: 'border-indigo-200 bg-sand-50 text-sage-800',
    Role: 'border-purple-200 bg-accent-purple-50 text-accent-purple',
};

function matchesActionGroup(log: AuditTrailRecord, actionFilter: string): boolean {
    if (actionFilter === 'all') return true;
    const act = (log.action || '').toLowerCase();
    if (actionFilter === 'role-appointment') {
        return (
            act.includes('role') ||
            log.targetType === 'Role' ||
            (log.targetType === 'User' && act === 'created')
        );
    }
    if (actionFilter === 'transfer') {
        return act.includes('transfer') || log.targetType === 'Transfer';
    }
    return act === actionFilter.toLowerCase();
}

function escapeCsvCell(value: unknown): string {
    const str = String(value ?? '').replace(/"/g, '""');
    return `"${str}"`;
}

export default function AuditLogsPage() {
    const {t} = useTranslation();
    const {user} = useAuth();
    const {temple: hookTemple} = useActiveTemple();
    const {can, role} = usePermissions();

    const isPlatformScope = role === 'superAdmin' || can('viewPlatformAudit');

    const [scopedTemple, setScopedTemple] = useState<ScopedTempleInfo | null>(null);
    const [templeResolved, setTempleResolved] = useState(false);
    const effectiveTempleResolved = isPlatformScope || templeResolved;

    const mismatchedHook = isHookTempleMismatched(user, hookTemple);
    const activeTemple = useMemo(
        () =>
            scopedTemple ??
            (mismatchedHook
                ? user?.templeName
                    ? {id: '', registrationId: '', name: user.templeName}
                    : null
                : hookTemple),
        [scopedTemple, mismatchedHook, user, hookTemple]
    );

    useEffect(() => {
        if (isPlatformScope) return;
        let isMounted = true;
        resolveScopedTempleForUser(user, hookTemple)
            .then((resolved) => {
                if (isMounted) setScopedTemple(resolved);
            })
            .finally(() => {
                if (isMounted) setTempleResolved(true);
            });
        return () => {
            isMounted = false;
        };
    }, [isPlatformScope, user, hookTemple]);

    const [logs, setLogs] = useState<AuditTrailRecord[]>([]);
    const [templesList, setTemplesList] = useState<ApiTempleSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [lastRefreshed, setLastRefreshed] = useState<string>('');
    /* What the server said this account may read - the trail is scoped, not filtered here. */
    const [serverScope, setServerScope] = useState<'platform' | 'temple' | null>(null);

    // Filters
    const [searchQuery, setSearchQuery] = useState('');
    const [targetTypeFilter, setTargetTypeFilter] = useState('all');
    const [actionFilter, setActionFilter] = useState('all');
    const [templeFilter, setTempleFilter] = useState('all');
    const [limit, setLimit] = useState<number>(100);
    const [currentPage, setCurrentPage] = useState<number>(1);
    const ITEMS_PER_PAGE = 10;
    const [selectedLog, setSelectedLog] = useState<AuditTrailRecord | null>(null);

    useEffect(() => {
        if (!isPlatformScope) return;
        let mounted = true;
        templesApi
            .getActiveList()
            .then((list) => {
                if (mounted && Array.isArray(list)) setTemplesList(list);
            })
            .catch(() => {
                // Optional dropdown lookup
            });
        return () => {
            mounted = false;
        };
    }, [isPlatformScope]);

    const buildQueryFilters = useCallback(() => {
        const filters: Parameters<typeof fetchUnifiedAuditLogs>[0] = {limit};
        if (!isPlatformScope) {
            if (activeTemple?.id) filters.templeId = activeTemple.id;
            if (activeTemple?.registrationId) filters.templeCode = activeTemple.registrationId;
            if (activeTemple?.name) filters.templeName = activeTemple.name;
        } else if (templeFilter !== 'all') {
            const chosen = templesList.find((item) => item.id === templeFilter);
            if (chosen) {
                filters.templeId = chosen.id;
                if (chosen.registrationId) filters.templeCode = chosen.registrationId;
                if (chosen.name) filters.templeName = chosen.name;
            }
        }
        return filters;
    }, [limit, isPlatformScope, activeTemple, templeFilter, templesList]);

    /*
     * A refusal is not an outage. The API answers 403 NOT_ALLOWED to an account that may not read
     * the trail (§10.2.7, FR-14) - the page says so in its own words instead of echoing a stack
     * trace, and the export button below stays disabled because there is nothing authorised to read.
     */
    const describeFailure = useCallback(
        (err: unknown) =>
            err instanceof ApiRequestError && (err.status === 403 || err.status === 401)
                ? t('audit.errNotAllowed', 'Your role cannot read this audit trail. A Super Administrator or the Temple Admin of the temple concerned can.')
                : err instanceof Error
                    ? err.message
                    : t('audit.errLoad', 'Unable to load audit trail records from PostgreSQL.'),
        [t],
    );

    const loadLogs = useCallback(async () => {
        if (!effectiveTempleResolved) return;
        setLoading(true);
        setErrorMsg(null);
        try {
            const data = await fetchUnifiedAuditLogs(buildQueryFilters());
            setLogs(data);
            setServerScope(data.find((row) => row.scope)?.scope ?? null);
            setLastRefreshed(
                new Date().toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', second: '2-digit'})
            );
        } catch (err) {
            setLogs([]);
            setServerScope(null);
            setErrorMsg(describeFailure(err));
        } finally {
            setLoading(false);
        }
    }, [effectiveTempleResolved, buildQueryFilters, describeFailure]);

    useEffect(() => {
        if (!effectiveTempleResolved) return;
        let isMounted = true;
        fetchUnifiedAuditLogs(buildQueryFilters())
            .then((data) => {
                if (!isMounted) return;
                setLogs(data);
                setServerScope(data.find((row) => row.scope)?.scope ?? null);
                setErrorMsg(null);
                setLastRefreshed(
                    new Date().toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', second: '2-digit'})
                );
            })
            .catch((err) => {
                if (!isMounted) return;
                setLogs([]);
                setServerScope(null);
                setErrorMsg(describeFailure(err));
            })
            .finally(() => {
                if (isMounted) setLoading(false);
            });
        return () => {
            isMounted = false;
        };
    }, [effectiveTempleResolved, buildQueryFilters, describeFailure]);

    const filteredLogs = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return logs.filter((item) => {
            if (targetTypeFilter !== 'all' && item.targetType.toLowerCase() !== targetTypeFilter.toLowerCase()) {
                return false;
            }
            if (!matchesActionGroup(item, actionFilter)) {
                return false;
            }
            if (!q) return true;
            return (
                item.id.toLowerCase().includes(q) ||
                item.adminName.toLowerCase().includes(q) ||
                item.adminRole.toLowerCase().includes(q) ||
                item.targetName.toLowerCase().includes(q) ||
                item.targetId.toLowerCase().includes(q) ||
                item.action.toLowerCase().includes(q) ||
                (item.reason || '').toLowerCase().includes(q) ||
                (item.templeName || '').toLowerCase().includes(q)
            );
        });
    }, [logs, searchQuery, targetTypeFilter, actionFilter]);

    const totalPages = Math.max(1, Math.ceil(filteredLogs.length / ITEMS_PER_PAGE));
    const safeCurrentPage = Math.min(currentPage, totalPages);
    const paginatedLogs = useMemo(() => {
        const start = (safeCurrentPage - 1) * ITEMS_PER_PAGE;
        return filteredLogs.slice(start, start + ITEMS_PER_PAGE);
    }, [filteredLogs, safeCurrentPage]);
    const pageStartItem = filteredLogs.length === 0 ? 0 : (safeCurrentPage - 1) * ITEMS_PER_PAGE + 1;
    const pageEndItem = Math.min(safeCurrentPage * ITEMS_PER_PAGE, filteredLogs.length);

    const stats = useMemo(() => {
        const total = filteredLogs.length;
        const roleAndAppointments = filteredLogs.filter((l) => matchesActionGroup(l, 'role-appointment')).length;
        const transfers = filteredLogs.filter((l) => matchesActionGroup(l, 'transfer')).length;
        const deactivations = filteredLogs.filter(
            (l) => l.action.toLowerCase() === 'deactivated' || l.action.toLowerCase() === 'deleted'
        ).length;
        return {total, roleAndAppointments, transfers, deactivations};
    }, [filteredLogs]);

    const handleExportCsv = () => {
        const headers = [
            'Audit Code',
            'Timestamp',
            'Temple Name',
            'Admin Name',
            'Admin Role',
            'Target Type',
            'Target Name',
            'Target ID',
            'Action',
            'Status',
            'Reason / Notes',
        ];
        const rows = filteredLogs.map((l) => [
            escapeCsvCell(l.id),
            escapeCsvCell(l.timestamp),
            escapeCsvCell(l.templeName || activeTemple?.name || '-'),
            escapeCsvCell(l.adminName),
            escapeCsvCell(l.adminRole),
            escapeCsvCell(l.targetType),
            escapeCsvCell(l.targetName),
            escapeCsvCell(l.targetId),
            escapeCsvCell(l.action),
            escapeCsvCell(l.statusBadge || ''),
            escapeCsvCell(l.reason || ''),
        ]);
        const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
        const blob = new Blob([csvContent], {type: 'text/csv;charset=utf-8;'});
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `temple-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const resetFilters = () => {
        setSearchQuery('');
        setTargetTypeFilter('all');
        setActionFilter('all');
        if (isPlatformScope) setTempleFilter('all');
        setCurrentPage(1);
    };

    const hasActiveFilters =
        Boolean(searchQuery) ||
        targetTypeFilter !== 'all' ||
        actionFilter !== 'all' ||
        (isPlatformScope && templeFilter !== 'all');

    const getTargetLabel = (type: string) => {
        switch (type) {
            case 'Family':
                return t('audit.target.family', 'Family');
            case 'User':
                return t('audit.target.user', 'Official');
            case 'Transfer':
                return t('audit.target.transfer', 'Transfer');
            case 'Role':
                return t('audit.target.role', 'Role');
            default:
                return type;
        }
    };

    const getActionLabel = (act: string) => {
        switch (act) {
            case 'Created':
                return t('audit.action.created', 'Created');
            case 'Updated':
                return t('audit.action.updated', 'Updated');
            case 'Deleted':
                return t('audit.action.deleted', 'Deleted');
            case 'Deactivated':
                return t('audit.action.deactivated', 'Deactivated');
            case 'Reactivated':
                return t('audit.action.reactivated', 'Reactivated');
            case 'Transferred':
                return t('audit.action.transferred', 'Transferred');
            case 'Role Updated':
            case 'RoleChanged':
                return t('audit.action.roleUpdated', 'Role Updated');
            case 'Transfer Approved':
                return t('audit.action.transferApproved', 'Transfer Approved');
            default:
                return act;
        }
    };

    const scopeBadgeText = isPlatformScope
        ? t('audit.scopePlatform', 'Platform Audit Logs')
        : activeTemple?.name || t('temple.defaultName', 'Temple Ledger');

    return (
        <AppShell footer={<TempleFooterWave/>}>
            <div className="temple-info-scope flex w-full flex-col gap-4 pb-6">
                {/* Header Band matching other sidebar modules */}
                <header className="temple-list-band">
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl select-none"
                    >
                        <div
                            className="pointer-events-none absolute inset-y-0 right-0 hidden w-[36%] overflow-hidden select-none lg:block">
                            <img
                                src="/kataragama_stupa.jpg"
                                alt=""
                                className="h-full w-full object-cover object-right"
                                style={{
                                    maskImage: 'linear-gradient(to left, black 35%, rgba(0,0,0,0.55) 62%, transparent 92%)',
                                    WebkitMaskImage:
                                        'linear-gradient(to left, black 35%, rgba(0,0,0,0.55) 62%, transparent 92%)',
                                }}
                            />
                        </div>
                    </div>

                    <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                        <div className="min-w-0">
              <span className="temple-list-eyebrow">
                <ShieldCheck size={13}/> {scopeBadgeText}
              </span>
                            {serverScope && (
                                <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white/80 px-2.5 py-0.5 text-[0.74rem] font-bold text-sky-900">
                                    <Lock size={11}/>
                                    {serverScope === 'platform'
                                        ? t('audit.serverScopePlatform', 'Every temple, granted by the server')
                                        : t('audit.serverScopeTemple', 'Only the temples you administer')}
                                </p>
                            )}
                            <h1 className="mt-3 font-temple text-[1.9rem] leading-tight font-semibold text-sage-900 sm:text-[2.2rem]">
                                {isPlatformScope
                                    ? t('audit.pageTitleSuper', 'Audit Logs & Activity Register')
                                    : t('audit.pageTitle', 'Reports & Audit Trail')}
                            </h1>
                            <p className="mt-1.5 max-w-[60ch] text-[0.98rem] leading-relaxed text-sky-900/80">
                                {t(
                                    'audit.pageSubtitle',
                                    'Track family registrations, inter-temple transfers, committee appointments, role updates, and status changes.'
                                )}
                            </p>

                            <div className="mt-4 flex flex-wrap items-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={handleExportCsv}
                                    disabled={filteredLogs.length === 0}
                                    className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl bg-sage-800 px-4 text-[0.95rem] font-bold text-white shadow-sm transition hover:-translate-y-px hover:bg-sage-700 disabled:cursor-not-allowed disabled:opacity-55"
                                >
                                    <Download size={16}/>
                                    <span>{t('audit.exportCsv', 'Export CSV')}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={loadLogs}
                                    disabled={loading}
                                    className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[#BAE6FD] bg-white/85 px-3.5 text-[0.93rem] font-semibold text-sage-900 transition hover:bg-white disabled:opacity-60"
                                >
                                    <RefreshCw size={15} className={loading ? 'animate-spin' : ''}/>
                                    <span>{t('audit.refresh', 'Refresh')}</span>
                                </button>
                                <Link
                                    to={adminRoutes.dashboard}
                                    className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-[0.95rem] font-semibold text-sky-900/80 transition hover:text-sage-900"
                                >
                                    <ArrowLeft size={15}/> {t('nav.dashboard', 'Dashboard')}
                                </Link>
                            </div>
                        </div>

                        {/* Center Lotus Quotation (Matched to Dashboard WelcomeBanner) */}
                        <div className="hidden flex-col items-center justify-center px-3 text-center xl:flex">
                            <img
                                src="/banner_lotus.svg"
                                alt=""
                                aria-hidden="true"
                                className="mb-2 h-7 w-14 object-contain"
                            />
                            <p className="font-temple text-[14px] leading-normal italic text-[#2e434d]">
                                “{t('common.heroBlessingLine1', 'May all beings be happy,')}
                                <br/>
                                {t('common.heroBlessingLine2', 'healthy and at peace.')}”
                            </p>
                            <img
                                src="/banner_lotus_divider.svg"
                                alt=""
                                aria-hidden="true"
                                className="mt-1 h-7 w-20 object-contain"
                            />
                        </div>

                        {/* KPI Stat Tiles */}
                        <div className="grid w-full flex-none grid-cols-2 gap-2.5 lg:w-[27rem]">
                            <div className="temple-list-stat">
                <span
                    className="grid h-8 w-8 flex-none place-items-center rounded-xl bg-accent-blue-50 text-accent-blue">
                  <Activity size={16} strokeWidth={1.9}/>
                </span>
                                <div className="min-w-0">
                                    <div
                                        className="font-temple text-[1.45rem] leading-none font-semibold text-sage-900">
                                        {stats.total}
                                    </div>
                                    <div className="mt-0.5 text-[0.78rem] leading-tight font-medium text-sky-900/75">
                                        {t('audit.kpi.total', 'Total Events')}
                                    </div>
                                </div>
                            </div>

                            <div className="temple-list-stat">
                <span
                    className="grid h-8 w-8 flex-none place-items-center rounded-xl bg-accent-purple-50 text-accent-purple">
                  <UserCog size={16} strokeWidth={1.9}/>
                </span>
                                <div className="min-w-0">
                                    <div
                                        className="font-temple text-[1.45rem] leading-none font-semibold text-sage-900">
                                        {stats.roleAndAppointments}
                                    </div>
                                    <div className="mt-0.5 text-[0.78rem] leading-tight font-medium text-sky-900/75">
                                        {t('audit.kpi.roles', 'Roles & Appointments')}
                                    </div>
                                </div>
                            </div>

                            <div className="temple-list-stat">
                <span
                    className="grid h-8 w-8 flex-none place-items-center rounded-xl bg-accent-green-50 text-accent-green">
                  <ArrowRightLeft size={16} strokeWidth={1.9}/>
                </span>
                                <div className="min-w-0">
                                    <div
                                        className="font-temple text-[1.45rem] leading-none font-semibold text-sage-900">
                                        {stats.transfers}
                                    </div>
                                    <div className="mt-0.5 text-[0.78rem] leading-tight font-medium text-sky-900/75">
                                        {t('audit.kpi.transfers', 'Family Transfers')}
                                    </div>
                                </div>
                            </div>

                            <div className="temple-list-stat">
                <span
                    className="grid h-8 w-8 flex-none place-items-center rounded-xl bg-accent-gold-50 text-status-amber">
                  <ShieldAlert size={16} strokeWidth={1.9}/>
                </span>
                                <div className="min-w-0">
                                    <div
                                        className="font-temple text-[1.45rem] leading-none font-semibold text-sage-900">
                                        {stats.deactivations}
                                    </div>
                                    <div className="mt-0.5 text-[0.78rem] leading-tight font-medium text-sky-900/75">
                                        {t('audit.kpi.suspensions', 'Deactivated / Deleted')}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </header>

                {/* Error Alert */}
                {errorMsg && (
                    <div
                        role="alert"
                        className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
                    >
                        <span>{errorMsg}</span>
                        <button
                            type="button"
                            onClick={loadLogs}
                            className="cursor-pointer font-bold underline hover:text-rose-950"
                        >
                            {t('common.retry', 'Retry')}
                        </button>
                    </div>
                )}

                {/* Filter & Activity Register Card */}
                <section className="section-card">
                    <div className="section-card-head flex-wrap justify-between">
                        <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-sage-50 text-sage-700">
                <Clock size={16}/>
              </span>
                            <div>
                                <h2 className="font-temple text-[1.08rem] font-semibold text-sage-900">
                                    {t('audit.tableTitle', 'Recorded Ledger Activities')}
                                </h2>
                                <p className="text-[0.78rem] text-muted">
                                    {lastRefreshed
                                        ? `${t('audit.lastSynced', 'Last synced')}: ${lastRefreshed}`
                                        : t('audit.liveHint', 'Synced from PostgreSQL audit ledger')}
                                </p>
                            </div>
                        </div>

                        <span className="badge border-sky-200 bg-sky-50 text-sage-800">
              {filteredLogs.length} {t('audit.entries', 'entries')}
            </span>
                    </div>

                    {/* Filter Toolbar */}
                    <div className="border-b border-line-soft bg-cream/60 px-4 py-3.5 sm:px-5">
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                            <div className="relative flex-1">
                                <Search
                                    size={15}
                                    className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
                                />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => {
                                        setSearchQuery(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                    placeholder={t(
                                        'audit.searchPlaceholder',
                                        'Search by admin, family/official, audit code, or reason...'
                                    )}
                                    className="field-input py-2 pr-4 pl-10 text-[0.92rem]!"
                                />
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
                                <select
                                    aria-label="Filter by category"
                                    value={targetTypeFilter}
                                    onChange={(e) => {
                                        setTargetTypeFilter(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                    className="field-input w-full cursor-pointer py-2 text-[0.9rem]! lg:w-40"
                                >
                                    <option value="all">{t('audit.filter.allTargets', 'All Categories')}</option>
                                    <option value="Family">{t('audit.filter.targetFamily', 'Families')}</option>
                                    <option value="User">{t('audit.filter.targetUser', 'Committee Users')}</option>
                                    <option value="Transfer">{t('audit.filter.targetTransfer', 'Transfers')}</option>
                                    <option value="Role">{t('audit.filter.targetRole', 'Roles')}</option>
                                </select>

                                <select
                                    aria-label="Filter by action"
                                    value={actionFilter}
                                    onChange={(e) => {
                                        setActionFilter(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                    className="field-input w-full cursor-pointer py-2 text-[0.9rem]! lg:w-48"
                                >
                                    <option value="all">{t('audit.filter.allActions', 'All Actions')}</option>
                                    <option value="role-appointment">
                                        {t('audit.filter.roleAppointment', 'Role Changes & Appointments')}
                                    </option>
                                    <option
                                        value="transfer">{t('audit.filter.transfers', 'Transfers & Approvals')}</option>
                                    <option value="Created">{t('audit.filter.created', 'Created')}</option>
                                    <option value="Updated">{t('audit.filter.updated', 'Updated')}</option>
                                    <option
                                        value="Role Updated">{t('audit.filter.roleUpdated', 'Role Updated')}</option>
                                    <option value="Transferred">{t('audit.filter.transferred', 'Transferred')}</option>
                                    <option
                                        value="Transfer Approved">{t('audit.filter.transferApproved', 'Transfer Approved')}</option>
                                    <option value="Deactivated">{t('audit.filter.deactivated', 'Deactivated')}</option>
                                    <option value="Reactivated">{t('audit.filter.reactivated', 'Reactivated')}</option>
                                    <option value="Deleted">{t('audit.filter.deleted', 'Deleted')}</option>
                                </select>

                                {isPlatformScope && (
                                    <select
                                        aria-label="Filter by temple"
                                        value={templeFilter}
                                        onChange={(e) => {
                                            setTempleFilter(e.target.value);
                                            setCurrentPage(1);
                                        }}
                                        className="field-input w-full cursor-pointer py-2 text-[0.9rem]! lg:w-52"
                                    >
                                        <option
                                            value="all">{t('audit.filter.allTemples', 'All Temples (Platform)')}</option>
                                        {templesList.map((tpl) => (
                                            <option key={tpl.id} value={tpl.id}>
                                                {tpl.name}
                                            </option>
                                        ))}
                                    </select>
                                )}

                                <select
                                    aria-label="Rows limit"
                                    value={limit}
                                    onChange={(e) => {
                                        setLimit(Number(e.target.value));
                                        setCurrentPage(1);
                                    }}
                                    className="field-input w-full cursor-pointer py-2 text-[0.9rem]! lg:w-28"
                                >
                                    <option value={50}>50 {t('audit.rows', 'rows')}</option>
                                    <option value={100}>100 {t('audit.rows', 'rows')}</option>
                                    <option value={250}>250 {t('audit.rows', 'rows')}</option>
                                </select>

                                {hasActiveFilters && (
                                    <button
                                        type="button"
                                        onClick={resetFilters}
                                        className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-line bg-white px-3 py-2 text-[0.85rem] font-semibold text-ink-soft transition hover:bg-cream"
                                    >
                                        <Filter size={13}/>
                                        <span>{t('common.clear', 'Clear')}</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {loading ? (
                        <div className="space-y-3 p-6">
                            {[1, 2, 3, 4, 5].map((n) => (
                                <div key={n} className="h-12 animate-pulse rounded-lg bg-cream-deep/60"/>
                            ))}
                        </div>
                    ) : filteredLogs.length === 0 ? (
                        <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                            <div className="grid h-12 w-12 place-items-center rounded-full bg-sage-50 text-sage-700">
                                <Clock size={22}/>
                            </div>
                            <h3 className="mt-3 font-temple text-[1.1rem] font-semibold text-sage-900">
                                {t('audit.emptyTitle', 'No matching audit logs found')}
                            </h3>
                            <p className="mt-1 max-w-md text-[0.88rem] text-ink-soft">
                                {hasActiveFilters
                                    ? t('audit.emptyFiltered', 'Try clearing or adjusting your search query and filters.')
                                    : t(
                                        'audit.emptyDefault',
                                        'Actions such as adding families, updating committee roles, or approving transfers will appear here automatically.'
                                    )}
                            </p>
                            {hasActiveFilters && (
                                <button
                                    type="button"
                                    onClick={resetFilters}
                                    className="mt-4 cursor-pointer rounded-xl bg-sage-800 px-4 py-2 text-xs font-semibold text-white hover:bg-sage-700"
                                >
                                    {t('audit.resetFilters', 'Reset Filters')}
                                </button>
                            )}
                        </div>
                    ) : (
                        <>
                            {/* Desktop Table matching .tbl tokens */}
                            <div className="table-wrap hidden md:block">
                                <table className="tbl">
                                    <thead>
                                    <tr>
                                        <th>{t('audit.col.timeCode', 'Timestamp & ID')}</th>
                                        <th>{t('audit.col.actor', 'Performed By')}</th>
                                        <th>{t('audit.col.event', 'Category & Action')}</th>
                                        <th>{t('audit.col.target', 'Target Record')}</th>
                                        {isPlatformScope && <th>{t('audit.col.temple', 'Temple')}</th>}
                                        <th>{t('audit.col.reason', 'Details / Reason')}</th>
                                        <th className="text-right">{t('common.view', 'View')}</th>
                                    </tr>
                                    </thead>
                                    <tbody>
                                    {paginatedLogs.map((log, idx) => {
                                        const actionBadge =
                                            ACTION_BADGE_STYLES[log.action] || 'border-line bg-cream text-ink-soft';
                                        const targetBadge =
                                            TARGET_BADGE_STYLES[log.targetType] || 'border-line bg-cream text-ink-soft';

                                        return (
                                            <tr key={`${log.id}-${idx}`}>
                                                <td className="align-top whitespace-nowrap">
                                                    <div className="font-semibold text-ink">{log.timestamp}</div>
                                                    <div className="mono text-[0.78rem] text-muted">{log.id}</div>
                                                </td>

                                                <td className="align-top">
                                                    <div className="font-semibold text-ink">{log.adminName}</div>
                                                    <div className="text-[0.8rem] text-muted">{log.adminRole}</div>
                                                </td>

                                                <td className="align-top whitespace-nowrap">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span
                                                            className={`badge border ${targetBadge}`}>{getTargetLabel(log.targetType)}</span>
                                                        <span
                                                            className={`badge border ${actionBadge}`}>{getActionLabel(log.action)}</span>
                                                    </div>
                                                </td>

                                                <td className="align-top">
                                                    <div className="font-semibold text-ink">{log.targetName}</div>
                                                    <div className="mono text-[0.78rem] text-muted">{log.targetId}</div>
                                                </td>

                                                {isPlatformScope && (
                                                    <td className="align-top">
                                                        <div
                                                            className="flex items-center gap-1.5 text-[0.86rem] font-medium text-ink-soft">
                                                            <Building2 size={13} className="shrink-0 text-sage-600"/>
                                                            <span>{log.templeName || '-'}</span>
                                                        </div>
                                                    </td>
                                                )}

                                                <td className="max-w-xs align-top">
                                                    <p className="line-clamp-2 text-[0.86rem] text-ink-soft">
                                                        {log.reason || '-'}
                                                    </p>
                                                </td>

                                                <td className="text-right align-top">
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedLog(log)}
                                                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1 text-[0.8rem] font-semibold text-sage-800 transition hover:border-sage-400 hover:bg-sage-50"
                                                    >
                                                        <Eye size={13}/>
                                                        <span>{t('audit.inspect', 'Inspect')}</span>
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    </tbody>
                                </table>
                            </div>

                            {/* Mobile Card View */}
                            <div className="divide-y divide-line-soft md:hidden">
                                {paginatedLogs.map((log, idx) => {
                                    const actionBadge =
                                        ACTION_BADGE_STYLES[log.action] || 'border-line bg-cream text-ink-soft';
                                    const targetBadge =
                                        TARGET_BADGE_STYLES[log.targetType] || 'border-line bg-cream text-ink-soft';

                                    return (
                                        <div key={`${log.id}-mob-${idx}`} className="space-y-2 p-4">
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <div
                                                        className="mono text-[0.78rem] font-bold text-sage-700">{log.id}</div>
                                                    <div
                                                        className="text-[0.92rem] font-semibold text-ink">{log.targetName}</div>
                                                    <div className="text-[0.8rem] text-muted">
                                                        {log.adminName} ({log.adminRole})
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedLog(log)}
                                                    className="cursor-pointer rounded-lg border border-line bg-white px-2.5 py-1 text-[0.78rem] font-semibold text-sage-800"
                                                >
                                                    {t('audit.inspect', 'Inspect')}
                                                </button>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span
                                                    className={`badge border ${targetBadge}`}>{getTargetLabel(log.targetType)}</span>
                                                <span
                                                    className={`badge border ${actionBadge}`}>{getActionLabel(log.action)}</span>
                                                <span
                                                    className="ml-auto text-[0.78rem] text-muted">{log.timestamp}</span>
                                            </div>

                                            {log.reason && <p className="text-[0.84rem] text-ink-soft">{log.reason}</p>}
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Pagination Footer */}
                            <div
                                className="flex flex-col items-center justify-between gap-3 border-t border-line-soft bg-cream/60 px-4 py-3 text-[0.82rem] text-ink-soft sm:flex-row sm:px-5">
                <span>
                  {t('audit.pagination.displaying', {
                      start: pageStartItem,
                      end: pageEndItem,
                      total: filteredLogs.length,
                      defaultValue: `Showing ${pageStartItem}-${pageEndItem} of ${filteredLogs.length} audit events`,
                  })}
                </span>
                                <div className="flex flex-wrap items-center gap-1">
                                    <button
                                        type="button"
                                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                        disabled={safeCurrentPage <= 1}
                                        className="cursor-pointer rounded-lg border border-line bg-white px-2.5 py-1 font-medium text-sage-800 transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-45"
                                    >
                                        {t('common.previous', 'Previous')}
                                    </button>
                                    {Array.from({length: totalPages}, (_, idx) => idx + 1)
                                        .filter(
                                            (pageNum) =>
                                                pageNum === 1 ||
                                                pageNum === totalPages ||
                                                Math.abs(pageNum - safeCurrentPage) <= 1
                                        )
                                        .map((pageNum, idx, visiblePages) => (
                                            <span key={pageNum} className="inline-flex items-center gap-1">
                        {idx > 0 && visiblePages[idx - 1] !== pageNum - 1 && (
                            <span className="px-1 text-muted">…</span>
                        )}
                                                <button
                                                    type="button"
                                                    onClick={() => setCurrentPage(pageNum)}
                                                    className={`cursor-pointer rounded-lg border px-2.5 py-1 font-semibold transition ${
                                                        safeCurrentPage === pageNum
                                                            ? 'border-sage-800 bg-sage-800 text-white shadow-xs'
                                                            : 'border-line bg-white text-sage-800 hover:bg-cream'
                                                    }`}
                                                >
                          {pageNum}
                        </button>
                      </span>
                                        ))}
                                    <button
                                        type="button"
                                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                        disabled={safeCurrentPage >= totalPages}
                                        className="cursor-pointer rounded-lg border border-line bg-white px-2.5 py-1 font-medium text-sage-800 transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-45"
                                    >
                                        {t('common.next', 'Next')}
                                    </button>
                                </div>
                            </div>
                        </>
                    )}
                </section>
            </div>

            {/* Audit Event Inspector Modal */}
            {selectedLog && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-sage-950/45 p-4 backdrop-blur-xs"
                    onClick={() => setSelectedLog(null)}
                >
                    <div
                        className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-paper shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div
                            className="flex items-center justify-between border-b border-line-soft bg-sage-50 px-5 py-4">
                            <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-sage-800 text-white">
                  <CheckCircle2 size={17}/>
                </span>
                                <div>
                                    <h3 className="font-temple text-[1.05rem] font-semibold text-sage-900">
                                        {t('audit.modalTitle', 'Audit Trail Record Details')}
                                    </h3>
                                    <p className="mono text-[0.78rem] text-sage-700">{selectedLog.id}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedLog(null)}
                                className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border border-line bg-white text-ink-soft hover:bg-cream"
                                aria-label="Close"
                            >
                                <X size={16}/>
                            </button>
                        </div>

                        <div className="space-y-3 p-5 text-[0.9rem]">
                            <div
                                className="grid grid-cols-2 gap-3 rounded-xl border border-line-soft bg-cream/60 p-3.5">
                                <div>
                  <span className="block text-[0.72rem] font-bold tracking-wider text-muted uppercase">
                    {t('audit.col.time', 'Timestamp')}
                  </span>
                                    <span className="mt-0.5 block font-semibold text-ink">{selectedLog.timestamp}</span>
                                </div>
                                <div>
                  <span className="block text-[0.72rem] font-bold tracking-wider text-muted uppercase">
                    {t('audit.col.event', 'Category & Action')}
                  </span>
                                    <span className="mt-0.5 block font-semibold text-ink">
                    {getTargetLabel(selectedLog.targetType)} · {getActionLabel(selectedLog.action)}
                  </span>
                                </div>
                                <div>
                  <span className="block text-[0.72rem] font-bold tracking-wider text-muted uppercase">
                    {t('audit.col.actor', 'Performed By')}
                  </span>
                                    <span className="mt-0.5 block font-semibold text-ink">{selectedLog.adminName}</span>
                                    <span className="block text-[0.8rem] text-muted">{selectedLog.adminRole}</span>
                                </div>
                                <div>
                  <span className="block text-[0.72rem] font-bold tracking-wider text-muted uppercase">
                    {t('audit.col.target', 'Target Record')}
                  </span>
                                    <span
                                        className="mt-0.5 block font-semibold text-ink">{selectedLog.targetName}</span>
                                    <span className="mono block text-[0.78rem] text-muted">{selectedLog.targetId}</span>
                                </div>
                            </div>

                            {(selectedLog.templeName || activeTemple?.name) && (
                                <div className="rounded-xl border border-line-soft bg-white px-3.5 py-2.5">
                  <span className="block text-[0.72rem] font-bold tracking-wider text-muted uppercase">
                    {t('audit.col.temple', 'Temple')}
                  </span>
                                    <span className="mt-0.5 block font-semibold text-ink">
                    {selectedLog.templeName || activeTemple?.name}
                                        {selectedLog.templeCode ? ` (${selectedLog.templeCode})` : ''}
                  </span>
                                </div>
                            )}

                            <div className="rounded-xl border border-line-soft bg-white px-3.5 py-2.5">
                <span className="block text-[0.72rem] font-bold tracking-wider text-muted uppercase">
                  {t('audit.col.reason', 'Recorded Description / Reason')}
                </span>
                                <p className="mt-1 leading-relaxed text-ink-soft">
                                    {selectedLog.reason || t('audit.noReason', 'No additional remarks provided.')}
                                </p>
                            </div>
                        </div>

                        <div className="flex justify-end border-t border-line-soft bg-cream/60 px-5 py-3">
                            <button
                                type="button"
                                onClick={() => setSelectedLog(null)}
                                className="cursor-pointer rounded-xl bg-sage-800 px-4 py-2 text-[0.86rem] font-semibold text-white hover:bg-sage-700"
                            >
                                {t('common.close', 'Close')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </AppShell>
    );
}
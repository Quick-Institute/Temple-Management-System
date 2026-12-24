import {useCallback, useEffect, useMemo, useState} from 'react';
import {Link, useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import Sidebar from '../../../components/Sidebar';
import DashboardHeader from '../../../components/temple-admin/DashboardHeader';
import TempleFooterWave, {GoldenLotusIcon} from '../../../components/TempleFooterWave.tsx';
import {
    type ApiUserRecord,
    isHookTempleMismatched,
    resolveScopedTempleForUser,
    type ScopedTempleInfo,
    templesApi,
    usersApi,
} from '../../../services/api.ts';
import {useAuth} from '../../../context/AuthContext';
import {useActiveTemple} from '../../../hooks/useActiveTemple';
import {useRailCollapsed} from '../../../hooks/useRailCollapsed'
import {recordAuditAction} from '../../../services/auditLogger';
import {updateSessionUsers} from '../../../utils/sessionCache';
import {INITIAL_ROSTER, type UserOfficial} from '../../../data/seed';
import AddSuperAdminModal from '../../../components/super-admin/AddSuperAdminModal';

export default function UsersRolesPage() {
    /* The rail folds like the shell's: same hook, same stored choice, so this screen keeps the control. */
    const {collapsed: railCollapsed, toggle: toggleRail} = useRailCollapsed()
    const navigate = useNavigate();
    const {t} = useTranslation();
    const {user} = useAuth();
    const {temple: hookTemple} = useActiveTemple();
    const [scopedTemple, setScopedTemple] = useState<ScopedTempleInfo | null>(null);
    const [templeResolved, setTempleResolved] = useState(false);
    const mismatchedHook = isHookTempleMismatched(user, hookTemple);
    const temple = useMemo(
        () =>
            scopedTemple ??
            (mismatchedHook
                ? (user?.templeName ? {id: '', registrationId: '', name: user.templeName} : null)
                : hookTemple),
        [scopedTemple, mismatchedHook, user, hookTemple]
    );

    useEffect(() => {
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
    }, [user, hookTemple]);

    const [dbChiefIncumbent, setDbChiefIncumbent] = useState<string>('');
    const currentTempleCode = temple?.registrationId || temple?.id || '-';
    const currentTempleName = temple?.name || t('temple.defaultName', 'Temple');
    const currentChiefIncumbent = dbChiefIncumbent || temple?.chiefIncumbent || t('common.chiefIncumbent', 'Chief Incumbent');
    const currentIssueDateLabel = new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
    const currentSealYear = String(new Date().getFullYear());

    const getUserDeactivateReasonLabel = (reason?: string) => {
        switch (reason) {
            case 'Term Completed / Routine Committee Rotation':
                return t('users.deactivateModal.reasonTerm', 'Term Completed / Routine Committee Rotation');
            case 'Voluntary Resignation Requested':
                return t('users.deactivateModal.reasonResign', 'Voluntary Resignation Requested');
            case 'Relocation / Transferred from Parish':
                return t('users.deactivateModal.reasonRelocation', 'Relocation / Transferred from Parish');
            case 'Temporary Leave of Absence':
                return t('users.deactivateModal.reasonLeave', 'Temporary Leave of Absence');
            case 'Disciplinary / Governance Review':
                return t('users.deactivateModal.reasonDisciplinary', 'Disciplinary / Governance Review');
            case 'Other Administrative Decision':
                return t('users.deactivateModal.reasonOther', 'Other Administrative Decision');
            default:
                return reason || t('users.details.defaultDeactivateReason', 'Administrative rotation / term completed');
        }
    };

    const getCommitteeLabel = (committee?: string) => {
        switch (committee) {
            case 'Dayaka Sabhawa':
                return t('users.committee.dayaka', 'Dayaka Sabhawa');
            case 'Event or Programme Committee':
                return t('users.committee.event', 'Event or Programme Committee');
            case 'Education & Youth Committee':
                return t('users.committee.education', 'Education & Youth Committee');
            case 'Finance & Development Board':
                return t('users.committee.finance', 'Finance & Development Board');
            default:
                return committee || t('users.committee.dayaka', 'Dayaka Sabhawa');
        }
    };

    const getDesignationLabel = (designation?: string) => {
        switch (designation) {
            case 'President':
                return t('users.designation.president', 'President');
            case 'Vice-President':
                return t('users.designation.vicePresident', 'Vice-President');
            case 'Secretary':
                return t('users.designation.secretary', 'Secretary');
            case 'Assistant Secretary':
                return t('users.designation.assistantSecretary', 'Assistant Secretary');
            case 'Treasurer':
                return t('users.designation.treasurer', 'Treasurer');
            case 'Committee Member':
                return t('users.designation.member', 'Committee Member');
            default:
                return designation || t('users.designation.member', 'Committee Member');
        }
    };
    /* uuid ids are too long for a label; the first block is enough to tell two officials apart. */
    const referenceOf = (id: number | string) => `USR-${String(id).slice(0, 8).toUpperCase()}`;

    const [users, setUsers] = useState<UserOfficial[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    /* Only a Super Administrator may create another one, so the option is theirs alone. */
    const isSuperAdminSession = user?.role === 'superAdmin';
    const [isAddSuperAdminOpen, setIsAddSuperAdminOpen] = useState(false);

    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    useEffect(() => {
        const handleToggle = () => setMobileMenuOpen((prev) => !prev);
        window.addEventListener('toggle-temple-sidebar', handleToggle);
        return () => window.removeEventListener('toggle-temple-sidebar', handleToggle);
    }, []);

    // Fetch real-time users from PostgreSQL Backend API (FR-08, FR-09) strictly scoped to active temple
    useEffect(() => {
        if (!templeResolved && mismatchedHook) return;
        let isMounted = true;
        /*
         * The platform administrator's roster is the whole system - every temple's staff plus the
         * system accounts. Scoping it to the selected temple showed one temple's people (and, on a
         * temple with no staff, only the Super Administrator row), which is what made every roster
         * look like it was run by the system administrator.
         */
        const queryParams = user?.role === 'superAdmin'
            ? {}
            : {
                templeCode: temple?.registrationId || undefined,
                templeName: temple?.name || undefined,
                templeId: temple?.id || undefined,
            };
        usersApi.getAll(queryParams)
            .then((res) => {
                if (isMounted) {
                    const rows = Array.isArray(res.data) ? res.data : [];
                    const mapped: UserOfficial[] = rows.map((u: ApiUserRecord) => ({
                        id: u.id,
                        firstName: u.firstName || '',
                        lastName: u.lastName || '',
                        name: u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim(),
                        alias: u.alias || '',
                        email: u.email,
                        phone: u.phone || '',
                        nic: u.nic || 'Verified NIC (SL)',
                        committeeName: u.committeeName || 'Dayaka Sabhawa',
                        designation: u.designation || 'Committee Member',
                        role: u.role || 'official',
                        /* A system account belongs to no temple, so it gets its own wording and no temple code. */
                        roleDisplay: u.role === 'super-admin'
                            ? 'Super Administrator'
                            : (u.designation || 'Committee Member'),
                        roleSubtitle: u.role === 'super-admin'
                            ? 'System-wide access • All temples'
                            : `${u.committeeName || 'Dayaka Sabhawa'} • ${u.templeName || currentTempleName}`,
                        templeName: u.templeName || (u.role === 'super-admin' ? '' : currentTempleName),
                        templeCode: u.templeCode || (u.role === 'super-admin' ? '' : currentTempleCode),
                        status: ((u.status as string) || 'active') as 'active' | 'deactivated' | 'permanent',
                        isPermanent: Boolean(u.isPermanent),
                        avatar: u.avatar || 'U',
                        avatarBg: u.avatarBg || 'bg-emerald-100',
                        avatarColor: u.avatarColor || 'text-emerald-800',
                        deactivateReason: u.deactivateReason,
                        deactivateNotes: u.deactivateNotes,
                        deactivatedAt: u.deactivatedAt,
                        permFamily: u.permFamily !== false,
                        permDana: u.permDana !== false,
                        permNotices: u.permNotices !== false,
                        permFinance: Boolean(u.permFinance),
                    }));
                    setUsers(mapped);
                    updateSessionUsers(mapped as unknown as Record<string, unknown>[]);
                }
            })
            .catch((err) => {
                console.warn('Backend users API offline, using seed data fallback:', err);
                if (isMounted) setUsers(INITIAL_ROSTER);
            })
            .finally(() => {
                if (isMounted) setIsLoading(false);
            });
        templesApi.getActiveList()
            .then((apiTemples) => {
                const curName = (temple?.name || '').trim().toLowerCase();
                const curCode = (temple?.registrationId || temple?.id || '').trim().toLowerCase();
                const match = apiTemples.find((item) => {
                    const candName = (item.name || '').trim().toLowerCase();
                    const candCode = (item.registrationId || item.id || '').trim().toLowerCase();
                    return Boolean((curCode && candCode && curCode === candCode) || (curName && candName && curName === candName));
                });
                const lookupId = match?.id || temple?.id;
                if (!lookupId) return;
                return templesApi.getById(lookupId).then((res) => {
                    if (isMounted) setDbChiefIncumbent(res.temple?.chiefIncumbent || '');
                });
            })
            .catch(() => {
                if (isMounted) setDbChiefIncumbent('');
            });

        return () => {
            isMounted = false;
        };
    }, [templeResolved, mismatchedHook, temple?.registrationId, temple?.name, temple?.id, currentTempleName, currentTempleCode, user?.role]);

    const [searchQuery, setSearchQuery] = useState("");
    const [committeeFilter, setCommitteeFilter] = useState("all");
    const [statusFilter, setStatusFilter] = useState("all");
    const [currentPage, setCurrentPage] = useState(1);
    const ITEMS_PER_PAGE = 8;

    // Modals state
    const [isPermissionsOpen, setIsPermissionsOpen] = useState(false);
    const [isDetailsOpen, setIsDetailsOpen] = useState(false);
    const [isEditUserOpen, setIsEditUserOpen] = useState(false);
    const [editingUser, setEditingUser] = useState<UserOfficial | null>(null);
    const [isDeleteUserOpen, setIsDeleteUserOpen] = useState(false);
    const [deletingUser, setDeletingUser] = useState<UserOfficial | null>(null);
    const [isDeactivateUserOpen, setIsDeactivateUserOpen] = useState(false);
    const [deactivatingUser, setDeactivatingUser] = useState<UserOfficial | null>(null);
    const [deactivateReason, setDeactivateReason] = useState('');
    const [deactivateNotes, setDeactivateNotes] = useState('');
    const [deactivateNotifyEmail, setDeactivateNotifyEmail] = useState(true);
    const [deactivateAcknowledged, setDeactivateAcknowledged] = useState(false);
    const [deactivateErrors, setDeactivateErrors] = useState<{ reason?: string; notes?: string; ack?: string }>({});
    const [selectedUserForPerms, setSelectedUserForPerms] = useState<UserOfficial | null>(null);
    const [modalPerms, setModalPerms] = useState({permFamily: true, permDana: true, permNotices: true});
    const [selectedUserForDetails, setSelectedUserForDetails] = useState<UserOfficial | null>(null);
    const [notificationMsg, setNotificationMsg] = useState<{ type: string; title: string; desc: string } | null>(null);

    // Official Devotee ID Card Print Modal State
    const [isUserCardModalOpen, setIsUserCardModalOpen] = useState(false);
    const [selectedUserForCard, setSelectedUserForCard] = useState<UserOfficial | null>(null);

    const handleOpenUserCard = (user: UserOfficial) => {
        setSelectedUserForCard(user);
        setIsUserCardModalOpen(true);
    };

    /*
     * Multi-tenancy check: does this row belong to the temple the screen is working on?
     *
     * A Super Administrator has no temple but still belongs on this screen. An empty code or name on
     * either side is not a match - `'' === ''` would otherwise pull in every row whose temple is
     * unknown, which is what an unregistered temple's staff looks like.
     */
    const isTempleUser = useCallback((u: UserOfficial) => {
        if (u.role === 'super-admin' || !temple) return true;
        const curName = (temple.name || '').trim().toLowerCase();
        const curCode = (temple.registrationId || '').trim().toLowerCase();
        const uName = (u.templeName || '').trim().toLowerCase();
        const uCode = (u.templeCode || '').trim().toLowerCase();
        return (curCode !== '' && curCode === uCode) || (curName !== '' && curName === uName);
    }, [temple]);

    // Filtered Users
    const filteredUsers = useMemo(() => {
        return users.filter((u) => {
            if (!isTempleUser(u)) return false;

            const q = searchQuery.toLowerCase().trim();
            const matchesSearch =
                !q ||
                u.name.toLowerCase().includes(q) ||
                (u.firstName && u.firstName.toLowerCase().includes(q)) ||
                (u.lastName && u.lastName.toLowerCase().includes(q)) ||
                (u.templeName && u.templeName.toLowerCase().includes(q)) ||
                (u.templeCode && u.templeCode.toLowerCase().includes(q)) ||
                (u.committeeName && u.committeeName.toLowerCase().includes(q)) ||
                (u.designation && u.designation.toLowerCase().includes(q)) ||
                u.email.toLowerCase().includes(q) ||
                u.phone.includes(q);

            const matchesCommittee =
                committeeFilter === "all" ||
                u.committeeName === committeeFilter ||
                (committeeFilter === "other" && u.committeeName !== "Dayaka Sabhawa" && u.committeeName !== "Event or Programme Committee");

            const matchesStatus =
                statusFilter === "all" ||
                (statusFilter === "active" && (u.status === "active" || u.status === "permanent")) ||
                (statusFilter === "deactivated" && u.status === "deactivated");

            return matchesSearch && matchesCommittee && matchesStatus;
        });
    }, [users, searchQuery, committeeFilter, statusFilter, isTempleUser]);

    const templeUsersCount = useMemo(() => users.filter(isTempleUser).length, [users, isTempleUser]);
    const totalUserPages = Math.max(1, Math.ceil(filteredUsers.length / ITEMS_PER_PAGE));
    const safeCurrentPage = Math.min(currentPage, totalUserPages);
    const paginatedUsers = useMemo(() => {
        const start = (safeCurrentPage - 1) * ITEMS_PER_PAGE;
        return filteredUsers.slice(start, start + ITEMS_PER_PAGE);
    }, [filteredUsers, safeCurrentPage]);
    const pageStartItem = filteredUsers.length === 0 ? 0 : (safeCurrentPage - 1) * ITEMS_PER_PAGE + 1;
    const pageEndItem = Math.min(safeCurrentPage * ITEMS_PER_PAGE, filteredUsers.length);

    // CSV Export Handler
    const exportUsersToCSV = () => {
        const targetList = filteredUsers.length > 0 ? filteredUsers : users.filter(isTempleUser);
        const headers = ['ID', 'Full Name', 'Designation', 'Committee', 'Email', 'Phone', 'NIC', 'Status'];
        const rows = targetList.map((u) => [
            referenceOf(u.id),
            `"${(u.name || `${u.firstName || ''} ${u.lastName || ''}`).replace(/"/g, '""')}"`,
            `"${(u.designation || '').replace(/"/g, '""')}"`,
            `"${(u.committeeName || '').replace(/"/g, '""')}"`,
            u.email || '',
            `"${u.phone || ''}"`,
            `"${u.nic || ''}"`,
            u.status || 'active'
        ]);

        const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
        const encodedUri = encodeURI(csvContent);
        const exportFilename = `Temple_Officials_Registry_${new Date().getFullYear()}.csv`;
        const link = document.createElement('a');
        link.setAttribute('href', encodedUri);
        link.setAttribute('download', exportFilename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        setNotificationMsg({
            type: 'success',
            title: t('users.toast.exportTitle', 'Registry Exported'),
            desc: t('users.toast.exportDesc', {
                count: targetList.length,
                filename: exportFilename,
                defaultValue: `Exported ${targetList.length} official devotee records to ${exportFilename}.`,
            }),
        });
        setTimeout(() => setNotificationMsg(null), 4000);
    };

    // Deactivate & Reactivate Actions with Reason Support
    const handleOpenDeactivateUser = (user: UserOfficial) => {
        if (user.isPermanent) {
            setNotificationMsg({
                type: 'warning',
                title: t('users.toast.protectedTitle', 'Protected Monastic Record'),
                desc: t('users.alert.permanentDeactivate', 'Permanent Monastic Head records cannot be deactivated.'),
            });
            setTimeout(() => setNotificationMsg(null), 4000);
            return;
        }
        setDeactivatingUser(user);
        setDeactivateReason('');
        setDeactivateNotes('');
        setDeactivateNotifyEmail(true);
        setDeactivateAcknowledged(false);
        setDeactivateErrors({});
        setIsDeactivateUserOpen(true);
    };

    const handleConfirmDeactivateUser = async () => {
        if (!deactivatingUser) return;

        // Strict Required Validations for Deactivation
        const errors: { reason?: string; notes?: string; ack?: string } = {};
        if (!deactivateReason || !deactivateReason.trim()) {
            errors.reason = t('users.deactivateModal.errReason', 'Please select a primary reason for deactivating this official account.');
        }
        if (!deactivateNotes || deactivateNotes.trim().length < 5) {
            errors.notes = t('users.deactivateModal.errNotes', 'Administrative notes / clergy minute reference is required (minimum 5 characters).');
        }
        if (!deactivateAcknowledged) {
            errors.ack = t('users.deactivateModal.errAck', 'You must confirm that this deactivation has been authorized by the Committee / Chief Incumbent.');
        }

        if (Object.keys(errors).length > 0) {
            setDeactivateErrors(errors);
            return;
        }

        try {
            // Call Backend API Deactivate (FR-16)
            await usersApi.updateStatus(deactivatingUser.id, {
                status: 'deactivated',
                deactivateReason,
                deactivateNotes: deactivateNotes.trim(),
            });

            const updatedUsers = users.map((u) => {
                if (u.id === deactivatingUser.id) {
                    return {
                        ...u,
                        status: 'deactivated' as const,
                        deactivateReason: deactivateReason,
                        deactivateNotes: deactivateNotes.trim(),
                        deactivatedAt: new Date().toISOString()
                    };
                }
                return u;
            });

            setUsers(updatedUsers);
            updateSessionUsers(updatedUsers as unknown as Record<string, unknown>[]);

            // Record into Audit Trail
            recordAuditAction({
                targetType: 'User',
                targetName: deactivatingUser.name,
                targetId: referenceOf(deactivatingUser.id),
                action: 'Deactivated',
                reason: `${deactivateReason} ${deactivateNotes ? `• ${deactivateNotes.trim()}` : ''}`,
                statusBadge: 'deactivated',
            });

            if (selectedUserForDetails && selectedUserForDetails.id === deactivatingUser.id) {
                setSelectedUserForDetails((prev) => (prev ? {
                    ...prev,
                    status: 'deactivated',
                    deactivateReason: deactivateReason,
                    deactivateNotes: deactivateNotes.trim(),
                    deactivatedAt: new Date().toISOString()
                } : null));
            }

            setIsDeactivateUserOpen(false);
            setNotificationMsg({
                type: 'warning',
                title: t('users.toast.deactivateTitle', 'User Account Deactivated'),
                desc: t('users.toast.deactivateDesc', {
                    name: deactivatingUser.name,
                    reason: getUserDeactivateReasonLabel(deactivateReason),
                    defaultValue: `${deactivatingUser.name} has been suspended. Reason: "${deactivateReason}". Recorded in ledger audit trail.`,
                }),
            });
            setTimeout(() => setNotificationMsg(null), 5000);
        } catch (err) {
            const reason = err instanceof Error ? err.message : 'Unable to deactivate official account';
            setNotificationMsg({
                type: 'error',
                title: t('users.toast.deactivateErrorTitle', 'Failed to Deactivate User'),
                desc: reason,
            });
            setTimeout(() => setNotificationMsg(null), 5500);
        }
    };

    const handleReactivateUser = async (user: UserOfficial) => {
        try {
            // Call Backend API Reactivate (FR-16)
            await usersApi.updateStatus(user.id, {
                status: 'active',
                deactivateReason: undefined,
                deactivateNotes: undefined,
            });

            const updatedUsers = users.map((u) => {
                if (u.id === user.id) {
                    return {
                        ...u,
                        status: 'active' as const,
                        deactivateReason: undefined,
                        deactivateNotes: undefined,
                        deactivatedAt: undefined
                    };
                }
                return u;
            });

            setUsers(updatedUsers);
            updateSessionUsers(updatedUsers as unknown as Record<string, unknown>[]);

            // Record into Audit Trail
            recordAuditAction({
                targetType: 'User',
                targetName: user.name,
                targetId: referenceOf(user.id),
                action: 'Reactivated',
                reason: 'Official account restored to active committee duties',
                statusBadge: 'active',
            });

            if (selectedUserForDetails && selectedUserForDetails.id === user.id) {
                setSelectedUserForDetails((prev) => (prev ? {
                    ...prev,
                    status: 'active',
                    deactivateReason: undefined,
                    deactivateNotes: undefined,
                    deactivatedAt: undefined
                } : null));
            }

            setNotificationMsg({
                type: 'success',
                title: t('users.toast.reactivateTitle', 'User Account Reactivated'),
                desc: t('users.toast.reactivateDesc', {
                    name: user.name,
                    defaultValue: `${user.name} has been restored with full active committee privileges.`,
                }),
            });
            setTimeout(() => setNotificationMsg(null), 4500);
        } catch (err) {
            const reason = err instanceof Error ? err.message : 'Unable to reactivate official account';
            setNotificationMsg({
                type: 'error',
                title: t('users.toast.reactivateErrorTitle', 'Failed to Reactivate User'),
                desc: reason,
            });
            setTimeout(() => setNotificationMsg(null), 5500);
        }
    };

    const handleOpenPermissions = (user: UserOfficial) => {
        setSelectedUserForPerms(user);
        setModalPerms({
            permFamily: user.permFamily !== false,
            permDana: user.permDana !== false,
            permNotices: user.permNotices !== false,
        });
        setIsPermissionsOpen(true);
    };

    const handleSaveRolePermissions = async () => {
        if (!selectedUserForPerms) return;
        try {
            await usersApi.update(selectedUserForPerms.id, {
                permFamily: modalPerms.permFamily,
                permDana: modalPerms.permDana,
                permNotices: modalPerms.permNotices,
            });
            setUsers((prev) =>
                prev.map((u) =>
                    u.id === selectedUserForPerms.id
                        ? {
                            ...u,
                            permFamily: modalPerms.permFamily,
                            permDana: modalPerms.permDana,
                            permNotices: modalPerms.permNotices,
                        }
                        : u
                )
            );
            setNotificationMsg({
                type: 'success',
                title: t('users.toast.permsTitle', 'Permissions Saved'),
                desc: t('users.toast.permsDesc', {
                    name: selectedUserForPerms.name,
                    defaultValue: `Delegated privileges for ${selectedUserForPerms.name} updated in the database.`,
                }),
            });
        } catch (err: unknown) {
            console.error('Failed to update permissions in DB:', err);
        } finally {
            setIsPermissionsOpen(false);
        }
    };

    const handleOpenDetails = (user: UserOfficial) => {
        setSelectedUserForDetails(user);
        setIsDetailsOpen(true);
    };

    // Edit User Handlers - Navigates to Dedicated Full Edit Page
    const handleOpenEditUser = (user: UserOfficial) => {
        navigate(`/users/edit/${user.id}`);
    };

    const handleSaveEditUser = (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingUser) return;

        const updatedName = editingUser.name || `${editingUser.firstName || ''} ${editingUser.lastName || ''}`.trim();
        const initials = `${(editingUser.firstName?.[0] || '')}${(editingUser.lastName?.[0] || '')}`.toUpperCase() || editingUser.avatar || 'U';

        const originalUser = users.find((u) => u.id === editingUser.id);
        const finalized: UserOfficial = {
            ...editingUser,
            name: updatedName,
            avatar: editingUser.avatar || initials
        };

        if (originalUser && originalUser.status !== 'deactivated' && finalized.status === 'deactivated') {
            finalized.deactivatedAt = new Date().toISOString();
        } else if (originalUser && originalUser.status === 'deactivated' && finalized.status === 'active') {
            finalized.deactivateReason = undefined;
            finalized.deactivateNotes = undefined;
            finalized.deactivatedAt = undefined;
        }

        const updatedUsers = users.map((u) => (u.id === finalized.id ? finalized : u));
        setUsers(updatedUsers);
        updateSessionUsers(updatedUsers as unknown as Record<string, unknown>[]);

        if (selectedUserForDetails && selectedUserForDetails.id === finalized.id) {
            setSelectedUserForDetails(finalized);
        }

        // Persist edits to PostgreSQL Backend API
        usersApi.update(finalized.id, {
            firstName: finalized.firstName,
            lastName: finalized.lastName,
            email: finalized.email,
            phone: finalized.phone,
            nic: finalized.nic,
            committeeName: finalized.committeeName,
            designation: finalized.designation,
            role: finalized.role,
            permFamily: finalized.permFamily,
            permDana: finalized.permDana,
            permNotices: finalized.permNotices,
            permFinance: finalized.permFinance,
        })
            .then(() => {
                if (originalUser && originalUser.status !== finalized.status) {
                    return usersApi.updateStatus(finalized.id, {
                        status: finalized.status,
                        deactivateReason: finalized.deactivateReason,
                        deactivateNotes: finalized.deactivateNotes,
                    });
                }
            })
            .catch(console.error);

        setIsEditUserOpen(false);
        setNotificationMsg({
            type: 'success',
            title: t('users.toast.editTitle', 'User Profile Updated'),
            desc: t('users.toast.editDesc', {
                name: finalized.name,
                defaultValue: `Official record for ${finalized.name} updated successfully.`,
            }),
        });
        setTimeout(() => setNotificationMsg(null), 4000);
    };

    // Delete User Handlers
    const handleOpenDeleteUser = (user) => {
        setDeletingUser(user);
        setIsDeleteUserOpen(true);
    };

    const handleConfirmDeleteUser = async () => {
        if (!deletingUser) return;

        if (deletingUser.isPermanent) {
            setNotificationMsg({
                type: 'warning',
                title: t('users.toast.protectedTitle', 'Protected Monastic Record'),
                desc: t('users.alert.permanentDelete', 'Permanent Monastic Head records cannot be deleted.'),
            });
            setTimeout(() => setNotificationMsg(null), 4000);
            setIsDeleteUserOpen(false);
            return;
        }

        try {
            // Call Backend API Delete (FR-08, FR-14)
            await usersApi.delete(deletingUser.id);

            const updatedUsers = users.filter((u) => u.id !== deletingUser.id);
            setUsers(updatedUsers);
            updateSessionUsers(updatedUsers as unknown as Record<string, unknown>[]);

            // Record into Audit Trail
            recordAuditAction({
                targetType: 'User',
                targetName: deletingUser.name,
                targetId: referenceOf(deletingUser.id),
                action: 'Deleted',
                reason: 'Official account permanently removed from temple ledger by admin',
                statusBadge: 'deleted',
            });

            if (selectedUserForDetails && selectedUserForDetails.id === deletingUser.id) {
                setIsDetailsOpen(false);
                setSelectedUserForDetails(null);
            }

            setIsDeleteUserOpen(false);
            setNotificationMsg({
                type: 'warning',
                title: t('users.toast.deleteTitle', 'User Account Deleted'),
                desc: t('users.toast.deleteDesc', {
                    name: deletingUser.name,
                    defaultValue: `${deletingUser.name} has been permanently removed from the ledger.`,
                }),
            });
            setTimeout(() => setNotificationMsg(null), 4500);
        } catch (err) {
            const reason = err instanceof Error ? err.message : 'Unable to delete official account';
            setIsDeleteUserOpen(false);
            setNotificationMsg({
                type: 'error',
                title: t('users.toast.deleteErrorTitle', 'Failed to Delete User'),
                desc: reason,
            });
            setTimeout(() => setNotificationMsg(null), 5000);
        }
    };


    return (
        <div className="temple-portal flex h-auto min-h-screen w-full overflow-visible bg-[#F0F8FF] text-[#0F172A]">

            {/* ============ SHARED SACRED TEMPLE SIDEBAR (DESKTOP) ============ */}
            <div className="sticky top-0 hidden lg:block h-dvh shrink-0 self-start z-30">
                <Sidebar collapsed={railCollapsed} onToggleCollapse={toggleRail}/>
            </div>

            {/* ============ MOBILE SIDEBAR DRAWER ============ */}
            {mobileMenuOpen && (
                <div className="fixed inset-0 z-50 lg:hidden">
                    <div className="absolute inset-0 bg-sage-950/50 backdrop-blur-xs"
                         onClick={() => setMobileMenuOpen(false)}/>
                    <Sidebar isMobile mobileOpen onNavigate={() => setMobileMenuOpen(false)}
                             onClose={() => setMobileMenuOpen(false)}/>
                </div>
            )}

            {/* ============ SCROLLABLE MAIN CONTENT AREA ============ */}
            <div className="flex-1 flex flex-col h-auto min-w-0 overflow-visible">

                {/* Dashboard Sacred Top Header */}
                <DashboardHeader onMenuClick={() => setMobileMenuOpen(true)}/>

                {/* Users & Roles Main Content Body (Matched to Dashboard Width & Styling) */}
                <main className="flex-1 p-3 sm:p-5 lg:p-7 space-y-3.5 sm:space-y-5 w-full">

                    {/* ======================================================== */}
                    {/* SECTION 1: SERENE TEMPLE SKY BLUE HERO BANNER            */}
                    {/* ======================================================== */}
                    <section
                        className="relative overflow-hidden rounded-2xl border border-[#BAE6FD] shadow-[0_4px_20px_rgba(2,132,199,0.08)] bg-gradient-to-r from-[#D0E8F9] via-[#E4F2FD] to-[#D5EDFD] min-h-[160px] sm:min-h-[185px] flex items-center justify-between px-5 sm:px-8 lg:px-9 py-5 sm:py-6 select-text animate-fade-up">
                        {/* Stupa Panoramic Image on right seamlessly fading into sky blue */}
                        <div
                            className="absolute right-0 top-0 bottom-0 w-[48%] pointer-events-none select-none overflow-hidden">
                            <img
                                src="/kataragama_stupa.jpg"
                                alt="Sacred Stupa"
                                className="w-full h-full object-cover object-right"
                                style={{
                                    maskImage: 'linear-gradient(to left, black 40%, rgba(0,0,0,0.6) 65%, transparent 95%)',
                                    WebkitMaskImage: 'linear-gradient(to left, black 40%, rgba(0,0,0,0.6) 65%, transparent 95%)'
                                }}
                            />
                        </div>

                        {/* Left Content Column */}
                        <div className="relative z-10 flex flex-col max-w-xl">
              <span className="text-[12px] sm:text-[13px] font-medium text-sky-800 leading-none mb-1">
                {t('users.title', 'User & Role Management')},
              </span>
                            <h1 className="font-serif text-[22px] sm:text-[27px] font-bold text-[#0C4A6E] tracking-tight leading-tight">
                                {currentTempleName}!
                            </h1>
                            <div className="flex items-center gap-2 mt-1.5 mb-2 flex-wrap">
                                <div
                                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0C4A6E]">
                                    <span
                                        className="material-symbols-outlined text-[15px] text-[#0284C7]">location_on</span>
                                    <span>{temple?.address || 'Sri Lanka'}</span>
                                </div>
                                <span
                                    className="px-2.5 py-0.5 rounded-md text-[10.5px] font-bold bg-[#BAE6FD]/70 text-[#0369A1] border border-sky-300/60 shadow-2xs">
                  {t('common.templeAdmin', 'Temple Admin')}
                </span>
                            </div>
                            <p className="text-[12px] sm:text-[13px] text-sky-900/80 font-normal leading-relaxed">
                                {t('common.heroTagline', 'Together we preserve our heritage and serve the community.')}
                            </p>
                        </div>

                        {/* Center Sacred Verse */}
                        <div
                            className="relative z-10 hidden sm:flex flex-col items-center justify-center text-center px-4 max-w-[260px] mx-auto flex-shrink-0 select-text">
                            <img
                                src="/banner_lotus.svg"
                                alt=""
                                aria-hidden="true"
                                className="mb-2 h-7 w-14 object-contain"
                            />
                            <p className="font-serif italic font-normal text-[14px] text-[#2e434d] leading-normal">
                                “{t('common.heroBlessingLine1', 'May all beings be happy,')}<br/>{t('common.heroBlessingLine2', 'healthy and at peace.')}”
                            </p>
                            <img
                                src="/banner_lotus_divider.svg"
                                alt=""
                                aria-hidden="true"
                                className="mt-1 h-7 w-20 object-contain"
                            />
                        </div>

                        {/* Right Spacer to preserve the visual space for the White Stupa */}
                        <div className="hidden lg:block w-[28%] xl:w-[32%] flex-shrink-0 pointer-events-none"
                             aria-hidden="true"/>
                    </section>


                    {/* ======================================================== */}
                    {/* SECTION 2: FIVE STAT KPI CARDS (PROFESSIONAL PALETTE)    */}
                    {/* ======================================================== */}
                    <section
                        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3 animate-fade-up delay-1">
                        {/* 1. Total Registered (Sky Blue) */}
                        <div
                            className="bg-white rounded-xl p-2.5 sm:p-3.5 border border-[#EDECE8] shadow-[0_2px_8px_rgba(0,0,0,0.02)] flex items-center justify-between hover:shadow-md hover:border-sky-300 transition-all">
                            <div className="flex items-center gap-2 sm:gap-2.5">
                                <div
                                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-[#E0F2FE] text-[#0284C7] shadow-2xs flex-shrink-0">
                                    <span
                                        className="material-symbols-outlined text-[17px] sm:text-[20px]">manage_accounts</span>
                                </div>
                                <div>
                                    <div
                                        className="text-[10px] sm:text-[11.5px] text-gray-500 font-medium">{t('users.kpi.total', 'Total Officials')}</div>
                                    <div
                                        className="text-[17px] sm:text-[22px] font-bold text-gray-900 leading-tight mt-0.5">{users.filter(isTempleUser).length}</div>
                                    <div
                                        className="text-[9.5px] sm:text-[10.5px] text-[#16A34A] font-semibold flex items-center gap-0.5 mt-0.5">
                                        <span>{t('users.kpi.activeCount', {
                                            count: users.filter(u => isTempleUser(u) && (u.status === 'active' || u.status === 'permanent')).length,
                                            defaultValue: `↑ ${users.filter(u => isTempleUser(u) && (u.status === 'active' || u.status === 'permanent')).length} active`
                                        })}</span>
                                    </div>
                                </div>
                            </div>
                            <span
                                className="material-symbols-outlined text-sky-400 text-[17px] hidden sm:block">chevron_right</span>
                        </div>

                        {/* 2. Dayaka Sabhawa (Mint Green) */}
                        <div
                            className="bg-white rounded-xl p-2.5 sm:p-3.5 border border-[#EDECE8] shadow-[0_2px_8px_rgba(0,0,0,0.02)] flex items-center justify-between hover:shadow-md hover:border-sky-300 transition-all">
                            <div className="flex items-center gap-2 sm:gap-2.5">
                                <div
                                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-[#DCFCE7] text-[#16A34A] shadow-2xs flex-shrink-0">
                                    <span className="material-symbols-outlined text-[17px] sm:text-[20px]">groups</span>
                                </div>
                                <div>
                                    <div
                                        className="text-[10px] sm:text-[11.5px] text-gray-500 font-medium">{t('users.kpi.dayaka', 'Dayaka Sabhawa')}</div>
                                    <div
                                        className="text-[17px] sm:text-[22px] font-bold text-gray-900 leading-tight mt-0.5">
                                        {users.filter(u => isTempleUser(u) && u.committeeName === 'Dayaka Sabhawa').length}
                                    </div>
                                    <div
                                        className="text-[9.5px] sm:text-[10.5px] text-[#16A34A] font-semibold flex items-center gap-0.5 mt-0.5">
                                        <span>{t('users.kpi.execBoard', 'Executive Board')}</span>
                                    </div>
                                </div>
                            </div>
                            <span
                                className="material-symbols-outlined text-emerald-400 text-[17px] hidden sm:block">chevron_right</span>
                        </div>

                        {/* 3. Event Committee (Warm Honey Amber) */}
                        <div
                            className="bg-white rounded-xl p-2.5 sm:p-3.5 border border-[#EDECE8] shadow-[0_2px_8px_rgba(0,0,0,0.02)] flex items-center justify-between hover:shadow-md hover:border-amber-300 transition-all">
                            <div className="flex items-center gap-2 sm:gap-2.5">
                                <div
                                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-[#FEF3C7] text-[#D97706] shadow-2xs flex-shrink-0">
                                    <span
                                        className="material-symbols-outlined text-[17px] sm:text-[20px]">event_seat</span>
                                </div>
                                <div>
                                    <div
                                        className="text-[10px] sm:text-[11.5px] text-gray-500 font-medium">{t('users.kpi.event', 'Event Committee')}</div>
                                    <div
                                        className="text-[17px] sm:text-[22px] font-bold text-gray-900 leading-tight mt-0.5">
                                        {users.filter(u => isTempleUser(u) && u.committeeName === 'Event or Programme Committee').length}
                                    </div>
                                    <div
                                        className="text-[9.5px] sm:text-[10.5px] text-[#16A34A] font-semibold flex items-center gap-0.5 mt-0.5">
                                        <span>{t('users.kpi.coordinating', 'Coordinating')}</span>
                                    </div>
                                </div>
                            </div>
                            <span
                                className="material-symbols-outlined text-amber-400 text-[17px] hidden sm:block">chevron_right</span>
                        </div>

                        {/* 4. Active Credentials (Soft Lilac / Purple) */}
                        <div
                            className="bg-white rounded-xl p-2.5 sm:p-3.5 border border-[#EDECE8] shadow-[0_2px_8px_rgba(0,0,0,0.02)] flex items-center justify-between hover:shadow-md hover:border-purple-300 transition-all">
                            <div className="flex items-center gap-2 sm:gap-2.5">
                                <div
                                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-[#F3E8FF] text-[#9333EA] shadow-2xs flex-shrink-0">
                                    <span
                                        className="material-symbols-outlined text-[17px] sm:text-[20px]">verified_user</span>
                                </div>
                                <div>
                                    <div
                                        className="text-[10px] sm:text-[11.5px] text-gray-500 font-medium">{t('users.kpi.roles', 'Active Logins')}</div>
                                    <div
                                        className="text-[17px] sm:text-[22px] font-bold text-gray-900 leading-tight mt-0.5">
                                        {users.filter(u => isTempleUser(u) && (u.status === 'active' || u.status === 'permanent')).length}
                                    </div>
                                    <div
                                        className="text-[9.5px] sm:text-[10.5px] text-[#16A34A] font-semibold flex items-center gap-0.5 mt-0.5">
                                        <span>{t('users.kpi.verifiedLogins', 'Verified Logins')}</span>
                                    </div>
                                </div>
                            </div>
                            <span
                                className="material-symbols-outlined text-purple-400 text-[17px] hidden sm:block">chevron_right</span>
                        </div>

                        {/* 5. Deactivated (Soft Rose Pink) */}
                        <div
                            className="bg-white rounded-xl p-2.5 sm:p-3.5 border border-[#EDECE8] shadow-[0_2px_8px_rgba(0,0,0,0.02)] flex items-center justify-between hover:shadow-md hover:border-rose-300 transition-all col-span-2 sm:col-span-1">
                            <div className="flex items-center gap-2 sm:gap-2.5">
                                <div
                                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-[#FFE4E6] text-[#E11D48] shadow-2xs flex-shrink-0">
                                    <span
                                        className="material-symbols-outlined text-[17px] sm:text-[20px]">person_off</span>
                                </div>
                                <div>
                                    <div
                                        className="text-[10px] sm:text-[11.5px] text-gray-500 font-medium">{t('families.kpi.deactivated', 'Deactivated')}</div>
                                    <div
                                        className="text-[17px] sm:text-[22px] font-bold text-gray-900 leading-tight mt-0.5">
                                        {users.filter(u => isTempleUser(u) && u.status === 'deactivated').length}
                                    </div>
                                    <div
                                        className="text-[9.5px] sm:text-[10.5px] text-rose-600 font-semibold flex items-center gap-0.5 mt-0.5">
                                        <span>{t('users.kpi.revokedAccess', 'Revoked Access')}</span>
                                    </div>
                                </div>
                            </div>
                            <span
                                className="material-symbols-outlined text-rose-400 text-[17px] hidden sm:block">chevron_right</span>
                        </div>
                    </section>

                    {/* Filter Bar */}
                    <div
                        className="card p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 animate-fade-up delay-1 bg-white border border-sky-100">
                        <div className="flex flex-1 items-center gap-3 max-w-2xl">
                            <div className="relative w-full">
                                <span
                                    className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] pointer-events-none text-sky-500">search</span>
                                <input
                                    type="search"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="w-full pl-10 pr-4 py-2.5 rounded-xl text-[13.5px] focus:outline-none transition-all bg-[#F0F9FF] border border-[#BAE6FD] text-[#0C4A6E] focus:ring-2 focus:ring-sky-500/20"
                                    placeholder={t('users.searchPlaceholder', 'Search by Devotee Name, Temple Code, Committee, Designation, or Contact...')}
                                />
                            </div>
                            <div className="relative flex-shrink-0 w-52">
                                <select
                                    value={committeeFilter}
                                    onChange={(e) => setCommitteeFilter(e.target.value)}
                                    className="w-full appearance-none pl-3.5 pr-8 py-2.5 rounded-xl text-[13.5px] focus:outline-none cursor-pointer bg-white border border-sky-200 text-[#0C4A6E] focus:ring-2 focus:ring-sky-500/20"
                                >
                                    <option value="all">{t('users.filter.allCommittees', 'All Committees')}</option>
                                    <option value="Dayaka Sabhawa">{t('users.kpi.dayaka', 'Dayaka Sabhawa')}</option>
                                    <option
                                        value="Event or Programme Committee">{t('users.kpi.event', 'Event or Programme Committee')}</option>
                                    <option
                                        value="other">{t('users.filter.otherCommittees', 'Other Committees')}</option>
                                </select>
                                <span
                                    className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-[18px] pointer-events-none text-sky-500">expand_more</span>
                            </div>
                            <div className="relative flex-shrink-0 w-36">
                                <select
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value)}
                                    className="w-full appearance-none pl-3.5 pr-8 py-2.5 rounded-xl text-[13.5px] focus:outline-none cursor-pointer bg-white border border-sky-200 text-[#0C4A6E] focus:ring-2 focus:ring-sky-500/20"
                                >
                                    <option value="all">{t('families.filter.allStatus', 'All Status')}</option>
                                    <option value="active">{t('families.filter.active', 'Active Only')}</option>
                                    <option
                                        value="deactivated">{t('families.filter.deactivated', 'Deactivated')}</option>
                                </select>
                                <span
                                    className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-[18px] pointer-events-none text-sky-500">expand_more</span>
                            </div>
                        </div>
                        <div className="flex items-center gap-2.5 flex-shrink-0 self-end md:self-auto">
                            <span
                                className="text-[12px] font-medium text-sky-700 hidden sm:inline">{t('users.filter.officialsListed', {
                                count: filteredUsers.length,
                                defaultValue: `${filteredUsers.length} Officials Listed`
                            })}</span>
                            <button
                                type="button"
                                onClick={exportUsersToCSV}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-[12.5px] font-semibold transition-all hover:bg-sky-50 bg-white text-sky-800 border border-sky-200 shadow-2xs"
                                title={t('families.btn.exportTitle', 'Download CSV spreadsheet')}
                            >
                                <span
                                    className="material-symbols-outlined text-[17px] text-[#0284C7]">file_download</span>
                                <span>{t('families.btn.exportCsv', 'Export CSV')}</span>
                            </button>
                            <Link
                                to="/add-user"
                                className="px-4 py-2.5 rounded-xl text-[13px] font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] flex items-center gap-2 shadow-sm transition-all border border-[#38BDF8]/50 shadow-sky-600/30"
                            >
                                <span className="material-symbols-outlined text-[18px] text-white">person_add</span>
                                <span>+ {t('users.addUser', 'Add User')}</span>
                            </Link>
                            {isSuperAdminSession && (
                                <button
                                    type="button"
                                    onClick={() => setIsAddSuperAdminOpen(true)}
                                    title={t('superAdmin.add.tooltip', 'Create another system-wide Super Administrator')}
                                    className="px-4 py-2.5 rounded-xl text-[13px] font-semibold text-[#0C4A6E] bg-white border border-sky-300 hover:bg-sky-50 flex items-center gap-2 shadow-2xs transition-all"
                                >
                                    <span
                                        className="material-symbols-outlined text-[18px] text-[#0284C7]">verified_user</span>
                                    <span>+ {t('superAdmin.add.button', 'Super Admin')}</span>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Users Table Card */}
                    <div className="card overflow-hidden flex flex-col animate-fade-up delay-2 border border-sky-100">
                        <div className="p-4 flex items-center justify-between border-b bg-[#F0F9FF] border-sky-100">
                            <div className="flex items-center gap-2">
                                <span className="material-symbols-outlined text-[22px] text-[#0284C7]">badge</span>
                                <h2 className="text-[15px] font-semibold text-[#0C4A6E]">{t('users.tab.officials', 'Registered Governance & Committee Officials')}</h2>
                                <span
                                    className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-sky-100 text-sky-800 border border-sky-200">
                  {t('users.table.recordedCount', {
                      count: filteredUsers.length,
                      defaultValue: `${filteredUsers.length} Recorded`
                  })}
                </span>
                            </div>
                            <div className="flex items-center gap-3">
                                <div className="flex items-center gap-2 text-[11px] text-sky-700">
                                    <span className="w-2 h-2 rounded-full bg-[#0284C7] inline-block"></span>
                                    <span>{t('users.table.ledgerSynced', 'Committee Ledger Synced')}</span>
                                </div>
                            </div>
                        </div>

                        {/* Desktop Table View (Hidden on mobile) */}
                        <div className="hidden md:block overflow-x-auto w-full">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                <tr className="bg-slate-50 text-slate-700 text-[11.5px] font-bold uppercase tracking-wider border-b border-slate-200">
                                    <th className="py-3.5 px-4 font-bold">{t('users.table.official', 'User Details')}</th>
                                    <th className="py-3.5 px-4 font-bold">{t('users.table.committee', 'Committee & Designation')}</th>
                                    <th className="py-3.5 px-4 font-bold">{t('users.table.contact', 'Contact Phone')}</th>
                                    <th className="py-3.5 px-4 font-bold">{t('users.table.status', 'Status')}</th>
                                    <th className="py-3.5 px-4 font-bold text-right">{t('users.table.actions', 'Actions')}</th>
                                </tr>
                                </thead>
                                <tbody className="divide-y text-[14px] border-slate-100">
                                {isLoading ? (
                                    Array.from({length: 5}).map((_, idx) => (
                                        <tr key={`users-skel-${idx}`} className="animate-pulse bg-white">
                                            <td className="py-4 px-4">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-10 h-10 rounded-full bg-slate-200 flex-shrink-0"/>
                                                    <div className="space-y-1.5">
                                                        <div className="h-4 w-32 bg-slate-200 rounded"/>
                                                        <div className="h-3 w-20 bg-slate-100 rounded"/>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="py-4 px-4">
                                                <div className="space-y-1.5">
                                                    <div className="h-5 w-28 bg-slate-200 rounded-full"/>
                                                    <div className="h-3.5 w-24 bg-slate-100 rounded"/>
                                                </div>
                                            </td>
                                            <td className="py-4 px-4">
                                                <div className="h-4 w-28 bg-slate-200 rounded"/>
                                            </td>
                                            <td className="py-4 px-4">
                                                <div className="h-6 w-20 bg-slate-200 rounded-full"/>
                                            </td>
                                            <td className="py-4 px-4 text-right">
                                                <div className="inline-flex gap-1.5">
                                                    <div className="h-8 w-8 bg-slate-200 rounded-lg"/>
                                                    <div className="h-8 w-8 bg-slate-200 rounded-lg"/>
                                                    <div className="h-8 w-16 bg-slate-200 rounded-lg"/>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <>
                                        {paginatedUsers.map((u) => {
                                            const isDeactivated = u.status === "deactivated";
                                            return (
                                                <tr key={u.id}
                                                    className={`hover:bg-sky-50/40 transition-colors ${isDeactivated ? 'bg-slate-50/60' : ''}`}>

                                                    {/* 1. User First & Last Name */}
                                                    <td className="py-4 px-4 align-top">
                                                        <div className="flex items-center gap-3">
                                                            <div
                                                                className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 text-[14px] font-bold shadow-sm"
                                                                style={{
                                                                    background: u.avatarBg || '#E0F2FE',
                                                                    color: u.avatarColor || '#0369A1'
                                                                }}
                                                            >
                                                                {u.avatar}
                                                            </div>
                                                            <div className="flex flex-col min-w-0">
                              <span
                                  className={`text-[14px] font-bold truncate ${isDeactivated ? 'line-through text-slate-400' : 'text-[#0F172A]'}`}>
                                {u.name}
                              </span>
                                                                <span className="text-[12px] text-slate-500">
                                {u.alias ? `"${u.alias}"` : `${u.firstName || ''} ${u.lastName || ''}`}
                              </span>
                                                            </div>
                                                        </div>
                                                    </td>

                                                    {/* 2. Committee Name & Designation */}
                                                    <td className="py-4 px-4 align-top">
                                                        <div className="flex flex-col gap-1 items-start">
                            <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold border ${u.committeeName === 'Dayaka Sabhawa'
                                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                                    : u.committeeName === 'Event or Programme Committee'
                                        ? 'bg-sky-50 text-sky-700 border-sky-200'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}>
                              <span className="material-symbols-outlined text-[13px]">groups</span>
                                {getCommitteeLabel(u.committeeName)}
                            </span>
                                                            <span className="text-[13px] font-semibold text-[#0F172A]">
                              {getDesignationLabel(u.designation || u.roleDisplay)}
                            </span>
                                                        </div>
                                                    </td>

                                                    {/* 3. Contact Phone */}
                                                    <td className="py-4 px-4 align-top">
                                                        <div
                                                            className={`flex flex-col text-[12px] space-y-0.5 ${isDeactivated ? 'opacity-60' : ''}`}>
                            <span
                                className="font-mono text-[#0F172A] text-[13px] flex items-center gap-1.5 font-semibold">
                              <span className="material-symbols-outlined text-[16px] text-[#0284C7]">call</span>
                                {u.phone}
                            </span>
                                                            <span className="text-[11px] text-slate-500">
                              {t('users.table.primaryContact', 'Primary Contact')}
                            </span>
                                                        </div>
                                                    </td>

                                                    {/* 4. Status */}
                                                    <td className="py-4 px-4 align-top">
                                                        {u.status === 'permanent' || u.status === 'active' ? (
                                                            <span
                                                                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                                {u.status === 'permanent' ? t('common.permanent', 'Permanent') : t('common.active', 'Active')}
                            </span>
                                                        ) : (
                                                            <span
                                                                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              <span
                                  className="w-1.5 h-1.5 rounded-full bg-rose-500"></span> {t('common.deactivated', 'Deactivated')}
                            </span>
                                                        )}
                                                    </td>

                                                    {/* 5. Operational Actions */}
                                                    <td className="py-4 px-4 align-top text-right whitespace-nowrap">
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            {/* View All Details Button */}
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenDetails(u)}
                                                                className="p-1.5 rounded-lg transition-colors hover:bg-sky-100 text-[#0284C7] bg-sky-50 border border-sky-200 shadow-2xs cursor-pointer"
                                                                title={t('users.table.viewDetailsTitle', 'View All Details')}
                                                            >
                                                                <span
                                                                    className="material-symbols-outlined text-[18px]">visibility</span>
                                                            </button>

                                                            {/* Edit User Button */}
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenEditUser(u)}
                                                                className="p-1.5 rounded-lg transition-colors hover:bg-slate-100 text-slate-700 bg-white border border-slate-200 shadow-2xs cursor-pointer"
                                                                title={t('users.table.editProfileTitle', 'Edit User Profile')}
                                                            >
                                                                <span
                                                                    className="material-symbols-outlined text-[18px]">edit</span>
                                                            </button>

                                                            {/* Edit Delegated Permissions Button */}
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenPermissions(u)}
                                                                className="p-1.5 rounded-lg transition-colors hover:bg-amber-100 text-amber-700 bg-amber-50 border border-amber-200 shadow-2xs cursor-pointer"
                                                                title={t('users.table.editPermsTitle', 'Edit Delegated Permissions')}
                                                            >
                                                                <span
                                                                    className="material-symbols-outlined text-[18px]">shield_person</span>
                                                            </button>

                                                            {!u.isPermanent && (
                                                                <>
                                                                    {u.status === 'active' ? (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleOpenDeactivateUser(u)}
                                                                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 shadow-2xs flex items-center gap-1 cursor-pointer"
                                                                            title={t('users.table.deactivateReasonTitle', 'Deactivate Account with Reason')}
                                                                        >
                                                                            <span
                                                                                className="material-symbols-outlined text-[13px]">person_off</span>
                                                                            <span>{t('common.deactivate', 'Deactivate')}</span>
                                                                        </button>
                                                                    ) : (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleReactivateUser(u)}
                                                                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200 shadow-2xs flex items-center gap-1 cursor-pointer"
                                                                            title={t('users.table.reactivateTitle', 'Reactivate Account')}
                                                                        >
                                                                            <span
                                                                                className="material-symbols-outlined text-[13px]">check_circle</span>
                                                                            <span>{t('common.reactivate', 'Reactivate')}</span>
                                                                        </button>
                                                                    )}

                                                                    {/* Delete User Button */}
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleOpenDeleteUser(u)}
                                                                        className="p-1.5 rounded-lg transition-colors hover:bg-red-100 text-[#B91C1C] bg-[#FEE2E2] border border-red-200/80"
                                                                        title={t('users.table.deleteTitle', 'Delete User Record')}
                                                                    >
                                                                        <span
                                                                            className="material-symbols-outlined text-[18px]">delete</span>
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {filteredUsers.length === 0 && (
                                            <tr>
                                                <td colSpan={5} className="py-8 text-center text-sm text-[#6B7280]">
                                                    {t('users.table.noMatchDesktop', 'No committee officials match the selected search or filter criteria.')}
                                                </td>
                                            </tr>
                                        )}
                                    </>
                                )}
                                </tbody>
                            </table>
                        </div>

                        {/* Mobile Cards View (Hidden on desktop, shown on mobile) */}
                        <div className="block md:hidden p-2.5 sm:p-4 bg-[#F0F9FF] space-y-2.5">
                            {isLoading ? (
                                Array.from({length: 3}).map((_, idx) => (
                                    <div key={`users-mskel-${idx}`}
                                         className="bg-white rounded-2xl p-4 border border-sky-100 shadow-xs animate-pulse space-y-3">
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-10 h-10 rounded-full bg-slate-200 flex-shrink-0"/>
                                            <div className="flex-1 space-y-1.5">
                                                <div className="h-4 w-32 bg-slate-200 rounded"/>
                                                <div className="h-3 w-20 bg-slate-100 rounded"/>
                                            </div>
                                        </div>
                                        <div className="h-3 w-44 bg-slate-100 rounded"/>
                                    </div>
                                ))
                            ) : filteredUsers.length === 0 ? (
                                // Mobile Rich Empty State
                                <div
                                    className="py-12 px-4 text-center bg-white rounded-2xl border border-sky-100 shadow-xs space-y-3.5">
                                    <div
                                        className="w-16 h-16 rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-center text-[#0284C7] mx-auto shadow-xs">
                                        <span className="material-symbols-outlined text-[32px]">person_search</span>
                                    </div>
                                    <div>
                                        <h4 className="text-[15px] font-bold text-slate-800">{t('users.table.noOfficialsTitle', 'No Committee Officials Found')}</h4>
                                        <p className="text-[12px] text-slate-500 mt-1 max-w-xs mx-auto leading-relaxed">
                                            {searchQuery
                                                ? t('users.table.noOfficialsSearch', {
                                                    query: searchQuery,
                                                    defaultValue: `No records matching "${searchQuery}".`
                                                })
                                                : t('users.table.noOfficialsFilter', 'No records match your active search filters.')}
                                        </p>
                                    </div>
                                    <div className="flex flex-col gap-2 pt-1 max-w-xs mx-auto">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSearchQuery('');
                                                setCommitteeFilter('all');
                                                setStatusFilter('all');
                                            }}
                                            className="w-full py-2 px-4 rounded-xl text-xs font-semibold bg-white border border-sky-200 text-[#0284C7] hover:bg-sky-50 transition-all cursor-pointer"
                                        >
                                            {t('common.resetAllFilters', 'Reset All Filters')}
                                        </button>
                                        <Link
                                            to="/users-roles/add"
                                            className="w-full py-2 px-4 rounded-xl text-xs font-bold bg-[#0284C7] hover:bg-[#0369A1] text-white transition-all shadow-sm cursor-pointer text-center"
                                        >
                                            {t('users.table.registerOfficialBtn', '+ Register Official')}
                                        </Link>
                                    </div>
                                </div>
                            ) : (
                                paginatedUsers.map((u) => {
                                    const isDeactivated = u.status === 'deactivated';
                                    return (
                                        <div
                                            key={u.id}
                                            className={`bg-white rounded-2xl p-3 sm:p-3.5 border border-[#E8E6DF] shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:border-[#0284C7]/50 transition-all ${isDeactivated ? 'opacity-75 bg-gray-50/70' : ''
                                            }`}
                                        >
                                            {/* Card Top: Avatar, Name, ID, Status */}
                                            <div className="flex items-start justify-between gap-2.5">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <div
                                                        className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-[14px] shadow-sm flex-shrink-0"
                                                        style={{
                                                            background: u.avatarBg || '#E0F2FE',
                                                            color: u.avatarColor || '#0369A1'
                                                        }}
                                                    >
                                                        {u.avatar}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenDetails(u)}
                                                            className={`text-left text-[14px] font-bold truncate block leading-tight ${isDeactivated ? 'line-through text-slate-400' : 'text-[#0F172A] hover:text-[#0284C7]'
                                                            }`}
                                                        >
                                                            {u.name}
                                                        </button>
                                                        <div className="flex items-center gap-1.5 mt-0.5">
                              <span
                                  className="font-mono text-[9.5px] font-bold text-sky-800 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200">
                                {u.id}
                              </span>
                                                            <span className="text-[11.5px] text-slate-500 truncate">
                                {u.alias ? `"${u.alias}"` : `${u.firstName || ''} ${u.lastName || ''}`}
                              </span>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Status Badge */}
                                                <div className="flex-shrink-0">
                                                    {u.status === 'permanent' || u.status === 'active' ? (
                                                        <span
                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                            {u.status === 'permanent' ? t('common.permanent', 'Permanent') : t('common.active', 'Active')}
                            </span>
                                                    ) : (
                                                        <span
                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                                            {t('common.deactivated', 'Deactivated')}
                            </span>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Committee & Designation Strip */}
                                            <div
                                                className="mt-2.5 pt-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${u.committeeName === 'Dayaka Sabhawa'
                                  ? 'bg-purple-50 text-purple-700 border-purple-200'
                                  : u.committeeName === 'Event or Programme Committee'
                                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                          >
                            <span className="material-symbols-outlined text-[12px]">groups</span>
                            <span>{getCommitteeLabel(u.committeeName)}</span>
                          </span>
                                                    <span
                                                        className="text-[11.5px] font-semibold text-[#0F172A] truncate">
                            {getDesignationLabel(u.designation || u.roleDisplay)}
                          </span>
                                                </div>

                                                <div
                                                    className="flex items-center gap-1 font-mono text-[11px] text-[#0C4A6E]">
                                                    <span
                                                        className="material-symbols-outlined text-[13px] text-[#0284C7] shrink-0">call</span>
                                                    <span className="font-semibold select-all">
                            {u.phone}
                          </span>
                                                </div>
                                            </div>

                                            {/* Action Buttons (Responsive Architecture like FamiliesPage) */}
                                            <div className="mt-2.5 pt-2 border-t border-gray-100 flex flex-col gap-1.5">
                                                {/* Row 1: Primary Action & Quick Edit */}
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenDetails(u)}
                                                        className="flex-1 py-1.5 px-3 rounded-lg text-[11.5px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap shadow-sky-600/30"
                                                    >
                                                        <span
                                                            className="material-symbols-outlined text-[15px] text-white">visibility</span>
                                                        <span>{t('common.viewDetails', 'View Details')}</span>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenEditUser(u)}
                                                        className="py-1.5 px-3 rounded-lg text-[11px] font-semibold bg-amber-50 hover:bg-amber-100 text-[#92400E] border border-amber-200/80 flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                                        title={t('users.table.editProfileTitle', 'Edit User Profile')}
                                                    >
                                                        <span
                                                            className="material-symbols-outlined text-[14px]">edit</span>
                                                        <span>{t('common.edit', 'Edit')}</span>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenPermissions(u)}
                                                        className="py-1.5 px-2.5 rounded-lg text-[11px] font-semibold bg-sky-50 hover:bg-sky-100 text-[#0284C7] border border-sky-200 flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                                        title={t('users.table.editPermsTitle', 'Edit Delegated Permissions')}
                                                    >
                                                        <span
                                                            className="material-symbols-outlined text-[14px]">shield_person</span>
                                                        <span>{t('users.table.permsShort', 'Perms')}</span>
                                                    </button>
                                                </div>

                                                {/* Row 2: Secondary Utilities (Deactivate/Reactivate, Delete) */}
                                                {!u.isPermanent && (
                                                    <div className="flex items-center gap-1.5">
                                                        {u.status === 'active' ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenDeactivateUser(u)}
                                                                className="flex-1 py-1 px-2.5 rounded-lg text-[10.5px] font-medium text-red-600 hover:bg-red-50 border border-red-200 flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                                                title={t('users.table.deactivateReasonTitle', 'Deactivate Account')}
                                                            >
                                                                <span
                                                                    className="material-symbols-outlined text-[14px]">person_off</span>
                                                                <span>{t('common.deactivate', 'Deactivate')}</span>
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleReactivateUser(u)}
                                                                className="flex-1 py-1 px-2.5 rounded-lg text-[10.5px] font-medium text-[#0284C7] hover:bg-sky-50 border border-sky-200 flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                                                title={t('users.table.reactivateTitle', 'Reactivate Account')}
                                                            >
                                                                <span
                                                                    className="material-symbols-outlined text-[14px]">check_circle</span>
                                                                <span>{t('common.reactivate', 'Reactivate')}</span>
                                                            </button>
                                                        )}

                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenDeleteUser(u)}
                                                            className="p-1 px-2.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 border border-gray-200 hover:border-red-200 transition-colors cursor-pointer"
                                                            title={t('users.table.deleteTitle', 'Delete User Record')}
                                                        >
                                                            <span
                                                                className="material-symbols-outlined text-[14px]">delete</span>
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        <div
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[11px] border-t bg-[#F0F9FF] border-sky-100 text-sky-800">
              <span>
                {t('users.pagination.displaying', {
                    start: pageStartItem,
                    end: pageEndItem,
                    shown: filteredUsers.length,
                    total: templeUsersCount,
                    defaultValue: `Displaying ${pageStartItem} - ${pageEndItem} of ${templeUsersCount} Committee Officials`
                })}
              </span>
                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                    disabled={safeCurrentPage <= 1}
                                    className={`px-2.5 py-1 rounded border bg-white border-sky-200 transition-colors ${
                                        safeCurrentPage <= 1
                                            ? 'opacity-50 cursor-not-allowed text-sky-400'
                                            : 'text-sky-800 hover:bg-sky-50 cursor-pointer'
                                    }`}
                                >
                                    {t('common.previous', 'Previous')}
                                </button>
                                {Array.from({length: totalUserPages}, (_, idx) => idx + 1).map((pageNum) => (
                                    <button
                                        key={pageNum}
                                        type="button"
                                        onClick={() => setCurrentPage(pageNum)}
                                        className={`px-2.5 py-1 rounded font-semibold border transition-colors cursor-pointer ${
                                            safeCurrentPage === pageNum
                                                ? 'bg-[#0284C7] text-white border-sky-400/50 shadow-xs'
                                                : 'bg-white border-sky-200 text-sky-800 hover:bg-sky-50'
                                        }`}
                                    >
                                        {pageNum}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    onClick={() => setCurrentPage((p) => Math.min(totalUserPages, p + 1))}
                                    disabled={safeCurrentPage >= totalUserPages}
                                    className={`px-2.5 py-1 rounded border transition-colors ${
                                        safeCurrentPage >= totalUserPages
                                            ? 'opacity-50 cursor-not-allowed bg-white border-sky-200 text-sky-400'
                                            : 'bg-sky-100 border-sky-200 text-sky-800 hover:bg-sky-200 cursor-pointer'
                                    }`}
                                >
                                    {t('common.next', 'Next')}
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Canonical Permissions Matrix Reference */}
                    <div className="card overflow-hidden flex flex-col animate-fade-up delay-3">
                        <div className="p-4 border-b bg-[#FAFAFA] border-[#E5E7EB]">
                            <div className="flex items-center gap-2">
                                <span className="material-symbols-outlined text-[20px] text-[#1F2937]">security</span>
                                <h3 className="text-[14px] font-bold text-[#111827]">{t('users.rbac.title', 'Canonical RBAC Governance Authority Matrix')}</h3>
                            </div>
                            <p className="text-[12px] mt-0.5 text-[#6B7280]">
                                {t('users.rbac.subtitle', 'Institutional role rights certified across Dayaka committee designations.')}
                            </p>
                        </div>
                        <div className="w-full overflow-x-auto">
                            <table className="w-full text-left border-collapse text-[12px]">
                                <thead>
                                <tr className="border-b bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]">
                                    <th className="py-3 px-4 font-semibold">{t('users.rbac.colDomain', 'Parish Operational Domain')}</th>
                                    <th className="py-3 px-4 font-semibold text-center">{t('users.rbac.colPresident', 'President / Nayaka Thero')}</th>
                                    <th className="py-3 px-4 font-semibold text-center">{t('users.rbac.colVicePresident', 'Vice-President / Co-Admin')}</th>
                                    <th className="py-3 px-4 font-semibold text-center">{t('users.rbac.colSecretary', 'Secretary / Member')}</th>
                                    <th className="py-3 px-4 font-semibold text-center">{t('users.rbac.colTreasurer', 'Treasurer')}</th>
                                </tr>
                                </thead>
                                <tbody className="divide-y border-[#E5E7EB]">
                                <tr className="hover:bg-gray-50">
                                    <td className="py-3.5 px-4">
                                        <span
                                            className="text-[13px] font-semibold block text-[#111827]">{t('users.rbac.row1Title', 'Dayaka Family Registry')}</span>
                                        <span
                                            className="text-[11px] text-[#6B7280]">{t('users.rbac.row1Desc', 'Household census, inter-temple parish transfer approvals')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#D4F0DC] text-[#1E412D]">
                        <span className="material-symbols-outlined text-[18px]">done_all</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#111827]">{t('users.rbac.row1P1', 'Full Authority')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#D4F0DC] text-[#1E412D]">
                        <span className="material-symbols-outlined text-[18px]">check</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#1F2937]">{t('users.rbac.row1P2', 'Edit & Register')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#F3F4F6] text-[#6B7280]">
                        <span className="material-symbols-outlined text-[18px]">visibility</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#6B7280]">{t('users.rbac.row1P3', 'Read Only')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#F3F4F6] text-[#6B7280]">
                        <span className="material-symbols-outlined text-[18px]">visibility</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#6B7280]">{t('users.rbac.row1P4', 'View Dues')}</span>
                                    </td>
                                </tr>

                                <tr className="hover:bg-gray-50">
                                    <td className="py-3.5 px-4">
                                        <span
                                            className="text-[13px] font-semibold block text-[#111827]">{t('users.rbac.row2Title', 'Dana & Alms Scheduling Matrix')}</span>
                                        <span
                                            className="text-[11px] text-[#6B7280]">{t('users.rbac.row2Desc', 'Heel & Dawal Dana, Pirith chanting, Katina robes sponsorship')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#D4F0DC] text-[#1E412D]">
                        <span className="material-symbols-outlined text-[18px]">done_all</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#111827]">{t('users.rbac.row2P1', 'Sole Blessing Override')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#D4F0DC] text-[#1E412D]">
                        <span className="material-symbols-outlined text-[18px]">check</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#1F2937]">{t('users.rbac.row2P2', 'Manage Calendar')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#D4F0DC] text-[#1E412D]">
                        <span className="material-symbols-outlined text-[18px]">edit_calendar</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#1F2937]">{t('users.rbac.row2P3', 'Record Allocation')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#D4F0DC] text-[#1E412D]">
                        <span className="material-symbols-outlined text-[18px]">receipt_long</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#1F2937]">{t('users.rbac.row2P4', 'Record Donations')}</span>
                                    </td>
                                </tr>

                                <tr className="hover:bg-gray-50">
                                    <td className="py-3.5 px-4">
                                        <span
                                            className="text-[13px] font-semibold block text-[#111827]">{t('users.rbac.row3Title', 'Religious Events & Programmes')}</span>
                                        <span
                                            className="text-[11px] text-[#6B7280]">{t('users.rbac.row3Desc', 'Poya days, Katina festival, Dhamma school assemblies')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#D4F0DC] text-[#1E412D]">
                        <span className="material-symbols-outlined text-[18px]">verified</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#111827]">{t('users.rbac.row3P1', 'Publish & Broadcast')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#D4F0DC] text-[#1E412D]">
                        <span className="material-symbols-outlined text-[18px]">campaign</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#1F2937]">{t('users.rbac.row3P2', 'Draft & Broadcast')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#D4F0DC] text-[#1E412D]">
                        <span className="material-symbols-outlined text-[18px]">edit_note</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#1F2937]">{t('users.rbac.row3P3', 'Coordinate Events')}</span>
                                    </td>
                                    <td className="py-3.5 px-4 text-center">
                      <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#D4F0DC] text-[#1E412D]">
                        <span className="material-symbols-outlined text-[18px]">payments</span>
                      </span>
                                        <span
                                            className="block text-[10px] font-medium mt-0.5 text-[#1F2937]">{t('users.rbac.row3P4', 'Manage Budget')}</span>
                                    </td>
                                </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>

                </main>
                <TempleFooterWave/>
            </div>

            {/* ========================================== */}
            {/* MODAL 1: USER DETAILS MODAL (Exact Details) */}
            {/* ========================================== */}
            {isDetailsOpen && selectedUserForDetails && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
                    <div
                        className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col border border-gray-200 animate-fade-up">

                        {/* Header */}
                        <div
                            className="p-6 text-white relative overflow-hidden flex items-start justify-between bg-gradient-to-r from-[#0C4A6E] via-[#0284C7] to-[#0369A1] border-b border-sky-400/30">
                            <div
                                className="absolute right-0 top-0 opacity-10 pointer-events-none translate-x-4 -translate-y-4 text-white">
                                <span className="material-symbols-outlined text-[130px]">temple_buddhist</span>
                            </div>
                            <div className="relative z-10 flex items-center gap-4">
                                <div
                                    className="w-14 h-14 rounded-full flex items-center justify-center font-bold text-[18px] tracking-wide shadow-md ring-2 ring-white/60 ring-offset-2 ring-offset-[#0284C7] bg-white text-[#0284C7] flex-shrink-0"
                                >
                                    {selectedUserForDetails.avatar || 'SJ'}
                                </div>
                                <div>
                                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                                        {selectedUserForDetails.status === 'deactivated' ? (
                                            <span
                                                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold tracking-wide bg-rose-950/70 border border-rose-400/30 text-rose-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
                                                {t('users.details.deactivatedAccount')}
                      </span>
                                        ) : (
                                            <span
                                                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold tracking-wide bg-white/20 border border-white/30 text-white">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                                                {t('users.details.activeCredential')}
                      </span>
                                        )}
                                        <span
                                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-sky-950/40 text-sky-200 border border-sky-300/40 tracking-wider">
                      <span className="material-symbols-outlined text-[13px] text-sky-200">temple_buddhist</span>
                      <span>{selectedUserForDetails.templeCode || currentTempleCode}</span>
                    </span>
                                    </div>
                                    <h2 className="text-[20px] font-bold text-white tracking-tight leading-snug">
                                        {selectedUserForDetails.name || `${selectedUserForDetails.firstName || ''} ${selectedUserForDetails.lastName || ''}`}
                                    </h2>
                                    <div
                                        className="text-[12px] mt-1 text-sky-100/90 flex items-center gap-1.5 flex-wrap">
                                        <span
                                            className="font-medium text-white">{selectedUserForDetails.templeName || currentTempleName}</span>
                                        <span className="text-sky-300/60">•</span>
                                        <span
                                            className="text-sky-100">{getDesignationLabel(selectedUserForDetails.designation || selectedUserForDetails.roleDisplay)}</span>
                                        <span className="text-sky-300/60">•</span>
                                        <span
                                            className="text-sky-100/80">{getCommitteeLabel(selectedUserForDetails.committeeName || 'Dayaka Sabhawa')}</span>
                                    </div>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsDetailsOpen(false)}
                                className="relative z-10 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Body: All Required Details Grid */}
                        <div className="p-5 sm:p-6 space-y-4 bg-[#F8F9FA] max-h-[72vh] overflow-y-auto">

                            {/* Deactivation Status Banner (if deactivated) */}
                            {selectedUserForDetails.status === 'deactivated' && (
                                <div
                                    className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-900 shadow-xs animate-fade-up">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <div className="flex items-center gap-2 font-bold text-[12.5px] text-amber-950">
                                            <span
                                                className="material-symbols-outlined text-[18px] text-amber-700">person_off</span>
                                            <span>{t('users.details.suspendedBannerTitle')}</span>
                                        </div>
                                        <span
                                            className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-200/70 text-amber-900 border border-amber-300">
                      {t('common.suspended')}
                    </span>
                                    </div>
                                    <div className="text-[12px] text-amber-900 mt-1">
                                        <span
                                            className="font-semibold text-amber-950">{t('users.details.reasonLabel')} </span>
                                        <span>{getUserDeactivateReasonLabel(selectedUserForDetails.deactivateReason || 'Administrative rotation / term completed')}</span>
                                    </div>
                                    {selectedUserForDetails.deactivateNotes && (
                                        <div
                                            className="text-[11.5px] text-amber-800 mt-1 pl-2 border-l-2 border-amber-400 italic">
                                            "{selectedUserForDetails.deactivateNotes}"
                                        </div>
                                    )}
                                    {selectedUserForDetails.deactivatedAt && (
                                        <div className="text-[10.5px] text-amber-700 mt-1.5">
                                            {t('users.details.suspendedOn', {
                                                date: new Date(selectedUserForDetails.deactivatedAt).toLocaleDateString('en-GB', {
                                                    day: '2-digit',
                                                    month: 'short',
                                                    year: 'numeric'
                                                })
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* 1. Institution Information */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">temple_buddhist</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('families.details.templeInstitution')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div className="p-3 rounded-lg bg-gray-50/70 border border-gray-200/60">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('users.form.templeName')}
                    </span>
                                        <span className="text-[13.5px] font-semibold text-gray-900 block">
                      {selectedUserForDetails.templeName || currentTempleName}
                    </span>
                                        <span className="text-[11px] text-gray-500 mt-1 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                            {t('families.details.officialViharaya')}
                    </span>
                                    </div>
                                    <div className="p-3 rounded-lg bg-gray-50/70 border border-gray-200/60">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('families.details.templeRegCode')}
                    </span>
                                        <span className="font-mono text-[13.5px] font-semibold text-[#0369A1] block">
                      {selectedUserForDetails.templeCode || currentTempleCode}
                    </span>
                                        <span className="text-[11px] text-gray-500 mt-1 block">
                      {t('families.details.dbaCode')}
                    </span>
                                    </div>
                                </div>
                            </div>

                            {/* 2. Official Member Identity & Verification */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3.5 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">badge</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('users.details.memberIdentity')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5">
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('users.details.fullName')}
                    </span>
                                        <span className="text-[13.5px] font-semibold text-gray-900 block">
                      {selectedUserForDetails.name || `${selectedUserForDetails.firstName || ''} ${selectedUserForDetails.lastName || ''}`}
                    </span>
                                    </div>
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('users.details.honorificAlias')}
                    </span>
                                        <span className="text-[13px] font-medium text-gray-700 block">
                      {selectedUserForDetails.alias ? `"${selectedUserForDetails.alias}"` : t('users.details.devoteeOfficial')}
                    </span>
                                    </div>
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('users.details.nicLabel')}
                    </span>
                                        <span
                                            className="font-mono text-[13px] font-semibold text-gray-900 flex items-center gap-1.5 mt-0.5">
                      <span className="material-symbols-outlined text-[16px] text-gray-400">verified_user</span>
                                            {selectedUserForDetails.nic || '-'}
                    </span>
                                    </div>
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('users.details.ordainedStatus')}
                    </span>
                                        <span
                                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 mt-0.5">
                      <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                            {selectedUserForDetails.ordainedYear || t('families.details.verifiedNic')}
                    </span>
                                    </div>
                                </div>
                            </div>

                            {/* 3. Committee Governance & Designation */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3.5 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">account_tree</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('users.details.committeeSection')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5">
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('users.details.assignedCommittee')}
                    </span>
                                        <span
                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-medium bg-emerald-50 text-[#0C4A6E] border border-emerald-200/80 mt-0.5">
                      <span className="material-symbols-outlined text-[14px]">groups</span>
                                            {getCommitteeLabel(selectedUserForDetails.committeeName || 'Dayaka Sabhawa')}
                    </span>
                                    </div>
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('users.details.officialDesignation')}
                    </span>
                                        <span className="text-[13.5px] font-semibold text-gray-900 block mt-0.5">
                      {getDesignationLabel(selectedUserForDetails.designation || selectedUserForDetails.roleDisplay || 'Committee Member')}
                    </span>
                                    </div>
                                    <div className="sm:col-span-2 pt-2 border-t border-gray-100">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('users.details.authorityScope')}
                    </span>
                                        <p className="text-[12px] text-gray-600 leading-relaxed font-normal">
                                            {selectedUserForDetails.roleSubtitle || t('users.details.defaultAuthorityScope')}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* 4. Complete Contact Coordinates (Including Email) */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">contact_phone</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('families.details.contactSection')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div
                                        className="flex items-start gap-3 p-3 rounded-lg bg-gray-50/70 border border-gray-200/60 hover:border-gray-300 transition-colors">
                                        <div
                                            className="w-8 h-8 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-gray-700 flex-shrink-0 shadow-2xs">
                                            <span className="material-symbols-outlined text-[16px]">mail</span>
                                        </div>
                                        <div className="min-w-0 flex-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
                        {t('families.details.primaryEmail')}
                      </span>
                                            <span
                                                className="font-mono text-[12.5px] font-semibold text-gray-900 block truncate mt-0.5 select-all">
                        {selectedUserForDetails.email || '-'}
                      </span>
                                            <span
                                                className="text-[10.5px] text-gray-400 mt-0.5 block">{t('families.details.officialMail')}</span>
                                        </div>
                                    </div>
                                    <div
                                        className="flex items-start gap-3 p-3 rounded-lg bg-gray-50/70 border border-gray-200/60 hover:border-gray-300 transition-colors">
                                        <div
                                            className="w-8 h-8 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-[#0C4A6E] flex-shrink-0 shadow-2xs">
                                            <span className="material-symbols-outlined text-[16px]">call</span>
                                        </div>
                                        <div className="min-w-0 flex-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
                        {t('families.details.primaryPhone')}
                      </span>
                                            <span
                                                className="font-mono text-[12.5px] font-semibold text-gray-900 block truncate mt-0.5 select-all">
                        {selectedUserForDetails.phone || '-'}
                      </span>
                                            <span
                                                className="text-[10.5px] text-gray-400 mt-0.5 block">{t('families.details.directVoice')}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                        </div>

                        {/* Footer */}
                        <div
                            className="p-4 px-6 border-t flex flex-col sm:flex-row items-center justify-between gap-3 bg-white border-gray-200">
                            {/* Left: Delete & Deactivate Actions */}
                            <div className="flex items-center gap-2">
                                {!selectedUserForDetails.isPermanent ? (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                handleOpenDeleteUser(selectedUserForDetails);
                                            }}
                                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[12px] font-medium text-red-600 hover:text-red-700 hover:bg-red-50 border border-transparent hover:border-red-200 transition-colors"
                                            title={t('users.details.deleteUserTitle')}
                                        >
                                            <span className="material-symbols-outlined text-[16px]">delete</span>
                                            <span>{t('users.details.deleteUser')}</span>
                                        </button>

                                        {selectedUserForDetails.status === 'active' ? (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    handleOpenDeactivateUser(selectedUserForDetails);
                                                }}
                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[12px] font-medium text-amber-700 hover:text-amber-800 hover:bg-amber-50 border border-amber-200 transition-colors"
                                                title={t('users.table.deactivateReasonTitle')}
                                            >
                                                <span
                                                    className="material-symbols-outlined text-[16px]">person_off</span>
                                                <span>{t('common.deactivate')}</span>
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    handleReactivateUser(selectedUserForDetails);
                                                }}
                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[12px] font-medium text-sky-700 hover:text-sky-800 hover:bg-sky-50 border border-sky-200 transition-colors"
                                                title={t('users.table.reactivateTitle')}
                                            >
                                                <span
                                                    className="material-symbols-outlined text-[16px]">check_circle</span>
                                                <span>{t('common.reactivate')}</span>
                                            </button>
                                        )}
                                    </>
                                ) : (
                                    <span className="text-[11px] text-gray-400 italic">
                    {t('users.details.immutableAccount')}
                  </span>
                                )}
                            </div>

                            {/* Right: Close, Edit, Print */}
                            <div className="flex items-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setIsDetailsOpen(false)}
                                    className="px-4 py-2 rounded-lg text-[12px] font-medium text-sky-800 hover:text-sky-950 bg-sky-50 hover:bg-sky-100 border border-sky-200 transition-colors cursor-pointer"
                                >
                                    {t('common.close')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        handleOpenEditUser(selectedUserForDetails);
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-medium text-sky-900 bg-white hover:bg-sky-50 border border-sky-200 transition-colors cursor-pointer"
                                    title={t('users.table.editProfileTitle')}
                                >
                                    <span className="material-symbols-outlined text-[16px] text-[#0284C7]">edit</span>
                                    <span>{t('users.details.editUser')}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleOpenUserCard(selectedUserForDetails)}
                                    className="inline-flex items-center gap-1.5 px-4.5 py-2 rounded-lg text-[12px] font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-sky-400/40 shadow-sm shadow-sky-600/30 transition-colors cursor-pointer"
                                >
                                    <span className="material-symbols-outlined text-[16px] text-white">badge</span>
                                    <span>{t('users.details.printCard')}</span>
                                </button>
                            </div>
                        </div>

                    </div>
                </div>
            )}

            {/* ========================================== */}
            {/* MODAL 2: EDIT PERMISSIONS MODAL            */}
            {/* ========================================== */}
            {isPermissionsOpen && selectedUserForPerms && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
                    <div
                        className="bg-white w-full max-w-lg rounded-xl shadow-xl overflow-hidden flex flex-col animate-fade-up">
                        <div
                            className="px-5 py-4 flex items-center justify-between border-b bg-[#FAFAFA] border-[#E5E7EB]">
                            <div>
                                <h3 className="text-[15px] font-semibold text-[#111827]">{t('users.permsModal.title')}</h3>
                                <p className="text-[12px] text-[#6B7280]">
                                    {t('users.permsModal.userSubtitle', {
                                        name: selectedUserForPerms.name,
                                        designation: getDesignationLabel(selectedUserForPerms.designation || selectedUserForPerms.roleDisplay),
                                        committee: getCommitteeLabel(selectedUserForPerms.committeeName || 'Dayaka Sabhawa'),
                                    })}
                                </p>
                            </div>
                            <button
                                onClick={() => setIsPermissionsOpen(false)}
                                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg"
                                type="button"
                            >
                                <span className="material-symbols-outlined text-[20px]">close</span>
                            </button>
                        </div>
                        <div className="p-5 flex flex-col gap-4">
                            <p className="text-[12px] text-[#6B7280]">{t('users.permsModal.intro')}</p>
                            <div className="flex flex-col divide-y divide-[#E5E7EB]">
                                <label className="py-3 flex items-center justify-between cursor-pointer">
                                    <div className="flex flex-col">
                                        <span
                                            className="text-[13px] font-semibold text-[#111827]">{t('users.permsModal.familyTitle')}</span>
                                        <span
                                            className="text-[11px] text-[#6B7280]">{t('users.permsModal.familyDesc')}</span>
                                    </div>
                                    <input
                                        checked={modalPerms.permFamily}
                                        onChange={(e) => setModalPerms((p) => ({...p, permFamily: e.target.checked}))}
                                        className="w-4 h-4 rounded accent-[#1F2937]"
                                        type="checkbox"
                                    />
                                </label>
                                <label className="py-3 flex items-center justify-between cursor-pointer">
                                    <div className="flex flex-col">
                                        <span
                                            className="text-[13px] font-semibold text-[#111827]">{t('users.permsModal.danaTitle')}</span>
                                        <span
                                            className="text-[11px] text-[#6B7280]">{t('users.permsModal.danaDesc')}</span>
                                    </div>
                                    <input
                                        checked={modalPerms.permDana}
                                        onChange={(e) => setModalPerms((p) => ({...p, permDana: e.target.checked}))}
                                        className="w-4 h-4 rounded accent-[#1F2937]"
                                        type="checkbox"
                                    />
                                </label>
                                <label className="py-3 flex items-center justify-between cursor-pointer">
                                    <div className="flex flex-col">
                                        <span
                                            className="text-[13px] font-semibold text-[#111827]">{t('users.permsModal.noticesTitle')}</span>
                                        <span
                                            className="text-[11px] text-[#6B7280]">{t('users.permsModal.noticesDesc')}</span>
                                    </div>
                                    <input
                                        checked={modalPerms.permNotices}
                                        onChange={(e) => setModalPerms((p) => ({...p, permNotices: e.target.checked}))}
                                        className="w-4 h-4 rounded accent-[#1F2937]"
                                        type="checkbox"
                                    />
                                </label>
                                <label
                                    className="py-3 flex items-center justify-between cursor-pointer opacity-50 cursor-not-allowed">
                                    <div className="flex flex-col">
                                        <span
                                            className="text-[13px] font-semibold text-[#6B7280]">{t('users.permsModal.auditTitle')}</span>
                                        <span
                                            className="text-[11px] text-[#6B7280]">{t('users.permsModal.auditDesc')}</span>
                                    </div>
                                    <input className="w-4 h-4 rounded cursor-not-allowed" disabled type="checkbox"/>
                                </label>
                            </div>
                            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                                <button
                                    type="button"
                                    onClick={() => setIsPermissionsOpen(false)}
                                    className="px-4 py-2 rounded-lg text-[12px] font-semibold bg-[#F3F4F6] text-[#6B7280] hover:bg-gray-200"
                                >
                                    {t('common.cancel')}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSaveRolePermissions}
                                    className="btn-primary px-4 py-2 rounded-lg text-[12px] font-semibold"
                                >
                                    {t('users.permsModal.saveBtn')}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ========================================== */}
            {/* MODAL 3: EDIT USER MODAL                   */}
            {/* ========================================== */}
            {isEditUserOpen && editingUser && (
                <div
                    className="fixed inset-0 z-[75] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
                    <div
                        className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col border border-gray-200 animate-fade-up my-6">

                        {/* Modal Header */}
                        <div
                            className="p-5 px-6 bg-gradient-to-r from-[#0C4A6E] via-[#0369A1] to-[#0C4A6E] text-white flex items-center justify-between border-b border-[#0284C7]/30 relative overflow-hidden">
                            <div
                                className="absolute right-0 top-0 opacity-5 pointer-events-none translate-x-4 -translate-y-4">
                                <span className="material-symbols-outlined text-[130px]">edit_note</span>
                            </div>
                            <div className="relative z-10 flex items-center gap-3.5">
                                <div
                                    className="w-11 h-11 rounded-full bg-[#0284C7] text-[#FFE885] ring-2 ring-[#0284C7]/50 ring-offset-2 ring-offset-[#0C4A6E] flex items-center justify-center flex-shrink-0 shadow-md">
                                    <span className="material-symbols-outlined text-[20px]">edit</span>
                                </div>
                                <div>
                                    <h3 className="text-[19px] font-bold text-white tracking-tight leading-snug">{t('users.editModal.title', 'Edit Official Profile')}</h3>
                                    <p className="text-[12px] text-sky-100/90 mt-0.5">
                                        {t('users.editModal.subtitle', 'Official Devotee Record')}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsEditUserOpen(false)}
                                className="relative z-10 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white flex items-center justify-center transition-colors"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Modal Form */}
                        <form onSubmit={handleSaveEditUser}
                              className="p-5 sm:p-6 space-y-4 max-h-[72vh] overflow-y-auto bg-[#F8F9FA]">

                            {/* Section 1: Temple Institution Information */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">temple_buddhist</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('users.editModal.sec1', 'Temple Institution')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.form.templeName', 'Temple Name')}
                                        </label>
                                        <input
                                            type="text"
                                            value={editingUser.templeName || currentTempleName}
                                            onChange={(e) => setEditingUser({
                                                ...editingUser,
                                                templeName: e.target.value
                                            })}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.editModal.regCode', 'Registration Code')}
                                        </label>
                                        <input
                                            type="text"
                                            value={editingUser.templeCode || currentTempleCode}
                                            onChange={(e) => setEditingUser({
                                                ...editingUser,
                                                templeCode: e.target.value
                                            })}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] font-mono border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-[#0369A1] font-semibold shadow-2xs transition-all"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Section 2: Official Devotee Identity */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">person</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('users.editModal.sec2', 'Official Devotee Identity')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.form.firstName', 'First Name')} <span
                                            className="text-red-500">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={editingUser.firstName}
                                            onChange={(e) => setEditingUser({
                                                ...editingUser,
                                                firstName: e.target.value
                                            })}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.form.lastName', 'Last Name')} <span
                                            className="text-red-500">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={editingUser.lastName}
                                            onChange={(e) => setEditingUser({...editingUser, lastName: e.target.value})}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.editModal.aliasLabel', 'Honorific Title / Alias')}
                                        </label>
                                        <input
                                            type="text"
                                            value={editingUser.alias || ''}
                                            onChange={(e) => setEditingUser({...editingUser, alias: e.target.value})}
                                            placeholder={t('users.editModal.aliasPlaceholder', 'e.g. "Sunil Aiya" or "Chief Dayaka"')}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.details.nicLabel', 'National Identity Card (NIC) / Monastic ID')}
                                        </label>
                                        <input
                                            type="text"
                                            value={editingUser.nic || ''}
                                            onChange={(e) => setEditingUser({...editingUser, nic: e.target.value})}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] font-mono border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Section 3: Contact Coordinates */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">contact_phone</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('users.editModal.sec3', 'Contact Coordinates')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.form.email', 'Email Address')} <span
                                            className="text-red-500">*</span>
                                        </label>
                                        <input
                                            type="email"
                                            required
                                            value={editingUser.email}
                                            onChange={(e) => setEditingUser({...editingUser, email: e.target.value})}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] font-mono border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.editModal.contactPhone', 'Contact Phone Number')} <span
                                            className="text-red-500">*</span>
                                        </label>
                                        <input
                                            type="tel"
                                            required
                                            value={editingUser.phone}
                                            onChange={(e) => setEditingUser({...editingUser, phone: e.target.value})}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] font-mono border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Section 4: Governance & Committee Assignment */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">account_tree</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('users.editModal.sec4', 'Governance & Committee Assignment')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.form.committeeName', 'Committee Name')}
                                        </label>
                                        <select
                                            value={editingUser.committeeName}
                                            onChange={(e) => setEditingUser({
                                                ...editingUser,
                                                committeeName: e.target.value
                                            })}
                                            className="w-full px-3 py-2.5 rounded-lg text-[12.5px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] bg-white text-gray-900 cursor-pointer shadow-2xs transition-all"
                                        >
                                            <option
                                                value="Dayaka Sabhawa">{t('users.committee.dayaka', 'Dayaka Sabhawa')}</option>
                                            <option
                                                value="Event or Programme Committee">{t('users.committee.event', 'Event or Programme Committee')}</option>
                                            <option
                                                value="Education & Youth Committee">{t('users.committee.education', 'Education & Youth Committee')}</option>
                                            <option
                                                value="Finance & Development Board">{t('users.committee.finance', 'Finance & Development Board')}</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.details.officialDesignation', 'Official Designation')}
                                        </label>
                                        <select
                                            value={editingUser.designation}
                                            onChange={(e) => setEditingUser({
                                                ...editingUser,
                                                designation: e.target.value
                                            })}
                                            className="w-full px-3 py-2.5 rounded-lg text-[12.5px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] bg-white text-gray-900 cursor-pointer shadow-2xs transition-all"
                                        >
                                            <option
                                                value="President">{t('users.designation.president', 'President')}</option>
                                            <option
                                                value="Vice-President">{t('users.designation.vicePresident', 'Vice-President')}</option>
                                            <option
                                                value="Secretary">{t('users.designation.secretary', 'Secretary')}</option>
                                            <option
                                                value="Treasurer">{t('users.designation.treasurer', 'Treasurer')}</option>
                                            <option
                                                value="Committee Member">{t('users.designation.member', 'Committee Member')}</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('users.editModal.accountStatus', 'Account Status')}
                                        </label>
                                        <select
                                            value={editingUser.status}
                                            onChange={(e) => setEditingUser(editingUser ? {
                                                ...editingUser,
                                                status: e.target.value as 'active' | 'deactivated' | 'permanent'
                                            } : null)}
                                            className="w-full px-3 py-2.5 rounded-lg text-[12.5px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] bg-white text-gray-900 cursor-pointer shadow-2xs transition-all"
                                        >
                                            <option value="active">{t('common.active', 'Active')}</option>
                                            <option
                                                value="deactivated">{t('common.deactivated', 'Deactivated')}</option>
                                            {editingUser.isPermanent &&
                                                <option value="permanent">{t('common.permanent', 'Permanent')}</option>}
                                        </select>
                                    </div>
                                </div>

                                {/* Conditional Deactivation Reason in Edit Modal */}
                                {editingUser.status === 'deactivated' && (
                                    <div
                                        className="mt-3.5 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-3">
                                        <div
                                            className="flex items-center gap-1.5 text-amber-900 font-bold text-[11.5px]">
                                            <span
                                                className="material-symbols-outlined text-[16px] text-amber-700">info</span>
                                            <span>{t('users.editModal.deactivateSpec', 'Deactivation Specification')}</span>
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            <div>
                                                <label
                                                    className="block text-[10.5px] font-semibold uppercase tracking-wider text-amber-900/80 mb-1">
                                                    {t('users.editModal.primaryReason', 'Primary Reason')} <span
                                                    className="text-red-500">*</span>
                                                </label>
                                                <select
                                                    value={editingUser.deactivateReason || 'Term Completed / Routine Committee Rotation'}
                                                    onChange={(e) => setEditingUser(editingUser ? {
                                                        ...editingUser,
                                                        deactivateReason: e.target.value
                                                    } : null)}
                                                    className="w-full px-3 py-2 rounded-lg text-[12px] border border-amber-300 focus:outline-none focus:border-[#0C4A6E] bg-white text-gray-900 cursor-pointer shadow-2xs"
                                                >
                                                    <option
                                                        value="Term Completed / Routine Committee Rotation">{t('users.deactivateModal.reasonTerm', 'Term Completed / Routine Committee Rotation')}</option>
                                                    <option
                                                        value="Voluntary Resignation Requested">{t('users.deactivateModal.reasonResign', 'Voluntary Resignation Requested')}</option>
                                                    <option
                                                        value="Relocation / Transferred from Parish">{t('users.deactivateModal.reasonRelocation', 'Relocation / Transferred from Parish')}</option>
                                                    <option
                                                        value="Temporary Leave of Absence">{t('users.deactivateModal.reasonLeave', 'Temporary Leave of Absence')}</option>
                                                    <option
                                                        value="Disciplinary / Governance Review">{t('users.deactivateModal.reasonDisciplinary', 'Disciplinary / Governance Review')}</option>
                                                    <option
                                                        value="Other Administrative Decision">{t('users.deactivateModal.reasonOther', 'Other Administrative Decision')}</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label
                                                    className="block text-[10.5px] font-semibold uppercase tracking-wider text-amber-900/80 mb-1">
                                                    {t('users.editModal.refNotes', 'Reference Notes / Clergy Minute')}
                                                </label>
                                                <input
                                                    type="text"
                                                    value={editingUser.deactivateNotes || ''}
                                                    onChange={(e) => setEditingUser(editingUser ? {
                                                        ...editingUser,
                                                        deactivateNotes: e.target.value
                                                    } : null)}
                                                    placeholder={t('users.editModal.refNotesPlaceholder', 'e.g. Committee Minute #14/2026')}
                                                    className="w-full px-3 py-2 rounded-lg text-[12px] border border-amber-300 focus:outline-none focus:border-[#0C4A6E] bg-white text-gray-900 shadow-2xs"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Modal Footer */}
                            <div className="pt-3 border-t border-gray-200 flex items-center justify-end gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setIsEditUserOpen(false)}
                                    className="px-4 py-2 rounded-lg text-[12px] font-medium text-gray-600 hover:text-gray-900 bg-white hover:bg-gray-100 border border-gray-300 transition-colors"
                                >
                                    {t('common.cancel', 'Cancel')}
                                </button>
                                <button
                                    type="submit"
                                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg text-[12px] font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-sky-400/50 shadow-xs transition-colors"
                                >
                                    <span className="material-symbols-outlined text-[16px] text-[#FFE885]">save</span>
                                    <span>{t('users.editModal.saveBtn', 'Save Profile Changes')}</span>
                                </button>
                            </div>

                        </form>

                    </div>
                </div>
            )}

            {/* ========================================== */}
            {/* MODAL 4: DELETE USER CONFIRMATION MODAL   */}
            {/* ========================================== */}
            {isDeleteUserOpen && deletingUser && (
                <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div
                        className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden flex flex-col border border-red-200 animate-fade-up">

                        {/* Header */}
                        <div className="p-5 px-6 bg-red-600 text-white flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div
                                    className="w-10 h-10 rounded-xl bg-white/20 border border-white/30 flex items-center justify-center text-white flex-shrink-0">
                                    <span className="material-symbols-outlined text-[24px]">person_remove</span>
                                </div>
                                <div>
                                    <h3 className="text-[17px] font-bold text-white">{t('users.deleteModal.title', 'Delete User Account')}</h3>
                                    <p className="text-[11px] text-red-100">{t('users.deleteModal.subtitle', 'Permanently Remove Governance Official')}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsDeleteUserOpen(false)}
                                className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
                            >
                                <span className="material-symbols-outlined text-[20px]">close</span>
                            </button>
                        </div>

                        {/* Body */}
                        <div className="p-6 space-y-4 bg-white">
                            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-3">
                                <div
                                    className="w-10 h-10 rounded-full bg-red-100 text-red-700 flex items-center justify-center font-bold text-sm flex-shrink-0">
                                    {deletingUser.avatar || deletingUser.name?.charAt(0) || 'U'}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                        <h4 className="text-[14px] font-bold text-gray-900 truncate">{deletingUser.name}</h4>
                                        <span
                                            className="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-red-200 text-red-700">
                      {getDesignationLabel(deletingUser.designation)}
                    </span>
                                    </div>
                                    <p className="text-[11px] text-gray-600 truncate mt-0.5">
                                        {getCommitteeLabel(deletingUser.committeeName)} • {deletingUser.email}
                                    </p>
                                </div>
                            </div>

                            <p className="text-[13px] text-gray-600 leading-relaxed">
                                {t('users.deleteModal.confirmText', 'Are you sure you want to permanently delete this user account? All administrative privileges, committee assignments, and login credentials will be revoked immediately.')}
                            </p>
                            <div
                                className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-[11.5px] text-amber-800 flex items-center gap-2">
                                <span
                                    className="material-symbols-outlined text-[18px] text-amber-600 flex-shrink-0">warning</span>
                                <span>{t('users.deleteModal.warning', 'This action is permanent and cannot be undone.')}</span>
                            </div>
                        </div>

                        {/* Footer */}
                        <div
                            className="p-4 px-6 border-t border-gray-100 bg-gray-50 flex items-center justify-end gap-3">
                            <button
                                type="button"
                                onClick={() => setIsDeleteUserOpen(false)}
                                className="px-4 py-2.5 rounded-xl text-[12px] font-semibold transition-colors hover:bg-gray-200 bg-white text-gray-700 border border-gray-300"
                            >
                                {t('common.cancel', 'Cancel')}
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmDeleteUser}
                                className="px-5 py-2.5 rounded-xl text-[12px] font-semibold text-white bg-red-600 hover:bg-red-700 transition-all flex items-center gap-1.5 shadow-sm shadow-red-900/20"
                            >
                                <span className="material-symbols-outlined text-[17px]">delete</span>
                                <span>{t('users.deleteModal.confirmBtn', 'Yes, Permanently Delete')}</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ========================================== */}
            {/* MODAL 5: DEACTIVATE USER WITH REASON MODAL */}
            {/* ========================================== */}
            {isDeactivateUserOpen && deactivatingUser && (
                <div
                    className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
                    <div
                        className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden flex flex-col border border-slate-200 animate-fade-up my-6">

                        {/* Header: Royal Navy to Slate Gradient with Rose Badge */}
                        <div
                            className="p-5 px-6 bg-gradient-to-r from-[#0C4A6E] via-[#1E293B] to-[#0F172A] text-white flex items-center justify-between border-b border-sky-900/40 relative overflow-hidden">
                            <div className="relative z-10 flex items-center gap-3.5">
                                <div
                                    className="w-11 h-11 rounded-xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center text-rose-300 flex-shrink-0 shadow-md">
                                    <span className="material-symbols-outlined text-[22px]">person_off</span>
                                </div>
                                <div>
                                    <h3 className="font-serif text-[17.5px] font-bold text-white tracking-tight leading-snug">{t('users.deactivateModal.title', 'Deactivate Official Account')}</h3>
                                    <p className="text-[12px] text-sky-100/80 mt-0.5">
                                        {t('users.deactivateModal.subtitle', 'Committee Governance Clearance')}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsDeactivateUserOpen(false)}
                                className="relative z-10 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Body */}
                        <div className="p-5 sm:p-6 space-y-4 max-h-[75vh] overflow-y-auto bg-[#F8FAFC]">

                            {/* User Snapshot Card */}
                            <div
                                className="p-4 rounded-xl bg-white border border-slate-200 flex items-center gap-3.5 shadow-2xs">
                                <div
                                    className="w-12 h-12 rounded-xl bg-[#0284C7] text-white flex items-center justify-center font-bold text-base flex-shrink-0 shadow-xs">
                                    {deactivatingUser.avatar || deactivatingUser.name?.charAt(0) || 'U'}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h4 className="text-[14.5px] font-bold text-[#0F172A] truncate">{deactivatingUser.name}</h4>
                                        <span
                                            className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[#0284C7]">
                      {getDesignationLabel(deactivatingUser.designation)}
                    </span>
                                    </div>
                                    <p className="text-[11.5px] text-slate-600 truncate mt-0.5">
                                        {getCommitteeLabel(deactivatingUser.committeeName)} • <span
                                        className="font-mono">{deactivatingUser.email}</span>
                                    </p>
                                    <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1">
                    <span className="inline-flex items-center gap-1 font-mono font-medium">
                      <span className="material-symbols-outlined text-[13px] text-slate-400">badge</span>
                      USR-{deactivatingUser.id}
                    </span>
                                        <span>•</span>
                                        <span className="inline-flex items-center gap-1 font-mono">
                      <span className="material-symbols-outlined text-[13px] text-slate-400">phone</span>
                                            {deactivatingUser.phone || '-'}
                    </span>
                                    </div>
                                </div>
                            </div>

                            {/* Primary Deactivation Reason Selector */}
                            <div
                                className={`bg-white p-4 rounded-xl border transition-colors ${deactivateErrors.reason ? 'border-rose-300 ring-2 ring-rose-100 bg-rose-50/10' : 'border-slate-200'}`}>
                                <label
                                    className="block text-[11.5px] font-bold uppercase tracking-wider text-[#0F172A] mb-1.5">
                                    {t('users.deactivateModal.reasonLabel', 'Deactivation Reason')} <span
                                    className="text-red-500">*</span>
                                </label>
                                <div className="relative">
                                    <select
                                        value={deactivateReason}
                                        onChange={(e) => {
                                            setDeactivateReason(e.target.value);
                                            if (e.target.value && deactivateErrors.reason) {
                                                setDeactivateErrors((prev) => ({...prev, reason: undefined}));
                                            }
                                        }}
                                        className={`w-full px-3.5 py-2.5 rounded-xl text-[13px] font-medium border focus:outline-none transition-all cursor-pointer ${
                                            deactivateErrors.reason
                                                ? 'border-rose-500 bg-rose-50/20 text-rose-950 focus:border-rose-500 focus:ring-2 focus:ring-rose-200'
                                                : 'border-slate-300 bg-white text-[#0F172A] focus:border-[#0284C7] focus:ring-2 focus:ring-sky-100'
                                        }`}
                                    >
                                        <option
                                            value="">{t('users.deactivateModal.reasonPlaceholder', '-- Select Deactivation Reason (Required) --')}</option>
                                        <option value="Term Completed / Routine Committee Rotation">
                                            {t('users.deactivateModal.reasonTerm', 'Term Completed / Routine Committee Rotation')}
                                        </option>
                                        <option value="Voluntary Resignation Requested">
                                            {t('users.deactivateModal.reasonResign', 'Voluntary Resignation Requested')}
                                        </option>
                                        <option value="Relocation / Transferred from Parish">
                                            {t('users.deactivateModal.reasonRelocation', 'Relocation / Transferred from Parish')}
                                        </option>
                                        <option value="Temporary Leave of Absence">
                                            {t('users.deactivateModal.reasonLeave', 'Temporary Leave of Absence')}
                                        </option>
                                        <option value="Disciplinary / Governance Review">
                                            {t('users.deactivateModal.reasonDisciplinary', 'Disciplinary / Governance Review')}
                                        </option>
                                        <option value="Other Administrative Decision">
                                            {t('users.deactivateModal.reasonOther', 'Other Administrative Decision')}
                                        </option>
                                    </select>
                                </div>
                                {deactivateErrors.reason ? (
                                    <p className="text-[11.5px] text-rose-600 font-semibold mt-1.5 flex items-center gap-1">
                                        <span className="material-symbols-outlined text-[15px]">error</span>
                                        {deactivateErrors.reason}
                                    </p>
                                ) : (
                                    <p className="text-[11px] text-slate-500 mt-1.5">
                                        {t('users.deactivateModal.reasonArchiveHint', 'This canonical reason will be permanently archived into the Viharaya ledger audit trail.')}
                                    </p>
                                )}
                            </div>

                            {/* Administrative Notes / Clergy Minute Reference */}
                            <div
                                className={`bg-white p-4 rounded-xl border transition-colors ${deactivateErrors.notes ? 'border-rose-300 ring-2 ring-rose-100 bg-rose-50/10' : 'border-slate-200'}`}>
                                <label
                                    className="block text-[11.5px] font-bold uppercase tracking-wider text-[#0F172A] mb-1.5">
                                    {t('users.deactivateModal.notesLabel', 'Reference Minute / Clergy Notes')} <span
                                    className="text-red-500">*</span>
                                </label>
                                <textarea
                                    rows={2}
                                    value={deactivateNotes}
                                    onChange={(e) => {
                                        setDeactivateNotes(e.target.value);
                                        if (e.target.value.trim().length >= 5 && deactivateErrors.notes) {
                                            setDeactivateErrors((prev) => ({...prev, notes: undefined}));
                                        }
                                    }}
                                    placeholder={t('users.deactivateModal.notesPlaceholder', 'e.g. Dayaka Sabhawa Meeting Minute #14/2026. Suspension confirmed by Chief Incumbent...')}
                                    className={`w-full px-3.5 py-2.5 rounded-xl text-[12.5px] border focus:outline-none transition-all resize-none placeholder:text-slate-400 ${
                                        deactivateErrors.notes
                                            ? 'border-rose-500 bg-rose-50/20 text-rose-950 focus:border-rose-500 focus:ring-2 focus:ring-rose-200'
                                            : 'border-slate-300 bg-white text-[#0F172A] focus:border-[#0284C7] focus:ring-2 focus:ring-sky-100'
                                    }`}
                                />
                                {deactivateErrors.notes && (
                                    <p className="text-[11.5px] text-rose-600 font-semibold mt-1.5 flex items-center gap-1">
                                        <span className="material-symbols-outlined text-[15px]">error</span>
                                        {deactivateErrors.notes}
                                    </p>
                                )}
                            </div>

                            {/* Security & Access Impact Notice */}
                            <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 space-y-2">
                                <div className="flex items-center gap-1.5 font-bold text-amber-900 text-[12px]">
                                    <span className="material-symbols-outlined text-[17px] text-amber-600">shield</span>
                                    <span>{t('users.deactivateModal.impactTitle', 'Governance & Access Impact')}</span>
                                </div>
                                <ul className="list-disc list-inside space-y-1 text-amber-950/80 pl-0.5 text-[11.5px] leading-relaxed">
                                    <li>{t('users.deactivateModal.impact1', 'Portal login credentials and administrative privileges will be suspended immediately.')}</li>
                                    <li>{t('users.deactivateModal.impact2', 'Historical contributions, dana ledger approvals, and merit records remain preserved.')}</li>
                                    <li>{t('users.deactivateModal.impact3', 'This user account can be reactivated at any time by an authorized administrator.')}</li>
                                </ul>
                            </div>

                            {/* Mandatory Governance Authorization Checkbox */}
                            <div
                                className={`p-3.5 rounded-xl border transition-colors ${deactivateErrors.ack ? 'border-rose-300 bg-rose-50/30' : 'border-slate-200 bg-white'}`}>
                                <label className="flex items-start gap-3 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={deactivateAcknowledged}
                                        onChange={(e) => {
                                            setDeactivateAcknowledged(e.target.checked);
                                            if (e.target.checked && deactivateErrors.ack) {
                                                setDeactivateErrors((prev) => ({...prev, ack: undefined}));
                                            }
                                        }}
                                        className="mt-0.5 w-4 h-4 rounded text-[#0284C7] border-slate-300 focus:ring-sky-500 cursor-pointer"
                                    />
                                    <span className="text-[12px] text-slate-700 leading-snug">
                    {t('users.deactivateModal.ackText', 'I confirm this official account deactivation has been authorized by the Committee / Chief Incumbent in accordance with Temple Governance rules.')}
                                        <span className="text-red-500">*</span>
                  </span>
                                </label>
                                {deactivateErrors.ack && (
                                    <p className="text-[11.5px] text-rose-600 font-semibold mt-2 pl-7 flex items-center gap-1">
                                        <span className="material-symbols-outlined text-[15px]">error</span>
                                        {deactivateErrors.ack}
                                    </p>
                                )}
                            </div>

                            {/* Notify Devotee Toggle */}
                            <label
                                className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors cursor-pointer shadow-2xs">
                                <input
                                    type="checkbox"
                                    checked={deactivateNotifyEmail}
                                    onChange={(e) => setDeactivateNotifyEmail(e.target.checked)}
                                    className="mt-0.5 w-4 h-4 rounded text-[#0284C7] border-slate-300 focus:ring-sky-500 cursor-pointer"
                                />
                                <div className="min-w-0 flex-1">
                                    <div className="text-[12px] font-bold text-[#0F172A] flex items-center gap-1.5">
                                        <span
                                            className="material-symbols-outlined text-[16px] text-[#0284C7]">mail</span>
                                        <span>{t('users.deactivateModal.notifyTitle', 'Send Official Formal Notification')}</span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                        {t('users.deactivateModal.notifyDesc', {
                                            email: deactivatingUser.email,
                                            defaultValue: `Dispatch an official system notice to ${deactivatingUser.email} detailing the reason for suspension.`
                                        })}
                                    </div>
                                </div>
                            </label>

                        </div>

                        {/* Footer Actions */}
                        <div
                            className="p-4 px-6 border-t border-slate-200 bg-white flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={() => setIsDeactivateUserOpen(false)}
                                className="px-4 py-2.5 rounded-xl text-[12px] font-semibold transition-colors hover:bg-slate-200 bg-slate-100 text-slate-700 cursor-pointer"
                            >
                                {t('common.cancel', 'Cancel')}
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmDeactivateUser}
                                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-[12px] font-bold text-white bg-[#EF4444] hover:bg-[#DC2626] shadow-sm shadow-red-500/25 active:scale-95 transition-all cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[17px] text-white">person_off</span>
                                <span>{t('users.deactivateModal.confirmBtn', 'Confirm Deactivation')}</span>
                            </button>
                        </div>

                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MODAL 6: PRINTABLE OFFICIAL DEVOTEE ID CARD MODAL        */}
            {/* ======================================================== */}
            {isUserCardModalOpen && selectedUserForCard && (
                <div
                    className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
                    <div
                        className="bg-white rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden flex flex-col border border-gray-200 animate-fade-up my-6">

                        {/* Modal Header */}
                        <div
                            className="p-4 px-6 bg-[#0C4A6E] text-white flex items-center justify-between border-b border-[#0284C7]/30">
                            <div className="flex items-center gap-2.5">
                                <div
                                    className="w-8 h-8 rounded-lg bg-sky-500/30 text-sky-200 flex items-center justify-center">
                                    <span className="material-symbols-outlined text-[19px]">badge</span>
                                </div>
                                <div>
                                    <h3 className="text-[15px] font-bold text-white tracking-tight">{t('users.cardModal.title', 'Official Devotee Identity Card')}</h3>
                                    <p className="text-[11px] text-sky-200/80">{t('users.cardModal.subtitle', 'Official Devotee Identity Card • Printable View')}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsUserCardModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white flex items-center justify-center transition-colors"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Printable ID Card Container */}
                        <div className="p-6 bg-gray-100/70 flex justify-center">
                            <div
                                id="printable-devotee-card"
                                className="w-full max-w-md bg-gradient-to-br from-white via-sky-50 to-sky-100 rounded-2xl border-2 border-sky-300 p-5 shadow-xl relative overflow-hidden text-gray-900 select-text"
                            >
                                {/* Background Watermark */}
                                <div
                                    className="absolute right-0 bottom-0 pointer-events-none opacity-[0.04] translate-x-8 translate-y-8">
                                    <span
                                        className="material-symbols-outlined text-[240px] text-[#0C4A6E]">temple_buddhist</span>
                                </div>

                                {/* Card Top: Government / Ecclesiastical Header */}
                                <div className="text-center pb-3 border-b-2 border-[#0284C7]/40 relative z-10">
                                    <div className="flex items-center justify-center gap-2 mb-1">
                                        <GoldenLotusIcon className="w-6 h-5 text-[#0369A1]"/>
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#0C4A6E]">
                      {t('common.sriLankaGov', 'Democratic Socialist Republic of Sri Lanka')}
                    </span>
                                        <GoldenLotusIcon className="w-6 h-5 text-[#0369A1]"/>
                                    </div>
                                    <h4 className="text-[14.5px] font-bold text-[#0C4A6E] font-serif leading-tight">
                                        {selectedUserForCard.templeName || currentTempleName}
                                    </h4>
                                    <p className="text-[10px] text-gray-600 font-mono mt-0.5">
                                        {t('families.cardModal.regNo', 'Registration No:')} <span
                                        className="font-bold text-[#0369A1]">{selectedUserForCard.templeCode || currentTempleCode}</span> • {t('common.deptBuddhistAffairs', 'Department of Buddhist Affairs')}
                                    </p>
                                </div>

                                {/* Card Middle: Devotee Photo & Official Info */}
                                <div className="py-4 flex items-center gap-4 relative z-10">
                                    <div className="relative flex-shrink-0">
                                        <div
                                            className="w-20 h-20 rounded-2xl bg-[#0C4A6E] border-2 border-[#0284C7] shadow-md flex items-center justify-center text-[#FFE885] font-bold text-2xl ring-4 ring-[#0C4A6E]/20">
                                            {selectedUserForCard.avatar || selectedUserForCard.name?.charAt(0) || 'U'}
                                        </div>
                                        <span
                                            className="absolute -bottom-1.5 -right-1.5 px-1.5 py-0.5 bg-[#0C4A6E] text-[#FFE885] border border-[#0284C7] rounded text-[9px] font-mono font-bold">
                      USR-{selectedUserForCard.id}
                    </span>
                                    </div>

                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                      <span
                          className="px-2 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-900 border border-emerald-300">
                        {getDesignationLabel(selectedUserForCard.designation)}
                      </span>
                                            {selectedUserForCard.status === 'deactivated' ? (
                                                <span
                                                    className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-800">{t('common.suspended', 'Suspended')}</span>
                                            ) : (
                                                <span
                                                    className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#DCFCE7] text-[#166534]">{t('common.active', 'Active')}</span>
                                            )}
                                        </div>

                                        <h3 className="text-[16px] font-bold text-gray-900 font-serif leading-snug mt-1 truncate">
                                            {selectedUserForCard.name || `${selectedUserForCard.firstName || ''} ${selectedUserForCard.lastName || ''}`}
                                        </h3>

                                        {selectedUserForCard.alias && (
                                            <p className="text-[11px] text-gray-600 italic">"{selectedUserForCard.alias}"</p>
                                        )}

                                        <div className="text-[11px] text-gray-700 mt-1 space-y-0.5 font-sans">
                                            <div className="truncate"><span
                                                className="text-gray-500 font-medium">{t('users.cardModal.committee', 'Committee:')}</span>
                                                <strong>{getCommitteeLabel(selectedUserForCard.committeeName)}</strong>
                                            </div>
                                            <div><span
                                                className="text-gray-500 font-medium">{t('users.cardModal.nic', 'NIC:')}</span>
                                                <span className="font-mono">{selectedUserForCard.nic || '-'}</span>
                                            </div>
                                            <div><span
                                                className="text-gray-500 font-medium">{t('users.cardModal.phone', 'Phone:')}</span>
                                                <span className="font-mono">{selectedUserForCard.phone || '-'}</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Card Bottom: Temple Seal & Chief Incumbent Signature */}
                                <div
                                    className="pt-3 border-t-2 border-[#0284C7]/40 flex items-end justify-between relative z-10">
                                    <div className="flex items-center gap-2">
                                        <div
                                            className="w-11 h-11 rounded-full border-2 border-red-700/80 bg-red-50 text-red-800 flex flex-col items-center justify-center text-[7.5px] font-bold uppercase leading-none shadow-xs">
                                            <span>{t('common.seal', 'SEAL')}</span>
                                            <span className="text-[9px] font-mono">{currentSealYear}</span>
                                            <span>{t('common.vihara', 'VIHARA')}</span>
                                        </div>
                                        <div className="text-[9px] text-gray-500 leading-tight">
                                            <div>{t('common.issued', 'Issued')}: {currentIssueDateLabel}</div>
                                            <div>{t('common.validIndefinite', 'Valid: Indefinite')}</div>
                                        </div>
                                    </div>

                                    <div className="text-center">
                                        <div
                                            className="text-[12px] font-serif text-[#0C4A6E] italic leading-tight underline decoration-[#0284C7]">
                                            {currentChiefIncumbent}
                                        </div>
                                        <div
                                            className="text-[8.5px] font-bold uppercase tracking-wider text-gray-500 mt-0.5">
                                            {t('common.chiefIncumbent', 'Chief Incumbent')}
                                        </div>
                                    </div>
                                </div>

                            </div>
                        </div>

                        {/* Modal Actions */}
                        <div className="p-4 px-6 border-t border-gray-200 bg-white flex items-center justify-between">
              <span className="text-[11px] text-gray-500 flex items-center gap-1">
                <span className="material-symbols-outlined text-[15px] text-emerald-700">verified</span>
                  {t('users.cardModal.footerNote', 'Verified Ecclesiastical Identity Credential')}
              </span>
                            <div className="flex items-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setIsUserCardModalOpen(false)}
                                    className="px-4 py-2 rounded-xl text-[12px] font-semibold transition-colors hover:bg-sky-50 bg-white text-sky-800 border border-sky-200 cursor-pointer"
                                >
                                    {t('common.close', 'Close')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => window.print()}
                                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-[12px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-sky-400/50 shadow-md shadow-sky-600/30 transition-all cursor-pointer"
                                >
                                    <span className="material-symbols-outlined text-[17px] text-white">print</span>
                                    <span>{t('users.cardModal.printBtn', 'Print ID Card')}</span>
                                </button>
                            </div>
                        </div>

                    </div>
                </div>
            )}
            {/* ========================================== */}
            {/* MODAL 7: CREATE ANOTHER SUPER ADMINISTRATOR */}
            {/* ========================================== */}
            {isAddSuperAdminOpen && (
                <AddSuperAdminModal
                    onClose={() => setIsAddSuperAdminOpen(false)}
                    onCreated={(name) => {
                        setIsAddSuperAdminOpen(false);
                        setNotificationMsg({
                            type: 'success',
                            title: t('superAdmin.add.createdTitle', 'Super Administrator Created'),
                            desc: t('superAdmin.add.createdDesc', {
                                name,
                                defaultValue: `${name} can now sign in with system-wide access.`,
                            }),
                        });
                        setTimeout(() => setNotificationMsg(null), 5000);
                        /* Pick the new account up in the list without a page reload. */
                        usersApi.getAll({}).then((res) => {
                            const rows = Array.isArray(res.data) ? res.data : [];
                            setUsers((prev) => {
                                const known = new Set(prev.map((u) => String(u.email).toLowerCase()));
                                const added: UserOfficial[] = rows
                                    .filter((u: ApiUserRecord) => u.role === 'super-admin' && !known.has(String(u.email).toLowerCase()))
                                    .map((u: ApiUserRecord) => ({
                                        id: u.id,
                                        firstName: u.firstName || '',
                                        lastName: u.lastName || '',
                                        name: u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim(),
                                        alias: u.alias || '',
                                        email: u.email,
                                        phone: u.phone || '',
                                        nic: u.nic || 'Verified NIC (SL)',
                                        committeeName: 'System Administration',
                                        designation: 'Super Administrator',
                                        role: 'super-admin',
                                        roleDisplay: 'Super Administrator',
                                        roleSubtitle: 'System-wide access \u2022 All temples',
                                        templeName: '',
                                        templeCode: '',
                                        status: 'active' as const,
                                        isPermanent: true,
                                        avatar: u.avatar || 'SA',
                                        avatarBg: u.avatarBg || 'bg-sky-100',
                                        avatarColor: u.avatarColor || 'text-sky-800',
                                        permFamily: true,
                                        permDana: true,
                                        permNotices: true,
                                        permFinance: true,
                                    }));
                                return [...added, ...prev];
                            });
                        }).catch(() => { /* the toast already confirms the account was created */
                        });
                    }}
                />
            )}

            {/* TOAST NOTIFICATION                         */}
            {/* ========================================== */}
            {notificationMsg && (
                <div
                    className="fixed top-20 left-4 right-4 sm:left-auto sm:right-6 sm:w-full z-[90] max-w-md bg-white border border-[#E5E7EB] rounded-2xl shadow-2xl p-4 flex items-start gap-3 animate-fade-up">
                    <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${notificationMsg.type === 'success' ? 'bg-[#DCFCE7] text-[#166534]' : 'bg-[#FEE2E2] text-[#991B1B]'
                        }`}>
            <span className="material-symbols-outlined text-[20px]">
              {notificationMsg.type === 'success' ? 'verified' : 'info'}
            </span>
                    </div>
                    <div className="flex-1 min-w-0">
                        <h4 className="text-[13px] font-bold text-[#111827]">{notificationMsg.title}</h4>
                        <p className="text-[11px] text-[#6B7280] mt-0.5">{notificationMsg.desc}</p>
                    </div>
                </div>
            )}

        </div>
    );
}
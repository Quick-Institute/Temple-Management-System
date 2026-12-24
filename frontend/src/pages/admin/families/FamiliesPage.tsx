import {useEffect, useMemo, useState} from 'react';
import {Link, useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import Sidebar from '../../../components/Sidebar';
import DashboardHeader from '../../../components/temple-admin/DashboardHeader';
import TempleFooterWave, {GoldenLotusIcon} from '../../../components/TempleFooterWave.tsx';
import {
    type ApiFamilyRecord,
    type ApiTempleDetail,
    familiesApi,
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
import {secureRandomInt} from '../../../utils/cryptoRandom';
import {updateSessionFamilies} from '../../../utils/sessionCache';
import {useQrCode} from '../../../utils/useQrCode';
import {buildSecureQrUrl} from '../../../utils/qrSecurity';
import {downloadFlyerImage} from '../../../utils/flyerCanvasGenerator';
import {
    AFFILIATED_TEMPLES,
    type FamilyRecord,
    INITIAL_FAMILIES,
    INITIAL_INCOMING_TRANSFERS,
    SRI_LANKA_DISTRICTS
} from '../../../data/seed';

interface ClearanceCertState {
    family: FamilyRecord;
    transferInfo: {
        destinationDistrict?: string;
        destinationTemple?: string;
        destinationTempleCode?: string;
        transferReason?: string;
        effectiveDate?: string;
        authorizedBy?: string;
        clergyRemarks?: string;
        certificateNumber?: string;
    };
}

function filterTemplesByDistrict(
    templesList: Array<{ name: string; code: string; district: string }>,
    district: string
) {
    const normalized = (district || '').trim().toLowerCase();
    return templesList.filter(
        (tItem) => (tItem.district || '').trim().toLowerCase() === normalized
    );
}

export default function FamiliesPage() {
    /* The rail folds like the shell's: same hook, same stored choice, so this screen keeps the control. */
    const {collapsed: railCollapsed, toggle: toggleRail} = useRailCollapsed()
    const navigate = useNavigate();
    const {t, i18n} = useTranslation();
    const isSi = i18n.language?.startsWith('si');
    const [dbTempleDetail, setDbTempleDetail] = useState<ApiTempleDetail | null>(null);
    const [dbTempleOfficials, setDbTempleOfficials] = useState<Array<{ name: string; designation: string }>>([]);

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

    const currentTempleCode = temple?.registrationId || temple?.id || '-';
    const currentTempleName = temple?.name || t('temple.defaultName', 'Temple');
    const currentTempleDistrict = dbTempleDetail?.district || temple?.district || 'Colombo';
    const currentTempleVillage = dbTempleDetail?.village || temple?.village || '-';
    const effectiveChiefIncumbentName = dbTempleDetail?.chiefIncumbent || temple?.chiefIncumbent || '';
    const currentChiefIncumbent = effectiveChiefIncumbentName || t('families.transferModal.clergy1', 'Chief Incumbent (Viharadhipathi)');
    const currentChiefIncumbentTitle = effectiveChiefIncumbentName
        ? `${effectiveChiefIncumbentName} (${t('common.chiefIncumbent', 'Chief Incumbent')})`
        : t('families.transferModal.clergy1', 'Chief Incumbent (Viharadhipathi)');

    const authorizingOfficerOptions = useMemo(() => {
        const options: string[] = [];
        const seenNames = new Set<string>();
        const addOption = (name: string, label: string) => {
            const key = name.trim().toLowerCase();
            if (!key || seenNames.has(key)) return;
            seenNames.add(key);
            options.push(label);
        };

        if (effectiveChiefIncumbentName) {
            addOption(effectiveChiefIncumbentName, currentChiefIncumbentTitle);
        }

        for (const official of dbTempleOfficials) {
            if (!official.name?.trim()) continue;
            addOption(official.name, `${official.name} (${official.designation})`);
        }

        if (dbTempleOfficials.length === 0 && dbTempleDetail?.committee && dbTempleDetail.committee.length > 0) {
            for (const member of dbTempleDetail.committee) {
                if (!member.name?.trim()) continue;
                addOption(member.name, `${member.name} (${member.role})`);
            }
        }

        if (options.length === 0) {
            options.push(t('families.transferModal.clergy1', 'Chief Incumbent (Viharadhipathi)'));
            options.push(t('families.transferModal.clergy2', 'Parish Clergy / Dayaka Sabhawa Secretary'));
            options.push(t('families.transferModal.clergy3', 'Dayaka Sabhawa Executive Committee'));
        }
        return options;
    }, [effectiveChiefIncumbentName, currentChiefIncumbentTitle, dbTempleDetail, dbTempleOfficials, t]);

    const currentSecretaryName = useMemo(() => {
        const dbSec = dbTempleOfficials.find((o) => o.name?.trim() && o.designation?.toLowerCase().includes('secretary'));
        if (dbSec?.name) return dbSec.name.trim();
        const committeeSec = (dbTempleDetail?.committee || []).find((m) => m.name?.trim() && m.role?.toLowerCase().includes('secretary'));
        if (committeeSec?.name) return committeeSec.name.trim();
        return t('families.certModal.secretaryTitle', 'Secretary, Dayaka Sabhawa');
    }, [dbTempleDetail, dbTempleOfficials, t]);

    const getStatusLabel = (status?: string) => {
        if (status === 'Deactivated') return t('common.deactivated', 'Deactivated');
        if (status === 'Transferred') return t('common.transferred', 'Transferred');
        return t('common.active', 'Active');
    };

    const getDeactivateReasonLabel = (reason?: string) => {
        switch (reason) {
            case 'Relocated outside parish boundary':
                return t('families.deactivateModal.reasonRelocated', 'Relocated outside parish boundary');
            case 'Devotee voluntary withdrawal / Household request':
                return t('families.deactivateModal.reasonWithdrawal', 'Devotee voluntary withdrawal / Household request');
            case 'Deceased without living successors in household':
                return t('families.deactivateModal.reasonDeceased', 'Deceased without living successors in household');
            case 'Duplicate or erroneous ledger entry':
                return t('families.deactivateModal.reasonDuplicate', 'Duplicate or erroneous ledger entry');
            case 'Extended non-attendance / Clergy directive':
                return t('families.deactivateModal.reasonNonAttendance', 'Extended non-attendance / Clergy directive');
            default:
                return reason || t('families.details.defaultDeactivateReason', 'Parish boundary relocation / administrative directive');
        }
    };

    const getTransferReasonLabel = (reason?: string) => {
        switch (reason) {
            case 'Permanent Residence Relocation':
                return t('families.transferModal.reasonRelocation', 'Permanent Residence Relocation');
            case 'Marriage / Household Reorganization':
                return t('families.transferModal.reasonMarriage', 'Marriage / Household Reorganization');
            case 'Devotee Request to Ancestral Viharaya':
                return t('families.transferModal.reasonAncestral', 'Devotee Request to Ancestral Viharaya');
            case 'Administrative Division Realignment':
                return t('families.transferModal.reasonDivision', 'Administrative Division Realignment');
            default:
                return reason || t('families.transferModal.reasonRelocation', 'Permanent Residence Relocation');
        }
    };

    const getWardLabel = (ward?: string) => {
        return ward ? ward.replace(/-/g, ' ') : '';
    };
    const currentSealYear = new Date().getFullYear();
    const currentBeYear = currentSealYear + 543;
    const currentIssueDateLabel = new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
    const secureQrUrl = useMemo(() => buildSecureQrUrl(currentTempleCode), [currentTempleCode]);
    const {dataUrl: qrDataUrl} = useQrCode(secureQrUrl, {width: 320});

    const [families, setFamilies] = useState<FamilyRecord[]>([]);

    const [isLoading, setIsLoading] = useState(true);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    // Incoming Transfers from other temples state
    const [incomingTransfers, setIncomingTransfers] = useState([]);

    useEffect(() => {
        const handleToggle = () => setMobileMenuOpen((prev) => !prev);
        window.addEventListener('toggle-temple-sidebar', handleToggle);
        return () => window.removeEventListener('toggle-temple-sidebar', handleToggle);
    }, []);

    // Fetch real-time families from PostgreSQL Backend API (FR-23, FR-09) strictly scoped to active temple
    useEffect(() => {
        if (!templeResolved && mismatchedHook) return;
        let isMounted = true;
        /*
     * A Super Administrator administers the platform, not one temple. Scoping their registry to
     * whichever temple happened to be selected first showed an empty list - that temple usually has no
     * households - which read as "the seeded families are missing". Sent without the temple fields the
     * API answers with every household it has.
     */
        const queryParams = user?.role === 'superAdmin'
            ? {}
            : {
                templeCode: temple?.registrationId || undefined,
                templeName: temple?.name || undefined,
                templeId: temple?.id || undefined,
            };
        familiesApi.getAll(queryParams)
            .then((res) => {
                if (isMounted) {
                    const rows = Array.isArray(res.data) ? res.data : [];
                    const mapped = rows.map((f: ApiFamilyRecord) => ({
                        ...f,
                        id: f.familyCode || f.id,
                        key: f.id,
                    }));
                    setFamilies(mapped as unknown as FamilyRecord[]);
                    updateSessionFamilies(mapped);
                }
            })
            .catch((err) => {
                console.warn('Backend API connection offline, utilizing seed data fallback:', err);
                if (isMounted) setFamilies(INITIAL_FAMILIES);
            })
            .finally(() => {
                if (isMounted) setIsLoading(false);
            });
        familiesApi.getIncomingTransfers(queryParams)
            .then((res) => {
                if (isMounted) {
                    setIncomingTransfers(res.data || []);
                }
            })
            .catch((err) => {
                console.warn('Incoming transfers API offline, using seed fallback:', err);
                if (isMounted) setIncomingTransfers(INITIAL_INCOMING_TRANSFERS);
            });

        return () => {
            isMounted = false;
        };
    }, [templeResolved, mismatchedHook, temple?.registrationId, temple?.name, temple?.id, user?.role]);

    const handleRefreshData = () => {
        setIsLoading(true);
        /*
     * A Super Administrator administers the platform, not one temple. Scoping their registry to
     * whichever temple happened to be selected first showed an empty list - that temple usually has no
     * households - which read as "the seeded families are missing". Sent without the temple fields the
     * API answers with every household it has.
     */
        const queryParams = user?.role === 'superAdmin'
            ? {}
            : {
                templeCode: temple?.registrationId || undefined,
                templeName: temple?.name || undefined,
                templeId: temple?.id || undefined,
            };
        familiesApi.getAll(queryParams)
            .then((res) => {
                const rows = Array.isArray(res.data) ? res.data : [];
                const mapped = rows.map((f: ApiFamilyRecord) => ({
                    ...f,
                    id: f.familyCode || f.id,
                    key: f.id,
                }));
                setFamilies(mapped as unknown as FamilyRecord[]);
                updateSessionFamilies(mapped);
            })
            .catch((err) => {
                console.warn('Backend API refresh failed, preserving seed data:', err);
                setFamilies(INITIAL_FAMILIES);
            })
            .finally(() => {
                setIsLoading(false);
            });

        familiesApi.getIncomingTransfers(queryParams)
            .then((res) => {
                setIncomingTransfers(res.data || []);
            })
            .catch((err) => {
                console.warn('Incoming transfers refresh failed:', err);
            });
    };

    const [searchQuery, setSearchQuery] = useState('');
    const [wardFilter, setWardFilter] = useState('all');
    const [statusFilter, setStatusFilter] = useState('all');
    const [currentPage, setCurrentPage] = useState(1);
    const ITEMS_PER_PAGE = 8;
    const [isMobileFilterDrawerOpen, setIsMobileFilterDrawerOpen] = useState(false);

    // Modals state
    const [isDetailsOpen, setIsDetailsOpen] = useState(false);
    const [isDeactivateOpen, setIsDeactivateOpen] = useState(false);
    const [isTransferOpen, setIsTransferOpen] = useState(false);
    const [isEditOpen, setIsEditOpen] = useState(false);
    const [isDeleteOpen, setIsDeleteOpen] = useState(false);
    const [isFamilyCardModalOpen, setIsFamilyCardModalOpen] = useState(false);
    const [selectedFamilyForCard, setSelectedFamilyForCard] = useState<FamilyRecord | null>(null);
    const [isClearanceCertModalOpen, setIsClearanceCertModalOpen] = useState(false);
    const [selectedTransferCert, setSelectedTransferCert] = useState<ClearanceCertState | null>(null);
    const [isFlyerModalOpen, setIsFlyerModalOpen] = useState(false);
    const [selectedFamily, setSelectedFamily] = useState(null);
    const [editingFamily, setEditingFamily] = useState(null);
    const [deletingFamily, setDeletingFamily] = useState(null);

    // Deactivate modal form states
    const [deactivateReason, setDeactivateReason] = useState('');
    const [deactivateNotes, setDeactivateNotes] = useState('');
    const [deactivateAcknowledged, setDeactivateAcknowledged] = useState(false);
    const [deactivateErrors, setDeactivateErrors] = useState<{ reason?: string; notes?: string; ack?: string }>({});

    // Registered active temples for inter-temple transfer dropdown
    const [registeredTemples, setRegisteredTemples] = useState(() => AFFILIATED_TEMPLES);
    const [isTemplesLoading, setIsTemplesLoading] = useState(true);

    // Fetch registered Active temples from backend API (/api/temple-records), excluding current temple
    useEffect(() => {
        let isMounted = true;

        const isCurrentTemple = (name?: string | null, code?: string | null) => {
            const curName = (temple?.name || '').trim().toLowerCase();
            const curCode = (temple?.registrationId || temple?.id || '').trim().toLowerCase();
            const candName = (name || '').trim().toLowerCase();
            const candCode = (code || '').trim().toLowerCase();
            return Boolean((curCode && candCode && curCode === candCode) || (curName && candName && curName === candName));
        };

        templesApi.getActiveList()
            .then((apiTemples) => {
                if (!isMounted) return;
                const mapped = apiTemples
                    .filter((item) => item.name && !isCurrentTemple(item.name, item.registrationId || item.id))
                    .map((item) => ({
                        name: item.name,
                        code: item.registrationId || item.id,
                        district: item.district || '',
                    }));

                if (mapped.length > 0) {
                    setRegisteredTemples(mapped);
                } else {
                    setRegisteredTemples(AFFILIATED_TEMPLES.filter((tItem) => !isCurrentTemple(tItem.name, tItem.code)));
                }

                // Fetch full DB details (chiefIncumbent + committee) for the currently active temple
                const currentDbTemple = apiTemples.find((item) => isCurrentTemple(item.name, item.registrationId || item.id));
                const lookupTempleId = currentDbTemple?.id || temple?.id;
                if (lookupTempleId) {
                    templesApi.getById(lookupTempleId)
                        .then((res) => {
                            if (isMounted && res.temple) setDbTempleDetail(res.temple);
                        })
                        .catch(() => {
                            if (isMounted) setDbTempleDetail(null);
                        });
                } else {
                    setDbTempleDetail(null);
                }

                // Also fetch active temple officials from PostgreSQL public.users
                usersApi.getAll({
                    templeCode: temple?.registrationId,
                    templeName: temple?.name,
                    templeId: currentDbTemple?.id || temple?.id,
                    status: 'active',
                })
                    .then((res) => {
                        if (isMounted && res.data) {
                            setDbTempleOfficials(
                                res.data
                                    .filter((u) => u.name)
                                    .map((u) => ({name: u.name, designation: u.designation || 'Official'}))
                            );
                        }
                    })
                    .catch(() => {
                        if (isMounted) setDbTempleOfficials([]);
                    });
            })
            .catch((err) => {
                console.warn('Could not load registered temples from API, using seed fallback:', err);
                if (isMounted) {
                    setRegisteredTemples(AFFILIATED_TEMPLES.filter((tItem) => !isCurrentTemple(tItem.name, tItem.code)));
                    setDbTempleDetail(null);
                    setDbTempleOfficials([]);
                }
            })
            .finally(() => {
                if (isMounted) setIsTemplesLoading(false);
            });

        return () => {
            isMounted = false;
        };
    }, [temple?.registrationId, temple?.name, temple?.id]);

    // Transfer modal form states
    const [transferData, setTransferData] = useState({
        destinationDistrict: '',
        destinationTemple: '',
        destinationTempleCustom: '',
        destinationTempleCode: '',
        transferReason: 'Permanent Residence Relocation',
        effectiveDate: new Date().toISOString().split('T')[0],
        authorizedBy: '',
        issueCertificate: true,
        transferDanaHistory: true,
        notifyReceivingTemple: true,
        clergyRemarks: ''
    });

    const templesForSelectedDistrict = useMemo(
        () => filterTemplesByDistrict(registeredTemples, transferData.destinationDistrict),
        [registeredTemples, transferData.destinationDistrict]
    );

    const [isIncomingModalOpen, setIsIncomingModalOpen] = useState(false);
    const [selectedIncoming, setSelectedIncoming] = useState(null);
    const [isAcceptModalOpen, setIsAcceptModalOpen] = useState(false);
    const [rejectConfirmTarget, setRejectConfirmTarget] = useState<{ id: string; name: string } | null>(null);
    const [isRejectingTransfer, setIsRejectingTransfer] = useState(false);

    // Acceptance form state
    const [acceptFormData, setAcceptFormData] = useState({
        assignedFamilyId: '',
        assignedWard: '',
        assignedVillage: '',
        onboardDana: true,
        importMerits: true,
        sendWelcomeSms: true,
        clergyEndorsement: '',
        acceptanceNotes: ''
    });

    // Notification message
    const [notificationMsg, setNotificationMsg] = useState(null);

    // Multi-tenancy: isolate records to the currently active temple
    const templeFamilies = useMemo(() => {
        /*
     * A household belongs to the active temple when any of the three identifiers agree. An empty
     * identifier on either side is not a match - comparing `'' === ''` would pull in every household
     * whose temple is unknown.
     */
        return families.filter((f) => {
            if (!temple) return true;
            const curName = (temple.name || '').trim().toLowerCase();
            const curCode = (temple.registrationId || '').trim().toLowerCase();
            const curId = (temple.id || '').trim().toLowerCase();
            const fName = (f.templeName || '').trim().toLowerCase();
            const fCode = (f.templeCode || '').trim().toLowerCase();
            const fId = String((f as unknown as { templeId?: string }).templeId || '').trim().toLowerCase();
            return (curId !== '' && curId === fId)
                || (curCode !== '' && curCode === fCode)
                || (curName !== '' && curName === fName);
        });
    }, [families, temple]);

    const villageFilterOptions = useMemo(() => {
        const map = new Map<string, string>();
        templeFamilies.forEach((f) => {
            const village = (f.village || '').trim();
            if (village) {
                map.set(village.toLowerCase(), village);
            }
        });
        return Array.from(map.entries())
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([, label]) => ({id: label, label}));
    }, [templeFamilies]);

    // Filtered families
    const filteredFamilies = useMemo(() => {
        return templeFamilies.filter((f) => {
            const q = searchQuery.toLowerCase().trim();
            const matchesSearch =
                !q ||
                f.name.toLowerCase().includes(q) ||
                (f.firstName && f.firstName.toLowerCase().includes(q)) ||
                (f.lastName && f.lastName.toLowerCase().includes(q)) ||
                (f.templeName && f.templeName.toLowerCase().includes(q)) ||
                (f.templeCode && f.templeCode.toLowerCase().includes(q)) ||
                (f.alias && f.alias.toLowerCase().includes(q)) ||
                (f.address && f.address.toLowerCase().includes(q)) ||
                (f.village && f.village.toLowerCase().includes(q)) ||
                (f.district && f.district.toLowerCase().includes(q)) ||
                (f.postalCode && f.postalCode.includes(q)) ||
                (f.email && f.email.toLowerCase().includes(q)) ||
                f.phone.includes(q);

            const matchesWard =
                wardFilter === 'all' ||
                f.ward === wardFilter ||
                (f.village && f.village.trim().toLowerCase() === wardFilter.trim().toLowerCase()) ||
                (f.village && f.village.toLowerCase().includes(wardFilter.replace(/-/g, ' ').toLowerCase()));

            const matchesStatus =
                statusFilter === 'all' ||
                f.status === statusFilter;

            return matchesSearch && matchesWard && matchesStatus;
        });
    }, [templeFamilies, searchQuery, wardFilter, statusFilter]);

    const totalFamilyPages = Math.max(1, Math.ceil(filteredFamilies.length / ITEMS_PER_PAGE));
    const safeCurrentPage = Math.min(currentPage, totalFamilyPages);
    const paginatedFamilies = useMemo(() => {
        const start = (safeCurrentPage - 1) * ITEMS_PER_PAGE;
        return filteredFamilies.slice(start, start + ITEMS_PER_PAGE);
    }, [filteredFamilies, safeCurrentPage]);
    const pageStartItem = filteredFamilies.length === 0 ? 0 : (safeCurrentPage - 1) * ITEMS_PER_PAGE + 1;
    const pageEndItem = Math.min(safeCurrentPage * ITEMS_PER_PAGE, filteredFamilies.length);

    // Handlers
    const handleOpenDetails = (family) => {
        setSelectedFamily(family);
        setIsDetailsOpen(true);
    };

    // Edit Family Handlers - Navigates to Dedicated Full Edit Page
    const handleOpenEdit = (family: { id: string | number }) => {
        navigate(`/families/edit/${family.id}`);
    };

    const handleSaveEdit = async (e) => {
        e.preventDefault();
        if (!editingFamily) return;

        const updatedName = editingFamily.name || `${editingFamily.firstName || ''} ${editingFamily.lastName || ''}`.trim();
        const finalized = {...editingFamily, name: updatedName};

        try {
            await familiesApi.update(finalized.id, {
                name: updatedName,
                firstName: finalized.firstName,
                lastName: finalized.lastName,
                nic: finalized.nic,
                phone: finalized.phone,
                email: finalized.email,
                address: finalized.address,
                ward: finalized.ward,
                village: finalized.village,
                gnDivision: finalized.gnDivision,
                memberCount: finalized.members?.length || finalized.memberCount,
                members: finalized.members,
                notes: finalized.notes,
            });

            setFamilies((prev) => {
                const next = prev.map((f) => (f.id === finalized.id ? finalized : f));
                updateSessionFamilies(next as unknown as Record<string, unknown>[]);
                return next;
            });
            if (selectedFamily && selectedFamily.id === finalized.id) {
                setSelectedFamily(finalized);
            }
            setIsEditOpen(false);
            setNotificationMsg({
                type: 'success',
                title: t('families.toast.editTitle', 'Family Details Updated'),
                desc: t('families.toast.editDesc', {
                    name: finalized.name,
                    id: finalized.id,
                    defaultValue: `Ledger record for ${finalized.name} (${finalized.id}) updated successfully.`,
                }),
            });
            setTimeout(() => setNotificationMsg(null), 4000);
        } catch (err) {
            const reason = err instanceof Error ? err.message : 'Unable to save family details';
            setNotificationMsg({
                type: 'error',
                title: t('families.toast.editErrorTitle', 'Failed to Update Family'),
                desc: reason,
            });
            setTimeout(() => setNotificationMsg(null), 5000);
        }
    };

    const handleAddMemberToEdit = () => {
        if (!editingFamily) return;
        setEditingFamily((prev) => ({
            ...prev,
            members: [
                ...(prev.members || []),
                {name: '', role: 'Family Member', age: 25, gender: 'Male'}
            ]
        }));
    };

    const handleRemoveMemberFromEdit = (idx) => {
        if (!editingFamily) return;
        setEditingFamily((prev) => ({
            ...prev,
            members: prev.members.filter((_, i) => i !== idx)
        }));
    };

    const handleMemberChangeInEdit = (idx, field, value) => {
        if (!editingFamily) return;
        const updated = [...editingFamily.members];
        updated[idx] = {...updated[idx], [field]: value};
        setEditingFamily((prev) => ({...prev, members: updated}));
    };

    // Delete Family Handlers
    const handleOpenDelete = (family) => {
        setDeletingFamily(family);
        setIsDeleteOpen(true);
    };

    const handleConfirmDelete = async () => {
        if (!deletingFamily) return;

        try {
            // Call Backend API Delete
            await familiesApi.delete(deletingFamily.id);

            // Record into Audit Trail
            recordAuditAction({
                targetType: 'Family',
                targetName: deletingFamily.name,
                targetId: String(deletingFamily.id),
                action: 'Deleted',
                reason: 'Permanently removed from parish ledger by temple administrator',
                statusBadge: 'deleted',
            });

            setFamilies((prev) => {
                const next = prev.filter((f) => f.id !== deletingFamily.id);
                updateSessionFamilies(next as unknown as Record<string, unknown>[]);
                return next;
            });
            if (selectedFamily && selectedFamily.id === deletingFamily.id) {
                setIsDetailsOpen(false);
                setSelectedFamily(null);
            }
            setIsDeleteOpen(false);
            setNotificationMsg({
                type: 'warning',
                title: t('families.toast.deleteTitle', 'Family Record Deleted'),
                desc: t('families.toast.deleteDesc', {
                    name: deletingFamily.name,
                    id: deletingFamily.id,
                    defaultValue: `${deletingFamily.name} (${deletingFamily.id}) permanently removed from the ledger.`,
                }),
            });
            setTimeout(() => setNotificationMsg(null), 4500);
        } catch (err) {
            const reason = err instanceof Error ? err.message : 'Unable to delete family record';
            setIsDeleteOpen(false);
            setNotificationMsg({
                type: 'error',
                title: t('families.toast.deleteErrorTitle', 'Failed to Delete Family'),
                desc: reason,
            });
            setTimeout(() => setNotificationMsg(null), 5000);
        }
    };

    // Card and Certificate Modal Handlers
    const handleOpenFamilyCard = (family: FamilyRecord) => {
        setSelectedFamilyForCard(family);
        setIsFamilyCardModalOpen(true);
    };

    const handleOpenClearanceCert = (family: FamilyRecord, customTransferData?: ClearanceCertState['transferInfo']) => {
        const info = customTransferData || {
            destinationDistrict: family.district || currentTempleDistrict,
            destinationTemple: transferData.destinationTemple === 'Other' ? (transferData.destinationTempleCustom || t('families.details.affiliatedTemple', 'Affiliated Temple')) : (transferData.destinationTemple || t('families.details.affiliatedTemple', 'Affiliated Temple')),
            destinationTempleCode: transferData.destinationTempleCode || '-',
            transferReason: transferData.transferReason || 'Permanent Residence Relocation',
            effectiveDate: transferData.effectiveDate || new Date().toISOString().split('T')[0],
            authorizedBy: transferData.authorizedBy || currentChiefIncumbentTitle,
            clergyRemarks: transferData.clergyRemarks || t('families.certModal.defaultRemarks', 'All parish dues, Dana quotas, and records reconciled.')
        };
        setSelectedTransferCert({family, transferInfo: info});
        setIsClearanceCertModalOpen(true);
    };

    // Export Registered Families to CSV
    const exportFamiliesToCSV = () => {
        const headers = [
            'Family ID',
            'Household Head Name',
            'Alias / Title',
            'Primary Phone',
            'Email',
            'Street Address',
            'Village',
            'District',
            'Postal Code',
            'Parish Ward',
            'Enrollment Mode',
            'Ledger Status',
            'Household Members Count',
            'Household Members Summary'
        ];

        const rows = families.map((f: FamilyRecord) => [
            `"${f.id || ''}"`,
            `"${((f.name as string) || `${(f.firstName as string) || ''} ${(f.lastName as string) || ''}`).replace(/"/g, '""')}"`,
            `"${((f.alias as string) || '').replace(/"/g, '""')}"`,
            `"${f.phone || ''}"`,
            `"${f.email || ''}"`,
            `"${((f.address as string) || '').replace(/"/g, '""')}"`,
            `"${((f.village as string) || '').replace(/"/g, '""')}"`,
            `"${((f.district as string) || '').replace(/"/g, '""')}"`,
            `"${f.postalCode || ''}"`,
            `"${f.ward || ''}"`,
            `"${f.enrollmentMode || ''}"`,
            `"${f.status || 'Active'}"`,
            f.members ? (f.members as unknown[]).length : 1,
            `"${((f.members as {
                name: string;
                role: string
            }[]) || []).map((m) => `${m.name} (${m.role})`).join('; ').replace(/"/g, '""')}"`
        ]);

        const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
        const blob = new Blob([csvContent], {type: 'text/csv;charset=utf-8;'});
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `Temple_Families_Ledger_${currentSealYear}_${new Date().toISOString().split('T')[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        setNotificationMsg({
            type: 'success',
            title: t('families.toast.exportTitle', 'Family Ledger Exported'),
            desc: t('families.toast.exportDesc', {
                count: families.length,
                defaultValue: `Exported ${families.length} devotee household records into CSV format.`,
            }),
        });
        setTimeout(() => setNotificationMsg(null), 4500);
    };

    // Print Official Dayaka Ledger Report
    const handlePrintRegistry = () => {
        setNotificationMsg({
            type: 'info',
            title: t('families.toast.printTitle', 'Preparing Printable Roster'),
            desc: t('families.toast.printDesc', {
                count: filteredFamilies.length,
                defaultValue: `Formatting parish ledger with ${filteredFamilies.length} records for A4 print and PDF generation.`,
            }),
        });
        setTimeout(() => {
            window.print();
        }, 400);
    };

    const handleOpenDeactivate = (family: FamilyRecord) => {
        setSelectedFamily(family);
        setDeactivateReason('');
        setDeactivateNotes('');
        setDeactivateAcknowledged(false);
        setDeactivateErrors({});
        setIsDeactivateOpen(true);
    };

    const handleConfirmDeactivate = async () => {
        if (!selectedFamily) return;

        // Strict Required Validations for Deactivation
        const errors: { reason?: string; notes?: string; ack?: string } = {};
        if (!deactivateReason || !deactivateReason.trim()) {
            errors.reason = t('families.deactivateModal.errReason', 'Please select a primary reason for deactivating this household record.');
        }
        if (!deactivateNotes || deactivateNotes.trim().length < 5) {
            errors.notes = t('families.deactivateModal.errNotes', 'Administrative notes / clergy reference is required (minimum 5 characters).');
        }
        if (!deactivateAcknowledged) {
            errors.ack = t('families.deactivateModal.errAck', 'You must confirm that this deactivation has been authorized by clergy or secretary.');
        }

        if (Object.keys(errors).length > 0) {
            setDeactivateErrors(errors);
            return;
        }

        try {
            // Call Backend API Status Deactivate (FR-16)
            await familiesApi.updateStatus(selectedFamily.id, {
                status: 'Deactivated',
                deactivateReason,
                deactivateNotes,
            });

            const updated = families.map((f) =>
                f.id === selectedFamily.id
                    ? {
                        ...f,
                        status: 'Deactivated' as const,
                        deactivationReason: deactivateReason,
                        deactivationNotes: deactivateNotes,
                        deactivatedAt: new Date().toISOString()
                    }
                    : f
            );
            setFamilies(updated);
            updateSessionFamilies(updated as unknown as Record<string, unknown>[]);

            setSelectedFamily({
                ...selectedFamily,
                status: 'Deactivated',
                deactivationReason: deactivateReason,
                deactivationNotes: deactivateNotes
            });

            // Record into immutable audit logs
            recordAuditAction({
                targetType: 'Family',
                targetName: selectedFamily.name,
                targetId: String(selectedFamily.id),
                action: 'Deactivated',
                reason: `${deactivateReason} ${deactivateNotes ? `• ${deactivateNotes}` : ''}`,
                statusBadge: 'deactivated',
            });

            setIsDeactivateOpen(false);
            setNotificationMsg({
                type: 'warning',
                title: t('families.toast.deactivateTitle', 'Family Ledger Record Deactivated'),
                desc: t('families.toast.deactivateDesc', {
                    name: selectedFamily.name,
                    id: selectedFamily.id,
                    defaultValue: `${selectedFamily.name} (${selectedFamily.id}) has been formally deactivated in the parish ledger. Administrative action logged.`,
                }),
            });
            setTimeout(() => setNotificationMsg(null), 5500);
        } catch (err) {
            const reason = err instanceof Error ? err.message : 'Unable to deactivate family record';
            setNotificationMsg({
                type: 'error',
                title: t('families.toast.deactivateErrorTitle', 'Failed to Deactivate Family'),
                desc: reason,
            });
            setTimeout(() => setNotificationMsg(null), 5500);
        }
    };

    const handleReactivateFamily = async (family) => {
        try {
            // Call Backend API Status Reactivate (FR-16)
            await familiesApi.updateStatus(family.id, {
                status: 'Active',
                deactivateReason: undefined,
                deactivateNotes: undefined,
            });

            const updated = families.map((f) =>
                f.id === family.id
                    ? {
                        ...f,
                        status: 'Active' as const,
                        deactivationReason: undefined,
                        deactivationNotes: undefined
                    }
                    : f
            );
            setFamilies(updated);
            updateSessionFamilies(updated as unknown as Record<string, unknown>[]);

            if (selectedFamily && selectedFamily.id === family.id) {
                setSelectedFamily({
                    ...selectedFamily,
                    status: 'Active',
                    deactivationReason: undefined,
                    deactivationNotes: undefined
                });
            }

            // Record into immutable audit logs
            recordAuditAction({
                targetType: 'Family',
                targetName: family.name,
                targetId: String(family.id),
                action: 'Reactivated',
                reason: 'Reinstated to active parish register / devotions resumed',
                statusBadge: 'active',
            });

            setNotificationMsg({
                type: 'success',
                title: t('families.toast.reactivateTitle', 'Family Account Reactivated'),
                desc: t('families.toast.reactivateDesc', {
                    name: family.name,
                    id: family.id,
                    defaultValue: `${family.name} (${family.id}) has been successfully reinstated into the active Dayaka register.`,
                }),
            });
            setTimeout(() => setNotificationMsg(null), 4500);
        } catch (err) {
            const reason = err instanceof Error ? err.message : 'Unable to reactivate family record';
            setNotificationMsg({
                type: 'error',
                title: t('families.toast.reactivateErrorTitle', 'Failed to Reactivate Family'),
                desc: reason,
            });
            setTimeout(() => setNotificationMsg(null), 5500);
        }
    };

    const handleOpenTransfer = (family) => {
        setSelectedFamily(family);
        const initialDistrict = SRI_LANKA_DISTRICTS.includes(family.district)
            ? family.district
            : (registeredTemples[0]?.district || currentTempleDistrict);
        const districtTemples = filterTemplesByDistrict(registeredTemples, initialDistrict);
        const firstMatch = districtTemples[0];

        setTransferData({
            destinationDistrict: initialDistrict,
            destinationTemple: firstMatch ? firstMatch.name : 'Other',
            destinationTempleCustom: '',
            destinationTempleCode: firstMatch ? firstMatch.code : '',
            transferReason: 'Permanent Residence Relocation',
            effectiveDate: new Date().toISOString().split('T')[0],
            authorizedBy: authorizingOfficerOptions[0] || currentChiefIncumbentTitle,
            issueCertificate: true,
            transferDanaHistory: true,
            notifyReceivingTemple: true,
            clergyRemarks: ''
        });
        setIsTransferOpen(true);
    };

    const handleDestinationDistrictChange = (nextDistrict: string) => {
        const districtTemples = filterTemplesByDistrict(registeredTemples, nextDistrict);
        const firstMatch = districtTemples[0];
        setTransferData((prev) => ({
            ...prev,
            destinationDistrict: nextDistrict,
            destinationTemple: firstMatch ? firstMatch.name : 'Other',
            destinationTempleCode: firstMatch ? firstMatch.code : '',
            destinationTempleCustom: '',
        }));
    };

    const handleDestinationTempleSelect = (val: string) => {
        if (val === 'Other') {
            setTransferData((prev) => ({
                ...prev,
                destinationTemple: 'Other',
                destinationTempleCode: ''
            }));
        } else {
            const match = registeredTemples.find((tItem) => tItem.name === val);
            setTransferData((prev) => ({
                ...prev,
                destinationTemple: val,
                destinationTempleCode: match ? match.code : '',
                destinationDistrict: match && match.district ? match.district : prev.destinationDistrict
            }));
        }
    };

    const handleConfirmTransfer = async (e) => {
        e.preventDefault();
        if (!selectedFamily) return;
        const destName = transferData.destinationTemple === 'Other'
            ? (transferData.destinationTempleCustom || 'Affiliated Temple')
            : transferData.destinationTemple;

        const clearanceTrackingCode = `CERT-TR-${currentSealYear}-${secureRandomInt(1000, 10000)}`;

        try {
            // Call Backend API Transfer (FR-35, FR-36, FR-16)
            await familiesApi.transfer(selectedFamily.id, {
                destinationDistrict: transferData.destinationDistrict,
                destinationTemple: destName,
                destinationTempleCode: transferData.destinationTempleCode,
                transferReason: transferData.transferReason,
                effectiveDate: transferData.effectiveDate,
                authorizedBy: transferData.authorizedBy,
                clergyRemarks: transferData.clergyRemarks,
                issueCertificate: transferData.issueCertificate,
                transferDanaHistory: transferData.transferDanaHistory,
                notifyReceivingTemple: transferData.notifyReceivingTemple,
                certificateNumber: clearanceTrackingCode,
            });

            const updated = families.map((f) =>
                f.id === selectedFamily.id
                    ? {
                        ...f,
                        status: 'Transferred' as const,
                        enrollmentMode: `Transferred to ${destName.split('-')[0].trim()}`,
                        enrollmentType: 'transfer' as const,
                        transferData: {
                            destinationTemple: destName,
                            destinationDistrict: transferData.destinationDistrict,
                            destinationTempleCode: transferData.destinationTempleCode,
                            transferReason: transferData.transferReason,
                            effectiveDate: transferData.effectiveDate,
                            authorizedBy: transferData.authorizedBy,
                            clergyRemarks: transferData.clergyRemarks,
                            certificateNumber: clearanceTrackingCode
                        }
                    }
                    : f
            );
            setFamilies(updated);
            updateSessionFamilies(updated as unknown as Record<string, unknown>[]);

            setIsTransferOpen(false);
            setNotificationMsg({
                type: 'success',
                title: t('families.toast.transferTitle', 'Inter-Temple Transfer Dispatched'),
                desc: t('families.toast.transferDesc', {
                    name: selectedFamily.name,
                    id: selectedFamily.id,
                    dest: destName,
                    cert: clearanceTrackingCode,
                    defaultValue: `Official clearance issued for ${selectedFamily.name} (${selectedFamily.id}) to ${destName}. Clearance Certificate #${clearanceTrackingCode} generated.`,
                }),
            });
            setTimeout(() => setNotificationMsg(null), 6500);
        } catch (err) {
            const reason = err instanceof Error ? err.message : 'Unable to reach temple server';
            setNotificationMsg({
                type: 'error',
                title: t('families.toast.transferErrorTitle', 'Transfer Failed'),
                desc: t('families.toast.transferErrorDesc', {
                    name: selectedFamily.name,
                    id: selectedFamily.id,
                    reason,
                    defaultValue: `Could not complete transfer for ${selectedFamily.name} (${selectedFamily.id}): ${reason}`,
                }),
            });
            setTimeout(() => setNotificationMsg(null), 6500);
        }
    };

    // Incoming Transfer Handlers
    const handleStartAcceptIncoming = (incoming) => {
        setSelectedIncoming(incoming);
        const nextIdNum = secureRandomInt(820, 990);
        const initialVillage = incoming.newVillage || temple?.village || '';
        const initialWard = initialVillage
            ? initialVillage.trim().toLowerCase().replace(/\s+/g, '-')
            : (incoming.ward || '');
        setAcceptFormData({
            assignedFamilyId: `FAM-0${nextIdNum}`,
            assignedWard: initialWard,
            assignedVillage: initialVillage,
            onboardDana: true,
            importMerits: true,
            sendWelcomeSms: true,
            clergyEndorsement: authorizingOfficerOptions[0] || currentChiefIncumbentTitle,
            acceptanceNotes: `Transferred under clearance cert ${incoming.certificateNumber} from ${incoming.originTempleName}.`
        });
        setIsAcceptModalOpen(true);
    };

    const handleConfirmAcceptIncoming = async (e) => {
        e.preventDefault();
        if (!selectedIncoming) return;

        const newEnrolledFamily = {
            key: `transfer_${Date.now()}`,
            id: acceptFormData.assignedFamilyId,
            templeName: currentTempleName,
            templeCode: currentTempleCode,
            firstName: selectedIncoming.firstName,
            lastName: selectedIncoming.lastName,
            name: selectedIncoming.name,
            alias: `Transferred from ${(selectedIncoming.originTempleName || 'Affiliated Temple').split('-')[0].trim()}`,
            email: selectedIncoming.email,
            phone: selectedIncoming.phone,
            address: selectedIncoming.newAddress,
            village: acceptFormData.assignedVillage,
            district: selectedIncoming.district || currentTempleDistrict,
            postalCode: selectedIncoming.postalCode || temple?.postalCode || '',
            ward: acceptFormData.assignedWard,
            status: 'Active' as const,
            enrollmentMode: `Transferred from ${(selectedIncoming.originTempleName || 'Affiliated Temple').split('-')[0].trim()}`,
            enrollmentType: 'transfer' as const,
            certificateNumber: selectedIncoming.certificateNumber,
            members: selectedIncoming.members || []
        };

        const isSeedIncoming = String(selectedIncoming.id).startsWith('TRF-IN-');
        try {
            // Persist acceptance to PostgreSQL Backend API
            await familiesApi.acceptIncomingTransfer(selectedIncoming.id, {
                assignedFamilyId: acceptFormData.assignedFamilyId,
                assignedWard: acceptFormData.assignedWard,
                assignedVillage: acceptFormData.assignedVillage,
                destinationTempleCode: temple?.registrationId || temple?.id,
                destinationTempleName: temple?.name || currentTempleName,
                clergyEndorsement: acceptFormData.clergyEndorsement,
                acceptanceNotes: acceptFormData.acceptanceNotes,
            });

            const res = await familiesApi.getAll({
                templeCode: temple?.registrationId,
                templeName: temple?.name,
                templeId: temple?.id,
            });
            if (res?.data && res.data.length > 0) {
                const mapped = res.data.map((f: ApiFamilyRecord) => ({
                    ...f,
                    id: f.familyCode || f.id,
                    key: f.id,
                }));
                setFamilies(mapped as unknown as FamilyRecord[]);
                updateSessionFamilies(mapped);
            } else {
                const updatedFamilies = [newEnrolledFamily, ...families];
                setFamilies(updatedFamilies);
                updateSessionFamilies(updatedFamilies as unknown as Record<string, unknown>[]);
            }
        } catch (err) {
            if (!isSeedIncoming) {
                const reason = err instanceof Error ? err.message : 'Unable to accept transfer';
                setNotificationMsg({
                    type: 'error',
                    title: t('families.toast.acceptErrorTitle', 'Transfer Acceptance Failed'),
                    desc: reason,
                });
                setTimeout(() => setNotificationMsg(null), 6500);
                return;
            }
            const updatedFamilies = [newEnrolledFamily, ...families];
            setFamilies(updatedFamilies);
            updateSessionFamilies(updatedFamilies as unknown as Record<string, unknown>[]);
        }

        const remainingIncoming = incomingTransfers.filter((tItem) => tItem.id !== selectedIncoming.id);
        setIncomingTransfers(remainingIncoming);

        setIsAcceptModalOpen(false);
        if (remainingIncoming.length === 0) {
            setIsIncomingModalOpen(false);
        }

        const originTrimmed = (selectedIncoming.originTempleName || t('families.details.affiliatedTemple', 'Affiliated Temple')).split('-')[0].trim();
        setNotificationMsg({
            type: 'success',
            title: t('families.toast.acceptTitle', 'Parish Transfer Accepted & Enrolled'),
            desc: t('families.toast.acceptDesc', {
                name: selectedIncoming.name,
                origin: originTrimmed,
                id: acceptFormData.assignedFamilyId,
                defaultValue: `${selectedIncoming.name} from ${originTrimmed} has been formally enrolled into the Dayaka Ledger as ${acceptFormData.assignedFamilyId}.`,
            }),
        });
        setTimeout(() => setNotificationMsg(null), 6500);
    };

    const handleRejectIncoming = (incomingId: string, name: string) => {
        setRejectConfirmTarget({id: incomingId, name});
    };

    const handleConfirmRejectIncoming = async () => {
        if (!rejectConfirmTarget) return;
        const {id: incomingId, name} = rejectConfirmTarget;
        const isSeedIncoming = String(incomingId).startsWith('TRF-IN-');
        setIsRejectingTransfer(true);
        try {
            await familiesApi.rejectIncomingTransfer(incomingId, {});
        } catch (err) {
            if (!isSeedIncoming) {
                const reason = err instanceof Error ? err.message : 'Unable to return transfer request';
                setNotificationMsg({
                    type: 'error',
                    title: t('families.toast.rejectErrorTitle', 'Failed to Return Transfer Request'),
                    desc: reason,
                });
                setTimeout(() => setNotificationMsg(null), 6000);
                setIsRejectingTransfer(false);
                return;
            }
        }
        const remainingIncoming = incomingTransfers.filter((tItem) => tItem.id !== incomingId);
        setIncomingTransfers(remainingIncoming);
        setRejectConfirmTarget(null);
        setIsRejectingTransfer(false);
        setNotificationMsg({
            type: 'warning',
            title: t('families.toast.rejectTitle', 'Transfer Request Returned'),
            desc: t('families.toast.rejectDesc', {
                name,
                defaultValue: `Incoming transfer request for ${name} was returned with notification dispatched to the origin viharaya.`,
            }),
        });
        setTimeout(() => setNotificationMsg(null), 5000);
    };

    const handleCopyLink = () => {
        if (navigator.clipboard) {
            navigator.clipboard.writeText(secureQrUrl).catch(() => {
            });
        }
        setNotificationMsg({
            type: 'success',
            title: t('families.qr.copyTitle', 'Enrollment Link Copied'),
            desc: t('families.qr.copySuccess', 'Secure Temple enrollment direct link copied to clipboard!'),
        });
        setTimeout(() => setNotificationMsg(null), 4000);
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

                {/* Toast Notification (Floating Glassmorphism Animated Alert) */}
                {notificationMsg && (
                    <div
                        className="fixed top-20 left-4 right-4 sm:left-auto sm:right-6 sm:w-full z-[100] max-w-md bg-white/95 backdrop-blur-md border border-sky-300 rounded-2xl shadow-[0_16px_36px_rgba(2,132,199,0.18)] p-4 overflow-hidden animate-fade-up">
                        <div className="flex items-start gap-3">
                            <div
                                className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm ${notificationMsg.type === 'success'
                                    ? 'bg-gradient-to-br from-[#0284C7] to-[#0369A1] text-white'
                                    : notificationMsg.type === 'error'
                                        ? 'bg-gradient-to-br from-rose-500 to-rose-600 text-white'
                                        : 'bg-gradient-to-br from-amber-500 to-amber-600 text-white'
                                }`}>
                <span className="material-symbols-outlined text-[20px]">
                  {notificationMsg.type === 'success' ? 'check_circle' : notificationMsg.type === 'error' ? 'error' : 'info'}
                </span>
                            </div>
                            <div className="flex-1 min-w-0 pr-2">
                                <h5 className="text-[13.5px] font-bold text-[#0C4A6E] leading-tight">{notificationMsg.title}</h5>
                                <p className="text-[12px] text-slate-600 mt-1 leading-snug">{notificationMsg.desc}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setNotificationMsg(null)}
                                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition-colors"
                                title="Dismiss"
                            >
                                <span className="material-symbols-outlined text-[16px]">close</span>
                            </button>
                        </div>
                        {/* Animated progress bar */}
                        <div className="absolute bottom-0 left-0 right-0 h-1 bg-sky-100">
                            <div
                                className="h-full bg-gradient-to-r from-[#0284C7] to-[#38BDF8] toast-progress-bar"></div>
                        </div>
                    </div>
                )}

                {/* Families Page Main Content Body (Matched to Dashboard Width & Styling) */}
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
                {t('families.title', 'Dayaka Family Registry')},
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
                    {/* SECTION 2: FIVE STAT KPI CARDS (COMPACT & BALANCED)      */}
                    {/* ======================================================== */}
                    <section
                        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3 animate-fade-up delay-1">
                        {/* 1. Total Registered Families (Sky Blue) */}
                        <div
                            className="bg-white rounded-xl p-2.5 sm:p-3.5 border border-[#EDECE8] shadow-[0_1px_3px_rgba(0,0,0,0.02)] flex items-center justify-between hover:shadow-md hover:border-sky-300 transition-all">
                            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                                <div
                                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-full flex items-center justify-center bg-[#E0F2FE] text-[#0284C7] shadow-2xs flex-shrink-0">
                                    <span
                                        className="material-symbols-outlined text-[17px] sm:text-[20px]">family_restroom</span>
                                </div>
                                <div className="min-w-0">
                                    <div
                                        className="text-[10px] sm:text-[11.5px] text-gray-500 font-medium truncate">{t('families.kpi.total', 'Total Families')}</div>
                                    <div
                                        className="text-[16px] sm:text-[22px] font-bold text-gray-900 leading-tight mt-0.5">{templeFamilies.length}</div>
                                    <div
                                        className="text-[9.5px] sm:text-[10.5px] text-[#16A34A] font-semibold flex items-center gap-0.5 mt-0.5">
                                        <span>{t('families.kpi.activeCount', {
                                            count: templeFamilies.filter(f => f.status === 'Active').length,
                                            defaultValue: `↑ ${templeFamilies.filter(f => f.status === 'Active').length} active`
                                        })}</span>
                                    </div>
                                </div>
                            </div>
                            <span
                                className="hidden sm:block material-symbols-outlined text-sky-400 text-[17px]">chevron_right</span>
                        </div>

                        {/* 2. Active Households (Mint Green) */}
                        <div
                            className="bg-white rounded-xl p-2.5 sm:p-3.5 border border-[#EDECE8] shadow-[0_1px_3px_rgba(0,0,0,0.02)] flex items-center justify-between hover:shadow-md hover:border-sky-300 transition-all">
                            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                                <div
                                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-full flex items-center justify-center bg-[#DCFCE7] text-[#16A34A] shadow-2xs flex-shrink-0">
                                    <span className="material-symbols-outlined text-[17px] sm:text-[20px]">home</span>
                                </div>
                                <div className="min-w-0">
                                    <div
                                        className="text-[10px] sm:text-[11.5px] text-gray-500 font-medium truncate">{t('families.kpi.active', 'Active Dayakas')}</div>
                                    <div
                                        className="text-[16px] sm:text-[22px] font-bold text-gray-900 leading-tight mt-0.5">
                                        {templeFamilies.filter(f => f.status === 'Active').length}
                                    </div>
                                    <div
                                        className="text-[9.5px] sm:text-[10.5px] text-[#16A34A] font-semibold flex items-center gap-0.5 mt-0.5">
                                        <span>{t('families.kpi.parish', 'Parish Devotees')}</span>
                                    </div>
                                </div>
                            </div>
                            <span
                                className="hidden sm:block material-symbols-outlined text-emerald-400 text-[17px]">chevron_right</span>
                        </div>

                        {/* 3. Incoming Transfers (Warm Honey Amber) */}
                        <div
                            className="bg-white rounded-xl p-2.5 sm:p-3.5 border border-[#EDECE8] shadow-[0_1px_3px_rgba(0,0,0,0.02)] flex items-center justify-between hover:shadow-md hover:border-amber-300 transition-all">
                            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                                <div
                                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-full flex items-center justify-center bg-[#FEF3C7] text-[#D97706] shadow-2xs flex-shrink-0">
                                    <span
                                        className="material-symbols-outlined text-[17px] sm:text-[20px]">move_to_inbox</span>
                                </div>
                                <div className="min-w-0">
                                    <div
                                        className="text-[10px] sm:text-[11.5px] text-gray-500 font-medium truncate">{t('families.kpi.transfersIn', 'Transfers In')}</div>
                                    <div
                                        className="text-[16px] sm:text-[22px] font-bold text-gray-900 leading-tight mt-0.5">{incomingTransfers.length}</div>
                                    <div
                                        className="text-[9.5px] sm:text-[10.5px] text-[#D97706] font-semibold flex items-center gap-0.5 mt-0.5">
                                        <span>{t('families.kpi.pending', 'Pending')} ({incomingTransfers.length})</span>
                                    </div>
                                </div>
                            </div>
                            <span
                                className="hidden sm:block material-symbols-outlined text-amber-400 text-[17px]">chevron_right</span>
                        </div>

                        {/* 4. Parish Wards (Soft Lilac / Purple) */}
                        <div
                            className="bg-white rounded-xl p-2.5 sm:p-3.5 border border-[#EDECE8] shadow-[0_1px_3px_rgba(0,0,0,0.02)] flex items-center justify-between hover:shadow-md hover:border-purple-300 transition-all">
                            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                                <div
                                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-full flex items-center justify-center bg-[#F3E8FF] text-[#9333EA] shadow-2xs flex-shrink-0">
                                    <span className="material-symbols-outlined text-[17px] sm:text-[20px]">map</span>
                                </div>
                                <div className="min-w-0">
                                    <div
                                        className="text-[10px] sm:text-[11.5px] text-gray-500 font-medium truncate">{t('families.kpi.wards', 'Parish Wards')}</div>
                                    <div
                                        className="text-[16px] sm:text-[22px] font-bold text-gray-900 leading-tight mt-0.5">{t('families.kpi.wardsCount', '4 Wards')}</div>
                                    <div
                                        className="text-[9.5px] sm:text-[10.5px] text-purple-600 font-semibold flex items-center gap-0.5 mt-0.5">
                                        <span>{t('families.kpi.synced', 'Villages Synced')}</span>
                                    </div>
                                </div>
                            </div>
                            <span
                                className="hidden sm:block material-symbols-outlined text-purple-400 text-[17px]">chevron_right</span>
                        </div>

                        {/* 5. Deactivated / Transferred (Soft Rose Pink) */}
                        <div
                            className="bg-white rounded-xl p-2.5 sm:p-3.5 border border-[#EDECE8] shadow-[0_1px_3px_rgba(0,0,0,0.02)] flex items-center justify-between hover:shadow-md hover:border-rose-300 transition-all col-span-2 sm:col-span-1">
                            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                                <div
                                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-full flex items-center justify-center bg-[#FFE4E6] text-[#E11D48] shadow-2xs flex-shrink-0">
                                    <span
                                        className="material-symbols-outlined text-[17px] sm:text-[20px]">archive</span>
                                </div>
                                <div className="min-w-0">
                                    <div
                                        className="text-[10px] sm:text-[11.5px] text-gray-500 font-medium truncate">{t('families.kpi.deactivated', 'Deactivated')}</div>
                                    <div
                                        className="text-[16px] sm:text-[22px] font-bold text-gray-900 leading-tight mt-0.5">
                                        {families.filter(f => f.status === 'Deactivated' || f.status === 'Transferred').length}
                                    </div>
                                    <div
                                        className="text-[9.5px] sm:text-[10.5px] text-rose-600 font-semibold flex items-center gap-0.5 mt-0.5">
                                        <span>{t('families.kpi.archived', 'Archived Records')}</span>
                                    </div>
                                </div>
                            </div>
                            <span
                                className="hidden sm:block material-symbols-outlined text-rose-400 text-[17px]">chevron_right</span>
                        </div>
                    </section>

                    {/* Action Buttons Strip */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 animate-fade-up">
                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                            <button
                                type="button"
                                onClick={() => setIsIncomingModalOpen(true)}
                                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11px] sm:text-[12px] font-semibold transition-all hover:bg-blue-50 bg-white text-[#1E40AF] border border-blue-200 shadow-2xs cursor-pointer"
                            >
                                <span
                                    className="material-symbols-outlined text-[16px] text-[#2563EB]">move_to_inbox</span>
                                <span>{t('families.kpi.transfersIn', 'Transfers In')} ({incomingTransfers.length})</span>
                            </button>
                            <button
                                type="button"
                                onClick={exportFamiliesToCSV}
                                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11px] sm:text-[12px] font-semibold transition-all hover:bg-sky-50 bg-white text-[#0C4A6E] border border-sky-200 shadow-2xs hover:border-[#0284C7] cursor-pointer"
                                title={t('families.btn.exportTitle', 'Download complete registry in CSV format')}
                            >
                                <span className="material-symbols-outlined text-[16px] text-[#0284C7]">download</span>
                                <span>{t('families.btn.exportCsv', 'Export (CSV)')}</span>
                            </button>
                            <button
                                type="button"
                                onClick={handlePrintRegistry}
                                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11px] sm:text-[12px] font-semibold transition-all hover:bg-sky-50 bg-white text-slate-700 border border-slate-200 shadow-2xs hover:border-[#0284C7] cursor-pointer"
                                title={t('families.btn.printTitle', 'Print formal parish Dayaka Ledger report / PDF')}
                            >
                                <span className="material-symbols-outlined text-[16px] text-slate-600">print</span>
                                <span>{t('families.btn.printReport', 'Print Report')}</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleRefreshData}
                                className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-[11px] sm:text-[12px] font-semibold transition-all hover:bg-sky-50 bg-white text-[#0284C7] border border-sky-200 shadow-2xs hover:border-[#0284C7] cursor-pointer"
                                title={t('families.btn.refreshTitle', 'Refresh Ledger Data')}
                            >
                                <span
                                    className={`material-symbols-outlined text-[16px] ${isLoading ? 'animate-spin' : ''}`}>refresh</span>
                                <span className="hidden md:inline">{t('families.btn.refresh', 'Refresh')}</span>
                            </button>
                        </div>
                        <Link
                            to="/families/add"
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2 rounded-xl text-[12px] sm:text-[13px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-[#38BDF8]/50 shadow-sm cursor-pointer shadow-sky-600/30"
                        >
                            <span className="material-symbols-outlined text-[18px] text-white">person_add</span>
                            <span>+ {t('families.addFamily', 'Register Family')}</span>
                        </Link>
                    </div>

                    {/* Featured Temple QR Code Card */}
                    <div className="card relative overflow-hidden animate-fade-up delay-1 border border-sky-100">
                        <div className="h-1 w-full bg-gradient-to-r from-[#0284C7] via-[#0369A1] to-[#0284C7]"></div>
                        <div
                            className="p-3.5 sm:p-6 lg:p-7 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-4 sm:gap-6 relative bg-white">
                            <div
                                className="absolute right-0 bottom-0 pointer-events-none opacity-[0.03] translate-x-12 translate-y-12">
                                <svg className="text-[#0284C7]" fill="currentColor" height="420" viewBox="0 0 100 100"
                                     width="420">
                                    <path
                                        d="M50 5 C55 25 75 35 95 50 C75 65 55 75 50 95 C45 75 25 65 5 50 C25 35 45 25 50 5 Z"></path>
                                </svg>
                            </div>

                            {/* QR Code Container */}
                            <div className="flex items-center gap-3 sm:gap-5 flex-shrink-0">
                                <div
                                    className="relative p-2 sm:p-2.5 rounded-xl sm:rounded-2xl shadow-2xs flex flex-col items-center border bg-[#F0F9FF] border-sky-100">
                                    <div
                                        className="relative w-20 h-20 sm:w-28 sm:h-28 rounded-lg p-1.5 flex items-center justify-center shadow-inner bg-white overflow-hidden">
                                        {qrDataUrl ? (
                                            <img src={qrDataUrl} alt="Temple Dayaka QR"
                                                 className="w-full h-full object-contain"/>
                                        ) : (
                                            <div className="animate-pulse bg-sky-100 w-full h-full rounded"/>
                                        )}
                                    </div>
                                </div>
                                <div className="block sm:hidden min-w-0">
                                    <span
                                        className="text-[10px] uppercase font-bold text-[#0284C7] tracking-wider block">{t('families.qr.scanToJoin', 'Scan to Join')}</span>
                                    <h4 className="text-[13px] font-bold text-gray-900 leading-tight">{t('families.qr.templeQr', 'Temple Dayaka QR')}</h4>
                                    <span
                                        className="text-[10.5px] text-sky-700 font-mono mt-0.5 block">{currentTempleCode}</span>
                                </div>
                            </div>

                            {/* QR Details */}
                            <div className="flex flex-col flex-1 min-w-0 pr-0 xl:pr-4">
                                <div className="hidden sm:flex items-center gap-2 mb-1">
                                    <span
                                        className="material-symbols-outlined text-[19px] text-[#0284C7]">qr_code_scanner</span>
                                    <h2 className="text-[15px] sm:text-[17px] font-bold text-[#0C4A6E]">
                                        {t('families.qr.heading', 'Temple Registration & Inter-Temple Transfer QR')}
                                    </h2>
                                </div>
                                <p className="text-[11px] sm:text-[12.5px] leading-relaxed mb-3 text-sky-800/80">
                                    {t('families.qr.desc', 'Devotees can scan this QR code with their mobile devices to self-register or automatically transfer household records.')}
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5">
                                    <div
                                        className="p-2 sm:p-2.5 rounded-lg flex flex-col border bg-[#F0F9FF] border-sky-100">
                                        <span
                                            className="text-[9px] uppercase font-bold text-sky-700">{t('families.qr.templeId', 'Temple ID')}</span>
                                        <span
                                            className="font-mono text-[11px] font-bold text-[#0C4A6E] mt-0.5 truncate">{currentTempleCode}</span>
                                    </div>
                                    <div
                                        className="p-2 sm:p-2.5 rounded-lg flex flex-col border bg-[#F0F9FF] border-sky-100">
                                        <span
                                            className="text-[9px] uppercase font-bold text-sky-700">{t('families.qr.directUrl', 'Direct URL')}</span>
                                        <a className="text-[11px] hover:underline truncate font-medium text-[#0284C7] mt-0.5"
                                           href={secureQrUrl} onClick={(e) => {
                                            e.preventDefault();
                                            handleCopyLink();
                                        }}>
                                            {secureQrUrl.replace(/^https?:\/\//, '').split('?')[0]}
                                        </a>
                                    </div>
                                    <div
                                        className="p-2 sm:p-2.5 rounded-lg flex flex-col border bg-[#F0F9FF] border-sky-100">
                                        <span
                                            className="text-[9px] uppercase font-bold text-sky-700">{t('families.qr.registeredFamilies', 'Registered Families')}</span>
                                        <span
                                            className="text-[12px] font-bold text-[#0C4A6E] mt-0.5">{t('families.qr.households', {
                                            count: families.length,
                                            defaultValue: `${families.length} Households`
                                        })}</span>
                                    </div>
                                </div>
                            </div>

                            {/* Buttons */}
                            <div
                                className="flex flex-row sm:flex-row xl:flex-col justify-center gap-2 flex-shrink-0 w-full sm:w-auto xl:w-48">
                                <button
                                    type="button"
                                    onClick={() => setIsFlyerModalOpen(true)}
                                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11.5px] sm:text-[12.5px] text-white font-semibold transition-all bg-[#0284C7] hover:bg-[#0369A1] active:scale-95 border border-sky-400/50 shadow-md shadow-sky-600/20 cursor-pointer"
                                >
                                    <span className="material-symbols-outlined text-[17px] text-white">print</span>
                                    <span>{t('families.qr.printFlyer', 'Print Flyer')}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCopyLink}
                                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11.5px] sm:text-[12.5px] font-semibold transition-all hover:bg-sky-50 bg-white text-sky-950 border border-sky-200 shadow-2xs cursor-pointer"
                                >
                                    <span className="material-symbols-outlined text-[16px] text-sky-600">link</span>
                                    <span>{t('families.qr.copyLink', 'Copy Link')}</span>
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Duplicate Account Prevention Notice Banner */}
                    <div
                        className="rounded-xl p-3 sm:p-4 flex items-start gap-2.5 sm:gap-3.5 shadow-2xs border bg-[#FAFAFA] border-[#E5E7EB] animate-fade-up delay-1">
                        <div
                            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 bg-[#D4F0DC] text-[#0C4A6E]">
                            <span
                                className="material-symbols-outlined text-[17px] sm:text-[19px]">shield_with_heart</span>
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                                <h3 className="text-[12px] sm:text-[13px] font-bold tracking-tight text-[#111827]">{t('families.safeguard.title', 'System Integrity Safeguard')}</h3>
                                <span
                                    className="px-1.5 py-0.2 rounded text-[9px] uppercase font-bold tracking-wider text-white bg-[#0C4A6E]">{t('common.active', 'Active')}</span>
                            </div>
                            <p className="text-[11px] sm:text-[12px] mt-0.5 leading-relaxed text-[#6B7280]">
                                {t('families.safeguard.desc', 'Strict duplicate prevention is enforced against mobile primary contacts and household identities across all affiliated temples.')}
                            </p>
                        </div>
                    </div>

                    {/* Pending Incoming Transfers Notice Banner */}
                    {incomingTransfers.length > 0 && (
                        <div
                            className="rounded-xl p-3 sm:p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 shadow-2xs border bg-blue-50/80 border-blue-200 text-[#1E40AF] animate-fade-up">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                    className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center flex-shrink-0 shadow-2xs">
                                    <span className="material-symbols-outlined text-[18px]">move_to_inbox</span>
                                </div>
                                <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                        <h4 className="text-[12px] sm:text-[13px] font-bold text-[#1E3A8A]">
                                            {incomingTransfers.length > 1
                                                ? t('families.incomingBanner.titlePlural', {
                                                    count: incomingTransfers.length,
                                                    defaultValue: `${incomingTransfers.length} Incoming Transfer Requests`
                                                })
                                                : t('families.incomingBanner.title', {
                                                    count: incomingTransfers.length,
                                                    defaultValue: `${incomingTransfers.length} Incoming Transfer Request`
                                                })}
                                        </h4>
                                        <span
                                            className="px-1.5 py-0.2 rounded text-[9px] uppercase font-bold tracking-wider bg-blue-200 text-blue-900">
                      {t('families.incomingBanner.pending', 'Pending')}
                    </span>
                                    </div>
                                    <p className="text-[11px] text-blue-800/80 truncate mt-0.5">
                                        {t('families.incomingBanner.from', {
                                            temples: incomingTransfers.map((tr) => (tr.originTempleName || t('families.details.affiliatedTemple', 'Affiliated Temple')).split('-')[0].trim()).join(' & '),
                                            defaultValue: `Transferred from ${incomingTransfers.map((tr) => (tr.originTempleName || 'Affiliated Temple').split('-')[0].trim()).join(' & ')}`,
                                        })}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsIncomingModalOpen(true)}
                                className="w-full sm:w-auto px-3 py-1.5 rounded-lg text-[11px] sm:text-[12px] font-bold bg-[#0C4A6E] hover:bg-[#075985] text-white flex-shrink-0 flex items-center justify-center gap-1 shadow-2xs transition-all border border-[#0284C7]/40 cursor-pointer"
                            >
                                <span>{t('families.incomingBanner.btn', 'Review & Accept')}</span>
                                <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
                            </button>
                        </div>
                    )}

                    {/* Dayaka Family Registry Table Card */}
                    <div className="card overflow-hidden flex flex-col animate-fade-up delay-2">

                        {/* Filter and Search Header */}
                        <div className="p-3 sm:p-4 lg:p-5 flex flex-col gap-2.5 border-b bg-[#FAFAFA] border-[#E5E7EB]">
                            <div
                                className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
                                <div className="flex flex-1 items-center gap-2 max-w-4xl">
                                    {/* Search Input */}
                                    <div className="relative flex-1 min-w-0">
                                        <span
                                            className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] pointer-events-none text-[#6B7280]">search</span>
                                        <input
                                            type="search"
                                            value={searchQuery}
                                            onChange={(e) => setSearchQuery(e.target.value)}
                                            className="w-full pl-9 pr-3 py-2 rounded-xl text-xs sm:text-[13.5px] focus:outline-none transition-all bg-white border border-[#E5E7EB] text-[#111827]"
                                            placeholder={t('families.searchPlaceholder', 'Search devotee name, phone, village, or ID...')}
                                        />
                                    </div>

                                    {/* Mobile Trigger Button for Quick Filter Bottom Sheet */}
                                    <button
                                        type="button"
                                        onClick={() => setIsMobileFilterDrawerOpen(true)}
                                        className="md:hidden flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-[11.5px] font-bold bg-white border border-gray-300 text-[#0C4A6E] shadow-2xs hover:bg-gray-50 flex-shrink-0 cursor-pointer"
                                    >
                                        <span
                                            className="material-symbols-outlined text-[17px] text-[#0C4A6E]">tune</span>
                                        <span>{t('common.filters', 'Filters')}</span>
                                        {(wardFilter !== 'all' || statusFilter !== 'all') && (
                                            <span className="w-2 h-2 rounded-full bg-[#0284C7]"></span>
                                        )}
                                    </button>

                                    {/* Desktop Village Filter */}
                                    <div className="hidden md:block relative flex-shrink-0 w-48">
                                        <select
                                            value={wardFilter}
                                            onChange={(e) => setWardFilter(e.target.value)}
                                            className="w-full appearance-none pl-3.5 pr-8 py-2.5 rounded-xl text-[13px] focus:outline-none cursor-pointer bg-white border border-[#E5E7EB] text-[#111827]"
                                        >
                                            <option
                                                value="all">{t('families.filter.allVillages', 'All Villages / Areas')}</option>
                                            {villageFilterOptions.map((opt) => (
                                                <option key={opt.id} value={opt.id}>{opt.label}</option>
                                            ))}
                                        </select>
                                        <span
                                            className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-[18px] pointer-events-none text-[#6B7280]">expand_more</span>
                                    </div>

                                    {/* Desktop Status Filter */}
                                    <div className="hidden md:block relative flex-shrink-0 w-40">
                                        <select
                                            value={statusFilter}
                                            onChange={(e) => setStatusFilter(e.target.value)}
                                            className="w-full appearance-none pl-3.5 pr-8 py-2.5 rounded-xl text-[13px] focus:outline-none cursor-pointer bg-white border border-[#E5E7EB] text-[#111827]"
                                        >
                                            <option
                                                value="all">{t('families.filter.allStatus', 'All Statuses')}</option>
                                            <option value="Active">{t('families.filter.active', 'Active Only')}</option>
                                            <option
                                                value="Transferred">{t('families.filter.transferred', 'Transferred')}</option>
                                            <option
                                                value="Deactivated">{t('families.filter.deactivated', 'Deactivated')}</option>
                                        </select>
                                        <span
                                            className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-[18px] pointer-events-none text-[#6B7280]">expand_more</span>
                                    </div>
                                </div>

                                <div className="hidden md:flex items-center gap-2 flex-shrink-0 self-end md:self-auto">
                                    <span
                                        className="text-[13px] font-medium text-[#6B7280]">{t('families.table.registeredCount', {
                                        count: filteredFamilies.length,
                                        defaultValue: `${filteredFamilies.length} Registered Households`
                                    })}</span>
                                </div>
                            </div>

                            {/* Active Filter Chips Strip */}
                            {(wardFilter !== 'all' || statusFilter !== 'all' || searchQuery) && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11.5px]">
                                    <span
                                        className="text-gray-500 font-medium">{t('families.table.activeFilters', 'Active filters:')}</span>
                                    {searchQuery && (
                                        <span
                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gray-200 text-gray-800 font-medium">
                      <span>"{searchQuery}"</span>
                      <button type="button" onClick={() => setSearchQuery('')} className="hover:text-red-600">×</button>
                    </span>
                                    )}
                                    {wardFilter !== 'all' && (
                                        <span
                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-[#0C4A6E] font-medium border border-emerald-200">
                      <span>{t('families.table.wardChip', {
                          ward: getWardLabel(wardFilter),
                          defaultValue: `Ward: ${wardFilter}`
                      })}</span>
                      <button type="button" onClick={() => setWardFilter('all')}
                              className="hover:text-red-600">×</button>
                    </span>
                                    )}
                                    {statusFilter !== 'all' && (
                                        <span
                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-medium border border-amber-200">
                      <span>{t('families.table.statusChip', {
                          status: getStatusLabel(statusFilter),
                          defaultValue: `Status: ${statusFilter}`
                      })}</span>
                      <button type="button" onClick={() => setStatusFilter('all')}
                              className="hover:text-red-600">×</button>
                    </span>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSearchQuery('');
                                            setWardFilter('all');
                                            setStatusFilter('all');
                                        }}
                                        className="text-[#92400E] hover:underline font-semibold text-[11px] ml-1"
                                    >
                                        {t('common.clearAll', 'Clear All')}
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Desktop Table View (Hidden on mobile) */}
                        <div className="hidden md:block overflow-x-auto w-full">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                <tr className="bg-slate-50 text-slate-700 text-[11.5px] font-bold uppercase tracking-wider border-b border-slate-200">
                                    <th className="py-3.5 px-4 pl-6 font-bold min-w-[220px]">{t('families.table.head', 'Head of Household')}</th>
                                    <th className="py-3.5 px-4 font-bold whitespace-nowrap">{t('families.table.contact', 'Contact Coordinates')}</th>
                                    <th className="py-3.5 px-4 font-bold min-w-[200px]">{t('families.table.ward', 'Address & Village')}</th>
                                    <th className="py-3.5 px-4 font-bold whitespace-nowrap">{t('families.table.members', 'Enrollment Mode')}</th>
                                    <th className="py-3.5 px-4 font-bold whitespace-nowrap">{t('families.table.status', 'Status')}</th>
                                    <th className="py-3.5 px-4 pr-6 font-bold text-right whitespace-nowrap">{t('families.table.actions', 'Actions')}</th>
                                </tr>
                                </thead>
                                <tbody className="divide-y text-[14px] border-slate-100">
                                {isLoading ? (
                                    // 6 Skeleton Loading Rows with gentle Shimmer effect
                                    Array.from({length: 6}).map((_, idx) => (
                                        <tr key={`skel-row-${idx}`}
                                            className="animate-pulse bg-white border-b border-slate-100">
                                            <td className="py-4 px-4 pl-6">
                                                <div className="flex items-center gap-3">
                                                    <div
                                                        className="w-10 h-10 rounded-xl bg-slate-200/80 flex-shrink-0"></div>
                                                    <div className="space-y-1.5 flex-1 min-w-0">
                                                        <div className="h-4 w-36 bg-slate-200 rounded"></div>
                                                        <div className="h-3 w-20 bg-slate-100 rounded"></div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="py-4 px-4">
                                                <div className="space-y-1.5">
                                                    <div className="h-3.5 w-28 bg-slate-200 rounded"></div>
                                                    <div className="h-2.5 w-36 bg-slate-100 rounded"></div>
                                                </div>
                                            </td>
                                            <td className="py-4 px-4">
                                                <div className="space-y-1.5">
                                                    <div className="h-3.5 w-32 bg-slate-200 rounded"></div>
                                                    <div className="h-2.5 w-20 bg-slate-100 rounded"></div>
                                                </div>
                                            </td>
                                            <td className="py-4 px-4">
                                                <div className="h-4 w-24 bg-slate-200 rounded"></div>
                                            </td>
                                            <td className="py-4 px-4 text-center">
                                                <div className="h-6 w-20 bg-slate-200 rounded-full mx-auto"></div>
                                            </td>
                                            <td className="py-4 px-4 pr-6 text-right">
                                                <div className="inline-flex items-center gap-1.5 justify-end">
                                                    <div className="w-8 h-8 rounded-lg bg-slate-200"></div>
                                                    <div className="w-8 h-8 rounded-lg bg-slate-200"></div>
                                                    <div className="w-16 h-8 rounded-lg bg-slate-200"></div>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                ) : filteredFamilies.length === 0 ? (
                                    // Rich Serene Empty State
                                    <tr>
                                        <td colSpan={6}
                                            className="py-14 px-6 bg-gradient-to-b from-sky-50/40 via-white to-slate-50/40 text-center">
                                            <div
                                                className="max-w-md mx-auto flex flex-col items-center text-center space-y-3.5">
                                                <div
                                                    className="w-16 h-16 rounded-2xl bg-gradient-to-br from-sky-100 via-sky-50 to-blue-50 border border-sky-200/90 flex items-center justify-center text-[#0284C7] shadow-sm">
                                                    <span
                                                        className="material-symbols-outlined text-[34px]">person_search</span>
                                                </div>
                                                <div>
                                                    <h4 className="text-[16px] font-bold text-slate-800 tracking-tight">
                                                        {t('families.table.noRecordsTitle', 'No Devotee Records Found')}
                                                    </h4>
                                                    <p className="text-[12.5px] text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
                                                        {searchQuery ? (
                                                            <>
                                                                {t('families.table.noRecordsSearch', {
                                                                    query: searchQuery,
                                                                    defaultValue: `No records matching "${searchQuery}" were found in this parish ward.`
                                                                })}
                                                            </>
                                                        ) : (
                                                            t('families.table.noRecordsFilter', 'No devotee households match your current ward or status filter criteria.')
                                                        )}
                                                    </p>
                                                </div>
                                                <div className="flex items-center justify-center gap-2.5 pt-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSearchQuery('');
                                                            setWardFilter('all');
                                                            setStatusFilter('all');
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12px] font-semibold bg-white border border-sky-200 text-[#0284C7] hover:bg-sky-50 transition-all shadow-2xs cursor-pointer"
                                                    >
                                                        <span
                                                            className="material-symbols-outlined text-[16px]">restart_alt</span>
                                                        <span>{t('common.clearFilters', 'Clear Filters')}</span>
                                                    </button>
                                                    <Link
                                                        to="/families/add"
                                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12px] font-bold bg-[#0284C7] hover:bg-[#0369A1] text-white transition-all shadow-sm shadow-sky-600/25 cursor-pointer"
                                                    >
                                                        <span
                                                            className="material-symbols-outlined text-[16px]">person_add</span>
                                                        <span>+ {t('families.addFamily', 'Register New Family')}</span>
                                                    </Link>
                                                </div>
                                            </div>
                                        </td>
                                    </tr>
                                ) : (
                                    paginatedFamilies.map((fam) => {
                                        const isDeactivated = fam.status === 'Deactivated';
                                        return (
                                            <tr key={fam.id}
                                                className={`hover:bg-sky-50/40 transition-colors group ${isDeactivated ? 'bg-slate-50/60' : ''}`}>

                                                {/* 1. Household Head First & Last Name */}
                                                <td className="py-4 px-4 pl-6">
                                                    <div className="flex flex-col">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenDetails(fam)}
                                                            className={`text-left text-[14px] font-bold hover:underline transition-colors ${isDeactivated ? 'line-through text-slate-400' : 'text-[#0F172A] hover:text-[#0284C7]'}`}
                                                            title={t('families.table.clickToViewTitle', 'Click to view all details')}
                                                        >
                                                            {fam.name || `${fam.firstName || ''} ${fam.lastName || ''}`}
                                                        </button>
                                                        <span
                                                            className="text-[11.5px] text-slate-500 mt-0.5">{fam.alias || t('families.table.devoteeFamily', 'Devotee Family')}</span>
                                                    </div>
                                                </td>

                                                {/* 2. Contact Phone No. & Email */}
                                                <td className="py-4 px-4 whitespace-nowrap">
                                                    <div className="flex flex-col text-[11.5px] space-y-0.5">
                              <span
                                  className="font-mono flex items-center gap-1.5 text-[#0F172A] font-semibold text-[12.5px]">
                                <span className="material-symbols-outlined text-[15px] text-[#0284C7]">call</span>
                                  {fam.phone}
                              </span>
                                                        {fam.email && (
                                                            <span
                                                                className="font-mono flex items-center gap-1.5 text-slate-500">
                                  <span className="material-symbols-outlined text-[15px] text-slate-400">mail</span>
                                                                {fam.email}
                                </span>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* 3. Address, Village, District, Postal Code */}
                                                <td className="py-4 px-4">
                                                    <div className="flex flex-col text-[12.5px]">
                                                        <span
                                                            className="text-[#0F172A] font-semibold">{fam.address}</span>
                                                        <span className="text-[11.5px] text-slate-500 mt-0.5">
                                {fam.village || '-'} • {fam.district || '-'} ({fam.postalCode || '-'})
                              </span>
                                                    </div>
                                                </td>

                                                {/* 4. Enrollment Mode */}
                                                <td className="py-4 px-4 whitespace-nowrap">
                                                    {fam.enrollmentType === 'qr' ? (
                                                        <span
                                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                <span
                                    className="material-symbols-outlined text-[14px] text-emerald-600">qr_code_2</span>
                                                            {fam.enrollmentMode}
                              </span>
                                                    ) : fam.enrollmentType === 'transfer' ? (
                                                        <span
                                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
                                <span className="material-symbols-outlined text-[14px] text-sky-600">swap_horiz</span>
                                                            {fam.enrollmentMode}
                              </span>
                                                    ) : (
                                                        <span
                                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-50 text-purple-800 border border-purple-200">
                                <span
                                    className="material-symbols-outlined text-[14px] text-purple-600">history_edu</span>
                                                            {fam.enrollmentMode}
                              </span>
                                                    )}
                                                </td>

                                                {/* 5. Status */}
                                                <td className="py-4 px-4 whitespace-nowrap">
                                                    {fam.status === 'Active' ? (
                                                        <span
                                                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                            {t('common.active', 'Active')}
                              </span>
                                                    ) : fam.status === 'Transferred' ? (
                                                        <span
                                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                <span className="material-symbols-outlined text-[13px] text-amber-600">swap_horiz</span>
                                                            {t('common.transferred', 'Transferred')}
                              </span>
                                                    ) : (
                                                        <span
                                                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                                            {t('common.deactivated', 'Deactivated')}
                              </span>
                                                    )}
                                                </td>

                                                {/* 6. Actions */}
                                                <td className="py-4 px-4 pr-6 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1.5">
                                                        {/* View Details Button */}
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenDetails(fam)}
                                                            className="p-1.5 rounded-lg transition-colors hover:bg-sky-100 text-[#0284C7] bg-sky-50 border border-sky-200 shadow-2xs cursor-pointer"
                                                            title={t('families.table.viewAllDetailsTitle', 'View All Details')}
                                                        >
                                                            <span
                                                                className="material-symbols-outlined text-[18px]">visibility</span>
                                                        </button>

                                                        {/* Edit Button */}
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenEdit(fam)}
                                                            className="p-1.5 rounded-lg transition-colors hover:bg-slate-100 text-slate-700 bg-white border border-slate-200 shadow-2xs cursor-pointer"
                                                            title={t('families.table.editTitle', 'Edit Family Record')}
                                                        >
                                                            <span
                                                                className="material-symbols-outlined text-[18px]">edit</span>
                                                        </button>

                                                        {/* Transfer or Clearance Certificate Button */}
                                                        {fam.status === 'Transferred' ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenClearanceCert(fam, fam.transferData)}
                                                                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors bg-sky-50 hover:bg-sky-100 text-[#0284C7] border border-sky-200 flex items-center gap-1 cursor-pointer shadow-2xs"
                                                                title={t('families.table.clearanceTitle', 'Print Parish Clearance Certificate')}
                                                            >
                                                                <span
                                                                    className="material-symbols-outlined text-[15px]">description</span>
                                                                <span>{t('families.table.clearance', 'Clearance')}</span>
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenTransfer(fam)}
                                                                className="px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold transition-colors hover:bg-slate-100 bg-white border border-slate-200 text-slate-700 shadow-2xs cursor-pointer"
                                                                title={t('families.table.transferTitle', 'Transfer to Another Temple')}
                                                            >
                                                                {t('families.table.transfer', 'Transfer')}
                                                            </button>
                                                        )}

                                                        {/* Deactivate / Reactivate Button */}
                                                        {fam.status === 'Active' ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenDeactivate(fam)}
                                                                className="px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold transition-colors bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 shadow-2xs cursor-pointer"
                                                                title={t('families.table.deactivateTitle', 'Deactivate')}
                                                            >
                                                                {t('common.deactivate', 'Deactivate')}
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleReactivateFamily(fam)}
                                                                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors bg-sky-50 text-[#0284C7] hover:bg-sky-100 border border-sky-200"
                                                                title={t('families.table.reactivateTitle', 'Reactivate Account')}
                                                            >
                                                                {t('families.table.reactivate', 'Reactivate')}
                                                            </button>
                                                        )}

                                                        {/* Delete Button */}
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenDelete(fam)}
                                                            className="p-1.5 rounded-lg transition-colors hover:bg-red-100 text-[#B91C1C] bg-[#FEE2E2] border border-red-200/60"
                                                            title={t('families.table.deleteTitle', 'Delete Family Record')}
                                                        >
                                                            <span
                                                                className="material-symbols-outlined text-[18px]">delete</span>
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                                </tbody>
                            </table>
                        </div>

                        {/* Mobile / Tablet Responsive Card Grid (Auto-switches on mobile devices) */}
                        <div className="block md:hidden p-2.5 sm:p-4 bg-[#F0F9FF] space-y-2.5">
                            {isLoading ? (
                                // Mobile Skeleton Cards
                                Array.from({length: 3}).map((_, idx) => (
                                    <div key={`mskel-${idx}`}
                                         className="bg-white rounded-2xl p-4 border border-sky-100 shadow-xs animate-pulse space-y-3">
                                        <div className="flex items-start justify-between gap-2.5">
                                            <div className="flex items-center gap-2.5 flex-1 min-w-0">
                                                <div className="w-10 h-10 rounded-xl bg-slate-200 flex-shrink-0"></div>
                                                <div className="flex-1 space-y-1.5 min-w-0">
                                                    <div className="h-4 w-36 bg-slate-200 rounded"></div>
                                                    <div className="h-3 w-20 bg-slate-100 rounded"></div>
                                                </div>
                                            </div>
                                            <div className="h-5 w-16 bg-slate-200 rounded-full"></div>
                                        </div>
                                        <div className="h-3 w-48 bg-slate-100 rounded"></div>
                                        <div className="flex gap-2 pt-2 border-t border-slate-100">
                                            <div className="h-8 flex-1 bg-slate-200 rounded-xl"></div>
                                            <div className="h-8 flex-1 bg-slate-100 rounded-xl"></div>
                                        </div>
                                    </div>
                                ))
                            ) : filteredFamilies.length === 0 ? (
                                // Mobile Rich Empty State
                                <div
                                    className="py-12 px-4 text-center bg-white rounded-2xl border border-sky-100 shadow-xs space-y-3.5">
                                    <div
                                        className="w-16 h-16 rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-center text-[#0284C7] mx-auto shadow-xs">
                                        <span className="material-symbols-outlined text-[32px]">person_search</span>
                                    </div>
                                    <div>
                                        <h4 className="text-[15px] font-bold text-slate-800">{t('families.table.noHouseholdsTitle', 'No Devotee Households Found')}</h4>
                                        <p className="text-[12px] text-slate-500 mt-1 max-w-xs mx-auto leading-relaxed">
                                            {searchQuery
                                                ? t('families.table.noRecordsSearch', {
                                                    query: searchQuery,
                                                    defaultValue: `No records matching "${searchQuery}".`
                                                })
                                                : t('families.table.noRecordsFilter', 'No records match your active search filters.')}
                                        </p>
                                    </div>
                                    <div className="flex flex-col gap-2 pt-1 max-w-xs mx-auto">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSearchQuery('');
                                                setWardFilter('all');
                                                setStatusFilter('all');
                                            }}
                                            className="w-full py-2 px-4 rounded-xl text-xs font-semibold bg-white border border-sky-200 text-[#0284C7] hover:bg-sky-50 transition-all cursor-pointer"
                                        >
                                            {t('common.resetAllFilters', 'Reset All Filters')}
                                        </button>
                                        <Link
                                            to="/families/add"
                                            className="w-full py-2 px-4 rounded-xl text-xs font-bold bg-[#0284C7] hover:bg-[#0369A1] text-white transition-all shadow-sm cursor-pointer"
                                        >
                                            + {t('families.addFamily', 'Register Family')}
                                        </Link>
                                    </div>
                                </div>
                            ) : (
                                paginatedFamilies.map((fam) => {
                                    const isDeactivated = fam.status === 'Deactivated';
                                    return (
                                        <div
                                            key={fam.id}
                                            className={`bg-white rounded-2xl p-3 sm:p-3.5 border border-[#E8E6DF] shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:border-[#0284C7]/50 transition-all ${isDeactivated ? 'opacity-75 bg-gray-50/70' : ''
                                            }`}
                                        >
                                            {/* Card Top: Avatar, Name, ID, Status */}
                                            <div className="flex items-start justify-between gap-2.5">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <div
                                                        className="w-9 h-9 rounded-xl bg-sky-100 text-[#0284C7] border border-sky-300 flex items-center justify-center font-bold text-[13px] shadow-2xs flex-shrink-0">
                                                        {fam.name ? fam.name.charAt(0).toUpperCase() : 'F'}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenDetails(fam)}
                                                            className={`text-left text-[14px] font-bold truncate block leading-tight ${isDeactivated ? 'line-through text-slate-400' : 'text-[#0F172A] hover:text-[#0284C7]'
                                                            }`}
                                                        >
                                                            {fam.name || `${fam.firstName || ''} ${fam.lastName || ''}`}
                                                        </button>
                                                        <div className="flex items-center gap-1.5 mt-0.5">
                              <span
                                  className="font-mono text-[9.5px] font-bold text-sky-800 bg-sky-50 px-1.5 py-0.2 rounded border border-sky-200">
                                {fam.id}
                              </span>
                                                            <span className="text-[11.5px] text-slate-500 truncate">
                                {fam.village || currentTempleVillage}
                              </span>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Status Badge */}
                                                <div className="flex-shrink-0">
                                                    {fam.status === 'Active' ? (
                                                        <span
                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                            {t('common.active', 'Active')}
                            </span>
                                                    ) : fam.status === 'Transferred' ? (
                                                        <span
                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200">
                              <span className="material-symbols-outlined text-[11px] text-amber-600">swap_horiz</span>
                                                            {t('common.transferred', 'Transferred')}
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

                                            {/* Compact Metadata Strip */}
                                            <div
                                                className="mt-2.5 pt-2 border-t border-gray-100 grid grid-cols-2 gap-1.5 text-[11px] text-gray-600">
                                                <div className="flex items-center gap-1 truncate text-gray-700">
                                                    <span
                                                        className="material-symbols-outlined text-[13px] text-[#0284C7] flex-shrink-0">location_on</span>
                                                    <span className="truncate">{fam.address}</span>
                                                </div>
                                                <div
                                                    className="flex items-center gap-1 justify-end font-mono text-[10.5px]">
                                                    <span
                                                        className="material-symbols-outlined text-[13px] text-[#0C4A6E] flex-shrink-0">call</span>
                                                    <span className="text-[#0C4A6E] font-semibold truncate select-all">
                            {fam.phone}
                          </span>
                                                </div>
                                            </div>

                                            {/* Secondary Badges Strip */}
                                            <div
                                                className="flex items-center justify-between text-[10px] text-gray-500 pt-0.5">
                                                <div className="flex items-center gap-1.5">
                          <span
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 border border-gray-200">
                            <span className="material-symbols-outlined text-[11px] text-gray-500">group</span>
                            <span>{t('families.table.membersCount', {
                                count: fam.members?.length || 1,
                                defaultValue: `${fam.members?.length || 1} Members`
                            })}</span>
                          </span>
                                                    <span
                                                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 border border-gray-200">
                            <span>{fam.enrollmentMode}</span>
                          </span>
                                                </div>

                                                {fam.transferData && (
                                                    <span
                                                        className="text-[9.5px] font-medium text-amber-800 truncate max-w-[120px]">
                            → {(fam.transferData.destinationTemple || fam.transferData.destinationTempleName || fam.enrollmentMode || t('families.details.affiliatedTemple', 'Affiliated Temple')).split('-')[0].trim()}
                          </span>
                                                )}
                                            </div>

                                            {/* Card Action Buttons (2-Row Responsive Clean Architecture) */}
                                            <div className="mt-2.5 pt-2 border-t border-gray-100 flex flex-col gap-1.5">
                                                {/* Row 1: Primary Action & Quick Edit */}
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenDetails(fam)}
                                                        className="flex-1 py-1.5 px-3 rounded-lg text-[11.5px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap shadow-sky-600/30"
                                                    >
                                                        <span
                                                            className="material-symbols-outlined text-[15px] text-white">visibility</span>
                                                        <span>{t('common.viewDetails', 'View Details')}</span>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenEdit(fam)}
                                                        className="py-1.5 px-3 rounded-lg text-[11px] font-semibold bg-amber-50 hover:bg-amber-100 text-[#92400E] border border-amber-200/80 flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                                        title={t('families.table.editTitle', 'Edit Record')}
                                                    >
                                                        <span
                                                            className="material-symbols-outlined text-[14px]">edit</span>
                                                        <span>{t('common.edit', 'Edit')}</span>
                                                    </button>
                                                </div>

                                                {/* Row 2: Secondary Utilities (Cert/Transfer, Status, Delete) */}
                                                <div className="flex items-center gap-1.5">
                                                    {/* Transfer or Clearance Certificate */}
                                                    {fam.status === 'Transferred' ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenClearanceCert(fam, fam.transferData)}
                                                            className="flex-1 py-1 px-2 rounded-lg text-[10.5px] font-semibold bg-amber-100 hover:bg-amber-200 text-[#92400E] border border-amber-300 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                                                            title={t('families.table.clearanceTitle', 'Print Clearance Certificate')}
                                                        >
                                                            <span
                                                                className="material-symbols-outlined text-[13px]">description</span>
                                                            <span>{t('families.table.clearanceCert', 'Clearance Cert')}</span>
                                                        </button>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenTransfer(fam)}
                                                            className="flex-1 py-1 px-2 rounded-lg text-[10.5px] font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                                            title={t('families.table.transferTitle', 'Transfer Family')}
                                                        >
                                                            <span
                                                                className="material-symbols-outlined text-[13px]">swap_horiz</span>
                                                            <span>{t('families.table.transfer', 'Transfer')}</span>
                                                        </button>
                                                    )}

                                                    {/* Deactivate or Reactivate */}
                                                    {fam.status === 'Active' ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenDeactivate(fam)}
                                                            className="py-1 px-2.5 rounded-lg text-[10.5px] font-medium text-red-600 hover:bg-red-50 border border-red-200 flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                                            title={t('families.table.deactivateFamilyTitle', 'Deactivate Family')}
                                                        >
                                                            <span
                                                                className="material-symbols-outlined text-[14px]">person_off</span>
                                                            <span>{t('common.deactivate', 'Deactivate')}</span>
                                                        </button>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleReactivateFamily(fam)}
                                                            className="py-1 px-2.5 rounded-lg text-[10.5px] font-medium text-[#0284C7] hover:bg-sky-50 border border-sky-200 flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                                            title={t('families.table.reactivateFamilyTitle', 'Reactivate Family')}
                                                        >
                                                            <span
                                                                className="material-symbols-outlined text-[14px]">check_circle</span>
                                                            <span>{t('families.table.reactivate', 'Reactivate')}</span>
                                                        </button>
                                                    )}

                                                    {/* Delete */}
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenDelete(fam)}
                                                        className="p-1 px-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 border border-gray-200 hover:border-red-200 transition-colors cursor-pointer"
                                                        title={t('families.table.deleteTitle', 'Delete Record')}
                                                    >
                                                        <span
                                                            className="material-symbols-outlined text-[14px]">delete</span>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        {/* Pagination */}
                        <div
                            className="p-4 lg:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 border-t bg-[#F0F9FF] border-sky-100">
              <span className="text-[12px] text-sky-800">
                {t('families.pagination.showing', {
                    start: pageStartItem,
                    end: pageEndItem,
                    shown: filteredFamilies.length,
                    total: templeFamilies.length,
                    defaultValue: `Showing ${pageStartItem}-${pageEndItem} of ${filteredFamilies.length} families`
                })}
              </span>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                    disabled={safeCurrentPage <= 1}
                                    aria-label={t('common.previous', 'Previous page')}
                                    className={`p-1.5 rounded-lg bg-white border border-sky-200 transition-colors ${
                                        safeCurrentPage <= 1
                                            ? 'opacity-40 cursor-not-allowed text-sky-400'
                                            : 'text-sky-800 hover:bg-sky-50 cursor-pointer'
                                    }`}
                                >
                                    <span className="material-symbols-outlined text-[20px]">chevron_left</span>
                                </button>
                                {Array.from({length: totalFamilyPages}, (_, idx) => idx + 1).map((pageNum) => (
                                    <button
                                        key={pageNum}
                                        type="button"
                                        onClick={() => setCurrentPage(pageNum)}
                                        className={`px-3 py-1 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
                                            safeCurrentPage === pageNum
                                                ? 'text-white shadow-xs bg-[#0284C7] border border-sky-400/50'
                                                : 'hover:bg-sky-50 bg-white text-sky-800 border border-sky-200'
                                        }`}
                                    >
                                        {pageNum}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    onClick={() => setCurrentPage((p) => Math.min(totalFamilyPages, p + 1))}
                                    disabled={safeCurrentPage >= totalFamilyPages}
                                    aria-label={t('common.next', 'Next page')}
                                    className={`p-1.5 rounded-lg bg-white border border-sky-200 transition-colors ${
                                        safeCurrentPage >= totalFamilyPages
                                            ? 'opacity-40 cursor-not-allowed text-sky-400'
                                            : 'text-sky-800 hover:bg-sky-50 cursor-pointer'
                                    }`}
                                >
                                    <span className="material-symbols-outlined text-[20px]">chevron_right</span>
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* ======================================================== */}
                    {/* PRINT-ONLY: FORMAL TEMPLE PARISH REGISTRY REPORT         */}
                    {/* ======================================================== */}
                    <div className="hidden print:block printable-registry-report p-6 text-black bg-white">
                        <div className="text-center pb-4 border-b-2 border-slate-800 mb-6">
                            <div className="flex items-center justify-center gap-2 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-widest text-slate-700">
                  {t('common.sriLankaGov', 'Democratic Socialist Republic of Sri Lanka')} • {t('common.deptBuddhistAffairs', 'Department of Buddhist Affairs')}
                </span>
                            </div>
                            <h1 className="text-2xl font-bold font-serif text-slate-900 leading-tight">
                                {currentTempleName}
                            </h1>
                            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-600 mt-1">
                                {t('families.printReport.heading', {
                                    year: currentSealYear,
                                    beYear: currentBeYear,
                                    defaultValue: `Official Dayaka Household Registry (${currentSealYear} / ${currentBeYear} B.E.)`,
                                })}
                            </h2>
                            <div
                                className="flex justify-between items-center text-xs text-slate-500 font-mono mt-3 pt-2 border-t border-slate-200">
                                <span>{t('families.printReport.regId', 'Registration ID:')}
                                    <strong>{currentTempleCode}</strong></span>
                                <span>{t('families.printReport.generated', 'Generated:')}
                                    <strong>{new Date().toLocaleDateString('en-GB', {
                                        day: '2-digit',
                                        month: 'short',
                                        year: 'numeric'
                                    })}</strong></span>
                                <span>{t('families.printReport.totalHouseholds', 'Total Parish Households:')}
                                    <strong>{filteredFamilies.length}</strong></span>
                            </div>
                        </div>

                        <table className="w-full text-left text-xs border-collapse border border-slate-300">
                            <thead>
                            <tr className="bg-slate-100 border-b border-slate-300 text-slate-800 uppercase font-bold text-[10px] tracking-wider">
                                <th className="p-2 border border-slate-300">{t('families.printReport.colId', 'ID')}</th>
                                <th className="p-2 border border-slate-300">{t('families.printReport.colHead', 'Household Head')}</th>
                                <th className="p-2 border border-slate-300">{t('families.printReport.colAddress', 'Address / Village')}</th>
                                <th className="p-2 border border-slate-300">{t('families.printReport.colWard', 'Ward')}</th>
                                <th className="p-2 border border-slate-300">{t('families.printReport.colPhone', 'Phone')}</th>
                                <th className="p-2 border border-slate-300 text-center">{t('families.printReport.colMembers', 'Members')}</th>
                                <th className="p-2 border border-slate-300">{t('families.printReport.colStatus', 'Status')}</th>
                            </tr>
                            </thead>
                            <tbody>
                            {filteredFamilies.map((f, i) => (
                                <tr key={f.id} className={i % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                                    <td className="p-2 border border-slate-300 font-mono font-bold">{f.id}</td>
                                    <td className="p-2 border border-slate-300 font-semibold">{f.name || `${f.firstName || ''} ${f.lastName || ''}`}</td>
                                    <td className="p-2 border border-slate-300">{f.address}, {f.village}</td>
                                    <td className="p-2 border border-slate-300 capitalize">{getWardLabel(f.ward)}</td>
                                    <td className="p-2 border border-slate-300 font-mono">{f.phone}</td>
                                    <td className="p-2 border border-slate-300 text-center">{f.members?.length || 1}</td>
                                    <td className="p-2 border border-slate-300 font-bold">{getStatusLabel(f.status)}</td>
                                </tr>
                            ))}
                            </tbody>
                        </table>

                        {/* Official Certification Footer */}
                        <div className="grid grid-cols-2 gap-8 mt-12 pt-6 border-t border-slate-300 text-xs">
                            <div className="text-center">
                                <div className="h-10 border-b border-dashed border-slate-400 w-48 mx-auto mb-1"></div>
                                <p className="font-bold text-slate-800">{currentChiefIncumbent}</p>
                                <p className="text-slate-500 text-[10px]">{t('families.printReport.chiefPatron', 'Chief Incumbent & Patron')}</p>
                            </div>
                            <div className="text-center">
                                <div className="h-10 border-b border-dashed border-slate-400 w-48 mx-auto mb-1"></div>
                                <p className="font-bold text-slate-800">{t('families.printReport.secretariat', 'Parish Governance Secretariat')}</p>
                                <p className="text-slate-500 text-[10px]">{t('families.printReport.generalSecretary', 'Dayaka Sabhawa General Secretary')}</p>
                            </div>
                        </div>
                    </div>

                </main>
                <TempleFooterWave/>
            </div>

            {/* ======================================================== */}
            {/* MODAL: ALL FAMILY DETAILS MODAL   */}
            {/* ======================================================== */}
            {isDetailsOpen && selectedFamily && (
                <div className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
                    <div
                        className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col border border-gray-200 animate-fade-up">

                        {/* Header */}
                        <div
                            className="p-6 text-white relative overflow-hidden flex items-start justify-between bg-gradient-to-r from-[#0C4A6E] via-[#0284C7] to-[#0369A1] border-b border-sky-400/30">
                            <div
                                className="absolute right-0 top-0 opacity-10 pointer-events-none translate-x-4 -translate-y-4 text-white">
                                <span className="material-symbols-outlined text-[130px]">temple_buddhist</span>
                            </div>
                            <div className="relative z-10 flex items-center gap-4">
                                <div
                                    className="w-14 h-14 rounded-full flex items-center justify-center font-bold text-[18px] tracking-wide shadow-md ring-2 ring-white/60 ring-offset-2 ring-offset-[#0284C7] bg-white text-[#0284C7] flex-shrink-0">
                                    {selectedFamily.name ? selectedFamily.name.charAt(0).toUpperCase() : 'F'}
                                </div>
                                <div>
                                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <span
                        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold tracking-wide bg-white/20 border border-white/30 text-white">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                        {selectedFamily.status ? getStatusLabel(selectedFamily.status) : t('families.details.activeParishioner', 'Active Parishioner')}
                    </span>
                                        <span
                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-sky-950/40 text-sky-200 border border-sky-300/40 tracking-wider">
                      <span>{selectedFamily.id}</span>
                    </span>
                                        <span
                                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-white/10 text-white/90 border border-white/20">
                      <span className="material-symbols-outlined text-[12px] text-sky-200">temple_buddhist</span>
                      <span>{selectedFamily.templeCode || currentTempleCode}</span>
                    </span>
                                        {selectedFamily.nic && (
                                            <span
                                                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-emerald-950/40 text-emerald-200 border border-emerald-300/40">
                        <span className="material-symbols-outlined text-[12px] text-emerald-300">badge</span>
                        <span>NIC: {selectedFamily.nic}</span>
                      </span>
                                        )}
                                    </div>
                                    <h2 className="text-[20px] font-bold leading-tight text-white tracking-tight">
                                        {selectedFamily.name || `${selectedFamily.firstName || ''} ${selectedFamily.lastName || ''}`}
                                    </h2>
                                    <div className="flex items-center gap-2 mt-1 text-[12px] text-sky-100/90">
                                        <span
                                            className="font-medium text-white">{selectedFamily.templeName || currentTempleName}</span>
                                        {selectedFamily.alias && (
                                            <>
                                                <span className="text-sky-300/60">•</span>
                                                <span
                                                    className="text-sky-100 font-medium">"{selectedFamily.alias}"</span>
                                            </>
                                        )}
                                        <span className="text-sky-300/60">•</span>
                                        <span
                                            className="text-sky-100/80">{selectedFamily.village || currentTempleVillage}</span>
                                    </div>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsDetailsOpen(false)}
                                className="relative z-10 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Modal Body: All Details Cards */}
                        <div className="p-5 sm:p-6 space-y-4 bg-[#F8F9FA] max-h-[72vh] overflow-y-auto">

                            {/* Reactive Deactivation Status Banner */}
                            {selectedFamily.status === 'Deactivated' && (
                                <div
                                    className="p-4 rounded-2xl bg-gradient-to-r from-rose-50 via-red-50 to-amber-50 border-2 border-rose-300 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-up">
                                    <div className="flex items-start gap-3 min-w-0">
                                        <div
                                            className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center flex-shrink-0 shadow-sm">
                                            <span className="material-symbols-outlined text-[22px]">person_off</span>
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <h4 className="text-[13.5px] font-bold text-rose-950">
                                                    {t('families.details.deactivatedTitle', 'Devotee Household Deactivated')}
                                                </h4>
                                                <span
                                                    className="px-2 py-0.5 rounded text-[9.5px] uppercase font-bold tracking-wider bg-rose-200 text-rose-900 border border-rose-300">
                          {t('common.suspended', 'Suspended')}
                        </span>
                                            </div>
                                            <p className="text-[12px] text-rose-900/90 mt-0.5">
                                                {t('families.details.reasonLabel', 'Reason:')}
                                                <strong>{getDeactivateReasonLabel(selectedFamily.deactivationReason)}</strong>
                                                {selectedFamily.deactivationNotes && (
                                                    <span className="block text-[11px] text-rose-800 mt-0.5">
                            {t('families.details.noteLabel', 'Note:')} {selectedFamily.deactivationNotes}
                          </span>
                                                )}
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleReactivateFamily(selectedFamily)}
                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-sky-400/50 shadow-sm transition-all flex-shrink-0 cursor-pointer self-end sm:self-auto"
                                    >
                                        <span className="material-symbols-outlined text-[16px]">check_circle</span>
                                        <span>{t('families.details.reactivateBtn', 'Reactivate Household')}</span>
                                    </button>
                                </div>
                            )}

                            {/* Reactive Transferred Status Banner */}
                            {selectedFamily.status === 'Transferred' && (
                                <div
                                    className="p-4 rounded-2xl bg-gradient-to-r from-amber-50 via-yellow-50 to-sky-50 border-2 border-amber-300 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-up">
                                    <div className="flex items-start gap-3 min-w-0">
                                        <div
                                            className="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center flex-shrink-0 shadow-sm">
                                            <span className="material-symbols-outlined text-[22px]">swap_horiz</span>
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <h4 className="text-[13.5px] font-bold text-amber-950">
                                                    {t('families.details.clearanceIssued', 'Parish Clearance Issued')}
                                                </h4>
                                                <span
                                                    className="px-2 py-0.5 rounded text-[9.5px] uppercase font-bold tracking-wider bg-amber-200 text-amber-900 border border-amber-300">
                          {t('common.transferred', 'Transferred')}
                        </span>
                                            </div>
                                            <p className="text-[12px] text-amber-900 mt-0.5">
                                                {t('families.details.transferredTo', 'Transferred to:')}
                                                <strong>{selectedFamily.transferData?.destinationTemple || selectedFamily.enrollmentMode || t('families.details.affiliatedTemple', 'Affiliated Temple')}</strong>
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleOpenClearanceCert(selectedFamily, selectedFamily.transferData)}
                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12px] font-bold text-white bg-[#0C4A6E] hover:bg-[#075985] border border-[#0284C7]/50 shadow-sm transition-all flex-shrink-0 cursor-pointer self-end sm:self-auto"
                                    >
                                        <span
                                            className="material-symbols-outlined text-[16px] text-[#FFE885]">description</span>
                                        <span>{t('families.details.viewClearanceCert', 'View Clearance Cert')}</span>
                                    </button>
                                </div>
                            )}

                            {/* 1. Temple Institution */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">temple_buddhist</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('families.details.templeInstitution', 'Temple Institution')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div className="p-3 rounded-lg bg-gray-50/70 border border-gray-200/60">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('families.form.templeName', 'Temple Name')}
                    </span>
                                        <span className="text-[13.5px] font-semibold text-gray-900 block">
                      {selectedFamily.templeName || currentTempleName}
                    </span>
                                        <span className="text-[11px] text-gray-500 mt-1 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                            {t('families.details.officialViharaya', 'Official Registered Viharaya')}
                    </span>
                                    </div>
                                    <div className="p-3 rounded-lg bg-gray-50/70 border border-gray-200/60">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('families.details.templeRegCode', 'Temple Registration Code')}
                    </span>
                                        <span className="font-mono text-[13.5px] font-semibold text-[#0369A1] block">
                      {selectedFamily.templeCode || currentTempleCode}
                    </span>
                                        <span className="text-[11px] text-gray-500 mt-1 block">
                      {t('families.details.dbaCode', 'Department of Buddhist Affairs Code')}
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
                                        {t('families.details.identitySection', 'Household Identity & Verification')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5">
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('families.details.headName', 'Household Head Name')}
                    </span>
                                        <span className="text-[13.5px] font-semibold text-gray-900 block">
                      {selectedFamily.name || `${selectedFamily.firstName || ''} ${selectedFamily.lastName || ''}`}
                    </span>
                                    </div>
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('families.details.honorificAlias', 'Honorific Devotee Alias / Title')}
                    </span>
                                        <span className="text-[13px] font-medium text-gray-700 block">
                      {selectedFamily.alias ? `"${selectedFamily.alias}"` : t('families.details.parishDevotee', 'Parish Devotee')}
                    </span>
                                    </div>
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('families.details.nicLabel', 'National Identity Card (NIC) / Household ID')}
                    </span>
                                        <span
                                            className="font-mono text-[13px] font-semibold text-gray-900 flex items-center gap-1.5 mt-0.5">
                      <span className="material-symbols-outlined text-[16px] text-emerald-600">verified_user</span>
                      <span
                          className="font-bold text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        {selectedFamily.nic || t('families.details.verifiedNic', 'Verified NIC (SL)')}
                      </span>
                    </span>
                                    </div>
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('families.details.enrolmentMode', 'Parish Enrolment Mode')}
                    </span>
                                        <span
                                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 mt-0.5">
                      <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                            {selectedFamily.enrollmentMode || t('families.details.manualEntry', 'Manual Clergy Entry')}
                    </span>
                                    </div>
                                </div>
                            </div>

                            {/* 3. Residential Location & Parish Ward */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3.5 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">location_on</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('families.details.residentialSection', 'Residential Location & Parish Ward')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5">
                                    <div className="sm:col-span-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('families.details.permanentAddress', 'Permanent Street Address')}
                    </span>
                                        <span className="text-[13px] font-medium text-gray-900 block">
                      {selectedFamily.address || '-'}
                    </span>
                                    </div>
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('families.details.villageSettlement', 'Village / Settlement')}
                    </span>
                                        <span className="text-[13px] font-semibold text-gray-900 block">
                      {selectedFamily.village || '-'}
                    </span>
                                    </div>
                                    <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block mb-1">
                      {t('families.details.districtPostal', 'District & Postal Code')}
                    </span>
                                        <span className="text-[13px] font-medium text-gray-700 block">
                      {selectedFamily.district || '-'} ({selectedFamily.postalCode || '-'})
                    </span>
                                    </div>
                                </div>
                            </div>

                            {/* 4. Direct Contact Coordinates (Primary Email & Phone) */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">contact_phone</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('families.details.contactSection', 'Direct Contact Coordinates')}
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
                        {t('families.details.primaryEmail', 'Primary Email Address')}
                      </span>
                                            <span
                                                className="font-mono text-[12.5px] font-semibold text-gray-900 block break-all whitespace-normal mt-0.5 select-all">
                        {selectedFamily.email || '-'}
                      </span>
                                            <span
                                                className="text-[10.5px] text-gray-400 mt-0.5 block">{t('families.details.officialMail', 'Official Digital Notification Mail')}</span>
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
                        {t('families.details.primaryPhone', 'Primary Contact Number')}
                      </span>
                                            <span
                                                className="font-mono text-[12.5px] font-semibold text-gray-900 block truncate mt-0.5 select-all">
                        {selectedFamily.phone}
                      </span>
                                            <span
                                                className="text-[10.5px] text-gray-400 mt-0.5 block">{t('families.details.directVoice', 'Direct Mobile / Voice Line')}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* 5. Family Members Section */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center justify-between mb-3 border-b pb-2.5 border-gray-100">
                                    <div className="flex items-center gap-2">
                                        <div
                                            className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                            <span
                                                className="material-symbols-outlined text-[15px]">family_restroom</span>
                                        </div>
                                        <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                            {t('families.details.membersSection', 'Registered Household Members')}
                                        </h4>
                                    </div>
                                    <span
                                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {t('families.table.membersCount', {
                        count: selectedFamily.members?.length || 1,
                        defaultValue: `${selectedFamily.members?.length || 1} Members`
                    })}
                  </span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    {selectedFamily.members?.map((m, i) => {
                                        const initials = (m.name || 'Member').split(' ').map((n) => n[0]).join('').substring(0, 2).toUpperCase();
                                        const genderBg = m.gender === 'Male' ? '#DCFCE7' : '#F3E8FF';
                                        const genderTxt = m.gender === 'Male' ? '#166534' : '#6B21A8';
                                        return (
                                            <div key={i}
                                                 className="flex items-center gap-3 p-3 rounded-lg bg-gray-50/70 border border-gray-200/60">
                                                <div
                                                    className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs flex-shrink-0 shadow-2xs"
                                                    style={{background: genderBg, color: genderTxt}}>
                                                    {initials}
                                                </div>
                                                <div className="flex flex-col min-w-0 flex-1">
                                                    <span
                                                        className="text-[12.5px] font-semibold truncate text-gray-900">{m.name}</span>
                                                    <span className="text-[11px] truncate text-gray-500">{m.role}</span>
                                                </div>
                                                <div className="flex flex-col items-end flex-shrink-0">
                          <span
                              className="text-[11px] font-mono px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-600">
                            {t('families.details.ageYears', {age: m.age, defaultValue: `${m.age} yrs`})}
                          </span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                        </div>

                        {/* Footer */}
                        <div
                            className="p-3.5 sm:p-4 px-4 sm:px-6 border-t flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 bg-white border-gray-200">
                            {/* Left Action: Delete */}
                            <button
                                type="button"
                                onClick={() => {
                                    handleOpenDelete(selectedFamily);
                                }}
                                className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-1.5 sm:py-2 rounded-lg text-[11.5px] sm:text-[12px] font-medium text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-100 sm:border-transparent hover:border-red-200 transition-colors order-3 sm:order-1 cursor-pointer"
                                title={t('families.details.deleteRecordTitle', 'Permanently Delete Family Record')}
                            >
                                <span className="material-symbols-outlined text-[15px] sm:text-[16px]">delete</span>
                                <span>{t('families.details.deleteRecord', 'Delete Record')}</span>
                            </button>

                            {/* Right Actions: Close, Edit, Print */}
                            <div
                                className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-2 sm:gap-2.5 order-1 sm:order-2">
                                <button
                                    type="button"
                                    onClick={() => setIsDetailsOpen(false)}
                                    className="flex-1 sm:flex-initial px-3.5 sm:px-4 py-2 rounded-xl sm:rounded-lg text-[11.5px] sm:text-[12px] font-semibold text-sky-800 hover:text-sky-950 bg-sky-50 hover:bg-sky-100 border border-sky-200 transition-colors text-center cursor-pointer whitespace-nowrap"
                                >
                                    {t('common.close', 'Close')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        handleOpenEdit(selectedFamily);
                                    }}
                                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl sm:rounded-lg text-[11.5px] sm:text-[12px] font-semibold text-sky-900 hover:text-sky-950 bg-white hover:bg-sky-50 border border-sky-200 hover:border-sky-400 transition-colors whitespace-nowrap cursor-pointer shadow-2xs"
                                    title={t('families.table.editTitle', 'Edit Family Record')}
                                >
                                    <span
                                        className="material-symbols-outlined text-[15px] sm:text-[16px] text-[#0284C7]">edit</span>
                                    <span>{t('families.details.editDetails', 'Edit Details')}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleOpenFamilyCard(selectedFamily)}
                                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl sm:rounded-lg text-[11.5px] sm:text-[12px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-sky-400/50 shadow-md shadow-sky-600/20 transition-all cursor-pointer whitespace-nowrap flex-shrink-0"
                                >
                                    <span
                                        className="material-symbols-outlined text-[15px] sm:text-[16px] text-white">badge</span>
                                    <span>{t('families.details.printCard', 'Print Family Card')}</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MODAL: EDIT FAMILY DETAILS MODAL*/}
            {/* ======================================================== */}
            {isEditOpen && editingFamily && (
                <div
                    className="fixed inset-0 z-[65] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
                    <div
                        className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden flex flex-col border border-gray-200 animate-fade-up my-6">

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
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-[19px] font-bold text-white tracking-tight leading-snug">{t('families.editModal.title', 'Edit Family Ledger Details')}</h3>
                                        <span
                                            className="px-2.5 py-0.5 rounded-full text-[10.5px] font-mono font-medium bg-[#0284C7]/20 text-[#FFE885] border border-[#0284C7]/40">
                      {editingFamily.id}
                    </span>
                                    </div>
                                    <p className="text-[12px] text-sky-100/90 mt-0.5">
                                        {t('families.editModal.subtitle', 'Parish Household Ledger Record')}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsEditOpen(false)}
                                className="relative z-10 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white flex items-center justify-center transition-colors"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Modal Form Body */}
                        <form onSubmit={handleSaveEdit}
                              className="p-5 sm:p-6 space-y-4 max-h-[72vh] overflow-y-auto bg-[#F8F9FA]">

                            {/* Household Head Details */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">person</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('families.editModal.headInfo', 'Household Head Information')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('families.editModal.fullDevoteeName', 'Full Devotee Name')} <span
                                            className="text-red-500">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={editingFamily.name || ''}
                                            onChange={(e) => setEditingFamily({...editingFamily, name: e.target.value})}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('families.editModal.aliasTitle', 'Devotee Alias / Title')}
                                        </label>
                                        <input
                                            type="text"
                                            value={editingFamily.alias || ''}
                                            onChange={(e) => setEditingFamily({
                                                ...editingFamily,
                                                alias: e.target.value
                                            })}
                                            placeholder={t('families.editModal.aliasPlaceholder', 'e.g. "Jaya Mama"')}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('families.editModal.primaryPhone', 'Primary Phone Number')} <span
                                            className="text-red-500">*</span>
                                        </label>
                                        <input
                                            type="tel"
                                            required
                                            value={editingFamily.phone || ''}
                                            onChange={(e) => setEditingFamily({
                                                ...editingFamily,
                                                phone: e.target.value
                                            })}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] font-mono border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('families.form.nic', 'National ID (NIC)')}
                                        </label>
                                        <input
                                            type="text"
                                            value={editingFamily.nic || ''}
                                            onChange={(e) => setEditingFamily({...editingFamily, nic: e.target.value})}
                                            placeholder={t('families.editModal.nicPlaceholder', 'e.g. 198512345678')}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] font-mono border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('families.form.email', 'Email Address')}
                                        </label>
                                        <input
                                            type="email"
                                            value={editingFamily.email || ''}
                                            onChange={(e) => setEditingFamily({
                                                ...editingFamily,
                                                email: e.target.value
                                            })}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] font-mono border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Residential Address Details */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-gray-100">
                                    <div
                                        className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                        <span className="material-symbols-outlined text-[15px]">home_pin</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                        {t('families.editModal.residentialWard', 'Residential Address & Parish Ward')}
                                    </h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div className="sm:col-span-2">
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('families.editModal.address', 'Address')} <span
                                            className="text-red-500">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={editingFamily.address || ''}
                                            onChange={(e) => setEditingFamily({
                                                ...editingFamily,
                                                address: e.target.value
                                            })}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('families.form.village', 'Village / Ward')}
                                        </label>
                                        <input
                                            type="text"
                                            value={editingFamily.village || ''}
                                            onChange={(e) => setEditingFamily({
                                                ...editingFamily,
                                                village: e.target.value
                                            })}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('families.form.district', 'District')}
                                        </label>
                                        <select
                                            value={editingFamily.district || currentTempleDistrict}
                                            onChange={(e) => setEditingFamily({
                                                ...editingFamily,
                                                district: e.target.value
                                            })}
                                            className="w-full px-3 py-2.5 rounded-lg text-[12.5px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] bg-white text-gray-900 shadow-2xs transition-all cursor-pointer"
                                        >
                                            {SRI_LANKA_DISTRICTS.map((d) => (
                                                <option key={d} value={d}>{d}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('families.form.postalCode', 'Postal Code')}
                                        </label>
                                        <input
                                            type="text"
                                            value={editingFamily.postalCode || ''}
                                            onChange={(e) => setEditingFamily({
                                                ...editingFamily,
                                                postalCode: e.target.value
                                            })}
                                            className="w-full px-3.5 py-2.5 rounded-lg text-[13px] font-mono border border-gray-300 focus:outline-none focus:border-[#0C4A6E] focus:ring-2 focus:ring-[#0C4A6E]/10 bg-white text-gray-900 shadow-2xs transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            className="block text-[10.5px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                                            {t('families.editModal.ledgerStatus', 'Parish Ledger Status')}
                                        </label>
                                        <select
                                            value={editingFamily.status || 'Active'}
                                            onChange={(e) => setEditingFamily({
                                                ...editingFamily,
                                                status: e.target.value
                                            })}
                                            className="w-full px-3 py-2.5 rounded-lg text-[12.5px] border border-gray-300 focus:outline-none focus:border-[#0C4A6E] bg-white text-gray-900 shadow-2xs transition-all cursor-pointer"
                                        >
                                            <option value="Active">{t('common.active', 'Active')}</option>
                                            <option
                                                value="Transferred">{t('common.transferred', 'Transferred')}</option>
                                            <option
                                                value="Deactivated">{t('common.deactivated', 'Deactivated')}</option>
                                        </select>
                                    </div>
                                </div>
                            </div>

                            {/* Family Members Editor */}
                            <div className="p-4 rounded-xl bg-white border border-gray-200/80 shadow-xs">
                                <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-gray-100">
                                    <div className="flex items-center gap-2">
                                        <div
                                            className="w-6 h-6 rounded-md bg-[#0C4A6E]/8 flex items-center justify-center text-[#0C4A6E]">
                                            <span
                                                className="material-symbols-outlined text-[15px]">family_restroom</span>
                                        </div>
                                        <h4 className="text-[11.5px] font-bold uppercase tracking-wider text-gray-800">
                                            {t('families.editModal.familyMembers', 'Family Members')} <span
                                            className="text-gray-400 font-normal lowercase tracking-normal font-sans ml-1">({t('families.table.membersCount', {
                                            count: editingFamily.members?.length || 0,
                                            defaultValue: `${editingFamily.members?.length || 0} Members`
                                        })})</span>
                                        </h4>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleAddMemberToEdit}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-sky-50 text-[#0284C7] hover:bg-sky-100 border border-sky-200 transition-colors"
                                    >
                                        <span className="material-symbols-outlined text-[15px]">add</span>
                                        <span>{t('families.editModal.addMember', 'Add Member')}</span>
                                    </button>
                                </div>

                                <div className="space-y-2.5">
                                    {editingFamily.members?.map((m, idx) => (
                                        <div key={idx}
                                             className="p-3 rounded-lg border bg-gray-50/70 border-gray-200/60 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                                            <div className="sm:col-span-4">
                                                <label
                                                    className="block text-[10px] font-semibold text-gray-500 uppercase mb-0.5">{t('families.editModal.memberName', 'Name')}</label>
                                                <input
                                                    type="text"
                                                    required
                                                    value={m.name}
                                                    onChange={(e) => handleMemberChangeInEdit(idx, 'name', e.target.value)}
                                                    placeholder={t('families.editModal.memberNamePlaceholder', 'Member Name')}
                                                    className="w-full px-3 py-1.5 rounded-md text-[12.5px] border border-gray-300 bg-white text-gray-900 focus:outline-none focus:border-[#0C4A6E]"
                                                />
                                            </div>
                                            <div className="sm:col-span-3">
                                                <label
                                                    className="block text-[10px] font-semibold text-gray-500 uppercase mb-0.5">{t('families.editModal.roleRelation', 'Role / Relation')}</label>
                                                <input
                                                    type="text"
                                                    value={m.role}
                                                    onChange={(e) => handleMemberChangeInEdit(idx, 'role', e.target.value)}
                                                    placeholder={t('families.editModal.rolePlaceholder', 'Spouse, Son, etc.')}
                                                    className="w-full px-3 py-1.5 rounded-md text-[12.5px] border border-gray-300 bg-white text-gray-900 focus:outline-none focus:border-[#0C4A6E]"
                                                />
                                            </div>
                                            <div className="sm:col-span-2">
                                                <label
                                                    className="block text-[10px] font-semibold text-gray-500 uppercase mb-0.5">{t('families.form.age', 'Age')}</label>
                                                <input
                                                    type="number"
                                                    value={m.age}
                                                    onChange={(e) => handleMemberChangeInEdit(idx, 'age', parseInt(e.target.value) || 0)}
                                                    className="w-full px-3 py-1.5 rounded-md text-[12.5px] border border-gray-300 bg-white text-gray-900 font-mono focus:outline-none focus:border-[#0C4A6E]"
                                                />
                                            </div>
                                            <div className="sm:col-span-2">
                                                <label
                                                    className="block text-[10px] font-semibold text-gray-500 uppercase mb-0.5">{t('families.form.gender', 'Gender')}</label>
                                                <select
                                                    value={m.gender}
                                                    onChange={(e) => handleMemberChangeInEdit(idx, 'gender', e.target.value)}
                                                    className="w-full px-2.5 py-1.5 rounded-md text-[12.5px] border border-gray-300 bg-white text-gray-900 cursor-pointer focus:outline-none focus:border-[#0C4A6E]"
                                                >
                                                    <option value="Male">{t('common.male', 'Male')}</option>
                                                    <option value="Female">{t('common.female', 'Female')}</option>
                                                </select>
                                            </div>
                                            <div className="sm:col-span-1 flex justify-end">
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveMemberFromEdit(idx)}
                                                    className="p-1.5 rounded-md text-red-500 hover:text-red-700 hover:bg-red-50 transition-colors"
                                                    title={t('families.editModal.removeMemberTitle', 'Remove Member')}
                                                >
                                                    <span
                                                        className="material-symbols-outlined text-[18px]">delete</span>
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                    {(!editingFamily.members || editingFamily.members.length === 0) && (
                                        <p className="text-[12px] text-gray-400 text-center py-2">{t('families.editModal.noMembers', 'No additional family members registered.')}</p>
                                    )}
                                </div>
                            </div>

                            {/* Modal Footer */}
                            <div className="pt-3 border-t border-gray-200 flex items-center justify-end gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setIsEditOpen(false)}
                                    className="px-4 py-2 rounded-lg text-[12px] font-medium text-gray-600 hover:text-gray-900 bg-white hover:bg-gray-100 border border-gray-300 transition-colors"
                                >
                                    {t('common.cancel', 'Cancel')}
                                </button>
                                <button
                                    type="submit"
                                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg text-[12px] font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-sky-400/50 shadow-xs transition-colors"
                                >
                                    <span className="material-symbols-outlined text-[16px] text-[#FFE885]">save</span>
                                    <span>{t('families.editModal.saveChanges', 'Save Family Changes')}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MODAL: DELETE CONFIRMATION MODAL       */}
            {/* ======================================================== */}
            {isDeleteOpen && deletingFamily && (
                <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div
                        className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden flex flex-col border border-red-200 animate-fade-up">

                        {/* Header */}
                        <div className="p-5 px-6 bg-red-600 text-white flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div
                                    className="w-10 h-10 rounded-xl bg-white/20 border border-white/30 flex items-center justify-center text-white flex-shrink-0">
                                    <span className="material-symbols-outlined text-[24px]">delete_forever</span>
                                </div>
                                <div>
                                    <h3 className="text-[17px] font-bold text-white">{t('families.deleteModal.title', 'Delete Family Record')}</h3>
                                    <p className="text-[11px] text-red-100">{t('families.deleteModal.subtitle', 'Permanently Remove Devotee Household')}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsDeleteOpen(false)}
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
                                    {deletingFamily.name?.charAt(0) || 'F'}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                        <h4 className="text-[14px] font-bold text-gray-900 truncate">{deletingFamily.name}</h4>
                                        <span
                                            className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-red-200 text-red-700">
                      {deletingFamily.id}
                    </span>
                                    </div>
                                    <p className="text-[11px] text-gray-600 truncate mt-0.5">
                                        {deletingFamily.address} • {deletingFamily.village}
                                    </p>
                                </div>
                            </div>

                            <p className="text-[13px] text-gray-600 leading-relaxed">
                                {t('families.deleteModal.confirmText', 'Are you sure you want to permanently delete this family ledger record? All registered family member data, contact history, and dana associations will be permanently removed.')}
                            </p>
                            <div
                                className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-[11.5px] text-amber-800 flex items-center gap-2">
                                <span
                                    className="material-symbols-outlined text-[18px] text-amber-600 flex-shrink-0">warning</span>
                                <span>{t('families.deleteModal.warning', 'This action is permanent and cannot be undone.')}</span>
                            </div>
                        </div>

                        {/* Footer */}
                        <div
                            className="p-4 px-6 border-t border-gray-100 bg-gray-50 flex items-center justify-end gap-3">
                            <button
                                type="button"
                                onClick={() => setIsDeleteOpen(false)}
                                className="px-4 py-2.5 rounded-xl text-[12px] font-semibold transition-colors hover:bg-gray-200 bg-white text-gray-700 border border-gray-300"
                            >
                                {t('common.cancel', 'Cancel')}
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmDelete}
                                className="px-5 py-2.5 rounded-xl text-[12px] font-semibold text-white bg-red-600 hover:bg-red-700 transition-all flex items-center gap-1.5 shadow-sm shadow-red-900/20"
                            >
                                <span className="material-symbols-outlined text-[17px]">delete</span>
                                <span>{t('families.deleteModal.confirmBtn', 'Yes, Permanently Delete')}</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MODAL: DEACTIVATE MODAL (PROFESSIONAL ECCLESIASTICAL)    */}
            {/* ======================================================== */}
            {/* ======================================================== */}
            {/* MODAL: DEACTIVATE FAMILY RECORD (PROFESSIONAL SUSPENSION) */}
            {/* ======================================================== */}
            {isDeactivateOpen && selectedFamily && (
                <div
                    className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
                    <div
                        className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden flex flex-col border border-slate-200 animate-fade-up my-6">

                        {/* Modal Header */}
                        <div
                            className="p-5 px-6 bg-gradient-to-r from-[#0C4A6E] via-[#1E293B] to-[#0F172A] text-white flex items-start justify-between border-b border-sky-900/40">
                            <div className="flex items-center gap-3">
                                <div
                                    className="w-11 h-11 rounded-xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center text-rose-300 flex-shrink-0 shadow-md">
                                    <span className="material-symbols-outlined text-[24px]">person_off</span>
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="font-serif font-bold text-[18px] text-white tracking-tight">{t('families.deactivateModal.title', 'Deactivate Dayaka Record')}</h3>
                                        <span
                                            className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-200 border border-rose-500/30">
                      {t('families.deactivateModal.badge', 'Restricted')}
                    </span>
                                    </div>
                                    <p className="text-[12px] text-sky-100/80 mt-0.5">
                                        {t('families.deactivateModal.subtitle', 'Parish Ledger Suspension Protocol')}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsDeactivateOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto bg-[#F8FAFC]">

                            {/* Devotee Record Snapshot Card */}
                            <div
                                className="p-4 rounded-xl border bg-white border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div
                                        className="w-12 h-12 rounded-xl bg-[#0284C7] text-white border border-sky-300/40 flex items-center justify-center font-bold text-base flex-shrink-0 shadow-sm">
                                        {selectedFamily.name ? selectedFamily.name.charAt(0).toUpperCase() : 'F'}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <h4 className="text-[15px] font-bold text-[#0F172A] truncate">{selectedFamily.name}</h4>
                                            <span
                                                className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-sky-50 text-[#0284C7] border border-sky-200">
                        {selectedFamily.id}
                      </span>
                                        </div>
                                        <div className="text-[12px] text-slate-500 truncate mt-0.5">
                                            {selectedFamily.address}, {selectedFamily.village} ({selectedFamily.district})
                                        </div>
                                    </div>
                                </div>
                                <div
                                    className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100 flex-shrink-0">
                  <span
                      className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {t('families.deactivateModal.currentlyActive', 'Currently Active')}
                  </span>
                                    <span className="text-[11px] text-slate-500 mt-1">
                    {t('families.deactivateModal.householdMembersCount', {
                        count: selectedFamily.members?.length || 1,
                        defaultValue: `${selectedFamily.members?.length || 1} Household Members`
                    })}
                  </span>
                                </div>
                            </div>

                            {/* Impact / Consequences Panel */}
                            <div className="rounded-xl p-4 bg-amber-50/80 border border-amber-200 space-y-2.5">
                                <div className="flex items-center gap-2 text-amber-900 font-bold text-[13px]">
                                    <span
                                        className="material-symbols-outlined text-[18px] text-amber-600">warning</span>
                                    {t('families.deactivateModal.consequencesTitle', 'Administrative & Ecclesiastical Consequences')}
                                </div>
                                <ul className="text-[12px] text-amber-950/85 space-y-1.5 pl-1">
                                    <li className="flex items-start gap-2">
                                        <span
                                            className="material-symbols-outlined text-[16px] text-rose-600 mt-0.5 flex-shrink-0">cancel</span>
                                        <span><strong>{t('families.deactivateModal.consequence1Title', 'Dana & Alms Roster:')}</strong> {t('families.deactivateModal.consequence1Desc', 'Household will be immediately unassigned from morning/noon Dana shifts and alms queues.')}</span>
                                    </li>
                                    <li className="flex items-start gap-2">
                                        <span
                                            className="material-symbols-outlined text-[16px] text-rose-600 mt-0.5 flex-shrink-0">cancel</span>
                                        <span><strong>{t('families.deactivateModal.consequence2Title', 'Self-Service Portal Access:')}</strong> {t('families.deactivateModal.consequence2Desc', 'Devotee family credentials, QR pass access, and circular notifications will be suspended.')}</span>
                                    </li>
                                    <li className="flex items-start gap-2">
                                        <span
                                            className="material-symbols-outlined text-[16px] text-[#0284C7] mt-0.5 flex-shrink-0">info</span>
                                        <span><strong>{t('families.deactivateModal.consequence3Title', 'Audit Archive Preserved:')}</strong> {t('families.deactivateModal.consequence3Desc', 'Historical donation ledger entries, past alms certificates, and records remain permanently archived.')}</span>
                                    </li>
                                </ul>
                            </div>

                            {/* Form Controls */}
                            <div className="space-y-3.5 pt-1">
                                <div
                                    className={`p-4 rounded-xl border transition-colors ${deactivateErrors.reason ? 'border-rose-300 ring-2 ring-rose-100 bg-rose-50/10' : 'border-slate-200 bg-white'}`}>
                                    <label className="text-[12px] font-bold text-[#0F172A] block mb-1.5">
                                        {t('families.deactivateModal.reasonLabel', 'Primary Reason for Deactivation')}
                                        <span className="text-red-500">*</span>
                                    </label>
                                    <select
                                        value={deactivateReason}
                                        onChange={(e) => {
                                            setDeactivateReason(e.target.value);
                                            if (e.target.value && deactivateErrors.reason) {
                                                setDeactivateErrors((prev) => ({...prev, reason: undefined}));
                                            }
                                        }}
                                        className={`w-full px-3.5 py-2.5 rounded-xl text-[13px] border focus:outline-none transition-all cursor-pointer ${deactivateErrors.reason
                                            ? 'border-rose-500 bg-rose-50/20 text-rose-950 focus:border-rose-500 focus:ring-2 focus:ring-rose-200'
                                            : 'border-slate-300 bg-white text-[#0F172A] focus:border-[#0284C7] focus:ring-2 focus:ring-sky-100'
                                        }`}
                                    >
                                        <option
                                            value="">{t('families.deactivateModal.reasonPlaceholder', '-- Select Deactivation Reason (Required) --')}</option>
                                        <option value="Relocated outside parish boundary">
                                            {t('families.deactivateModal.reasonRelocated', 'Relocated outside parish boundary')}
                                        </option>
                                        <option value="Devotee voluntary withdrawal / Household request">
                                            {t('families.deactivateModal.reasonWithdrawal', 'Devotee voluntary withdrawal / Household request')}
                                        </option>
                                        <option value="Deceased without living successors in household">
                                            {t('families.deactivateModal.reasonDeceased', 'Deceased without living successors in household')}
                                        </option>
                                        <option value="Duplicate or erroneous ledger entry">
                                            {t('families.deactivateModal.reasonDuplicate', 'Duplicate or erroneous ledger entry')}
                                        </option>
                                        <option value="Extended non-attendance / Clergy directive">
                                            {t('families.deactivateModal.reasonNonAttendance', 'Extended non-attendance / Clergy directive')}
                                        </option>
                                    </select>
                                    {deactivateErrors.reason && (
                                        <p className="text-[11.5px] text-rose-600 font-semibold mt-1.5 flex items-center gap-1">
                                            <span className="material-symbols-outlined text-[15px]">error</span>
                                            {deactivateErrors.reason}
                                        </p>
                                    )}
                                </div>

                                <div
                                    className={`p-4 rounded-xl border transition-colors ${deactivateErrors.notes ? 'border-rose-300 ring-2 ring-rose-100 bg-rose-50/10' : 'border-slate-200 bg-white'}`}>
                                    <label className="text-[12px] font-bold text-[#0F172A] block mb-1.5">
                                        {t('families.deactivateModal.notesLabel', 'Administrative Notes / Clergy Reference')}
                                        <span className="text-red-500">*</span>
                                    </label>
                                    <textarea
                                        value={deactivateNotes}
                                        onChange={(e) => {
                                            setDeactivateNotes(e.target.value);
                                            if (e.target.value.trim().length >= 5 && deactivateErrors.notes) {
                                                setDeactivateErrors((prev) => ({...prev, notes: undefined}));
                                            }
                                        }}
                                        className={`w-full px-3.5 py-2.5 rounded-xl text-[12.5px] border focus:outline-none transition-all resize-none placeholder:text-slate-400 ${deactivateErrors.notes
                                            ? 'border-rose-500 bg-rose-50/20 text-rose-950 focus:border-rose-500 focus:ring-2 focus:ring-rose-200'
                                            : 'border-slate-300 bg-white text-[#0F172A] focus:border-[#0284C7] focus:ring-2 focus:ring-sky-100'
                                        }`}
                                        rows={2}
                                        placeholder={t('families.deactivateModal.notesPlaceholder', 'Enter Dayaka Sabhawa minute reference, clergy authorization note, or context...')}
                                    />
                                    {deactivateErrors.notes && (
                                        <p className="text-[11.5px] text-rose-600 font-semibold mt-1.5 flex items-center gap-1">
                                            <span className="material-symbols-outlined text-[15px]">error</span>
                                            {deactivateErrors.notes}
                                        </p>
                                    )}
                                </div>

                                {/* Clergy Acknowledgment Checkbox */}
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
                                            className="mt-0.5 w-4 h-4 rounded text-[#0284C7] focus:ring-sky-500 cursor-pointer"
                                        />
                                        <span className="text-[12px] text-slate-700 leading-snug">
                      {t('families.deactivateModal.ackText', 'I confirm this deactivation has been authorized by the Chief Incumbent (Nayaka Thero) or Parish Secretary in accordance with Dayaka Sabhawa regulations.')}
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
                            </div>

                        </div>

                        {/* Modal Footer */}
                        <div className="p-4 px-6 border-t flex items-center justify-between bg-white border-slate-200">
                            <button
                                type="button"
                                onClick={() => setIsDeactivateOpen(false)}
                                className="px-4 py-2.5 rounded-xl text-[12px] font-semibold transition-colors hover:bg-slate-200 bg-slate-100 text-slate-700 cursor-pointer"
                            >
                                {t('common.cancel', 'Cancel')}
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmDeactivate}
                                className="px-5 py-2.5 rounded-xl text-[12px] font-bold text-white bg-[#EF4444] hover:bg-[#DC2626] shadow-sm shadow-red-500/20 active:scale-95 transition-all flex items-center gap-2 cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[18px]">person_off</span>
                                <span>{t('families.deactivateModal.confirmBtn', 'Confirm Deactivation')}</span>
                            </button>
                        </div>

                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MODAL: TRANSFER MODAL (PROFESSIONAL INTER-TEMPLE CLEARANCE) */}
            {/* ======================================================== */}
            {isTransferOpen && selectedFamily && (
                <div
                    className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
                    <div
                        className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col border border-slate-200 animate-fade-up my-6 max-h-[92vh]">

                        {/* Modal Header */}
                        <div
                            className="p-5 px-6 bg-gradient-to-r from-[#0284C7] via-[#0369A1] to-[#0C4A6E] text-white flex items-start justify-between border-b border-sky-400/20">
                            <div className="flex items-center gap-3">
                                <div
                                    className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-white flex-shrink-0 shadow-md">
                                    <span className="material-symbols-outlined text-[24px]">swap_horiz</span>
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="font-serif font-bold text-[18px] text-white tracking-tight">{t('families.transferModal.title', 'Inter-Temple Devotee Transfer Protocol')}</h3>
                                        <span
                                            className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white/20 text-white border border-white/30">
                      {t('families.transferModal.badge', 'Parish Clearance')}
                    </span>
                                    </div>
                                    <p className="text-[12px] text-sky-100/90 mt-0.5">
                                        {t('families.transferModal.subtitle', 'Inter-Temple Devotee Transfer Certificate & Ledger Exchange')}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsTransferOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Modal Body */}
                        <form onSubmit={handleConfirmTransfer} className="flex flex-col flex-1 min-h-0 bg-[#F8FAFC]">
                            <div className="p-6 space-y-4 overflow-y-auto flex-1">

                                {/* Transfer Visual Route Flow Banner */}
                                <div
                                    className="p-4 rounded-xl border bg-gradient-to-r from-sky-50/70 via-white to-sky-50/70 border-sky-200/80 shadow-2xs">
                                    <div
                                        className="text-[10px] uppercase font-bold text-slate-500 tracking-wider mb-2 flex items-center gap-1.5">
                                        <span
                                            className="material-symbols-outlined text-[15px] text-[#0284C7]">route</span>
                                        <span>{t('families.transferModal.routeTitle', 'Parish Transfer Route')}</span>
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-11 items-center gap-3">

                                        {/* Origin Temple */}
                                        <div
                                            className="md:col-span-5 p-3.5 rounded-xl bg-white border border-sky-100 shadow-xs">
                      <span
                          className="text-[9.5px] font-bold uppercase tracking-wider text-[#0284C7] bg-sky-50 border border-sky-100 px-2 py-0.5 rounded-md block w-fit mb-1.5">
                        {t('families.transferModal.currentParish', 'Current Parish')}
                      </span>
                                            <div className="text-[13.5px] font-bold text-[#0F172A] truncate">
                                                {selectedFamily.templeName || currentTempleName}
                                            </div>
                                            <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1">
                                                <span
                                                    className="font-mono">{selectedFamily.templeCode || currentTempleCode}</span>
                                                <span>•</span>
                                                <strong className="text-[#0F172A]">{selectedFamily.name}</strong>
                                            </div>
                                        </div>

                                        {/* Transfer Direction Indicator */}
                                        <div className="md:col-span-1 flex items-center justify-center">
                                            <div
                                                className="w-8 h-8 rounded-full bg-[#0284C7] text-white flex items-center justify-center shadow-sm">
                                                <span
                                                    className="material-symbols-outlined text-[18px]">arrow_forward</span>
                                            </div>
                                        </div>

                                        {/* Receiving Destination Temple */}
                                        <div
                                            className="md:col-span-5 p-3.5 rounded-xl bg-white border border-emerald-100 shadow-xs">
                      <span
                          className="text-[9.5px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-md block w-fit mb-1.5">
                        {t('families.transferModal.receivingParish', 'Receiving Parish')}
                      </span>
                                            <div className="text-[13.5px] font-bold text-[#0F172A] truncate">
                                                {transferData.destinationTemple === 'Other'
                                                    ? (transferData.destinationTempleCustom || t('families.transferModal.newAffiliatedTemple', 'New Affiliated Temple'))
                                                    : transferData.destinationTemple}
                                            </div>
                                            <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1">
                                                <span
                                                    className="font-mono text-[#0284C7] font-bold">{transferData.destinationTempleCode || 'TPL-PENDING'}</span>
                                                <span>•</span>
                                                <span>{t('families.transferModal.districtLabel', {
                                                    district: transferData.destinationDistrict,
                                                    defaultValue: `${transferData.destinationDistrict} District`
                                                })}</span>
                                            </div>
                                        </div>

                                    </div>
                                </div>

                                {/* Section 1: Receiving Temple Details */}
                                <div className="space-y-3 bg-white p-4 rounded-xl border border-slate-200">
                                    <h4 className="text-[12px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 border-b pb-2 border-slate-100">
                                        <span
                                            className="material-symbols-outlined text-[17px] text-[#0284C7]">temple_buddhist</span>
                                        {t('families.transferModal.sec1Title', '1. Destination Temple Details')}
                                    </h4>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="text-[11.5px] font-bold text-[#0F172A] block mb-1">
                                                {t('families.transferModal.destDistrict', 'Destination District')} <span
                                                className="text-red-500">*</span>
                                            </label>
                                            <select
                                                value={transferData.destinationDistrict}
                                                onChange={(e) => handleDestinationDistrictChange(e.target.value)}
                                                className="w-full px-3 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-sky-100"
                                                required
                                            >
                                                {SRI_LANKA_DISTRICTS.map((dist) => (
                                                    <option key={dist} value={dist}>{dist}</option>
                                                ))}
                                            </select>
                                        </div>

                                        <div>
                                            <label className="text-[11.5px] font-bold text-[#0F172A] block mb-1">
                                                {t('families.transferModal.receivingTempleName', 'Receiving Temple Name')}
                                                <span className="text-red-500">*</span>
                                            </label>
                                            <select
                                                value={transferData.destinationTemple}
                                                onChange={(e) => handleDestinationTempleSelect(e.target.value)}
                                                className="w-full px-3 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-sky-100"
                                                required
                                            >
                                                {templesForSelectedDistrict.map((tItem) => (
                                                    <option key={`${tItem.code}-${tItem.name}`} value={tItem.name}>
                                                        {tItem.name}
                                                    </option>
                                                ))}
                                                <option
                                                    value="Other">{t('families.transferModal.otherTemple', 'Other / Custom Temple')}</option>
                                            </select>
                                            <p className="text-[11px] text-slate-500 mt-1">
                                                {isTemplesLoading
                                                    ? t('families.transferModal.loadingTemples')
                                                    : templesForSelectedDistrict.length > 0
                                                        ? t('families.transferModal.templesInDistrict', {
                                                            count: templesForSelectedDistrict.length,
                                                            district: transferData.destinationDistrict,
                                                        })
                                                        : t('families.transferModal.noTemplesInDistrict', {
                                                            district: transferData.destinationDistrict,
                                                        })}
                                            </p>
                                        </div>
                                    </div>

                                    {transferData.destinationTemple === 'Other' && (
                                        <div
                                            className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-sky-50/50 border border-sky-100 animate-fade-up">
                                            <div>
                                                <label className="text-[11px] font-bold text-[#0F172A] block mb-1">
                                                    {t('families.transferModal.customTempleName', 'Custom Temple Name')}
                                                    <span className="text-red-500">*</span>
                                                </label>
                                                <input
                                                    type="text"
                                                    value={transferData.destinationTempleCustom}
                                                    onChange={(e) => setTransferData({
                                                        ...transferData,
                                                        destinationTempleCustom: e.target.value
                                                    })}
                                                    className="w-full px-3 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] focus:border-[#0284C7]"
                                                    placeholder={t('families.transferModal.customTemplePlaceholder', 'e.g. Paramitha Bodhi Viharaya')}
                                                    required
                                                />
                                            </div>
                                            <div>
                                                <label className="text-[11px] font-bold text-[#0F172A] block mb-1">
                                                    {t('families.transferModal.regCodeLabel', 'Temple Registration / Sasanarakshaka Code')}
                                                </label>
                                                <input
                                                    type="text"
                                                    value={transferData.destinationTempleCode}
                                                    onChange={(e) => setTransferData({
                                                        ...transferData,
                                                        destinationTempleCode: e.target.value
                                                    })}
                                                    className="w-full px-3 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] font-mono focus:border-[#0284C7]"
                                                    placeholder={t('families.transferModal.regCodePlaceholder', 'e.g. TPL-2026-9999')}
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Section 2: Transfer Terms & Timeline */}
                                <div className="space-y-3 bg-white p-4 rounded-xl border border-slate-200">
                                    <h4 className="text-[12px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 border-b pb-2 border-slate-100">
                                        <span
                                            className="material-symbols-outlined text-[17px] text-[#0284C7]">description</span>
                                        {t('families.transferModal.sec2Title', '2. Transfer Terms & Authorization')}
                                    </h4>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="text-[11.5px] font-bold text-[#0F172A] block mb-1">
                                                {t('families.transferModal.reasonLabel', 'Reason for Transfer')} <span
                                                className="text-red-500">*</span>
                                            </label>
                                            <select
                                                value={transferData.transferReason}
                                                onChange={(e) => setTransferData({
                                                    ...transferData,
                                                    transferReason: e.target.value
                                                })}
                                                className="w-full px-3 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                                                required
                                            >
                                                <option value="Permanent Residence Relocation">
                                                    {t('families.transferModal.reasonRelocation', 'Permanent Residence Relocation')}
                                                </option>
                                                <option value="Marriage / Household Reorganization">
                                                    {t('families.transferModal.reasonMarriage', 'Marriage / Household Reorganization')}
                                                </option>
                                                <option value="Devotee Request to Ancestral Viharaya">
                                                    {t('families.transferModal.reasonAncestral', 'Devotee Request to Ancestral Viharaya')}
                                                </option>
                                                <option value="Administrative Division Realignment">
                                                    {t('families.transferModal.reasonDivision', 'Administrative Division Realignment')}
                                                </option>
                                            </select>
                                        </div>

                                        <div>
                                            <label className="text-[11.5px] font-bold text-[#0F172A] block mb-1">
                                                {t('families.transferModal.effectiveDate', 'Effective Transfer Date')}
                                                <span className="text-red-500">*</span>
                                            </label>
                                            <input
                                                type="date"
                                                value={transferData.effectiveDate}
                                                onChange={(e) => setTransferData({
                                                    ...transferData,
                                                    effectiveDate: e.target.value
                                                })}
                                                className="w-full px-3 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] font-mono focus:border-[#0284C7]"
                                                required
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <label className="text-[11.5px] font-bold text-[#0F172A] block mb-1">
                                            {t('families.transferModal.authorizingClergy', 'Authorizing Clergy Officer')}
                                            <span className="text-red-500">*</span>
                                        </label>
                                        <select
                                            value={transferData.authorizedBy}
                                            onChange={(e) => setTransferData({
                                                ...transferData,
                                                authorizedBy: e.target.value
                                            })}
                                            className="w-full px-3 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] focus:border-[#0284C7]"
                                        >
                                            {authorizingOfficerOptions.map((opt) => (
                                                <option key={opt} value={opt}>{opt}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                {/* Section 3: Data Handover & Clearance Options */}
                                <div className="space-y-2 bg-white p-4 rounded-xl border border-slate-200">
                                    <h4 className="text-[12px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 border-b pb-2 border-slate-100">
                                        <span
                                            className="material-symbols-outlined text-[17px] text-[#0284C7]">inventory_2</span>
                                        {t('families.transferModal.sec3Title', '3. Clearance Package & Records Handover')}
                                    </h4>

                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                        <label
                                            className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] cursor-pointer hover:border-sky-300 transition-colors">
                                            <input
                                                type="checkbox"
                                                checked={transferData.issueCertificate}
                                                onChange={(e) => setTransferData({
                                                    ...transferData,
                                                    issueCertificate: e.target.checked
                                                })}
                                                className="mt-0.5 w-4 h-4 rounded text-[#0284C7] focus:ring-sky-500 cursor-pointer"
                                            />
                                            <div>
                                                <div
                                                    className="text-[12px] font-bold text-[#0F172A] leading-tight">{t('families.transferModal.pkgCertTitle', 'Clearance Certificate')}</div>
                                                <div
                                                    className="text-[10px] text-slate-500 mt-0.5">{t('families.transferModal.pkgCertDesc', 'Digital PDF clearance certificate issue')}</div>
                                            </div>
                                        </label>

                                        <label
                                            className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] cursor-pointer hover:border-sky-300 transition-colors">
                                            <input
                                                type="checkbox"
                                                checked={transferData.transferDanaHistory}
                                                onChange={(e) => setTransferData({
                                                    ...transferData,
                                                    transferDanaHistory: e.target.checked
                                                })}
                                                className="mt-0.5 w-4 h-4 rounded text-[#0284C7] focus:ring-sky-500 cursor-pointer"
                                            />
                                            <div>
                                                <div
                                                    className="text-[12px] font-bold text-[#0F172A] leading-tight">{t('families.transferModal.pkgDanaTitle', 'Dana History Export')}</div>
                                                <div
                                                    className="text-[10px] text-slate-500 mt-0.5">{t('families.transferModal.pkgDanaDesc', 'Transfer alms seniority & merit records')}</div>
                                            </div>
                                        </label>

                                        <label
                                            className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] cursor-pointer hover:border-sky-300 transition-colors">
                                            <input
                                                type="checkbox"
                                                checked={transferData.notifyReceivingTemple}
                                                onChange={(e) => setTransferData({
                                                    ...transferData,
                                                    notifyReceivingTemple: e.target.checked
                                                })}
                                                className="mt-0.5 w-4 h-4 rounded text-[#0284C7] focus:ring-sky-500 cursor-pointer"
                                            />
                                            <div>
                                                <div
                                                    className="text-[12px] font-bold text-[#0F172A] leading-tight">{t('families.transferModal.pkgSmsTitle', 'SMS & Email Dispatch')}</div>
                                                <div
                                                    className="text-[10px] text-slate-500 mt-0.5">{t('families.transferModal.pkgSmsDesc', 'Notify family & destination chief monk')}</div>
                                            </div>
                                        </label>
                                    </div>
                                </div>

                                {/* Section 4: Remarks */}
                                <div className="bg-white p-4 rounded-xl border border-slate-200">
                                    <label className="text-[11.5px] font-bold text-[#0F172A] block mb-1">
                                        {t('families.transferModal.remarksLabel', 'Clergy Remarks & Instructions for Receiving Viharaya')}
                                    </label>
                                    <textarea
                                        value={transferData.clergyRemarks}
                                        onChange={(e) => setTransferData({
                                            ...transferData,
                                            clergyRemarks: e.target.value
                                        })}
                                        className="w-full px-3.5 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-sky-100"
                                        rows={2}
                                        placeholder={t('families.transferModal.remarksPlaceholder', 'e.g. Household head served as Vice-President; pending morning Dana allocation for Vesak Poya...')}
                                    ></textarea>
                                </div>

                            </div>

                            {/* Modal Footer */}
                            <div
                                className="p-4 px-6 border-t flex items-center justify-between bg-white border-slate-200">
                                <button
                                    type="button"
                                    onClick={() => handleOpenClearanceCert(selectedFamily, transferData)}
                                    className="px-4 py-2.5 rounded-xl text-[12px] font-bold transition-all hover:bg-sky-50 bg-white border border-sky-300 text-[#0284C7] flex items-center gap-1.5 shadow-2xs cursor-pointer active:scale-95"
                                >
                                    <span className="material-symbols-outlined text-[16px] text-[#0284C7]">print</span>
                                    <span>{t('families.transferModal.printDraft', 'Print Clearance Draft')}</span>
                                </button>

                                <div className="flex items-center gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setIsTransferOpen(false)}
                                        className="px-4 py-2.5 rounded-xl text-[12px] font-semibold transition-colors hover:bg-slate-200 bg-slate-100 text-slate-700 cursor-pointer"
                                    >
                                        {t('common.cancel', 'Cancel')}
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-5 py-2.5 rounded-xl text-[12px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] shadow-md shadow-sky-600/25 flex items-center gap-2 transition-all cursor-pointer active:scale-95"
                                    >
                                        <span className="material-symbols-outlined text-[18px]">verified</span>
                                        <span>{t('families.transferModal.submitBtn', 'Authorize & Dispatch Transfer')}</span>
                                    </button>
                                </div>
                            </div>
                        </form>

                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* ======================================================== */}
            {/* MODAL: INCOMING PARISH TRANSFERS MODAL (SIDE PANEL THEME)*/}
            {/* ======================================================== */}
            {isIncomingModalOpen && (
                <div
                    className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
                    <div
                        className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden flex flex-col border border-slate-200 animate-fade-up my-6 max-h-[92vh]">

                        {/* Modal Header */}
                        <div
                            className="p-5 px-6 bg-gradient-to-r from-[#0284C7] via-[#0369A1] to-[#0C4A6E] text-white flex items-start justify-between border-b border-sky-400/20">
                            <div className="flex items-center gap-3">
                                <div
                                    className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-white flex-shrink-0 shadow-md">
                                    <span className="material-symbols-outlined text-[24px]">move_to_inbox</span>
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="font-serif font-bold text-[18px] text-white tracking-tight">{t('families.incomingModal.title', 'Incoming Parish Transfers')}</h3>
                                        <span
                                            className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white/20 text-white border border-white/30">
                      {t('families.incomingModal.pendingCount', {
                          count: incomingTransfers.length,
                          defaultValue: `${incomingTransfers.length} Pending Acceptance`
                      })}
                    </span>
                                    </div>
                                    <p className="text-[12px] text-sky-100/90 mt-0.5">
                                        {t('families.incomingModal.subtitle', 'Review and accept clearance certificates from other temples')}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsIncomingModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="p-6 space-y-4 overflow-y-auto max-h-[75vh] bg-[#F8FAFC]">
                            {incomingTransfers.length === 0 ? (
                                <div className="py-12 flex flex-col items-center justify-center text-center">
                                    <div
                                        className="w-16 h-16 rounded-full bg-sky-50 text-[#0284C7] flex items-center justify-center mb-3 shadow-xs">
                                        <span className="material-symbols-outlined text-[32px]">task_alt</span>
                                    </div>
                                    <h4 className="font-serif text-[16px] font-bold text-[#0F172A]">{t('families.incomingModal.emptyTitle', 'All Transfers Processed')}</h4>
                                    <p className="text-[12px] text-slate-500 max-w-sm mt-1">
                                        {t('families.incomingModal.emptyDesc', 'There are no pending inbound devotee transfer requests from other temples at this time.')}
                                    </p>
                                </div>
                            ) : (
                                incomingTransfers.map((item) => (
                                    <div
                                        key={item.id}
                                        className="p-5 rounded-2xl border border-slate-200 bg-white hover:border-sky-300 transition-all shadow-xs space-y-4"
                                    >
                                        {/* Origin Banner */}
                                        <div
                                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                            <div>
                        <span
                            className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md inline-flex items-center gap-1 mb-1">
                          <span className="material-symbols-outlined text-[13px]">verified</span>
                            {t('families.incomingModal.dispatchedFrom', {
                                temple: item.originTempleName,
                                defaultValue: `Dispatched from: ${item.originTempleName}`
                            })}
                        </span>
                                                <div className="text-[11px] text-slate-500 flex items-center gap-2">
                                                    <span className="font-mono">{item.originTempleCode}</span>
                                                    <span>•</span>
                                                    <span>{t('families.incomingModal.dispatchedDate', {
                                                        date: item.dispatchedDate,
                                                        defaultValue: `Dispatched: ${item.dispatchedDate}`
                                                    })}</span>
                                                    <span>•</span>
                                                    <span>{t('families.incomingModal.dispatchedBy', {
                                                        by: item.dispatchedBy,
                                                        defaultValue: `By: ${item.dispatchedBy}`
                                                    })}</span>
                                                </div>
                                            </div>
                                            <span
                                                className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-lg bg-sky-50 text-[#0284C7] border border-sky-200 self-start sm:self-auto">
                        {t('families.incomingModal.certNo', {
                            num: item.certificateNumber,
                            defaultValue: `Cert #${item.certificateNumber}`
                        })}
                      </span>
                                        </div>

                                        {/* Devotee Info Grid */}
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                            <div>
                                                <span
                                                    className="text-[10px] font-bold uppercase text-slate-500 block">{t('families.incomingModal.familyHeadName', 'Family Head Name')}</span>
                                                <span
                                                    className="text-[14px] font-bold text-[#0F172A] block">{item.name}</span>
                                                <span
                                                    className="text-[12px] font-mono text-slate-600">{item.phone}</span>
                                            </div>
                                            <div>
                                                <span
                                                    className="text-[10px] font-bold uppercase text-slate-500 block">{t('families.incomingModal.newResidence', 'New Parish Residence')}</span>
                                                <span
                                                    className="text-[13px] font-semibold text-[#0F172A] block">{item.newAddress}</span>
                                                <span
                                                    className="text-[12px] text-slate-500">{item.newVillage} ({item.district})</span>
                                            </div>
                                            <div>
                                                <span
                                                    className="text-[10px] font-bold uppercase text-slate-500 block">{t('families.incomingModal.danaSeniority', 'Dana Seniority & Merit')}</span>
                                                <span
                                                    className="text-[12px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded inline-block mt-0.5">
                          {item.danaSeniority}
                        </span>
                                                <div
                                                    className="text-[11px] text-slate-500 mt-1">{t('families.deactivateModal.householdMembersCount', {
                                                    count: item.members?.length || 1,
                                                    defaultValue: `${item.members?.length || 1} Household Members`
                                                })}</div>
                                            </div>
                                        </div>

                                        {/* Household Members Preview */}
                                        <div className="pt-1">
                                            <span
                                                className="text-[10px] font-bold uppercase text-slate-500 block mb-1.5">{t('families.incomingModal.transferredMembers', 'Transferred Household Members:')}</span>
                                            <div className="flex flex-wrap gap-2">
                                                {item.members?.map((m, idx) => (
                                                    <span
                                                        key={idx}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-50 border border-slate-200 text-[#0F172A]"
                                                    >
                            <span className="font-bold">{m.name}</span>
                            <span className="text-slate-500">({m.role}, {t('families.incomingModal.memberAge', {
                                age: m.age,
                                defaultValue: `${m.age}y`
                            })})</span>
                          </span>
                                                ))}
                                            </div>
                                        </div>

                                        {/* Actions */}
                                        <div
                                            className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                                            <button
                                                type="button"
                                                onClick={() => handleRejectIncoming(item.id, item.name)}
                                                className="px-3.5 py-2 rounded-xl text-[12px] font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                            >
                                                {t('families.incomingModal.declineBtn', 'Decline / Return')}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleStartAcceptIncoming(item)}
                                                className="px-5 py-2 rounded-xl text-[12px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] shadow-sm shadow-sky-600/20 flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
                                            >
                                                <span
                                                    className="material-symbols-outlined text-[18px]">how_to_reg</span>
                                                <span>{t('families.incomingModal.acceptBtn', 'Review & Accept Transfer')}</span>
                                            </button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Modal Footer */}
                        <div className="p-4 px-6 border-t flex items-center justify-between bg-white border-slate-200">
              <span className="text-[12px] text-slate-500">
                {t('families.incomingModal.footerNote', 'Accepted families are instantly enrolled into the Dayaka Ledger and allocated Dana queues.')}
              </span>
                            <button
                                type="button"
                                onClick={() => setIsIncomingModalOpen(false)}
                                className="px-4 py-2 rounded-xl text-[12px] font-semibold transition-colors hover:bg-slate-200 bg-slate-100 text-slate-700 cursor-pointer"
                            >
                                {t('common.close', 'Close')}
                            </button>
                        </div>

                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MODAL: CONFIRM DECLINE / RETURN INCOMING TRANSFER        */}
            {/* ======================================================== */}
            {rejectConfirmTarget && (
                <div className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div
                        className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden border border-slate-200 animate-fade-up">
                        <div className="p-5 bg-rose-50 border-b border-rose-100 flex items-center gap-3">
                            <div
                                className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center flex-shrink-0">
                                <span className="material-symbols-outlined text-[22px]">assignment_return</span>
                            </div>
                            <div>
                                <h3 className="font-serif font-bold text-[16px] text-rose-950">
                                    {t('families.incomingModal.confirmRejectTitle', 'Decline Incoming Transfer')}
                                </h3>
                                <p className="text-[11.5px] text-rose-700">
                                    {rejectConfirmTarget.name}
                                </p>
                            </div>
                        </div>
                        <div className="p-5 text-[13px] text-slate-700 leading-relaxed">
                            {t('families.toast.rejectConfirm', {
                                name: rejectConfirmTarget.name,
                                defaultValue: `Are you sure you want to decline the incoming transfer request for ${rejectConfirmTarget.name}?`,
                            })}
                        </div>
                        <div
                            className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                disabled={isRejectingTransfer}
                                onClick={() => setRejectConfirmTarget(null)}
                                className="px-4 py-2 rounded-xl text-[12px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                            >
                                {t('common.cancel', 'Cancel')}
                            </button>
                            <button
                                type="button"
                                disabled={isRejectingTransfer}
                                onClick={handleConfirmRejectIncoming}
                                className="px-4 py-2 rounded-xl text-[12px] font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                            >
                                {isRejectingTransfer
                                    ? t('common.processing', 'Processing...')
                                    : t('families.incomingModal.declineBtn', 'Decline / Return')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MODAL: ACCEPT & ENROLL PARISH TRANSFER CONFIGURATION     */}
            {/* ======================================================== */}
            {isAcceptModalOpen && selectedIncoming && (
                <div
                    className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
                    <div
                        className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden flex flex-col border border-slate-200 animate-fade-up my-6 max-h-[92vh]">

                        {/* Modal Header */}
                        <div
                            className="p-5 px-6 bg-gradient-to-r from-[#0284C7] via-[#0369A1] to-[#0C4A6E] text-white flex items-start justify-between border-b border-sky-400/20">
                            <div className="flex items-center gap-3">
                                <div
                                    className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-white flex-shrink-0 shadow-md">
                                    <span className="material-symbols-outlined text-[24px]">how_to_reg</span>
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="font-serif font-bold text-[18px] text-white tracking-tight">{t('families.acceptModal.title', 'Accept & Enroll Transferred Family')}</h3>
                                        <span
                                            className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white/20 text-white border border-white/30">
                      {t('families.acceptModal.badge', 'Clearance Valid')}
                    </span>
                                    </div>
                                    <p className="text-[12px] text-sky-100/90 mt-0.5">
                                        {t('families.acceptModal.subtitle', 'Officially accept devotee family into parish ledger directory')}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsAcceptModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Form */}
                        <form onSubmit={handleConfirmAcceptIncoming}
                              className="flex flex-col flex-1 min-h-0 bg-[#F8FAFC]">
                            <div className="p-6 space-y-4 overflow-y-auto max-h-[72vh]">

                                {/* Transferred Devotee Overview */}
                                <div className="p-4 rounded-xl border bg-white border-slate-200 shadow-2xs space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div>
                      <span
                          className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded block w-fit mb-1">
                        {t('families.acceptModal.certBadge', {
                            num: selectedIncoming.certificateNumber,
                            defaultValue: `Clearance Certificate #${selectedIncoming.certificateNumber}`
                        })}
                      </span>
                                            <h4 className="font-serif text-[15.5px] font-bold text-[#0F172A]">{selectedIncoming.name}</h4>
                                        </div>
                                        <span
                                            className="text-[11px] font-mono px-2 py-1 rounded-md bg-sky-50 text-[#0284C7] border border-sky-200 font-bold">
                      {t('families.table.membersCount', {
                          count: selectedIncoming.members?.length || 1,
                          defaultValue: `${selectedIncoming.members?.length || 1} Members`
                      })}
                    </span>
                                    </div>
                                    <div className="text-[12px] text-slate-600">
                                        {t('families.acceptModal.transferredFrom', 'Transferred from:')} <strong
                                        className="text-[#0F172A]">{selectedIncoming.originTempleName}</strong> ({selectedIncoming.originTempleCode})
                                    </div>
                                    <div className="text-[12px] text-slate-600">
                                        {t('families.acceptModal.newResidence', 'New Residence:')} <strong
                                        className="text-[#0F172A]">{selectedIncoming.newAddress}, {selectedIncoming.newVillage}</strong>
                                    </div>
                                </div>

                                {/* Section 1: Parish Ledger Allocation */}
                                <div className="space-y-3 bg-white p-4 rounded-xl border border-slate-200">
                                    <h4 className="text-[12px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 border-b pb-2 border-slate-100">
                                        <span
                                            className="material-symbols-outlined text-[17px] text-[#0284C7]">badge</span>
                                        {t('families.acceptModal.sec1Title', '1. Assign Parish Identification & Village')}
                                    </h4>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="text-[11.5px] font-bold text-[#0F172A] block mb-1">
                                                {t('families.acceptModal.assignId', 'Assign New Family ID')} <span
                                                className="text-red-500">*</span>
                                            </label>
                                            <input
                                                type="text"
                                                value={acceptFormData.assignedFamilyId}
                                                onChange={(e) => setAcceptFormData({
                                                    ...acceptFormData,
                                                    assignedFamilyId: e.target.value
                                                })}
                                                className="w-full px-3 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] font-mono font-bold focus:border-[#0284C7]"
                                                required
                                            />
                                            <span
                                                className="text-[10px] text-slate-500 mt-0.5 block">{t('families.acceptModal.assignIdHint', 'Official Parish ledger reference code')}</span>
                                        </div>

                                        <div>
                                            <label className="text-[11.5px] font-bold text-[#0F172A] block mb-1">
                                                {t('families.acceptModal.assignVillage', 'Village / Area')} <span
                                                className="text-red-500">*</span>
                                            </label>
                                            <input
                                                type="text"
                                                value={acceptFormData.assignedVillage}
                                                onChange={(e) => {
                                                    const villageVal = e.target.value;
                                                    setAcceptFormData({
                                                        ...acceptFormData,
                                                        assignedVillage: villageVal,
                                                        assignedWard: villageVal.trim().toLowerCase().replace(/\s+/g, '-')
                                                    });
                                                }}
                                                placeholder={currentTempleVillage !== '-' ? currentTempleVillage : t('families.acceptModal.villagePlaceholder', 'Enter family village / area')}
                                                className="w-full px-3 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] focus:border-[#0284C7]"
                                                required
                                            />
                                            <span className="text-[10px] text-slate-500 mt-0.5 block">
                        {t('families.acceptModal.assignVillageHint', 'Pre-filled from family relocation village or temple village')}
                      </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Section 2: Integration & Dana Checkboxes */}
                                <div className="space-y-2 bg-white p-4 rounded-xl border border-slate-200">
                                    <h4 className="text-[12px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 border-b pb-2 border-slate-100">
                                        <span
                                            className="material-symbols-outlined text-[17px] text-[#0284C7]">volunteer_activism</span>
                                        {t('families.acceptModal.sec2Title', '2. Ecclesiastical Onboarding Options')}
                                    </h4>

                                    <label
                                        className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] cursor-pointer hover:border-sky-300 transition-colors">
                                        <input
                                            type="checkbox"
                                            checked={acceptFormData.onboardDana}
                                            onChange={(e) => setAcceptFormData({
                                                ...acceptFormData,
                                                onboardDana: e.target.checked
                                            })}
                                            className="mt-0.5 w-4 h-4 rounded text-[#0284C7] focus:ring-sky-500 cursor-pointer"
                                        />
                                        <div>
                                            <div
                                                className="text-[12px] font-bold text-[#0F172A]">{t('families.acceptModal.optDanaTitle', 'Allocate to Monthly Dana Roster')}</div>
                                            <div
                                                className="text-[11px] text-slate-500">{t('families.acceptModal.optDanaDesc', 'Assign next available morning/noon alms turn in the Viharaya rotation calendar')}</div>
                                        </div>
                                    </label>

                                    <label
                                        className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] cursor-pointer hover:border-sky-300 transition-colors">
                                        <input
                                            type="checkbox"
                                            checked={acceptFormData.importMerits}
                                            onChange={(e) => setAcceptFormData({
                                                ...acceptFormData,
                                                importMerits: e.target.checked
                                            })}
                                            className="mt-0.5 w-4 h-4 rounded text-[#0284C7] focus:ring-sky-500 cursor-pointer"
                                        />
                                        <div>
                                            <div
                                                className="text-[12px] font-bold text-[#0F172A]">{t('families.acceptModal.optMeritsTitle', 'Import Prior Dana & Merit Seniority')}</div>
                                            <div
                                                className="text-[11px] text-slate-500">{t('families.acceptModal.optMeritsDesc', {
                                                seniority: selectedIncoming.danaSeniority,
                                                defaultValue: `Preserve historical seniority (${selectedIncoming.danaSeniority}) in ledger`
                                            })}</div>
                                        </div>
                                    </label>

                                    <label
                                        className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] cursor-pointer hover:border-sky-300 transition-colors">
                                        <input
                                            type="checkbox"
                                            checked={acceptFormData.sendWelcomeSms}
                                            onChange={(e) => setAcceptFormData({
                                                ...acceptFormData,
                                                sendWelcomeSms: e.target.checked
                                            })}
                                            className="mt-0.5 w-4 h-4 rounded text-[#0284C7] focus:ring-sky-500 cursor-pointer"
                                        />
                                        <div>
                                            <div
                                                className="text-[12px] font-bold text-[#0F172A]">{t('families.acceptModal.optSmsTitle', 'Dispatch Welcome SMS & Digital QR Pass')}</div>
                                            <div
                                                className="text-[11px] text-slate-500">{t('families.acceptModal.optSmsDesc', {
                                                id: acceptFormData.assignedFamilyId,
                                                phone: selectedIncoming.phone,
                                                defaultValue: `Send confirmation with new Family ID (${acceptFormData.assignedFamilyId}) to ${selectedIncoming.phone}`
                                            })}</div>
                                        </div>
                                    </label>
                                </div>

                                {/* Section 3: Clergy Authorization */}
                                <div className="bg-white p-4 rounded-xl border border-slate-200">
                                    <label className="text-[11.5px] font-bold text-[#0F172A] block mb-1">
                                        {t('families.transferModal.authorizingClergy', 'Authorizing Clergy Officer')}
                                        <span className="text-red-500">*</span>
                                    </label>
                                    <select
                                        value={acceptFormData.clergyEndorsement}
                                        onChange={(e) => setAcceptFormData({
                                            ...acceptFormData,
                                            clergyEndorsement: e.target.value
                                        })}
                                        className="w-full px-3 py-2 rounded-xl text-[13px] bg-white border border-slate-300 text-[#0F172A] focus:border-[#0284C7]"
                                    >
                                        {authorizingOfficerOptions.map((opt) => (
                                            <option key={opt} value={opt}>{opt}</option>
                                        ))}
                                    </select>
                                </div>

                            </div>

                            {/* Footer */}
                            <div
                                className="p-4 px-6 border-t flex items-center justify-between bg-white border-slate-200">
                                <button
                                    type="button"
                                    onClick={() => setIsAcceptModalOpen(false)}
                                    className="px-4 py-2.5 rounded-xl text-[12px] font-semibold transition-colors hover:bg-slate-200 bg-slate-100 text-slate-700 cursor-pointer"
                                >
                                    {t('common.cancel', 'Cancel')}
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2.5 rounded-xl text-[12px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] shadow-md shadow-sky-600/25 flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
                                >
                                    <span className="material-symbols-outlined text-[18px]">verified</span>
                                    <span>{t('families.acceptModal.submitBtn', 'Accept & Enroll into Parish')}</span>
                                </button>
                            </div>

                        </form>

                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MODAL: PRINTABLE OFFICIAL DEVOTEE FAMILY SACRED CARD     */}
            {/* ======================================================== */}
            {isFamilyCardModalOpen && selectedFamilyForCard && (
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
                                    <h3 className="text-[15px] font-bold text-white tracking-tight">{t('families.cardModal.title', 'Official Family Sacred Card')}</h3>
                                    <p className="text-[11px] text-sky-200/80">{t('families.cardModal.subtitle', 'Official Devotee Family Card • Printable Digital View')}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsFamilyCardModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Printable ID Card Container */}
                        <div className="p-6 bg-gray-100/70 flex justify-center">
                            <div
                                id="printable-family-card"
                                className="printable-document-container w-full max-w-md bg-gradient-to-br from-white via-sky-50 to-sky-100 rounded-2xl border-2 border-sky-300 p-5 shadow-xl relative overflow-hidden text-gray-900 select-text"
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
                                    <h4 className="text-[15px] font-bold text-[#0C4A6E] font-serif leading-tight">
                                        {selectedFamilyForCard.templeName || currentTempleName}
                                    </h4>
                                    <p className="text-[10px] text-gray-600 font-mono mt-0.5">
                                        {t('families.cardModal.regNo', 'Registration No:')} <span
                                        className="font-bold text-[#0369A1]">{selectedFamilyForCard.templeCode || currentTempleCode}</span> • {t('common.deptBuddhistAffairs', 'Department of Buddhist Affairs')}
                                    </p>
                                </div>

                                {/* Card Middle: Devotee Snapshot & QR Pass */}
                                <div className="py-4 flex items-center gap-4 relative z-10">
                                    <div className="relative flex-shrink-0 flex flex-col items-center">
                                        <div
                                            className="w-20 h-20 rounded-2xl bg-[#0C4A6E] border-2 border-[#0284C7] shadow-md flex items-center justify-center text-[#FFE885] font-bold text-2xl ring-4 ring-[#0C4A6E]/20">
                                            {selectedFamilyForCard.name ? selectedFamilyForCard.name.charAt(0).toUpperCase() : 'F'}
                                        </div>
                                        <span
                                            className="mt-1 px-2 py-0.5 bg-[#0C4A6E] text-[#FFE885] border border-[#0284C7] rounded text-[9.5px] font-mono font-bold shadow-xs">
                      {selectedFamilyForCard.id}
                    </span>
                                    </div>

                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                      <span
                          className="px-2 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-900 border border-emerald-300">
                        {selectedFamilyForCard.alias || t('families.details.parishDevotee', 'Parish Devotee')}
                      </span>
                                            {selectedFamilyForCard.status === 'Deactivated' ? (
                                                <span
                                                    className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-800">{t('common.deactivated', 'Deactivated')}</span>
                                            ) : selectedFamilyForCard.status === 'Transferred' ? (
                                                <span
                                                    className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800">{t('common.transferred', 'Transferred')}</span>
                                            ) : (
                                                <span
                                                    className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#DCFCE7] text-[#166534]">{t('common.active', 'Active')}</span>
                                            )}
                                        </div>

                                        <h3 className="text-[16px] font-bold text-gray-900 font-serif leading-snug mt-1 truncate">
                                            {selectedFamilyForCard.name || `${selectedFamilyForCard.firstName || ''} ${selectedFamilyForCard.lastName || ''}`}
                                        </h3>

                                        <div className="text-[11px] text-gray-700 mt-1 space-y-0.5 font-sans">
                                            <div className="truncate"><span
                                                className="text-gray-500 font-medium">{t('families.cardModal.address', 'Address:')}</span> {selectedFamilyForCard.address}
                                            </div>
                                            <div><span
                                                className="text-gray-500 font-medium">{t('families.cardModal.ward', 'Ward:')}</span>
                                                <strong>{selectedFamilyForCard.village || currentTempleVillage}</strong> ({selectedFamilyForCard.ward ? getWardLabel(selectedFamilyForCard.ward) : t('families.cardModal.parishArea', 'Parish Area')})
                                            </div>
                                            <div><span
                                                className="text-gray-500 font-medium">{t('families.cardModal.contact', 'Contact:')}</span>
                                                <span className="font-mono">{selectedFamilyForCard.phone}</span></div>
                                            <div><span
                                                className="text-gray-500 font-medium">{t('families.cardModal.household', 'Household:')}</span>
                                                <strong>{t('families.cardModal.registeredMembersCount', {
                                                    count: selectedFamilyForCard.members?.length || 1,
                                                    defaultValue: `${selectedFamilyForCard.members?.length || 1} Registered Members`
                                                })}</strong></div>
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
                        <div className="p-4 px-6 border-t border-sky-100 bg-white flex items-center justify-between">
              <span className="text-[11px] text-sky-800 flex items-center gap-1 font-medium">
                <span className="material-symbols-outlined text-[15px] text-[#0284C7]">verified</span>
                  {t('families.cardModal.footerNote', 'Certified Household Sacred ID Card')}
              </span>
                            <div className="flex items-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setIsFamilyCardModalOpen(false)}
                                    className="px-4 py-2 rounded-xl text-[12px] font-semibold transition-colors hover:bg-sky-50 bg-white text-sky-900 border border-sky-200 cursor-pointer"
                                >
                                    {t('common.close', 'Close')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => window.print()}
                                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-[12px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-sky-400/50 shadow-md shadow-sky-600/20 transition-all cursor-pointer"
                                >
                                    <span className="material-symbols-outlined text-[17px] text-white">print</span>
                                    <span>{t('families.details.printCard', 'Print Family Card')}</span>
                                </button>
                            </div>
                        </div>

                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MODAL: PRINTABLE INTER-TEMPLE CLEARANCE CERTIFICATE      */}
            {/* ======================================================== */}
            {isClearanceCertModalOpen && selectedTransferCert && (
                <div
                    className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
                    <div
                        className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col border border-gray-200 animate-fade-up my-6 max-h-[95vh]">

                        {/* Modal Header */}
                        <div
                            className="p-4 px-6 bg-gradient-to-r from-[#0284C7] via-[#0369A1] to-[#0C4A6E] text-white flex items-center justify-between border-b border-sky-400/20">
                            <div className="flex items-center gap-2.5">
                                <div
                                    className="w-8 h-8 rounded-lg bg-white/15 text-white flex items-center justify-center shadow-xs">
                                    <span className="material-symbols-outlined text-[19px]">description</span>
                                </div>
                                <div>
                                    <h3 className="font-serif text-[16px] font-bold text-white tracking-tight">{t('families.certModal.title', 'Parish Transfer Clearance Certificate')}</h3>
                                    <p className="text-[11px] text-sky-100/90">{t('families.certModal.subtitle', 'Official Parish Clearance Certificate • Printable Document')}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsClearanceCertModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Printable Certificate Body */}
                        <div className="p-6 sm:p-8 bg-gray-100/70 flex justify-center overflow-y-auto">
                            <div
                                id="printable-clearance-cert"
                                className="printable-document-container w-full bg-white rounded-2xl border-4 border-[#0C4A6E] p-7 sm:p-9 shadow-xl relative overflow-hidden text-gray-900 select-text"
                                style={{
                                    outline: '2px solid #0284C7',
                                    outlineOffset: '-6px'
                                }}
                            >
                                {/* Background Dhammachakka / Lotus watermark */}
                                <div
                                    className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.03]">
                                    <span
                                        className="material-symbols-outlined text-[320px] text-[#0C4A6E]">temple_buddhist</span>
                                </div>

                                {/* Top Ecclesiastical Header */}
                                <div className="text-center pb-4 border-b-2 border-[#0284C7]/60 relative z-10">
                                    <div className="flex items-center justify-center gap-2 mb-1.5">
                                        <GoldenLotusIcon className="w-7 h-6 text-[#0369A1]"/>
                                        <span
                                            className="text-[11px] font-bold uppercase tracking-widest text-[#0C4A6E]">
                      {t('common.sriLankaGov', 'Democratic Socialist Republic of Sri Lanka')} • {t('common.deptBuddhistAffairs', 'Department of Buddhist Affairs')}
                    </span>
                                        <GoldenLotusIcon className="w-7 h-6 text-[#0369A1]"/>
                                    </div>
                                    <h2 className="text-[22px] sm:text-[24px] font-bold text-[#0C4A6E] font-serif leading-tight">
                                        {selectedTransferCert.family.templeName || currentTempleName}
                                    </h2>
                                    <h3 className="text-[14px] font-semibold text-[#0369A1] font-serif">
                                        {selectedTransferCert.family.templeName || currentTempleName}
                                    </h3>
                                    <div
                                        className="flex flex-wrap items-center justify-center gap-3 text-[10.5px] text-gray-600 font-mono mt-1">
                                        <span>{t('families.certModal.sasanarakshakaCode', 'Sasanarakshaka Code:')}
                                            <strong>{selectedTransferCert.family.templeCode || currentTempleCode}</strong></span>
                                        <span>•</span>
                                        <span>{t('families.certModal.refNo', 'Ref No:')}
                                            <strong>{selectedTransferCert.transferInfo?.certificateNumber || `CERT-TR-${currentSealYear}-0482`}</strong></span>
                                        <span>•</span>
                                        <span>{t('families.certModal.date', 'Date:')}
                                            <strong>{selectedTransferCert.transferInfo?.effectiveDate || new Date().toISOString().split('T')[0]}</strong></span>
                                    </div>
                                </div>

                                {/* Certificate Title */}
                                <div className="py-4 text-center relative z-10">
                  <span
                      className="inline-block px-4 py-1 rounded-full text-[12px] font-bold uppercase tracking-wider bg-[#0C4A6E] text-[#FFE885] border border-[#0284C7] shadow-xs">
                    {t('families.certModal.badge', 'Official Parish Clearance Certificate')}
                  </span>
                                    <div
                                        className="text-[11px] font-serif text-[#0C4A6E] mt-1 font-semibold uppercase tracking-wider">
                                        {t('families.certModal.subBadge', 'Official Parish Clearance & Inter-Temple Transfer Certificate')}
                                    </div>
                                </div>

                                {/* Devotee Transfer Narrative */}
                                <div
                                    className="text-[12.5px] leading-relaxed text-gray-800 space-y-3 relative z-10 bg-white/60 p-4 rounded-xl border border-[#0284C7]/30">
                                    <p>
                                        {t('families.certModal.body1', {
                                            name: selectedTransferCert.family.name || `${selectedTransferCert.family.firstName || ''} ${selectedTransferCert.family.lastName || ''}`,
                                            id: selectedTransferCert.family.id,
                                            address: selectedTransferCert.family.address,
                                            village: selectedTransferCert.family.village,
                                            defaultValue: `This is to formally certify that devotee household head ${selectedTransferCert.family.name || `${selectedTransferCert.family.firstName || ''} ${selectedTransferCert.family.lastName || ''}`}, bearing Parish Identity Code ${selectedTransferCert.family.id} and residing at ${selectedTransferCert.family.address}, ${selectedTransferCert.family.village}, has held active and honorable fellowship in the Dayaka congregation of this Viharaya.`,
                                        })}
                                    </p>
                                    <p>
                                        {t('families.certModal.body2', {
                                            reason: getTransferReasonLabel(selectedTransferCert.transferInfo?.transferReason),
                                            defaultValue: `Pursuant to their relocation under reason: ${selectedTransferCert.transferInfo?.transferReason || 'Permanent Residence Relocation'}, all parish dues, Dana alms contributions, and ecclesiastical commitments have been satisfactorily reconciled.`,
                                        })}
                                    </p>

                                    {/* Receiving Temple Info */}
                                    <div
                                        className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200 text-[11.5px] text-emerald-950">
                                        <div
                                            className="font-bold text-[#0C4A6E] uppercase tracking-wide text-[10px] mb-0.5">
                                            {t('families.certModal.receivingParish', 'Designated Receiving Parish:')}
                                        </div>
                                        <div>
                                            <strong>{selectedTransferCert.transferInfo?.destinationTemple || t('families.details.affiliatedTemple', 'Affiliated Temple')}</strong>
                                        </div>
                                        <div className="text-gray-600 mt-0.5 font-mono">
                                            {t('families.certModal.districtCode', {
                                                district: selectedTransferCert.transferInfo?.destinationDistrict || '-',
                                                code: selectedTransferCert.transferInfo?.destinationTempleCode || '-',
                                                defaultValue: `District: ${selectedTransferCert.transferInfo?.destinationDistrict || '-'} • Temple Code: ${selectedTransferCert.transferInfo?.destinationTempleCode || '-'}`,
                                            })}
                                        </div>
                                    </div>

                                    {/* Blessings Stanza */}
                                    <div
                                        className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-center italic font-serif text-[#0C4A6E] text-[12px]">
                                        "Bhavatu Sabba Mangalam Rakkhantu Sabba Devatha - Sabba Buddhanubhavena Sada
                                        Sotthi Bhavantu Te"<br/>
                                        <span className="text-[10.5px] not-italic text-sky-700 font-sans mt-0.5 block">
                      {t('families.certModal.blessingSub', 'May all triple gem blessings be upon this devotee household in their continued service to the Buddha Sasana.')}
                    </span>
                                    </div>
                                </div>

                                {/* Clergy Endorsements & Signatures */}
                                <div
                                    className="pt-6 mt-4 border-t-2 border-[#0284C7]/50 grid grid-cols-3 items-end gap-3 relative z-10 text-center">
                                    <div>
                                        <div
                                            className="text-[12px] font-serif text-[#0C4A6E] italic underline decoration-[#0284C7]">
                                            {selectedTransferCert.transferInfo?.authorizedBy || currentChiefIncumbent}
                                        </div>
                                        <div
                                            className="text-[9px] font-bold uppercase tracking-wider text-gray-600 mt-1">
                                            {t('common.chiefIncumbent', 'Chief Incumbent')}
                                        </div>
                                    </div>

                                    <div className="flex flex-col items-center justify-center">
                                        <div
                                            className="w-14 h-14 rounded-full border-2 border-red-700/80 bg-red-50 text-red-800 flex flex-col items-center justify-center text-[8px] font-bold uppercase leading-none shadow-xs">
                                            <span>{t('common.official', 'OFFICIAL')}</span>
                                            <span className="text-[10px] font-mono">{t('common.seal', 'SEAL')}</span>
                                            <span>{currentSealYear}</span>
                                        </div>
                                        <span
                                            className="text-[8.5px] text-gray-400 mt-1 font-mono">{t('families.certModal.ecclesiasticalStamp', 'Ecclesiastical Stamp')}</span>
                                    </div>

                                    <div>
                                        <div
                                            className="text-[12px] font-serif text-[#0C4A6E] italic underline decoration-[#0284C7]">
                                            {currentSecretaryName}
                                        </div>
                                        <div
                                            className="text-[9px] font-bold uppercase tracking-wider text-gray-600 mt-1">
                                            {t('families.certModal.secretaryTitle', 'Secretary, Dayaka Sabhawa')}
                                        </div>
                                    </div>
                                </div>

                            </div>
                        </div>

                        {/* Modal Actions */}
                        <div className="p-4 px-6 border-t border-sky-100 bg-white flex items-center justify-between">
              <span className="text-[11px] text-sky-800 flex items-center gap-1 font-medium">
                <span className="material-symbols-outlined text-[15px] text-[#0284C7]">verified</span>
                  {t('families.certModal.footerVerified', 'Ecclesiastical Clearance Certificate Verified')}
              </span>
                            <div className="flex items-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setIsClearanceCertModalOpen(false)}
                                    className="px-4 py-2 rounded-xl text-[12px] font-semibold transition-colors hover:bg-sky-50 bg-white text-sky-900 border border-sky-200 cursor-pointer"
                                >
                                    {t('common.close', 'Close')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => window.print()}
                                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-[12px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-sky-400/50 shadow-md shadow-sky-600/20 transition-all cursor-pointer"
                                >
                                    <span className="material-symbols-outlined text-[17px] text-white">print</span>
                                    <span>{t('families.certModal.printBtn', 'Print Certificate')}</span>
                                </button>
                            </div>
                        </div>

                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MODAL: PRINTABLE DAYAKA ONBOARDING QR FLYER              */}
            {/* ======================================================== */}
            {isFlyerModalOpen && (
                <div
                    className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
                    <div
                        className="bg-white rounded-3xl max-w-xl w-full shadow-2xl overflow-hidden flex flex-col border border-sky-200 animate-fade-up my-6">

                        {/* Modal Header */}
                        <div
                            className="p-4 px-6 bg-gradient-to-r from-[#0284C7] via-[#0369A1] to-[#0C4A6E] text-white flex items-center justify-between border-b border-sky-400/20">
                            <div className="flex items-center gap-2.5">
                                <div
                                    className="w-8 h-8 rounded-lg bg-white/15 text-white flex items-center justify-center shadow-xs">
                                    <span className="material-symbols-outlined text-[19px]">qr_code_2</span>
                                </div>
                                <div>
                                    <h3 className="font-serif text-[16px] font-bold text-white tracking-tight">
                                        {t('families.flyer.title', 'Official Dayaka Registration QR Flyer')}
                                    </h3>
                                    <p className="text-[11px] text-sky-100/90">
                                        {t('families.flyer.subtitle', 'Public Devotee Notice • High-Resolution Printable Format')}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsFlyerModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                                title={t('common.close', 'Close')}
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        {/* Printable Flyer Container */}
                        <div className="p-6 bg-sky-50/50 flex justify-center overflow-y-auto max-h-[75vh]">
                            <div
                                id="printable-qr-flyer"
                                className="printable-document-container w-full bg-white rounded-2xl border-4 border-[#0C4A6E] p-6 sm:p-8 shadow-xl relative overflow-hidden text-gray-900 select-text"
                                style={{
                                    outline: '2px solid #0284C7',
                                    outlineOffset: '-6px'
                                }}
                            >
                                {/* Background Watermark */}
                                <div
                                    className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.03]">
                                    <span
                                        className="material-symbols-outlined text-[320px] text-[#0C4A6E]">temple_buddhist</span>
                                </div>

                                {/* Top Header */}
                                <div className="text-center pb-4 border-b-2 border-sky-200 relative z-10">
                                    <div className="flex items-center justify-center gap-2 mb-1.5">
                                        <GoldenLotusIcon className="w-6 h-5 text-[#0284C7]"/>
                                        <span
                                            className="text-[10.5px] font-bold uppercase tracking-widest text-[#0C4A6E]">
                      {currentTempleName}
                    </span>
                                        <GoldenLotusIcon className="w-6 h-5 text-[#0284C7]"/>
                                    </div>
                                    <h2 className="text-[20px] sm:text-[23px] font-bold text-[#0C4A6E] font-serif leading-tight">
                                        {currentTempleName}
                                    </h2>
                                    <p className="text-[10px] text-sky-700 font-mono mt-1">
                                        {t('families.flyer.dbaCode', 'Department of Buddhist Affairs Code:')} <strong
                                        className="font-bold text-[#0C4A6E]">{currentTempleCode}</strong>
                                    </p>
                                </div>

                                {/* Main Flyer Title */}
                                <div className="py-4 text-center relative z-10">
                  <span
                      className="inline-block px-4 py-1 rounded-full text-[12px] font-bold uppercase tracking-wider bg-[#0C4A6E] text-white border border-[#0284C7] shadow-xs">
                    {t('families.flyer.noticeBadge', 'Official Dayaka Registration Notice')}
                  </span>
                                    <h3 className="text-[15px] sm:text-[17px] font-bold text-[#0C4A6E] font-serif mt-2 leading-snug">
                                        {t('families.flyer.noticeHeading', 'Devotee Household Registration Notice')}
                                    </h3>
                                    <p className="text-[11.5px] text-sky-800 mt-1 max-w-sm mx-auto leading-relaxed">
                                        {t('families.flyer.noticeDesc', 'Scan the QR code below with your mobile phone camera to register your household in the official Dayaka registry.')}
                                    </p>
                                </div>

                                {/* Central QR Code Card with Real Scannable QR Code */}
                                <div className="my-3 flex flex-col items-center justify-center relative z-10">
                                    <div
                                        className="p-4 bg-gradient-to-br from-sky-50 via-white to-sky-100 rounded-2xl border-2 border-sky-300 shadow-md flex flex-col items-center">
                                        <div
                                            className="w-48 h-48 sm:w-56 sm:h-56 bg-white rounded-xl border border-sky-200 p-2 shadow-inner flex items-center justify-center relative overflow-hidden">
                                            {qrDataUrl ? (
                                                <img
                                                    src={qrDataUrl}
                                                    alt="Dayaka Registration QR Code"
                                                    className="w-full h-full object-contain"
                                                />
                                            ) : (
                                                <div
                                                    className="animate-pulse bg-sky-100 w-full h-full rounded flex items-center justify-center text-sky-600 text-xs">
                                                    {t('families.flyer.generatingQr', 'Generating QR...')}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* 3 Steps Instructions */}
                                <div className="grid grid-cols-3 gap-2 my-3 relative z-10 text-center">
                                    <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-100">
                                        <div
                                            className="w-6 h-6 mx-auto rounded-full bg-[#0284C7] text-white font-bold text-[11px] flex items-center justify-center mb-1">1
                                        </div>
                                        <div
                                            className="text-[10.5px] font-bold text-[#0C4A6E]">{t('families.flyer.step1Title', 'Scan QR')}</div>
                                        <div
                                            className="text-[9px] text-gray-600">{t('families.flyer.step1Desc', 'Use any phone camera')}</div>
                                    </div>
                                    <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-100">
                                        <div
                                            className="w-6 h-6 mx-auto rounded-full bg-[#0284C7] text-white font-bold text-[11px] flex items-center justify-center mb-1">2
                                        </div>
                                        <div
                                            className="text-[10.5px] font-bold text-[#0C4A6E]">{t('families.flyer.step2Title', 'Fill Details')}</div>
                                        <div
                                            className="text-[9px] text-gray-600">{t('families.flyer.step2Desc', 'Enter family members')}</div>
                                    </div>
                                    <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-100">
                                        <div
                                            className="w-6 h-6 mx-auto rounded-full bg-[#0284C7] text-white font-bold text-[11px] flex items-center justify-center mb-1">3
                                        </div>
                                        <div
                                            className="text-[10.5px] font-bold text-[#0C4A6E]">{t('families.flyer.step3Title', 'Get Family ID')}</div>
                                        <div
                                            className="text-[9px] text-gray-600">{t('families.flyer.step3Desc', 'Instant confirmation')}</div>
                                    </div>
                                </div>

                            </div>
                        </div>

                        {/* Modal Actions */}
                        <div
                            className="p-4 px-6 border-t border-sky-100 bg-white flex items-center justify-between flex-wrap gap-2">
              <span className="text-[11px] text-sky-800 flex items-center gap-1 font-medium">
                <span className="material-symbols-outlined text-[15px] text-[#0284C7]">verified</span>
                  {t('families.flyer.footerNote', 'High-Resolution Printable Notice')}
              </span>
                            <div className="flex items-center gap-2 flex-wrap">
                                <button
                                    type="button"
                                    onClick={() => setIsFlyerModalOpen(false)}
                                    className="px-4 py-2 rounded-xl text-[12px] font-semibold transition-colors hover:bg-sky-50 bg-white text-sky-900 border border-sky-200 cursor-pointer"
                                >
                                    {t('common.close', 'Close')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        downloadFlyerImage({
                                            templeName: currentTempleName,
                                            templeCode: currentTempleCode,
                                            qrDataUrl,
                                            directUrl: secureQrUrl.replace(/^https?:\/\//, '').split('?')[0],
                                            isSinhala: Boolean(isSi),
                                        });
                                    }}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12px] font-bold text-[#0C4A6E] bg-sky-100 hover:bg-sky-200 border border-sky-300 transition-all cursor-pointer shadow-2xs"
                                    title={t('families.flyer.downloadTitle', 'Download Complete Flyer as Image (PNG)')}
                                >
                                    <span
                                        className="material-symbols-outlined text-[16px] text-[#0284C7]">download</span>
                                    <span>{t('families.flyer.downloadPng', 'Download Flyer (PNG)')}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => window.print()}
                                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-[12px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-sky-400/50 shadow-md shadow-sky-600/20 transition-all cursor-pointer"
                                >
                                    <span className="material-symbols-outlined text-[17px] text-white">print</span>
                                    <span>{t('families.qr.printFlyer', 'Print Flyer')}</span>
                                </button>
                            </div>
                        </div>

                    </div>
                </div>
            )}

            {/* ======================================================== */}
            {/* MOBILE BOTTOM SHEET DRAWER: QUICK SEARCH & SMART FILTERS */}
            {/* ======================================================== */}
            {isMobileFilterDrawerOpen && (
                <div className="fixed inset-0 z-[80] md:hidden">
                    {/* Dark Backdrop Blur */}
                    <div
                        onClick={() => setIsMobileFilterDrawerOpen(false)}
                        className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
                    />

                    {/* Bottom Sheet Slide Up Panel */}
                    <div
                        className="fixed inset-x-0 bottom-0 z-[85] max-h-[88vh] bg-white rounded-t-3xl shadow-2xl flex flex-col border-t-2 border-[#0284C7]/40 animate-slide-up overflow-hidden">

                        {/* Drawer Grabber Bar */}
                        <div className="w-full pt-3 pb-1 flex justify-center bg-gray-50/60 cursor-pointer"
                             onClick={() => setIsMobileFilterDrawerOpen(false)}>
                            <div className="w-12 h-1.5 rounded-full bg-gray-300"></div>
                        </div>

                        {/* Drawer Header */}
                        <div
                            className="p-4 px-6 bg-gradient-to-r from-[#0C4A6E] via-[#0369A1] to-[#0C4A6E] text-white flex items-center justify-between border-b border-[#0284C7]/30">
                            <div className="flex items-center gap-2.5">
                                <div
                                    className="w-8 h-8 rounded-lg bg-[#0284C7] text-[#FFE885] flex items-center justify-center shadow-xs">
                                    <span className="material-symbols-outlined text-[18px]">tune</span>
                                </div>
                                <div>
                                    <h3 className="text-[15px] font-bold text-white tracking-tight">{t('families.mobileFilter.title', 'Filter Devotee Registry')}</h3>
                                    <p className="text-[11px] text-sky-100/80">{t('families.mobileFilter.subtitle', 'Quick Search & Filter Drawer')}</p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchQuery('');
                                        setWardFilter('all');
                                        setStatusFilter('all');
                                    }}
                                    className="text-[11px] font-semibold text-[#FFE885] hover:underline px-2 py-1 rounded bg-white/10"
                                >
                                    {t('common.reset', 'Reset')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsMobileFilterDrawerOpen(false)}
                                    className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                                    title={t('common.close', 'Close')}
                                >
                                    <span className="material-symbols-outlined text-[16px]">close</span>
                                </button>
                            </div>
                        </div>

                        {/* Drawer Scrollable Content */}
                        <div
                            className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 overflow-y-auto max-h-[65vh] bg-[#F9F8F6]">

                            {/* 1. Quick Keyword Search */}
                            <div>
                                <label
                                    className="text-[10.5px] font-bold uppercase tracking-wider text-gray-600 block mb-1">
                                    {t('families.mobileFilter.keywordSearch', 'Keyword Search')}
                                </label>
                                <div className="relative">
                                    <span
                                        className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[17px] text-gray-400">search</span>
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder={t('families.mobileFilter.keywordPlaceholder', 'Devotee name, phone, village, ID...')}
                                        className="w-full pl-9 pr-8 py-2 rounded-xl text-xs bg-white border border-gray-300 text-gray-900 focus:outline-none focus:border-[#0C4A6E]"
                                    />
                                    {searchQuery && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchQuery('')}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                        >
                                            <span className="material-symbols-outlined text-[15px]">close</span>
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* 2. Status Filter Chips */}
                            <div>
                                <label
                                    className="text-[10.5px] font-bold uppercase tracking-wider text-gray-600 block mb-1">
                                    {t('families.mobileFilter.householdStatus', 'Household Status')}
                                </label>
                                <div className="grid grid-cols-2 gap-1.5">
                                    {[
                                        {
                                            id: 'all',
                                            label: t('families.mobileFilter.allStatuses', 'All Statuses'),
                                            icon: 'list_alt'
                                        },
                                        {
                                            id: 'Active',
                                            label: t('families.filter.active', 'Active Only'),
                                            icon: 'check_circle'
                                        },
                                        {
                                            id: 'Transferred',
                                            label: t('common.transferred', 'Transferred'),
                                            icon: 'swap_horiz'
                                        },
                                        {
                                            id: 'Deactivated',
                                            label: t('common.deactivated', 'Deactivated'),
                                            icon: 'person_off'
                                        }
                                    ].map((st) => (
                                        <button
                                            key={st.id}
                                            type="button"
                                            onClick={() => setStatusFilter(st.id)}
                                            className={`py-1.5 px-2.5 rounded-xl text-[11px] font-semibold border flex items-center gap-1.5 transition-all cursor-pointer ${statusFilter === st.id
                                                ? 'bg-[#0C4A6E] text-[#FFE885] border-[#0284C7] shadow-2xs'
                                                : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                                            }`}
                                        >
                                            <span className="material-symbols-outlined text-[15px]">{st.icon}</span>
                                            <span className="truncate">{st.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* 3. Parish Village / Area Filter Chips */}
                            <div>
                                <label
                                    className="text-[10.5px] font-bold uppercase tracking-wider text-gray-600 block mb-1">
                                    {t('families.mobileFilter.parishVillage', 'Parish Village / Area')}
                                </label>
                                <div className="flex flex-col gap-1.5">
                                    {[
                                        {id: 'all', label: t('families.filter.allVillages', 'All Villages / Areas')},
                                        ...villageFilterOptions
                                    ].map((w) => (
                                        <button
                                            key={w.id}
                                            type="button"
                                            onClick={() => setWardFilter(w.id)}
                                            className={`py-2 px-3 rounded-xl text-left text-[11.5px] font-medium border flex items-center justify-between transition-all cursor-pointer ${wardFilter === w.id
                                                ? 'bg-sky-50 text-[#0284C7] border-sky-300 font-bold shadow-2xs'
                                                : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                                            }`}
                                        >
                                            <span>{w.label}</span>
                                            {wardFilter === w.id && (
                                                <span
                                                    className="material-symbols-outlined text-[16px] text-[#0284C7]">check</span>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Match Count Preview */}
                            <div
                                className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] text-[#92400E] flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[15px]">visibility</span>
                  <span>{t('families.mobileFilter.matching', 'Matching households:')}</span>
                </span>
                                <strong className="text-[12.5px] font-mono">{filteredFamilies.length}</strong>
                            </div>

                        </div>

                        {/* Drawer Footer */}
                        <div
                            className="p-3 px-4 border-t border-gray-200 bg-white flex items-center justify-between gap-2.5">
                            <button
                                type="button"
                                onClick={() => setIsMobileFilterDrawerOpen(false)}
                                className="px-3.5 py-2 rounded-xl text-[11.5px] font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 cursor-pointer"
                            >
                                {t('common.cancel', 'Cancel')}
                            </button>
                            <button
                                type="button"
                                onClick={() => setIsMobileFilterDrawerOpen(false)}
                                className="flex-1 py-2 px-3.5 rounded-xl text-[11.5px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] border border-sky-400/50 shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[15px] text-[#FFE885]">check</span>
                                <span>{t('families.mobileFilter.applyView', {
                                    count: filteredFamilies.length,
                                    defaultValue: `Apply & View (${filteredFamilies.length})`
                                })}</span>
                            </button>
                        </div>

                    </div>
                </div>
            )}

            {/* Floating Action Button for Mobile Filter Trigger */}
            <button
                type="button"
                onClick={() => setIsMobileFilterDrawerOpen(true)}
                className="md:hidden fixed bottom-5 right-5 z-40 w-11 h-11 rounded-full bg-[#0C4A6E] text-white shadow-lg border-2 border-[#0284C7] flex items-center justify-center hover:scale-105 active:scale-95 transition-all cursor-pointer"
                title={t('families.mobileFilter.fabTitle', 'Open Quick Search & Filters')}
            >
                <span className="material-symbols-outlined text-[20px] text-[#FFE885]">tune</span>
                {(wardFilter !== 'all' || statusFilter !== 'all' || searchQuery) && (
                    <span
                        className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-amber-400 ring-2 ring-white"></span>
                )}
            </button>

        </div>
    );
}
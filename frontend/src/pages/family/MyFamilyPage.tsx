import {useCallback, useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {
    Building2,
    CheckCircle2,
    Edit3,
    Home,
    MapPin,
    Pencil,
    Phone,
    Plus,
    RefreshCw,
    Save,
    ShieldCheck,
    Trash2,
    UserPlus,
    Users,
    X,
} from 'lucide-react';
import {type ApiFamilyRecord, familiesApi} from '../../services/api';
import {SRI_LANKA_DISTRICTS} from '../../data/seed';
import {formatSriLankanPhone, isValidSriLankanPhone} from '../../utils/sriLankanValidation';

interface MemberItem {
    id: string;
    name: string;
    role: string;
    age: string;
    gender: 'Male' | 'Female';
}

const RELATIONSHIPS = [
    'Spouse',
    'Son',
    'Daughter',
    'Father',
    'Mother',
    'Brother',
    'Sister',
    'Grandparent',
    'Dependent',
    'Other',
];

export default function MyFamilyPage() {
    const {t} = useTranslation();

    const [family, setFamily] = useState<ApiFamilyRecord | null>(null);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        phone: '',
        address: '',
        village: '',
        district: 'Colombo',
        postalCode: '',
        danaTurnNotes: '',
    });
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [members, setMembers] = useState<MemberItem[]>([]);

    // Member add / edit modal state
    const [isMemberModalOpen, setIsMemberModalOpen] = useState(false);
    const [editingMemberIndex, setEditingMemberIndex] = useState<number | null>(null);
    const [memberDraft, setMemberDraft] = useState<MemberItem>({
        id: '',
        name: '',
        role: 'Spouse',
        age: '',
        gender: 'Male',
    });
    const [memberError, setMemberError] = useState('');

    // Member delete confirmation modal
    const [deleteMemberIdx, setDeleteMemberIdx] = useState<number | null>(null);

    // Toast notification
    const [toast, setToast] = useState<{ type: 'success' | 'error'; title: string; desc: string } | null>(null);
    const showToast = useCallback((type: 'success' | 'error', title: string, desc: string) => {
        setToast({type, title, desc});
        setTimeout(() => setToast(null), 4500);
    }, []);

    const hydrateFromRecord = useCallback((rec: ApiFamilyRecord) => {
        setFamily(rec);
        setFormData({
            firstName: rec.firstName || '',
            lastName: rec.lastName || '',
            phone: rec.phone || '',
            address: rec.address || '',
            village: rec.village || '',
            district: rec.district || 'Colombo',
            postalCode: rec.postalCode || '',
            danaTurnNotes: rec.danaTurnNotes || '',
        });
        setMembers(
            Array.isArray(rec.members)
                ? rec.members.map((m, idx) => ({
                    id: m.id || `mem-${idx}-${Date.now()}`,
                    name: m.name || '',
                    role: m.role || 'Dependent',
                    age: m.age !== undefined && m.age !== null ? String(m.age) : '',
                    gender: m.gender === 'Female' ? 'Female' : 'Male',
                }))
                : []
        );
    }, []);

    const loadMyFamily = useCallback(async () => {
        setLoading(true);
        setErrorMsg(null);
        try {
            const res = await familiesApi.getMyFamily();
            if (res?.data) {
                hydrateFromRecord(res.data);
            }
        } catch (err) {
            setErrorMsg(
                err instanceof Error
                    ? err.message
                    : t('myFamily.errLoad', 'Unable to load your family profile from the database.')
            );
        } finally {
            setLoading(false);
        }
    }, [hydrateFromRecord, t]);

    useEffect(() => {
        let active = true;
        familiesApi
            .getMyFamily()
            .then((res) => {
                if (!active) return;
                if (res?.data) hydrateFromRecord(res.data);
                setErrorMsg(null);
            })
            .catch((err) => {
                if (!active) return;
                setErrorMsg(
                    err instanceof Error
                        ? err.message
                        : t('myFamily.errLoad', 'Unable to load your family profile from the database.')
                );
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [hydrateFromRecord, t]);

    const validateForm = () => {
        const errs: Record<string, string> = {};
        if (!formData.firstName.trim()) {
            errs.firstName = t('myFamily.errFirstName', 'First name is required.');
        }
        if (!formData.lastName.trim()) {
            errs.lastName = t('myFamily.errLastName', 'Last name is required.');
        }
        if (!formData.phone.trim() || !isValidSriLankanPhone(formData.phone)) {
            errs.phone = t('myFamily.errPhone', 'Enter a valid Sri Lankan phone number (e.g. 077-1234567).');
        }
        if (!formData.address.trim()) {
            errs.address = t('myFamily.errAddress', 'Street address is required.');
        }
        if (!formData.village.trim()) {
            errs.village = t('myFamily.errVillage', 'Village / Area is required.');
        }
        if (!formData.district.trim()) {
            errs.district = t('myFamily.errDistrict', 'District is required.');
        }
        setFieldErrors(errs);
        return Object.keys(errs).length === 0;
    };

    const persistFamilyPayload = async (nextMembers: MemberItem[], successTitle: string, successDesc: string) => {
        if (!validateForm()) return false;
        setSaving(true);
        try {
            const res = await familiesApi.updateMyFamily({
                firstName: formData.firstName.trim(),
                lastName: formData.lastName.trim(),
                phone: formData.phone.trim(),
                address: formData.address.trim(),
                village: formData.village.trim(),
                district: formData.district.trim(),
                postalCode: formData.postalCode.trim(),
                danaTurnNotes: formData.danaTurnNotes.trim(),
                members: nextMembers.map((m) => ({
                    name: m.name.trim(),
                    role: m.role,
                    age: m.age ? Number(m.age) : null,
                    gender: m.gender,
                })),
            });
            if (res?.data) {
                hydrateFromRecord(res.data);
            }
            showToast('success', successTitle, successDesc);
            return true;
        } catch (err) {
            showToast(
                'error',
                t('myFamily.toastErrTitle', 'Update Failed'),
                err instanceof Error ? err.message : t('myFamily.toastErrDesc', 'Could not save changes.')
            );
            return false;
        } finally {
            setSaving(false);
        }
    };

    const handleSaveDetails = async (e: React.FormEvent) => {
        e.preventDefault();
        await persistFamilyPayload(
            members,
            t('myFamily.toastSavedTitle', 'Household Profile Updated'),
            t('myFamily.toastSavedDesc', 'Your family details have been saved to the temple ledger.')
        );
    };

    const openAddMember = () => {
        setEditingMemberIndex(null);
        setMemberDraft({id: `mem-${Date.now()}`, name: '', role: 'Spouse', age: '', gender: 'Male'});
        setMemberError('');
        setIsMemberModalOpen(true);
    };

    const openEditMember = (idx: number) => {
        setEditingMemberIndex(idx);
        setMemberDraft({...members[idx]});
        setMemberError('');
        setIsMemberModalOpen(true);
    };

    const handleSaveMember = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!memberDraft.name.trim()) {
            setMemberError(t('myFamily.errMemberName', 'Member full name is required.'));
            return;
        }
        if (memberDraft.age && (Number(memberDraft.age) < 0 || Number(memberDraft.age) > 120)) {
            setMemberError(t('myFamily.errMemberAge', 'Please enter a valid age between 0 and 120.'));
            return;
        }

        const updatedList = [...members];
        if (editingMemberIndex !== null) {
            updatedList[editingMemberIndex] = {...memberDraft, name: memberDraft.name.trim()};
        } else {
            updatedList.push({...memberDraft, id: `mem-${Date.now()}`, name: memberDraft.name.trim()});
        }

        const ok = await persistFamilyPayload(
            updatedList,
            editingMemberIndex !== null
                ? t('myFamily.toastMemberUpdatedTitle', 'Member Updated')
                : t('myFamily.toastMemberAddedTitle', 'Member Added'),
            editingMemberIndex !== null
                ? t('myFamily.toastMemberUpdatedDesc', {
                    name: memberDraft.name.trim(),
                    defaultValue: `${memberDraft.name.trim()} was updated in your household.`,
                })
                : t('myFamily.toastMemberAddedDesc', {
                    name: memberDraft.name.trim(),
                    defaultValue: `${memberDraft.name.trim()} was added to your household.`,
                })
        );
        if (ok) {
            setIsMemberModalOpen(false);
        }
    };

    const handleConfirmDeleteMember = async () => {
        if (deleteMemberIdx === null) return;
        const removed = members[deleteMemberIdx];
        const updatedList = members.filter((_, idx) => idx !== deleteMemberIdx);
        const ok = await persistFamilyPayload(
            updatedList,
            t('myFamily.toastMemberRemovedTitle', 'Member Removed'),
            t('myFamily.toastMemberRemovedDesc', {
                name: removed?.name || '',
                defaultValue: `${removed?.name || 'Member'} was removed from your household.`,
            })
        );
        if (ok) {
            setDeleteMemberIdx(null);
        }
    };

    return (
        <div className="temple-info-scope flex w-full flex-col gap-4 pb-8">
            {/* Toast Notification (Mobile-safe positioning) */}
            {toast && (
                <div
                    className="fixed top-20 right-4 left-4 z-[90] max-w-md rounded-2xl border border-sky-200 bg-white/95 p-4 shadow-xl backdrop-blur-md sm:right-6 sm:left-auto sm:w-full">
                    <div className="flex items-start gap-3">
                        <div
                            className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white ${
                                toast.type === 'success' ? 'bg-sage-800' : 'bg-rose-600'
                            }`}
                        >
                            {toast.type === 'success' ? <CheckCircle2 size={18}/> : <X size={18}/>}
                        </div>
                        <div className="min-w-0 flex-1">
                            <h4 className="text-[0.9rem] font-bold text-ink">{toast.title}</h4>
                            <p className="mt-0.5 text-[0.8rem] text-ink-soft">{toast.desc}</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setToast(null)}
                            className="cursor-pointer rounded-lg p-1 text-muted hover:bg-cream"
                            aria-label="Close notification"
                        >
                            <X size={15}/>
                        </button>
                    </div>
                </div>
            )}

            {/* Serene Temple Sky Blue Hero Banner matching FamiliesPage & UsersRolesPage */}
            <section
                className="relative flex min-h-[160px] items-center justify-between overflow-hidden rounded-2xl border border-[#BAE6FD] bg-gradient-to-r from-[#D0E8F9] via-[#E4F2FD] to-[#D5EDFD] px-5 py-5 shadow-[0_4px_20px_rgba(2,132,199,0.08)] sm:min-h-[185px] sm:px-8 sm:py-6 lg:px-9">
                {/* Stupa Panoramic Image on right seamlessly fading into sky blue */}
                <div
                    className="pointer-events-none absolute top-0 right-0 bottom-0 w-[48%] overflow-hidden select-none">
                    <img
                        src="/kataragama_stupa.jpg"
                        alt="Sacred Stupa"
                        className="h-full w-full object-cover object-right"
                        style={{
                            maskImage: 'linear-gradient(to left, black 40%, rgba(0,0,0,0.6) 65%, transparent 95%)',
                            WebkitMaskImage:
                                'linear-gradient(to left, black 40%, rgba(0,0,0,0.6) 65%, transparent 95%)',
                        }}
                    />
                </div>

                {/* Left Content Column */}
                <div className="relative z-10 flex max-w-xl flex-col">
          <span className="mb-1 inline-flex items-center gap-1.5 text-[12px] font-medium text-sky-800 sm:text-[13px]">
            <ShieldCheck size={14} className="text-[#0284C7]"/>
            <span>{family?.templeName || t('myFamily.eyebrow', 'Dayaka Household Portal')}</span>
          </span>
                    <h1 className="font-serif text-[22px] leading-tight font-bold tracking-tight text-[#0C4A6E] sm:text-[27px]">
                        {t('myFamily.title', 'My Family & Household')}
                    </h1>
                    <p className="mt-1.5 max-w-[52ch] text-[12px] leading-relaxed text-sky-900/80 sm:text-[13px]">
                        {t(
                            'myFamily.subtitle',
                            'Manage your household head contact details, residential village, and family members registered with your temple.'
                        )}
                    </p>

                    <div className="mt-3.5 flex flex-wrap items-center gap-2">
                        {family?.familyCode && (
                            <span
                                className="mono inline-flex items-center gap-1.5 rounded-lg border border-sky-300/70 bg-white/85 px-2.5 py-1 text-[11.5px] font-bold text-[#0C4A6E] shadow-2xs">
                <Home size={13} className="text-[#0284C7]"/>
                <span>{family.familyCode}</span>
              </span>
                        )}
                        {family?.status && (
                            <span
                                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/90 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/>
                <span>{family.status}</span>
              </span>
                        )}
                        <button
                            type="button"
                            onClick={loadMyFamily}
                            disabled={loading}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-300/70 bg-white/85 px-3 py-1 text-[11.5px] font-semibold text-[#0C4A6E] transition hover:bg-white disabled:opacity-55"
                        >
                            <RefreshCw size={13} className={loading ? 'animate-spin' : ''}/>
                            <span>{t('audit.refresh', 'Refresh')}</span>
                        </button>
                    </div>
                </div>

                {/* Center Sacred Verse */}
                <div
                    className="relative z-10 mx-auto hidden max-w-[260px] flex-shrink-0 flex-col items-center justify-center px-4 text-center sm:flex">
                    <img
                        src="/banner_lotus.svg"
                        alt=""
                        aria-hidden="true"
                        className="mb-2 h-7 w-14 object-contain"
                    />
                    <p className="font-serif text-[14px] leading-normal font-normal text-[#2e434d] italic">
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

                {/* Right Spacer to preserve the visual space for the White Stupa */}
                <div
                    className="pointer-events-none hidden w-[28%] flex-shrink-0 lg:block xl:w-[32%]"
                    aria-hidden="true"
                />
            </section>

            {/* KPI Summary Cards */}
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="temple-list-stat">
                    <div className="flex items-center justify-between">
            <span className="text-[0.82rem] font-semibold text-ink-soft">
              {t('myFamily.kpi.temple', 'Affiliated Temple')}
            </span>
                        <Building2 size={17} className="text-sky-700"/>
                    </div>
                    <div className="mt-1.5 truncate font-temple text-[1.1rem] font-bold text-sage-900">
                        {family?.templeName || '-'}
                    </div>
                    <div className="mono mt-0.5 text-[0.78rem] text-muted">{family?.templeCode || '-'}</div>
                </div>

                <div className="temple-list-stat">
                    <div className="flex items-center justify-between">
            <span className="text-[0.82rem] font-semibold text-ink-soft">
              {t('myFamily.kpi.members', 'Household Members')}
            </span>
                        <Users size={17} className="text-emerald-700"/>
                    </div>
                    <div className="mt-1.5 font-temple text-[1.35rem] font-bold text-sage-900">
                        {members.length}
                    </div>
                    <div className="mt-0.5 text-[0.78rem] text-muted">
                        {t('myFamily.kpi.membersHint', 'Dependents & family members')}
                    </div>
                </div>

                <div className="temple-list-stat">
                    <div className="flex items-center justify-between">
            <span className="text-[0.82rem] font-semibold text-ink-soft">
              {t('myFamily.kpi.parish', 'Parish Location')}
            </span>
                        <MapPin size={17} className="text-amber-600"/>
                    </div>
                    <div className="mt-1.5 truncate font-temple text-[1.1rem] font-bold text-sage-900">
                        {formData.village || '-'}
                    </div>
                    <div className="mt-0.5 text-[0.78rem] text-muted">{formData.district || '-'}</div>
                </div>
            </section>

            {errorMsg && (
                <div
                    className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-rose-900 sm:flex-row sm:items-center">
                    <p className="text-[0.9rem] font-medium">{errorMsg}</p>
                    <button
                        type="button"
                        onClick={loadMyFamily}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2 text-[0.82rem] font-bold text-white hover:bg-rose-800"
                    >
                        <RefreshCw size={14}/>
                        <span>{t('common.retry', 'Retry')}</span>
                    </button>
                </div>
            )}

            {loading ? (
                <div className="section-card space-y-4 p-6">
                    <div className="h-6 w-48 animate-pulse rounded bg-cream-deep/70"/>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                            <div key={n} className="h-11 animate-pulse rounded-xl bg-cream-deep/60"/>
                        ))}
                    </div>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                    {/* Left: Household Head & Contact Details */}
                    <form onSubmit={handleSaveDetails} className="section-card overflow-hidden lg:col-span-7">
                        <div
                            className="flex items-center justify-between border-b border-line-soft bg-cream/70 px-5 py-4">
                            <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-sky-100 text-sky-800">
                  <Edit3 size={17}/>
                </span>
                                <div>
                                    <h2 className="font-temple text-[1.08rem] font-bold text-sage-900">
                                        {t('myFamily.detailsTitle', 'Household Head & Contact Details')}
                                    </h2>
                                    <p className="text-[0.8rem] text-muted">
                                        {t('myFamily.detailsSubtitle', 'Update your personal contact and parish residence information')}
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="space-y-4 p-5">
                            {/* Read-only identity summary */}
                            <div
                                className="grid grid-cols-1 gap-3 rounded-xl border border-sky-100 bg-sky-50/50 p-3.5 sm:grid-cols-2">
                                <div>
                                    <div className="text-[0.72rem] font-bold tracking-wider text-muted uppercase">
                                        {t('families.form.email', 'Email Address')}
                                    </div>
                                    <div className="mt-0.5 truncate text-[0.88rem] font-semibold text-ink">
                                        {family?.email || '-'}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[0.72rem] font-bold tracking-wider text-muted uppercase">
                                        {t('families.form.nic', 'National ID (NIC)')}
                                    </div>
                                    <div className="mono mt-0.5 text-[0.88rem] font-semibold text-ink">
                                        {family?.nic || '-'}
                                    </div>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-[0.82rem] font-semibold text-ink"
                                           htmlFor="mf-firstName">
                                        {t('families.form.firstName', 'First Name')} <span
                                        className="text-rose-600">*</span>
                                    </label>
                                    <input
                                        id="mf-firstName"
                                        type="text"
                                        value={formData.firstName}
                                        onChange={(e) => setFormData((p) => ({...p, firstName: e.target.value}))}
                                        className="field-input"
                                    />
                                    {fieldErrors.firstName && (
                                        <p className="mt-1 text-[0.78rem] text-rose-600">{fieldErrors.firstName}</p>
                                    )}
                                </div>

                                <div>
                                    <label className="mb-1 block text-[0.82rem] font-semibold text-ink"
                                           htmlFor="mf-lastName">
                                        {t('families.form.lastName', 'Last Name')} <span
                                        className="text-rose-600">*</span>
                                    </label>
                                    <input
                                        id="mf-lastName"
                                        type="text"
                                        value={formData.lastName}
                                        onChange={(e) => setFormData((p) => ({...p, lastName: e.target.value}))}
                                        className="field-input"
                                    />
                                    {fieldErrors.lastName && (
                                        <p className="mt-1 text-[0.78rem] text-rose-600">{fieldErrors.lastName}</p>
                                    )}
                                </div>

                                <div>
                                    <label className="mb-1 block text-[0.82rem] font-semibold text-ink"
                                           htmlFor="mf-phone">
                    <span className="inline-flex items-center gap-1">
                      <Phone size={13} className="text-sky-700"/>
                        {t('families.form.phone', 'Mobile Phone Number')}
                    </span>{' '}
                                        <span className="text-rose-600">*</span>
                                    </label>
                                    <input
                                        id="mf-phone"
                                        type="text"
                                        value={formData.phone}
                                        onChange={(e) =>
                                            setFormData((p) => ({...p, phone: formatSriLankanPhone(e.target.value)}))
                                        }
                                        placeholder="077-1234567"
                                        className="field-input"
                                    />
                                    {fieldErrors.phone && (
                                        <p className="mt-1 text-[0.78rem] text-rose-600">{fieldErrors.phone}</p>
                                    )}
                                </div>

                                <div>
                                    <label className="mb-1 block text-[0.82rem] font-semibold text-ink"
                                           htmlFor="mf-postal">
                                        {t('families.form.postalCode', 'Postal Code')}
                                    </label>
                                    <input
                                        id="mf-postal"
                                        type="text"
                                        value={formData.postalCode}
                                        onChange={(e) => setFormData((p) => ({...p, postalCode: e.target.value}))}
                                        placeholder="e.g. 10100"
                                        className="field-input"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="mb-1 block text-[0.82rem] font-semibold text-ink"
                                       htmlFor="mf-address">
                                    {t('families.form.address', 'Street Address')} <span
                                    className="text-rose-600">*</span>
                                </label>
                                <input
                                    id="mf-address"
                                    type="text"
                                    value={formData.address}
                                    onChange={(e) => setFormData((p) => ({...p, address: e.target.value}))}
                                    placeholder={t('families.form.addressPlaceholder', 'e.g. No. 42, Main Street')}
                                    className="field-input"
                                />
                                {fieldErrors.address && (
                                    <p className="mt-1 text-[0.78rem] text-rose-600">{fieldErrors.address}</p>
                                )}
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-[0.82rem] font-semibold text-ink"
                                           htmlFor="mf-village">
                                        {t('families.form.village', 'Village / Area')} <span
                                        className="text-rose-600">*</span>
                                    </label>
                                    <input
                                        id="mf-village"
                                        type="text"
                                        value={formData.village}
                                        onChange={(e) => setFormData((p) => ({...p, village: e.target.value}))}
                                        placeholder={t('families.form.villagePlaceholder', 'e.g. Village or Area name')}
                                        className="field-input"
                                    />
                                    {fieldErrors.village && (
                                        <p className="mt-1 text-[0.78rem] text-rose-600">{fieldErrors.village}</p>
                                    )}
                                </div>

                                <div>
                                    <label className="mb-1 block text-[0.82rem] font-semibold text-ink"
                                           htmlFor="mf-district">
                                        {t('families.form.district', 'District')} <span
                                        className="text-rose-600">*</span>
                                    </label>
                                    <select
                                        id="mf-district"
                                        value={formData.district}
                                        onChange={(e) => setFormData((p) => ({...p, district: e.target.value}))}
                                        className="field-input cursor-pointer"
                                    >
                                        {SRI_LANKA_DISTRICTS.map((d) => (
                                            <option key={d} value={d}>
                                                {d}
                                            </option>
                                        ))}
                                    </select>
                                    {fieldErrors.district && (
                                        <p className="mt-1 text-[0.78rem] text-rose-600">{fieldErrors.district}</p>
                                    )}
                                </div>
                            </div>

                            <div>
                                <label className="mb-1 block text-[0.82rem] font-semibold text-ink" htmlFor="mf-notes">
                                    {t('myFamily.danaNotes', 'Dana & Parish Notes')}
                                </label>
                                <textarea
                                    id="mf-notes"
                                    rows={2}
                                    value={formData.danaTurnNotes}
                                    onChange={(e) => setFormData((p) => ({...p, danaTurnNotes: e.target.value}))}
                                    placeholder={t('myFamily.danaNotesPlaceholder', 'Optional preferences or notes for temple Dana turns...')}
                                    className="field-input"
                                />
                            </div>

                            <div className="flex justify-end border-t border-line-soft pt-4">
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-sage-800 px-5 py-2.5 text-[0.9rem] font-bold text-white shadow-sm transition hover:bg-sage-700 disabled:opacity-55"
                                >
                                    <Save size={16}/>
                                    <span>
                    {saving
                        ? t('common.saving', 'Saving...')
                        : t('myFamily.saveDetailsBtn', 'Save Household Details')}
                  </span>
                                </button>
                            </div>
                        </div>
                    </form>

                    {/* Right: Household Members (Add / Edit / Delete) */}
                    <section className="section-card flex flex-col overflow-hidden lg:col-span-5">
                        <div
                            className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft bg-cream/70 px-5 py-4">
                            <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-100 text-emerald-800">
                  <Users size={17}/>
                </span>
                                <div>
                                    <h2 className="font-temple text-[1.08rem] font-bold text-sage-900">
                                        {t('myFamily.membersTitle', 'Family Members')}
                                    </h2>
                                    <p className="text-[0.8rem] text-muted">
                                        {t('myFamily.membersCount', {
                                            count: members.length,
                                            defaultValue: `${members.length} registered members`,
                                        })}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={openAddMember}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-[0.82rem] font-bold text-white shadow-xs transition hover:bg-sky-800"
                            >
                                <Plus size={15}/>
                                <span>{t('myFamily.addMemberBtn', 'Add Member')}</span>
                            </button>
                        </div>

                        <div className="flex-1 divide-y divide-line-soft p-4">
                            {members.length === 0 ? (
                                <div className="flex flex-col items-center justify-center py-10 text-center">
                                    <div
                                        className="grid h-12 w-12 place-items-center rounded-full bg-sky-50 text-sky-700">
                                        <UserPlus size={22}/>
                                    </div>
                                    <h3 className="mt-3 font-temple text-[1rem] font-semibold text-sage-900">
                                        {t('myFamily.noMembersTitle', 'No additional family members yet')}
                                    </h3>
                                    <p className="mt-1 max-w-xs text-[0.82rem] text-ink-soft">
                                        {t(
                                            'myFamily.noMembersDesc',
                                            'Add your spouse, children, or parents so the temple has an accurate household record.'
                                        )}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={openAddMember}
                                        className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-[0.82rem] font-bold text-sky-800 hover:bg-sky-100"
                                    >
                                        <Plus size={14}/>
                                        <span>{t('myFamily.addFirstMemberBtn', 'Add First Member')}</span>
                                    </button>
                                </div>
                            ) : (
                                members.map((m, idx) => (
                                    <div
                                        key={m.id || idx}
                                        className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-[0.94rem] font-bold text-ink">{m.name}</div>
                                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.76rem]">
                        <span
                            className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">
                          {m.role}
                        </span>
                                                {m.age && (
                                                    <span
                                                        className="rounded-full border border-line bg-cream px-2 py-0.5 text-ink-soft">
                            {m.age} {t('myFamily.years', 'yrs')}
                          </span>
                                                )}
                                                <span
                                                    className="rounded-full border border-line bg-white px-2 py-0.5 text-muted">
                          {m.gender}
                        </span>
                                            </div>
                                        </div>

                                        <div className="flex shrink-0 items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => openEditMember(idx)}
                                                className="cursor-pointer rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-800 transition hover:bg-amber-100"
                                                title={t('common.edit', 'Edit')}
                                                aria-label={`Edit ${m.name}`}
                                            >
                                                <Pencil size={14}/>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setDeleteMemberIdx(idx)}
                                                className="cursor-pointer rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 transition hover:bg-rose-100"
                                                title={t('common.delete', 'Delete')}
                                                aria-label={`Delete ${m.name}`}
                                            >
                                                <Trash2 size={14}/>
                                            </button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </section>
                </div>
            )}

            {/* Add / Edit Member Modal */}
            {isMemberModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-sage-950/45 p-4 backdrop-blur-xs"
                    onClick={() => !saving && setIsMemberModalOpen(false)}
                >
                    <div
                        className="w-full max-w-md overflow-hidden rounded-2xl border border-line bg-paper shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div
                            className="flex items-center justify-between border-b border-line-soft bg-sage-50 px-5 py-4">
                            <h3 className="font-temple text-[1.08rem] font-bold text-sage-900">
                                {editingMemberIndex !== null
                                    ? t('myFamily.editMemberTitle', 'Edit Family Member')
                                    : t('myFamily.addMemberTitle', 'Add Family Member')}
                            </h3>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => setIsMemberModalOpen(false)}
                                className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border border-line bg-white text-ink-soft hover:bg-cream"
                                aria-label="Close"
                            >
                                <X size={15}/>
                            </button>
                        </div>

                        <form onSubmit={handleSaveMember} className="space-y-4 p-5">
                            {memberError && (
                                <div
                                    className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[0.82rem] font-medium text-rose-800">
                                    {memberError}
                                </div>
                            )}

                            <div>
                                <label className="mb-1 block text-[0.82rem] font-semibold text-ink" htmlFor="mm-name">
                                    {t('myFamily.memberName', 'Full Name')} <span className="text-rose-600">*</span>
                                </label>
                                <input
                                    id="mm-name"
                                    type="text"
                                    value={memberDraft.name}
                                    onChange={(e) => setMemberDraft((p) => ({...p, name: e.target.value}))}
                                    placeholder="e.g. Kumari Perera"
                                    className="field-input"
                                />
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-[0.82rem] font-semibold text-ink"
                                           htmlFor="mm-role">
                                        {t('myFamily.memberRole', 'Relationship')}
                                    </label>
                                    <select
                                        id="mm-role"
                                        value={memberDraft.role}
                                        onChange={(e) => setMemberDraft((p) => ({...p, role: e.target.value}))}
                                        className="field-input cursor-pointer"
                                    >
                                        {RELATIONSHIPS.map((rel) => (
                                            <option key={rel} value={rel}>
                                                {rel}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="mb-1 block text-[0.82rem] font-semibold text-ink"
                                           htmlFor="mm-age">
                                        {t('myFamily.memberAge', 'Age')}
                                    </label>
                                    <input
                                        id="mm-age"
                                        type="number"
                                        min={0}
                                        max={120}
                                        value={memberDraft.age}
                                        onChange={(e) => setMemberDraft((p) => ({...p, age: e.target.value}))}
                                        placeholder="e.g. 28"
                                        className="field-input"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="mb-1 block text-[0.82rem] font-semibold text-ink" htmlFor="mm-gender">
                                    {t('myFamily.memberGender', 'Gender')}
                                </label>
                                <select
                                    id="mm-gender"
                                    value={memberDraft.gender}
                                    onChange={(e) =>
                                        setMemberDraft((p) => ({
                                            ...p,
                                            gender: e.target.value === 'Female' ? 'Female' : 'Male',
                                        }))
                                    }
                                    className="field-input cursor-pointer"
                                >
                                    <option value="Male">{t('common.male', 'Male')}</option>
                                    <option value="Female">{t('common.female', 'Female')}</option>
                                </select>
                            </div>

                            <div className="flex justify-end gap-2 border-t border-line-soft pt-3">
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => setIsMemberModalOpen(false)}
                                    className="cursor-pointer rounded-xl border border-line bg-white px-4 py-2 text-[0.85rem] font-semibold text-ink-soft hover:bg-cream"
                                >
                                    {t('common.cancel', 'Cancel')}
                                </button>
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="cursor-pointer rounded-xl bg-sage-800 px-4 py-2 text-[0.85rem] font-bold text-white hover:bg-sage-700 disabled:opacity-55"
                                >
                                    {saving ? t('common.saving', 'Saving...') : t('common.save', 'Save')}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Delete Member Confirmation Modal */}
            {deleteMemberIdx !== null && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-sage-950/45 p-4 backdrop-blur-xs"
                    onClick={() => !saving && setDeleteMemberIdx(null)}
                >
                    <div
                        className="w-full max-w-md overflow-hidden rounded-2xl border border-line bg-paper shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="border-b border-rose-100 bg-rose-50 px-5 py-4">
                            <h3 className="font-temple text-[1.05rem] font-bold text-rose-950">
                                {t('myFamily.deleteMemberTitle', 'Remove Family Member')}
                            </h3>
                        </div>
                        <div className="p-5 text-[0.9rem] text-ink-soft">
                            {t('myFamily.deleteMemberConfirm', {
                                name: members[deleteMemberIdx]?.name || '',
                                defaultValue: `Are you sure you want to remove "${members[deleteMemberIdx]?.name || ''}" from your household list?`,
                            })}
                        </div>
                        <div className="flex justify-end gap-2 border-t border-line-soft bg-cream/60 px-5 py-3.5">
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => setDeleteMemberIdx(null)}
                                className="cursor-pointer rounded-xl border border-line bg-white px-4 py-2 text-[0.85rem] font-semibold text-ink-soft hover:bg-cream"
                            >
                                {t('common.cancel', 'Cancel')}
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={handleConfirmDeleteMember}
                                className="cursor-pointer rounded-xl bg-rose-600 px-4 py-2 text-[0.85rem] font-bold text-white hover:bg-rose-700 disabled:opacity-55"
                            >
                                {saving ? t('common.processing', 'Processing...') : t('common.delete', 'Delete')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
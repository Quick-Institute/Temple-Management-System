import {useState} from 'react'
import {useTranslation} from 'react-i18next'
import {usersApi} from '../../services/api'
import {formatSriLankanPhone, getNicValidation, isValidSriLankanPhone,} from '../../utils/sriLankanValidation'
import {secureRandomString} from '../../utils/cryptoRandom'

/*
 * Creating a Super Administrator is deliberately not part of the temple "Add Official" form: that
 * form is scoped to one temple and insists on a committee and designation, neither of which applies
 * to a system account. This is the whole of it - identity, one contact, one password.
 */

type Props = {
    onClose: () => void
    onCreated: (name: string) => void
}

const FIELDS = {firstName: '', lastName: '', email: '', phone: '', nic: '', password: '', confirmPassword: ''}

export default function AddSuperAdminModal({onClose, onCreated}: Props) {
    const {t} = useTranslation()
    const [form, setForm] = useState({...FIELDS})
    const [errors, setErrors] = useState<Record<string, string>>({})
    const [banner, setBanner] = useState('')
    const [busy, setBusy] = useState(false)
    const [showPassword, setShowPassword] = useState(false)

    const set = (field: keyof typeof FIELDS) => (event: React.ChangeEvent<HTMLInputElement>) => {
        const value = event.target.value
        setForm((prev) => ({...prev, [field]: value}))
        setErrors((prev) => ({...prev, [field]: ''}))
        setBanner('')
    }

    const validate = () => {
        const found: Record<string, string> = {}
        if (!form.firstName.trim()) found.firstName = t('superAdmin.add.err.firstName', 'First name is required.')
        if (!form.lastName.trim()) found.lastName = t('superAdmin.add.err.lastName', 'Last name is required.')
        if (!form.email.trim()) {
            found.email = t('superAdmin.add.err.email', 'Email is required.')
        } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
            found.email = t('superAdmin.add.err.emailInvalid', 'Enter a valid email address.')
        }
        if (!form.phone.trim()) {
            found.phone = t('superAdmin.add.err.phone', 'Mobile number is required.')
        } else if (!isValidSriLankanPhone(form.phone)) {
            found.phone = t('superAdmin.add.err.phoneInvalid', 'Enter a 10-digit mobile number, for example 0771234567.')
        }
        if (form.nic.trim()) {
            const nic = getNicValidation(form.nic)
            if (!nic.isValid) found.nic = nic.message || t('superAdmin.add.err.nicInvalid', 'Enter a valid NIC.')
        }
        if (!form.password) {
            found.password = t('superAdmin.add.err.password', 'A password is required.')
        } else if (form.password.length < 8) {
            found.password = t('superAdmin.add.err.passwordMin', 'Use at least 8 characters.')
        }
        if (form.password !== form.confirmPassword) {
            found.confirmPassword = t('superAdmin.add.err.passwordMismatch', 'The two passwords do not match.')
        }
        return found
    }

    const submit = async (event: React.FormEvent) => {
        event.preventDefault()
        const found = validate()
        setErrors(found)
        if (Object.keys(found).length) {
            setBanner(t('superAdmin.add.err.banner', {
                count: Object.keys(found).length,
                defaultValue: `Please correct ${Object.keys(found).length} field(s).`
            }))
            return
        }

        setBusy(true)
        setBanner('')
        try {
            await usersApi.create({
                /* No temple: a Super Administrator governs every temple, not one of them. */
                firstName: form.firstName.trim(),
                lastName: form.lastName.trim(),
                email: form.email.trim().toLowerCase(),
                phone: form.phone.trim(),
                phoneNumber: form.phone.trim(),
                nic: form.nic.trim(),
                nic_id: form.nic.trim(),
                password: form.password,
                role: 'super-admin',
                committeeName: 'System Administration',
                designation: 'Super Administrator',
                permFamily: true,
                permDana: true,
                permNotices: true,
                permFinance: true,
            })
            onCreated(`${form.firstName.trim()} ${form.lastName.trim()}`.trim())
        } catch (error) {
            const fieldMessages = (error as { errors?: Record<string, string> }).errors
            if (fieldMessages) setErrors((prev) => ({...prev, ...fieldMessages}))
            setBanner(error instanceof Error
                ? error.message
                : t('superAdmin.add.err.failed', 'The account could not be created.'))
        } finally {
            setBusy(false)
        }
    }

    const generatePassword = () => {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
        const value = `Lotus#${secureRandomString(chars, 10)}`
        setForm((prev) => ({...prev, password: value, confirmPassword: value}))
        setShowPassword(true)
    }

    const inputClass = (field: keyof typeof FIELDS) =>
        `w-full px-3.5 py-2.5 rounded-xl text-[13.5px] border focus:outline-none focus:ring-2 transition-all ${
            errors[field]
                ? 'border-red-300 bg-red-50/40 text-red-900 focus:ring-red-400/20'
                : 'border-sky-200 bg-white text-[#0C4A6E] focus:ring-sky-500/20'
        }`

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/50 backdrop-blur-sm">
            <form
                onSubmit={submit}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto animate-fade-up"
            >
                {/* Header */}
                <div
                    className="relative overflow-hidden rounded-t-2xl bg-gradient-to-r from-[#0C4A6E] via-[#0369A1] to-[#0284C7] px-5 sm:px-6 py-4 sm:py-5">
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div
                                className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center flex-shrink-0">
                                <span className="material-symbols-outlined text-[22px] text-white">verified_user</span>
                            </div>
                            <div className="min-w-0">
                                <h2 className="font-serif text-[17px] sm:text-[19px] font-bold text-white leading-tight">
                                    {t('superAdmin.add.title', 'Add Super Administrator')}
                                </h2>
                                <p className="text-[11.5px] text-sky-100 mt-0.5 leading-snug">
                                    {t('superAdmin.add.subtitle', 'System-wide access to every temple. Create only for a trusted system owner.')}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 rounded-lg text-sky-100 hover:bg-white/15 transition-colors flex-shrink-0"
                            aria-label={t('common.close', 'Close')}
                        >
                            <span className="material-symbols-outlined text-[20px]">close</span>
                        </button>
                    </div>
                </div>

                <div className="p-4 sm:p-6 space-y-4">
                    {banner && (
                        <div
                            className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-[12.5px] font-semibold flex items-start gap-2">
                            <span className="material-symbols-outlined text-[18px] flex-shrink-0">error</span>
                            <span className="flex-1">{banner}</span>
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                            <label
                                className="block text-[11.5px] font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                                {t('superAdmin.add.firstName', 'First name')}
                            </label>
                            <input
                                value={form.firstName}
                                onChange={set('firstName')}
                                autoFocus
                                className={inputClass('firstName')}
                                placeholder="Anura"
                            />
                            {errors.firstName &&
                                <p className="mt-1 text-[11.5px] text-red-600 font-medium">{errors.firstName}</p>}
                        </div>
                        <div>
                            <label
                                className="block text-[11.5px] font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                                {t('superAdmin.add.lastName', 'Last name')}
                            </label>
                            <input
                                value={form.lastName}
                                onChange={set('lastName')}
                                className={inputClass('lastName')}
                                placeholder="Dissanayake"
                            />
                            {errors.lastName &&
                                <p className="mt-1 text-[11.5px] text-red-600 font-medium">{errors.lastName}</p>}
                        </div>
                        <div>
                            <label
                                className="block text-[11.5px] font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                                {t('superAdmin.add.email', 'Email')}
                            </label>
                            <input
                                type="email"
                                value={form.email}
                                onChange={set('email')}
                                className={inputClass('email')}
                                placeholder="name@quicksolution.lk"
                            />
                            {errors.email &&
                                <p className="mt-1 text-[11.5px] text-red-600 font-medium">{errors.email}</p>}
                        </div>
                        <div>
                            <label
                                className="block text-[11.5px] font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                                {t('superAdmin.add.phone', 'Mobile number')}
                            </label>
                            <input
                                inputMode="numeric"
                                value={form.phone}
                                onChange={(event) => {
                                    const value = event.target.value
                                    setForm((prev) => ({...prev, phone: formatSriLankanPhone(value)}))
                                    setErrors((prev) => ({...prev, phone: ''}))
                                }}
                                className={inputClass('phone')}
                                placeholder="0771234567"
                            />
                            {errors.phone &&
                                <p className="mt-1 text-[11.5px] text-red-600 font-medium">{errors.phone}</p>}
                        </div>
                        <div className="sm:col-span-2">
                            <label
                                className="block text-[11.5px] font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                                {t('superAdmin.add.nic', 'NIC (optional)')}
                            </label>
                            <input
                                value={form.nic}
                                onChange={set('nic')}
                                className={inputClass('nic')}
                                placeholder="199012345678"
                            />
                            {errors.nic && <p className="mt-1 text-[11.5px] text-red-600 font-medium">{errors.nic}</p>}
                        </div>
                        <div>
                            <label
                                className="block text-[11.5px] font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                                {t('superAdmin.add.password', 'Password')}
                            </label>
                            <div className="relative">
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    value={form.password}
                                    onChange={set('password')}
                                    className={`${inputClass('password')} pr-10`}
                                    placeholder="••••••••"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword((prev) => !prev)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-sky-700"
                                    aria-label={t('auth.showPassword', 'Show password')}
                                >
                                    <span className="material-symbols-outlined text-[18px]">
                                        {showPassword ? 'visibility_off' : 'visibility'}
                                    </span>
                                </button>
                            </div>
                            {errors.password &&
                                <p className="mt-1 text-[11.5px] text-red-600 font-medium">{errors.password}</p>}
                        </div>
                        <div>
                            <label
                                className="block text-[11.5px] font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                                {t('superAdmin.add.confirmPassword', 'Confirm password')}
                            </label>
                            <input
                                type={showPassword ? 'text' : 'password'}
                                value={form.confirmPassword}
                                onChange={set('confirmPassword')}
                                className={inputClass('confirmPassword')}
                                placeholder="••••••••"
                            />
                            {errors.confirmPassword &&
                                <p className="mt-1 text-[11.5px] text-red-600 font-medium">{errors.confirmPassword}</p>}
                        </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                        <button
                            type="button"
                            onClick={generatePassword}
                            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#0284C7] hover:text-[#0369A1] hover:underline"
                        >
                            <span className="material-symbols-outlined text-[16px]">key</span>
                            {t('superAdmin.add.generate', 'Generate a strong password')}
                        </button>
                        <p className="text-[11px] text-slate-500 max-w-xs">
                            {t('superAdmin.add.notice', 'Share the password with the new administrator directly. They can change it after signing in.')}
                        </p>
                    </div>
                </div>

                <div
                    className="px-4 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/70 rounded-b-2xl flex items-center justify-end gap-2.5">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-xl text-[12.5px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 transition-colors"
                    >
                        {t('common.cancel', 'Cancel')}
                    </button>
                    <button
                        type="submit"
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12.5px] font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 disabled:cursor-not-allowed transition-colors shadow-sm"
                    >
                        <span className="material-symbols-outlined text-[17px]">
                            {busy ? 'progress_activity' : 'add_moderator'}
                        </span>
                        {busy
                            ? t('superAdmin.add.creating', 'Creating…')
                            : t('superAdmin.add.submit', 'Create Super Administrator')}
                    </button>
                </div>
            </form>
        </div>
    )
}
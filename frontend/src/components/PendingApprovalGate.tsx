import type {ReactNode} from 'react'
import {useLocation, useNavigate} from 'react-router-dom'
import {useTranslation} from 'react-i18next'
import {Clock, LogOut, UserRound} from 'lucide-react'
import {AppShell} from '../layouts/AppShell.tsx'
import {useAuth} from '../context/AuthContext.tsx'
import {adminRoutes} from '../routes/adminRoutes.ts'

/*
 * A Temple Admin signs in the moment they register; the temple office approves the account
 * afterwards. Until it does, the API refuses every operation (403 ACCOUNT_PENDING_APPROVAL) and this
 * gate stops the screens from being opened at all.
 *
 * It sits at the router, not inside one layout, because several screens bring their own shell -
 * Families, Users & Roles and the module pages do - and a banner inside AppShell alone was invisible
 * exactly where it mattered. Here every route passes through the same check, so the answer is the
 * same whether a page is reached by a link, by the address bar, or by going back.
 *
 * The account's own pages stay reachable: reading your profile and signing out are the two things a
 * person waiting for approval may still need.
 */
const ALLOWED = ['/settings', '/profile', '/auth/logout']

export const PendingApprovalGate = ({children}: { children: ReactNode }) => {
    const {pendingApproval, signOut} = useAuth()
    const {pathname} = useLocation()
    const navigate = useNavigate()
    const {t} = useTranslation()

    if (!pendingApproval) return <>{children}</>
    if (pathname.startsWith('/auth/')) return <>{children}</>
    if (ALLOWED.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return <>{children}</>

    return (
        <AppShell>
            <div className="mx-auto max-w-190 py-6">
                <div className="card p-7 text-center sm:p-10">
                    <span
                        className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#fff3d8] text-[#a97617]">
                        <Clock size={26} strokeWidth={2.2}/>
                    </span>
                    <h1 className="mt-4 font-temple text-[1.35rem] leading-snug text-sage-900">
                        {t('pendingApproval.title')}
                    </h1>
                    <p className="mx-auto mt-2 max-w-[52ch] text-[0.94rem] leading-relaxed text-ink-soft">
                        {t('pendingApproval.body')}
                    </p>
                    <p className="mx-auto mt-3 max-w-[52ch] text-[0.86rem] leading-relaxed text-muted">
                        {t('pendingApproval.whatNow')}
                    </p>

                    <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row">
                        <button type="button"
                                className="btn btn-primary"
                                onClick={() => navigate(adminRoutes.settings)}>
                            <UserRound size={17}/>
                            {t('pendingApproval.viewAccount')}
                        </button>
                        <button type="button"
                                className="btn btn-outline"
                                onClick={() => {
                                    signOut()
                                    navigate('/auth/login', {replace: true})
                                }}>
                            <LogOut size={17}/>
                            {t('pendingApproval.signOut')}
                        </button>
                    </div>
                </div>
            </div>
        </AppShell>
    )
}
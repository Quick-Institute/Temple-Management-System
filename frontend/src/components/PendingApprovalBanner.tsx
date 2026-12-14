import {useTranslation} from 'react-i18next'
import {Clock} from 'lucide-react'
import {useAuth} from '../context/AuthContext'

/*
 * A Temple Admin can sign in the moment they register - what they cannot do is work, because the
 * Quick Solutions (PVT) Ltd. has not approved the account yet. This banner is the honest version of that state:
 * it sits on every page of the shell, says what is waiting and who decides, and disappears by itself
 * when the office approves the account (the flag lives with the session, so it clears at the next
 * sign-in, and the API - not this banner - is what actually refuses the operations).
 */
export const PendingApprovalBanner = () => {
    const {t} = useTranslation()
    const {pendingApproval} = useAuth()

    if (!pendingApproval) return null

    return (
        <div
            className="mb-4 flex flex-col gap-2 rounded-xl border border-[#f0d9a8] bg-[#fff8e8] px-4 py-3 text-[0.86rem] leading-relaxed text-[#7a5312] sm:flex-row sm:items-center sm:justify-between"
            role="status">
            <p className="flex items-start gap-2">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.2}/>
                <span>
                    <strong className="font-bold">{t('pendingApproval.title')}</strong>{' '}
                    {t('pendingApproval.body')}
                </span>
            </p>
        </div>
    )
}
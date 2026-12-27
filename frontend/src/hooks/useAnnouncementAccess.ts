import {useEffect, useState} from 'react'
import {useActiveTemple} from './useActiveTemple'
import {usePermissions} from './usePermissions'
import {canEdit as roleCanEdit, isAllowed} from '../data/permissions'
import {communicationsApi} from '../services/communicationsApi'

export const useAnnouncementAccess = () => {
    const {temple, temples, live} = useActiveTemple()
    const {role} = usePermissions()
    const [result, setResult] = useState<{
        key: string;
        access?: { canView: boolean; canManage: boolean };
        error?: string
    } | null>(null)
    const [retry, setRetry] = useState(0)
    const requestKey = `${temple?.id ?? ''}:${retry}`
    const assignedCoAdmin = role === 'coAdmin' || (role === 'committeeRepresentative' && Boolean(
        temple?.id && temples.some(item => item.id === temple.id && item.isCoAdmin),
    ))

    useEffect(() => {
        if (!assignedCoAdmin || !temple?.id) return

        let active = true
        const key = `${temple.id}:${retry}`
        void communicationsApi.announcements.access(temple.id)
            .then(access => {
                if (active) setResult({key, access})
            })
            .catch(failure => {
                if (!active) return
                const status = (failure as Error & { status?: number }).status
                if (status === 403) setResult({key, access: {canView: false, canManage: false}})
                else setResult({
                    key,
                    error: failure instanceof Error ? failure.message : 'Announcement permissions could not be loaded.'
                })
            })
        return () => {
            active = false
        }
    }, [assignedCoAdmin, temple?.id, retry])

    const currentResult = result?.key === requestKey ? result : null
    const currentAccess = currentResult?.access
    const loading = assignedCoAdmin && Boolean(temple?.id) && currentResult === null
        || role === 'committeeRepresentative' && (live === 'idle' || live === 'loading')
    const error = currentResult?.error ?? ''
    const canView = assignedCoAdmin ? currentAccess?.canView === true : isAllowed(role, 'manageAnnouncements')
    const canManage = assignedCoAdmin ? currentAccess?.canManage === true : roleCanEdit(role, 'manageAnnouncements')
    return {canView, canManage, loading, error, retry: () => setRetry(value => value + 1)}
}
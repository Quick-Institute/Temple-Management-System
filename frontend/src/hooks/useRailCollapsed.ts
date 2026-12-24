import {useCallback, useEffect, useState} from 'react'

/*
 * Whether the desktop rail is folded to its icon strip.
 *
 * The choice is the reader's, not the screen's: it is kept in localStorage so it survives a reload,
 * and this hook is the one place that reads and writes it. AppShell owns the rail on most screens,
 * but six of them - Family Members, Add/Edit Family, Users & Roles, Add/Edit User - draw the shared
 * <Sidebar> themselves, so they have to ask the same question or their rail loses the collapse
 * control altogether.
 */

const STORAGE_KEY = 'tms.rail.collapsed'

/** Fold state, kept in sync with the other tabs. */
export const useRailCollapsed = (): { collapsed: boolean; toggle: () => void } => {
    const [collapsed, setCollapsed] = useState<boolean>(() => {
        try {
            return localStorage.getItem(STORAGE_KEY) === '1'
        } catch {
            return false
        }
    })

    const toggle = useCallback(() => {
        setCollapsed((current) => {
            const next = !current
            try {
                localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
            } catch {
                /* Private mode - collapsing still works for this session. */
            }
            return next
        })
    }, [])

    /* Another tab folding or unfolding the rail should not leave this one out of step. */
    useEffect(() => {
        const sync = (event: StorageEvent) => {
            if (event.key !== STORAGE_KEY) return
            setCollapsed(event.newValue === '1')
        }
        window.addEventListener('storage', sync)
        return () => window.removeEventListener('storage', sync)
    }, [])

    return {collapsed, toggle}
}
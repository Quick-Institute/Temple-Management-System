/** Decide which existing notification view to show from the management API result and verified temple assignment. */
export const notificationAccessState = ({
                                            role,
                                            apiStatus,
                                            templeLookupState,
                                            assignedCoAdmin = false,
                                        }) => {
    const candidateRole = role === 'committeeRepresentative'
    if (candidateRole && (templeLookupState === 'idle' || templeLookupState === 'loading')) return 'waiting'
    if (candidateRole && templeLookupState === 'error') return 'error'
    if (apiStatus === 200) return 'manager'
    if (apiStatus === 403 && (role === 'templeAdmin' || role === 'coAdmin' || assignedCoAdmin)) return 'error'
    if (apiStatus === 403) return 'personal'
    return 'error'
}
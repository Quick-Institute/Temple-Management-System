const timestamp = value => {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : 0
}

const compareId = (left, right) => String(left.id).localeCompare(String(right.id))

export const eventPhase = (event, now = new Date()) => {
    if (event.status === 'Completed') return 'Completed'
    if (event.status === 'Draft' || event.status === 'Cancelled' || event.status === 'Rejected') return 'Inactive'

    const start = timestamp(event.startAt)
    const end = event.endAt ? Date.parse(event.endAt) : Number.NaN
    if (event.status === 'Published' && Number.isFinite(end) && end <= now.getTime()) return 'Completed'
    return start > now.getTime() ? 'Upcoming' : 'Ongoing'
}

export const eventDisplayStatus = (event, now = new Date()) =>
    event.status === 'Published' && eventPhase(event, now) === 'Completed' ? 'Completed' : event.status

export const sortEvents = (events, sort = 'newest_created', now = new Date()) => {
    const currentTime = now.getTime()
    return [...events].sort((left, right) => {
        const leftCreated = timestamp(left.createdAt)
        const rightCreated = timestamp(right.createdAt)
        const leftStart = timestamp(left.startAt)
        const rightStart = timestamp(right.startAt)

        if (sort === 'oldest_created') {
            return leftCreated - rightCreated || compareId(left, right)
        }
        if (sort === 'nearest_event_date') {
            const leftUpcoming = leftStart >= currentTime
            const rightUpcoming = rightStart >= currentTime
            if (leftUpcoming !== rightUpcoming) return leftUpcoming ? -1 : 1
            return (leftUpcoming ? leftStart - rightStart : rightStart - leftStart)
                || rightCreated - leftCreated
                || compareId(left, right)
        }
        if (sort === 'latest_event_date') {
            return rightStart - leftStart || rightCreated - leftCreated || compareId(left, right)
        }
        return rightCreated - leftCreated || compareId(right, left)
    })
}

export const filterAndSortEvents = (events, filters, sort, now = new Date()) => {
    const query = filters.search.trim().toLowerCase()
    const filtered = events.filter(event => {
        const phase = eventPhase(event, now)
        return (!query || `${event.title} ${event.description} ${event.venue} ${event.responsible}`.toLowerCase().includes(query))
            && (filters.tab === 'All Events'
                || (filters.tab === 'Upcoming' && phase === 'Upcoming')
                || (filters.tab === 'Ongoing' && phase === 'Ongoing')
                || (filters.tab === 'Completed' && phase === 'Completed'))
            && (filters.category === 'All Categories' || event.category === filters.category)
            && (filters.status === 'All Statuses' || eventDisplayStatus(event, now) === filters.status)
            && (filters.audience === 'All Audiences' || event.audience === filters.audience)
            && (!filters.fromDate || event.startAt.slice(0, 10) >= filters.fromDate)
            && (!filters.toDate || event.startAt.slice(0, 10) <= filters.toDate)
    })
    return sortEvents(filtered, sort, now)
}
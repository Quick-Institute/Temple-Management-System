import type {EventListSort} from '../../../services/communicationsApi.js'

export type EventSortingItem = {
    id: string
    title: string
    description: string
    venue: string
    responsible: string
    status: string
    startAt: string
    endAt: string | null
    createdAt: string
    category: string
    audience: string
}

export type EventFilters = {
    search: string
    tab: string
    category: string
    status: string
    audience: string
    fromDate: string
    toDate: string
}

export function eventPhase(event: Pick<EventSortingItem, 'status' | 'startAt' | 'endAt'>, now?: Date): 'Upcoming' | 'Ongoing' | 'Completed' | 'Inactive'

export function eventDisplayStatus(event: Pick<EventSortingItem, 'status' | 'startAt' | 'endAt'>, now?: Date): string

export function sortEvents<T extends EventSortingItem>(events: readonly T[], sort?: EventListSort, now?: Date): T[]

export function filterAndSortEvents<T extends EventSortingItem>(events: readonly T[], filters: EventFilters, sort: EventListSort, now?: Date): T[]
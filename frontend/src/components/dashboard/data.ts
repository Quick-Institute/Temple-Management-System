// Card definitions for the family dashboard. The values come from GET /api/dashboard/family.
import type {FamilyDashboardData, FeedItem} from '../../services/dashboardApi';

export const summaryCards = (data?: FamilyDashboardData) => [
    {
        title: 'My Temple',
        value: data ? data.temple?.name ?? 'Not assigned' : '-',
        detail: data?.temple?.location || 'No location yet',
        icon: 'landmark',
        tone: 'mint',
        to: '/temple',
        location: true
    },
    {
        title: 'Upcoming Dana',
        value: data ? `${data.upcomingDanaCount} ${data.upcomingDanaCount === 1 ? 'Booking' : 'Bookings'}` : '-',
        detail: 'In next 7 days',
        icon: 'calendar-days',
        tone: 'mint',
        to: '/my-bookings'
    },
    {
        title: 'Family Members',
        value: data ? `${data.memberCount} Registered` : '-',
        detail: 'Family accounts',
        icon: 'users',
        tone: 'green',
        to: '/my-family'
    },
    {
        title: 'Upcoming Events',
        value: data ? `${data.eventsThisMonth} This month` : '-',
        detail: 'At your temple',
        icon: 'calendar-days',
        tone: 'purple',
        to: '/my-events'
    },
];
export const actions = [
    {
        title: 'Book a Dana',
        detail: 'Schedule an almsgiving',
        icon: 'calendar-plus',
        tone: 'green',
        to: '/dana-schedule'
    },
    {
        title: 'My Bookings',
        detail: 'View and manage your bookings',
        icon: 'file-lines',
        tone: 'blue',
        to: '/my-bookings'
    },
    {title: 'View Events', detail: 'See upcoming events', icon: 'calendar-check', tone: 'orange', to: '/my-events'},
    {
        title: 'Temple Information',
        detail: 'Explore your temple',
        icon: 'landmark-dome',
        tone: 'purple',
        to: '/temple'
    },
];
export const eventImages = [
    {image: '/event-1.png', alt: 'White lotus blossom'},
    {image: '/event-2.png', alt: 'Buddhist flags beside a temple stupa'},
];

export const feedStyle: Record<FeedItem['kind'], { icon: string; tone: string }> = {
    booking: {icon: 'file-lines', tone: 'gold'},
    event: {icon: 'calendar-days', tone: 'purple'},
    family: {icon: 'users', tone: 'green'},
    temple: {icon: 'users', tone: 'green'},
    user: {icon: 'users', tone: 'green'},
    notice: {icon: 'calendar-days', tone: 'purple'},
};

// Card definitions for the temple dashboards. The values come from GET /api/dashboard/temple.
import type {FeedItem, TempleDashboardData} from '../../services/dashboardApi';

export const summaryCards = (data?: TempleDashboardData, loading = !data) => {
    const {families, dana, donations, events} = data?.summary ?? {};
    const rupees = (amount: number) => `Rs. ${amount.toLocaleString('en-US')}`;
    /*
     * Before the data arrives: a dash. After it: a dash plus why the number is not shown. The reason
     * is kept in the signature so each card can say why later, but the card body only has room for
     * the short wording today.
     */
    const missing = (reason: string) => {
        void reason;
        return loading ? 'Loading?' : 'Not available';
    };
    return [
        {
            title: 'Registered Families', value: families ? String(families.total) : '-',
            change: families ? `${families.month} this month` : missing('No access'),
            icon: 'users', tone: 'blue', to: '/family-members'
        },
        {
            title: 'Total Dana Bookings', value: dana ? String(dana.total) : '-',
            change: dana ? `${dana.month} this month` : missing('No access'),
            icon: 'calendar-days', tone: 'green', to: '/dana-management'
        },
        {
            title: 'Total Donations', value: donations ? rupees(donations.total) : '-',
            change: donations ? `${rupees(donations.month)} this month` : missing('Not available yet'),
            icon: 'heart', tone: 'gold', to: '/donations'
        },
        {
            title: 'Upcoming Events', value: events ? String(events.total) : '-',
            change: events ? `${events.week} this week` : missing('No access'),
            icon: 'calendar-check', tone: 'purple', to: '/event-management'
        },
    ];
};

export const scheduleDots: Record<string, string> = {
    morning: 'bg-[#006542]',
    midday: 'bg-[#087CFF]',
    event: 'bg-[#17C92F]',
};

export const actions = [
    {title: 'Add Dana Slot', icon: 'calendar-plus', tone: 'green', to: '/dana-management', action: 'add-slot'},
    {title: 'Create Event', icon: 'calendar-check', tone: 'purple', to: '/event-management', action: 'create'},
    {title: 'Send Announcement', icon: 'megaphone', tone: 'red', to: '/announcements', action: 'create'},
    {title: 'Manage Users', icon: 'users', tone: 'blue', to: '/user-management'},
];
export const feedStyle: Record<FeedItem['kind'], { icon: string; tone: string }> = {
    booking: {icon: 'file-lines', tone: 'gold'},
    event: {icon: 'calendar-check', tone: 'purple'},
    family: {icon: 'users', tone: 'green'},
    temple: {icon: 'users', tone: 'green'},
    user: {icon: 'users', tone: 'green'},
    notice: {icon: 'megaphone', tone: 'red'},
};
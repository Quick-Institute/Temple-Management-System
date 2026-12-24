// Card definitions for the Super Administrator. The values come from GET /api/dashboard/super-admin.
import type {FeedItem, SuperAdminDashboardData} from '../../services/dashboardApi';

const number = (value: number | undefined) => value === undefined ? '-' : value.toLocaleString('en-US');

export const summaryCards = (data?: SuperAdminDashboardData) => ([
    {title: 'Total Temples', counted: data?.summary.temples, icon: 'landmark-dome', tone: 'blue', to: '/temple'},
    {title: 'Total Users', counted: data?.summary.users, icon: 'users', tone: 'green', to: '/user-management'},
    {title: 'Total Donors', counted: data?.summary.donors, icon: 'heart', tone: 'gold', to: '/donations'},
    {title: 'Total Programmes', counted: data?.summary.programmes, icon: 'calendar-check', tone: 'purple', to: '/event-management'},
].map(({counted, ...card}) => ({
    ...card,
    value: number(counted?.total),
    change: counted ? `${number(counted.month)} this month` : 'Loading…',
})));

export const workflowCards = (data?: SuperAdminDashboardData) => [
    {label: 'Pending', value: number(data?.workflow.pending), icon: 'fa6-solid:hourglass-half', tone: 'amber'},
    {label: 'Approved', value: number(data?.workflow.approved), icon: 'fa6-solid:circle-check', tone: 'green'},
    {label: 'Rejected', value: number(data?.workflow.rejected), icon: 'fa6-solid:circle-xmark', tone: 'red'},
    {label: 'Suspended', value: number(data?.workflow.suspended), icon: 'fa6-solid:circle-pause', tone: 'purple'},
];

export const quickActions = [
    {title: 'Review Registrations', icon: 'landmark-dome', tone: 'green', to: '/temple-registration', query: ''},
    {title: 'Manage Platform Users', icon: 'users', tone: 'purple', to: '/user-management'},
    {title: 'Manage User Roles', icon: 'fa6-solid:key', tone: 'blue', to: '/user-management', query: '?tab=roles'},
    {title: 'System Configuration', icon: 'gear', tone: 'amber', to: '/system-settings'},
];

export const trendRanges = [
    {label: 'Last 3 Months', months: 3},
    {label: 'Last 6 Months', months: 6},
    {label: 'Last 12 Months', months: 12},
];

export const roleCards = (counts?: SuperAdminDashboardData['roles']) => [
    {label: 'Family Users', count: counts?.family ?? 0, color: '#1f83b5'},
    {label: 'Temple Admins', count: counts?.admin ?? 0, color: '#1583F2'},
    {label: 'Co-Admins', count: counts?.coadmin ?? 0, color: '#1cbbf5'},
    {label: 'Other Roles', count: counts?.other ?? 0, color: '#9B5CF0'},
];

export const activityStyle: Record<FeedItem['kind'], { icon: string; tone: string }> = {
    temple: {icon: 'landmark-dome', tone: 'amber'},
    user: {icon: 'fa6-solid:user', tone: 'blue'},
    family: {icon: 'fa6-solid:user-check', tone: 'green'},
    booking: {icon: 'calendar-check', tone: 'purple'},
    event: {icon: 'calendar-check', tone: 'purple'},
    notice: {icon: 'gear', tone: 'amber'},
};

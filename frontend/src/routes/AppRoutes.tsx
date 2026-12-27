import {lazy, Suspense} from 'react'
import {Navigate, Route, Routes, useParams, useSearchParams} from 'react-router-dom'
import {ForgotPasswordPage} from '../pages/auth/auth.forgot-password'
import {AuthLoginPage} from '../pages/auth/auth.login'
import {RegisterPage} from '../pages/auth/auth.register'
import {ResetPasswordPage} from '../pages/auth/auth.reset-password'
import {SocialSignInRoute} from '../pages/auth/auth.social'
import {SocialCallbackPage} from '../pages/auth/auth.social-callback'
import {CompleteProfilePage} from '../pages/auth/auth.complete-profile'
import {VerifyEmailPage} from '../pages/auth/auth.verify-email'
import {PrivacyPage} from '../pages/legal/legal.privacy'
import {TermsPage} from '../pages/legal/legal.terms'
import {AddTemplePage} from '../pages/temple/temple.add'
import {TempleDetailsPage} from '../pages/temple/temple.details'
import {TempleListPage} from '../pages/temple/temple.list'
import {TempleModulePage} from '../pages/temple/temple.module'
import {MyTemplePage} from '../pages/temple/temple.mine'
import {SettingsPage} from '../pages/settings.page'
import {PlatformSettingsPage} from '../pages/platform-settings.page'
import {adminRoutes} from './adminRoutes'
import {authRoutes} from './authRoutes'
import {AccessDenied, RequireAnnouncementPermissionShell, RequirePermission, RequirePermissionShell} from './guards'
import {RequireCompleteProfile} from './RequireCompleteProfile'
import {usePermissions} from '../hooks/usePermissions'
import {useAuth} from '../context/AuthContext'
import {homeFor} from '../data/demoUsers'
import {useTemples} from '../data/templeStore'
import {AppShell} from '../layouts/AppShell'
import {PendingApprovalGate} from '../components/PendingApprovalGate'
import {assignedTempleFor, canAccessTemple, canCreateTemple} from '../data/templeAccess'
/* Upstream: donation workflow and community suggestions. */
import DonationPage from '../pages/DonationPage'
import DonationSuccessPage from '../pages/DonationSuccessPage'
import SuggestionsPage from '../pages/SuggestionsPage'
import AdminSuggestionsPage from '../pages/admin/AdminSuggestionsPage'
import AdminDonationsPage from '../pages/admin/AdminDonationsPage'
/* Upstream portal screens. They render inside PortalLayout, which mounts our own AppShell. */
import {DashboardRoute, PlaceholderPage, PortalLayout} from './PortalLayout'
import {portalRoutes} from './portalRoutes'
import {usePortalUser} from './portalContext'
import DanaSchedulePage from '../pages/family/DanaSchedulePage'
import DanaBookingPage from '../pages/family/DanaBookingPage'
import BookingConfirmationPage from '../pages/family/BookingConfirmationPage'
import MyBookingsPage from '../pages/family/MyBookingsPage'
import MyFamilyPage from '../pages/family/MyFamilyPage'
import {DanaManagementPage} from '../pages/admin/dana/DanaManagementPage'
import AnnouncementsPage from '../pages/communications/announcements/AnnouncementsPage'
//User and  families pages
// Temple Admin Management Pages
import FamiliesPage from '../pages/admin/families/FamiliesPage.tsx';
import AddFamilyPage from '../pages/admin/families/AddFamilyPage.tsx';
import EditFamilyPage from '../pages/admin/families/EditFamilyPage.tsx';
import UsersRolesPage from '../pages/admin/users/UsersRolesPage.tsx';
import AddUserPage from '../pages/admin/users/AddUserPage.tsx';
import EditUserPage from '../pages/admin/users/EditUserPage.tsx';
import AuditLogsPage from '../pages/admin/audit/AuditLogsPage.tsx';
import {TempleRegistrationsPage} from '../pages/admin/registrations/TempleRegistrationsPage.tsx';
import {verifyQrSecurityToken} from '../utils/qrSecurity.ts';

const ActivitiesPage = lazy(() => import('../pages/communications/activities/ActivitiesPage'))
const PublicActivitiesPage = lazy(() => import('../pages/communications/activities/PublicActivitiesPage'))
const NotificationsPage = lazy(() => import('../pages/communications/notifications/NotificationsPage'))


/** Guarded / Public route for Family Registration (allows verified QR scan without admin session) */
const FamilyAddRoute = () => {
    const [searchParams] = useSearchParams();
    const token = searchParams.get('token');
    const templeCode = searchParams.get('templeCode');
    const isQrValid = Boolean(token && templeCode && verifyQrSecurityToken(templeCode, token));

    if (isQrValid) {
        return <AddFamilyPage isQrMode={true}/>;
    }

    return (
        <RequirePermissionShell permission="registerFamilyQr">
            <AddFamilyPage/>
        </RequirePermissionShell>
    );
};


/* Roles that only ever see their own single temple, read-only. */
const READ_ONLY_OWN_TEMPLE = ['family', 'committeeRepresentative', 'religiousRepresentative']

/*
 * The bare address - "localhost:5173", or the deployment's own URL - used to jump to the sign-in
 * screen every time, even for somebody who had ticked "Remember me" and was still signed in. Opening
 * a new tab and typing the URL therefore looked like the session had been forgotten. The root belongs
 * to whoever is signed in: their own home screen. Everybody else gets the sign-in page.
 */
const RootRoute = () => {
    const {user} = useAuth()
    return <Navigate to={user ? homeFor(user.role) : authRoutes.login} replace/>
}

/**
 * /temple - the Temple Information home.
 *   Super Admin / Temple Admin -> the temple register (list).
 *   Co-Administrator           -> straight to the one temple they are assigned to, where they can
 *                                 read, update and delete it (but never create a new temple).
 *   Family / committee / religious -> the read-only "my temple" page.
 */
const TempleHomeRoute = () => {
    const {role} = usePermissions()
    const {user} = useAuth()
    const {records} = useTemples()

    if (role === 'coAdmin') {
        const assigned = assignedTempleFor(user, records)
        if (assigned) return <Navigate to={`${adminRoutes.templeInformation}/${assigned.id}`} replace/>
        return (
            <AppShell>
                <div className="card mx-auto max-w-160 p-8 text-center">
                    <h1 className="font-temple text-[1.3rem] text-sage-900">No temple assigned yet</h1>
                    <p className="mt-1 text-[0.92rem] text-ink-soft">
                        Your Co-Administrator account is not linked to a temple. Ask the Temple Admin to
                        appoint you to a temple.
                    </p>
                </div>
            </AppShell>
        )
    }

    if (READ_ONLY_OWN_TEMPLE.includes(role)) return <MyTemplePage/>
    return <TempleListPage/>
}

/**
 * /temple/:id - a single temple's details. A Co-Administrator may open only the temple they are
 * assigned to; any other id sends them back to their own temple. Read-only own-temple roles are
 * redirected to their read-only page.
 */
const TempleDetailsGuard = ({children}: { children: React.ReactNode }) => {
    const {role} = usePermissions()
    const {user} = useAuth()
    const {records, getRecord} = useTemples()
    const {id} = useParams<{ id: string }>()
    /* Records live in the API now; the demo store only knows the seeded five. When it does not know
       this id the page itself reads the record and decides - a guard must never bounce a real temple. */
    const record = id ? getRecord(id) : undefined

    if (role === 'coAdmin') {
        if (!record || canAccessTemple(user, record)) return <>{children}</>
        const assigned = assignedTempleFor(user, records)
        return <Navigate
            to={assigned ? `${adminRoutes.templeInformation}/${assigned.id}` : adminRoutes.templeInformation} replace/>
    }

    if (READ_ONLY_OWN_TEMPLE.includes(role)) return <Navigate to={adminRoutes.templeInformation} replace/>
    return <>{children}</>
}

/**
 * /temple/add - the create / edit form.
 *   Creating a new temple is reserved for Super Admin / Temple Admin.
 *   Editing (?mode=edit&id=…) is allowed for anyone who may manage that specific record, so a
 *   Co-Administrator can update their assigned temple but cannot reach the create form.
 */
const TempleFormGuard = () => {
    const {role, canEdit} = usePermissions()
    const [params] = useSearchParams()
    const editing = params.get('mode') === 'edit' && Boolean(params.get('id'))

    /* Edit mode is decided inside the form, from the record the API returns: the temple being edited
       is usually not one of the five the demo store still carries, and deciding here sent a real
       record back to the list. Create stays a role decision, because there is no record yet. */
    if (editing) return <AddTemplePage/>
    if (canCreateTemple(role) && canEdit('manageTempleInformation')) return <AddTemplePage/>
    return <AppShell><AccessDenied permission="manageTempleInformation"/></AppShell>
}

/*
 * Dana Management is shared ground: the Temple Admin gets the management screen (calendar, CRUD,
 * chart, assigned devotees), while every other role keeps the read-only schedule it always had.
 */
const DanaScheduleRoute = () => {
    const {role} = usePermissions()
    const user = usePortalUser()

    if (role === 'templeAdmin' || role === 'coAdmin' || role === 'committeeRepresentative') {
        return (
            <RequirePermission permission="manageDanaSlots">
                <DanaManagementPage/>
            </RequirePermission>
        )
    }

    return <DanaSchedulePage user={user}/>
}

/* Upstream pages take the signed-in user as a prop; these wrappers read it from AuthContext. */
const DanaBookingRoute = () => <DanaBookingPage user={usePortalUser()}/>
const MyBookingsRoute = () => <MyBookingsPage user={usePortalUser()}/>


export const AppRoutes = () => (
    /*
     * Every authenticated screen goes through the pending-approval gate first: an account the temple
     * office has not approved yet sees one clear page instead of pages that quietly fail, whether or
     * not the screen brings its own shell.
     */
    <PendingApprovalGate>
        <Routes>
            <Route path={authRoutes.login} element={<AuthLoginPage/>}/>

            <Route path={authRoutes.registerParam} element={<RegisterPage/>}/>
            <Route path={authRoutes.registerRoot} element={<Navigate to={authRoutes.registerAdmin} replace/>}/>
            <Route path={authRoutes.registerCommitteeMemberAlias}
                   element={<Navigate to={authRoutes.registerCommitteeMember} replace/>}/>
            {/* The one address the confirmation email points at: /auth/verify-email?token=… */}
            <Route path={authRoutes.verifyEmailPath} element={<VerifyEmailPage/>}/>
            <Route path={authRoutes.completeProfile} element={<CompleteProfilePage/>}/>
            <Route path={authRoutes.forgotPassword} element={<ForgotPasswordPage/>}/>
            <Route path={authRoutes.resetPasswordPath} element={<ResetPasswordPage/>}/>

            {/* Public legal pages, linked from the sign-up consent line. */}
            <Route path={authRoutes.terms} element={<TermsPage/>}/>
            <Route path={authRoutes.privacy} element={<PrivacyPage/>}/>
            <Route path="/public/temples/:templeId/events" element={<Suspense
                fallback={<div className="p-6" role="status" aria-busy="true">Loading
                    activities…</div>}><PublicActivitiesPage/></Suspense>}/>
            <Route path="/public/temples/:templeId/events/:eventId" element={<Suspense
                fallback={<div className="p-6" role="status" aria-busy="true">Loading
                    activities…</div>}><PublicActivitiesPage/></Suspense>}/>

            {/*
         * Provider sign-in, both halves, for both providers: the launcher sends the browser out, the
         * callback finishes the hand-off and turns it into a normal session. The routes exist whether
         * or not the deployment has credentials - the launcher explains when one is switched off, and
         * no button is drawn for it.
         */}
            <Route path={authRoutes.google} element={<SocialSignInRoute provider="google"/>}/>
            <Route path={authRoutes.googleCallback} element={<SocialCallbackPage provider="google"/>}/>
            <Route path={authRoutes.facebook} element={<SocialSignInRoute provider="facebook"/>}/>
            <Route path={authRoutes.facebookCallback} element={<SocialCallbackPage provider="facebook"/>}/>

            {/* Donation Module (public) */}
            <Route path="/donation"
                   element={<RequireCompleteProfile feature="Donation"><DonationPage/></RequireCompleteProfile>}/>
            <Route path="/donation/success" element={<DonationSuccessPage/>}/>

            {/* Community Suggestions */}
            <Route path="/suggestions"
                   element={<RequireCompleteProfile feature="Suggestions"><SuggestionsPage/></RequireCompleteProfile>}/>
            {/*
              * The review queue lives where the sidebar says it does. It used to be reachable only at
              * /admin/suggestions - unguarded, and not linked from anywhere - while every "Suggestions"
              * link pointed at /suggestions-management, which had no route at all. Both addresses now
              * open the same page, behind the permission the queue needs; the API refuses the data
              * itself for an account that lacks it (§10.2.14).
              */}
            <Route path={adminRoutes.suggestions}
                   element={<RequirePermissionShell permission="manageSuggestions"><AdminSuggestionsPage/>
                   </RequirePermissionShell>}/>
            <Route path="/admin/suggestions"
                   element={<RequirePermissionShell permission="manageSuggestions"><AdminSuggestionsPage/>
                   </RequirePermissionShell>}/>

            {/* ------------------------------- portal group ------------------------------- */}
            <Route element={<PortalLayout/>}>
                {/* Dashboard resolves by user type: family, temple admin or staff representative. */}
                <Route path={adminRoutes.dashboard} element={<DashboardRoute/>}/>
                {/* One screen, two doors: the rail says Settings, the avatar menu says my profile. */}
                <Route path={adminRoutes.profile} element={<SettingsPage/>}/>
                <Route path={adminRoutes.settings} element={<SettingsPage/>}/>
                {/*
                  * A separate screen, not a mode of the one above: it edits the deployment, and only
                  * the Super Administrator may open it. The guard mirrors the server's own check.
                  */}
                <Route path={adminRoutes.platformSettings}
                       element={<RequirePermission
                           permission="managePlatformSettings"><PlatformSettingsPage/></RequirePermission>}/>
                <Route path={adminRoutes.myFamily}
                       element={<RequirePermission
                           permission="changeRegisteredTemple"><MyFamilyPage/></RequirePermission>}/>
                <Route path="/my-events" element={<Suspense
                    fallback={<div className="p-6" role="status" aria-busy="true">Loading
                        activities…</div>}><ActivitiesPage/></Suspense>}/>

                {/* Dana screens (upstream), permission-checked per FR-24 to FR-29. */}
                <Route path={adminRoutes.dana}
                       element={<RequirePermission
                           permission="viewDanaSlots"><DanaScheduleRoute/></RequirePermission>}/>
                <Route path={portalRoutes.danaBooking}
                       element={<RequirePermission permission="bookDanaSlot"><RequireCompleteProfile
                           feature="Dana booking"><DanaBookingRoute/></RequireCompleteProfile></RequirePermission>}/>
                <Route path={portalRoutes.danaConfirmation}
                       element={<RequirePermission
                           permission="bookDanaSlot"><BookingConfirmationPage/></RequirePermission>}/>
                <Route path={adminRoutes.myBookings}
                       element={<RequirePermission permission="viewOwnBookings"><RequireCompleteProfile
                           feature="My bookings"><MyBookingsRoute/></RequireCompleteProfile></RequirePermission>}/>
                <Route path={portalRoutes.danaSchedule} element={<Navigate to={adminRoutes.dana} replace/>}/>
                <Route path="/bookings" element={<Navigate to={adminRoutes.myBookings} replace/>}/>

                {/* Upstream role portals. */}
                <Route path={portalRoutes.templeAdmin}
                       element={<Navigate to={`${portalRoutes.templeAdmin}/dashboard`} replace/>}/>
                <Route path={`${portalRoutes.templeAdmin}/dashboard`}
                       element={<DashboardRoute dashboardRole="templeAdmin"/>}/>
                <Route path={`${portalRoutes.templeAdmin}/:page`} element={<PlaceholderPage/>}/>

                <Route path={portalRoutes.coAdmin} element={<Navigate to={adminRoutes.coAdminDashboard} replace/>}/>
                <Route path={adminRoutes.coAdminDashboard} element={<DashboardRoute dashboardRole="coAdmin"/>}/>
                <Route path={`${portalRoutes.coAdmin}/:page`} element={<PlaceholderPage/>}/>

                <Route path={portalRoutes.superAdmin}
                       element={<Navigate to={`${portalRoutes.superAdmin}/dashboard`} replace/>}/>
                <Route path={`${portalRoutes.superAdmin}/dashboard`} element={<DashboardRoute/>}/>
                <Route path={`${portalRoutes.superAdmin}/:page`} element={<PlaceholderPage/>}/>
            </Route>

            {/* --------------------- screens that carry their own AppShell --------------------- */}
            <Route path={adminRoutes.templeInformation}
                   element={<RequirePermissionShell
                       permission="manageTempleInformation"><TempleHomeRoute/></RequirePermissionShell>}/>
            {/* A Co-Administrator may open only their assigned temple; read-only roles are redirected. */}
            <Route path={`${adminRoutes.templeInformation}/:id`}
                   element={<RequirePermissionShell permission="manageTempleInformation">
                       <TempleDetailsGuard><TempleDetailsPage/></TempleDetailsGuard>
                   </RequirePermissionShell>}/>
            {/* Create is Super Admin / Temple Admin only; edit is scoped to the assigned temple. */}
            <Route path={adminRoutes.templeAdd} element={<TempleFormGuard/>}/>

            <Route path={adminRoutes.users}
                   element={<RequirePermissionShell
                       permission="manageUserRoles"><UsersRolesPage/></RequirePermissionShell>}/>

            <Route path={adminRoutes.events}
                   element={
                       <RequirePermissionShell permission="manageEvents">
                           <AppShell>
                               <Suspense fallback={<div className="p-6" role="status" aria-busy="true">Loading
                                   activities...</div>}>
                                   <ActivitiesPage/>
                               </Suspense>
                           </AppShell>
                       </RequirePermissionShell>
                   }
            />
            <Route
                path={adminRoutes.announcements}
                element={
                    <RequireAnnouncementPermissionShell>
                        <AppShell>
                            <AnnouncementsPage/>
                        </AppShell>
                    </RequireAnnouncementPermissionShell>
                }
            />
            <Route path={adminRoutes.notifications}
                   element={
                       <RequireAnnouncementPermissionShell>
                           <AppShell><Suspense fallback={<div className="p-6" role="status" aria-busy="true">Loading
                               notifications…</div>}><NotificationsPage/></Suspense></AppShell>
                       </RequireAnnouncementPermissionShell>
                   }/>
            <Route path={adminRoutes.families}
                   element={<RequirePermissionShell
                       permission="registerFamilyQr"><FamiliesPage/></RequirePermissionShell>}/>
            <Route path={adminRoutes.donations}
                   element={<RequirePermissionShell permission="viewDonations"><AdminDonationsPage/>
                   </RequirePermissionShell>}/>
            <Route path={adminRoutes.reports}
                   element={<RequirePermissionShell
                       permission="viewTempleAudit"><AuditLogsPage/></RequirePermissionShell>}/>
            <Route path="/audit-logs"
                   element={<RequirePermissionShell
                       permission="viewTempleAudit"><AuditLogsPage/></RequirePermissionShell>}/>
            <Route path={adminRoutes.registrations}
                   element={<RequirePermissionShell
                       permission="manageRegistrationStatus"><TempleRegistrationsPage/></RequirePermissionShell>}/>
            <Route path="/temple-registration"
                   element={<RequirePermissionShell permission="manageRegistrationStatus"><TempleModulePage
                       module="families"/></RequirePermissionShell>}/>
            <Route path="/temple-suggestions"
                   element={<RequirePermissionShell permission="submitSuggestions"><TempleModulePage
                       module="suggestions"/></RequirePermissionShell>}/>


            {/* Dayaka Families Management Routes */}
            <Route path="/families" element={<RequirePermissionShell
                permission="registerFamilyQr"><FamiliesPage/></RequirePermissionShell>}/>
            <Route path="/families/add" element={<FamilyAddRoute/>}/>
            <Route path="/families/edit/:id" element={<RequirePermissionShell
                permission="registerFamilyQr"><EditFamilyPage/></RequirePermissionShell>}/>
            <Route path="/admin/families" element={<RequirePermissionShell
                permission="registerFamilyQr"><FamiliesPage/></RequirePermissionShell>}/>
            <Route path="/admin/families/add" element={<FamilyAddRoute/>}/>
            <Route path="/admin/families/edit/:id" element={<RequirePermissionShell
                permission="registerFamilyQr"><EditFamilyPage/></RequirePermissionShell>}/>

            {/* Committee Users & Roles Governance Routes */}
            <Route path="/users-roles" element={<RequirePermissionShell
                permission="manageUserRoles"><UsersRolesPage/></RequirePermissionShell>}/>
            <Route path="/add-user"
                   element={<RequirePermissionShell
                       permission="manageUserRoles"><AddUserPage/></RequirePermissionShell>}/>
            <Route path="/users/add"
                   element={<RequirePermissionShell
                       permission="manageUserRoles"><AddUserPage/></RequirePermissionShell>}/>
            <Route path="/users/edit/:id"
                   element={<RequirePermissionShell
                       permission="manageUserRoles"><EditUserPage/></RequirePermissionShell>}/>
            <Route path="/admin/users" element={<RequirePermissionShell
                permission="manageUserRoles"><UsersRolesPage/></RequirePermissionShell>}/>
            <Route path="/admin/users/add"
                   element={<RequirePermissionShell
                       permission="manageUserRoles"><AddUserPage/></RequirePermissionShell>}/>
            <Route path="/admin/users/edit/:id"
                   element={<RequirePermissionShell
                       permission="manageUserRoles"><EditUserPage/></RequirePermissionShell>}/>
            <Route path="/users" element={<RequirePermissionShell
                permission="manageUserRoles"><UsersRolesPage/></RequirePermissionShell>}/>

            <Route path="/" element={<RootRoute/>}/>
            <Route path="*" element={<Navigate to={adminRoutes.dashboard} replace/>}/>
        </Routes>
    </PendingApprovalGate>
)
import { lazy, Suspense, useState } from 'react';
import { createRoutesFromElements, matchRoutes, Route, Navigate, useLocation, useRoutes } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { useUIStore } from '../store/uiStore';
import { authRedirect } from '../utils/authRedirect';
import AdminRoute from '../pages/Admin/AdminAccess';

// Layout
import MainLayout from '../components/layout/MainLayout';
import { listingViews } from '../components/marketplace/marketplaceManageRoutes';
import PageHeader from '../components/layout/PageHeader';
const GlobalSearchModal = lazy(() => import('../components/search/GlobalSearchModal'));
import { PageSearchContext } from '../components/search/PageSearchContext';
import { Spinner } from '../components/ui';

// Lazy loaded pages
const Home = lazy(() => import('../pages/Home/Home'));
const Explore = lazy(() => import('../pages/Explore/Explore'));
const CreateHub = lazy(() => import('../pages/Create/CreateHub'));
const Upload = lazy(() => import('../pages/Upload/Upload'));
const ImportPdf = lazy(() => import('../pages/Create/ImportPdf'));
const ManualBuilder = lazy(() => import('../pages/Create/ManualBuilder'));
const ChallengeBuilder = lazy(() => import('../pages/Create/ChallengeBuilder'));
const Mapping = lazy(() => import('../pages/Mapping/Mapping'));
const Quiz = lazy(() => import('../pages/Quiz/Quiz'));
const QuizSettings = lazy(() => import('../pages/Quiz/QuizSettings'));
const Result = lazy(() => import('../pages/Result/Result'));
const Dashboard = lazy(() => import('../pages/Dashboard/Dashboard'));
const QuestionBankPage = lazy(() => import('../pages/QuestionBank/QuestionBankPage'));
const MyQuizzes = lazy(() => import('../pages/MyQuizzes/MyQuizzes'));
const Studio = lazy(() => import('../pages/Studio/Studio'));
const Challenges = lazy(() => import('../pages/Challenges/Challenges'));
const CompetitionLeaderboardPage = lazy(() => import('../pages/Challenges/CompetitionLeaderboardPage'));
const Login = lazy(() => import('../pages/Auth/Login'));
const PasswordRecovery = lazy(() => import('../pages/Auth/PasswordRecovery'));
const Register = lazy(() => import('../pages/Auth/Register'));
const VerifyEmail = lazy(() => import('../pages/Auth/VerifyEmail'));
const Settings = lazy(() => import('../pages/Settings/Settings'));
const PublicProfile = lazy(() => import('../pages/Profile/PublicProfile'));
const Notifications = lazy(() => import('../pages/Notifications/Notifications'));
const Messages = lazy(() => import('../pages/Messages/Messages'));
const Guide = lazy(() => import('../pages/Guide/Guide'));

// Marketplace Pages
const MarketplaceCatalogPage = lazy(() => import('../pages/marketplace/MarketplaceCatalogPage'));
const ListingDetailsPage = lazy(() => import('../pages/marketplace/ListingDetailsPage'));
const MarketplaceLibraryPage = lazy(() => import('../pages/marketplace/MarketplaceLibraryPage'));
const MarketplaceManagePage = lazy(() => import('../pages/marketplace/MarketplaceManagePage'));
const SellerRegistrationPage = lazy(() => import('../pages/marketplace/SellerRegistrationPage'));
const SellerCenterPage = lazy(() => import('../pages/marketplace/SellerCenterPage'));
const SellerStoreEditorPage = lazy(() => import('../pages/marketplace/SellerStoreEditorPage'));
const PublicSellerStorePage = lazy(() => import('../pages/marketplace/PublicSellerStorePage'));

// Admin Pages
const AdminLayout = lazy(() => import('../pages/Admin/AdminLayout'));
const AdminOverview = lazy(() => import('../pages/Admin/AdminOverview'));
const AdminMarketplace = lazy(() => import('../pages/Admin/AdminMarketplace'));
const AdminSellerApplications = lazy(() => import('../pages/Admin/AdminSellerApplications'));
const AdminUsers = lazy(() => import('../pages/Admin/AdminUsers'));
const AdminContent = lazy(() => import('../pages/Admin/AdminContent'));
const AdminReports = lazy(() => import('../pages/Admin/AdminReports'));
const AdminAuditLogs = lazy(() => import('../pages/Admin/AdminAuditLogs'));
const AdminSystemHealth = lazy(() => import('../pages/Admin/AdminSystemHealth'));
const AdminThemeManager = lazy(() => import('../pages/Admin/ThemeManager/AdminThemeManager'));

function ProtectedRoute({ children }) {
  const { isAuthenticated, isLoading, user } = useAuthStore();
  const location = useLocation();

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 'var(--app-screen-height)', background: 'var(--color-bg)' }}>
        <Spinner size={40} />
      </div>
    );
  }

  if (!isAuthenticated) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }

  if (user?.accountStatus === 'pending_verification') {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/verify-email?redirect=${redirect}`} replace />;
  }

  return children;
}

function PublicOnlyRoute({ children }) {
  const { isAuthenticated, isLoading, user } = useAuthStore();
  const location = useLocation();

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 'var(--app-screen-height)', background: 'var(--color-bg)' }}>
        <Spinner size={40} />
      </div>
    );
  }

  if (isAuthenticated) {
    if (user?.accountStatus === 'pending_verification') {
      return <Navigate to={`/verify-email${location.search}`} replace />;
    }
    const redirectTo = authRedirect(new URLSearchParams(location.search).get('redirect'));
    return <Navigate to={redirectTo} replace />;
  }

  return children;
}

const LoadingFallback = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 'var(--app-screen-height)', background: 'var(--color-bg)' }}>
    <Spinner size={40} />
  </div>
);

const routes = createRoutesFromElements(
  <>
    {/* Standalone authentication pages */}
    <Route
      path="/login" handle="Log in"
      element={
        <PublicOnlyRoute>
          <Login />
        </PublicOnlyRoute>
      }
    />
    <Route path="/verify-email" handle="Verify email" element={<VerifyEmail />} />
    <Route path="/password-recovery" handle="Reset password" element={<PublicOnlyRoute><PasswordRecovery /></PublicOnlyRoute>} />
    <Route
      path="/register" handle="Create account"
      element={
        <PublicOnlyRoute>
          <Register />
        </PublicOnlyRoute>
      }
    />

    {/* Root Redirect: directs to /explore if logged in, or /login if not logged in */}
    <Route path="/" element={<Home />} />
    <Route path="/marketplace/stores/:slug" handle="Seller Store" element={<PublicSellerStorePage />} />

    {/* Protected application routes */}
    <Route
      element={
        <ProtectedRoute>
          <MainLayout />
        </ProtectedRoute>
      }
    >
      <Route path="explore" handle="Explore" element={<Explore />} />
      <Route path="quizzes" handle="Explore" element={<Explore />} />

      {/* Marketplace Phase 3 Routes */}
      <Route path="marketplace" handle="Marketplace" element={<MarketplaceCatalogPage />} />
      <Route path="marketplace/:listingId" handle="Listing Details" element={<ListingDetailsPage />} />
      <Route path="marketplace/library" handle="Marketplace Library" element={<MarketplaceLibraryPage />} />
      <Route path="marketplace/seller/register" handle="Become a Seller" element={<SellerRegistrationPage />} />
      <Route path="marketplace/seller" handle="Seller Center" element={<SellerCenterPage />} />
      <Route path="marketplace/seller/store" handle="Store Settings" element={<SellerStoreEditorPage />} />
      {listingViews.map(view => <Route key={view.to} path={view.to.slice(1)} handle={view.title} element={<MarketplaceManagePage />} />)}
      <Route path="marketplace/manage/new" handle="List Product" element={<MarketplaceManagePage key="new" />} />
      <Route path="marketplace/manage/:listingId/edit" handle="Edit Listing" element={<MarketplaceManagePage />} />
      <Route path="guide" handle="Guide" element={<Guide />} />
      <Route path="how-it-works" handle="Guide" element={<Guide />} />

      {/* Create Hub & Builders */}
      <Route path="create" handle="Create" element={<CreateHub />} />
      <Route path="create/upload" handle="Import Sheet" element={<Upload />} />
      <Route path="create/import-pdf" handle="Import PDFs" element={<ImportPdf />} />
      <Route path="create/manual" handle="Manual Quiz Builder" element={<ManualBuilder />} />
      <Route path="create/quiz" handle="Manual Quiz Builder" element={<ManualBuilder />} />
      <Route path="create/challenge" handle="Challenge Builder" element={<ChallengeBuilder />} />
      <Route path="upload" element={<Navigate to="/create/upload" replace />} />

      <Route path="mapping/:uploadId" handle="Map Columns" element={<Mapping />} />
      <Route path="result/:attemptId" handle="Quiz Results" element={<Result />} />
      <Route path="result/:attemptId/performance" handle="Quiz Performance" element={<Result page="performance" />} />
      <Route path="result/:attemptId/timeline" handle="Question Timeline" element={<Result page="timeline" />} />
      <Route path="result/:attemptId/review" handle="Answer Review" element={<Result page="review" />} />
      <Route path="quiz/:quizId/settings" handle="Quiz Settings" element={<QuizSettings />} />
      <Route path="quizzes/:quizId/settings" handle="Quiz Settings" element={<QuizSettings />} />
      <Route path="quiz/:quizId/edit" handle="Edit Quiz" element={<ManualBuilder />} />
      <Route path="quizzes/:quizId/edit" handle="Edit Quiz" element={<ManualBuilder />} />

      {/* Quiz Taking Route */}
      <Route path="quiz/:quizId" handle="Quiz" element={<Quiz />} />

      {/* Dashboard & Attempts */}
      <Route path="dashboard" handle="Dashboard" element={<Dashboard />} />
      <Route path="question-bank" handle="Question Bank" element={<ProtectedRoute><QuestionBankPage /></ProtectedRoute>} />
      <Route path="my-quizzes" handle="My Quizzes" element={<MyQuizzes />} />
      <Route path="studio" handle="Analytics" element={<ProtectedRoute><Studio /></ProtectedRoute>} />
      <Route path="analytics" element={<Navigate to="/studio" replace />} />
      <Route path="attempts" element={<Navigate to="/dashboard" replace />} />

      {/* Challenges & Competitions */}
      <Route path="challenges" handle="Competition Arena" element={<Challenges />} />
      <Route path="challenges/:quizId" handle="Competition" element={<Quiz />} />
      <Route path="challenges/:quizId/standings" handle="Competition Standings" element={<CompetitionLeaderboardPage />} />
      <Route path="challenges/:quizId/leaderboard" handle="Competition Standings" element={<CompetitionLeaderboardPage />} />
      <Route path="challenge/:quizId" handle="Competition" element={<Quiz />} />
      <Route path="challenge/:quizId/standings" handle="Competition Standings" element={<CompetitionLeaderboardPage />} />
      <Route path="challenge/:quizId/leaderboard" handle="Competition Standings" element={<CompetitionLeaderboardPage />} />
      <Route path="challenge" element={<Navigate to="/challenges" replace />} />
      <Route path="competitions" element={<Navigate to="/challenges" replace />} />
      <Route path="competitions/:quizId" handle="Competition" element={<Quiz />} />
      <Route path="competitions/:quizId/standings" handle="Competition Standings" element={<CompetitionLeaderboardPage />} />
      <Route path="competitions/:quizId/leaderboard" handle="Competition Standings" element={<CompetitionLeaderboardPage />} />
      <Route path="competition/:quizId" handle="Competition" element={<Quiz />} />
      <Route path="competition/:quizId/standings" handle="Competition Standings" element={<CompetitionLeaderboardPage />} />
      <Route path="competition/:quizId/leaderboard" handle="Competition Standings" element={<CompetitionLeaderboardPage />} />

      {/* Settings */}
      <Route path="settings" handle="Settings" element={<Settings />} />
      <Route path="settings/:tab" handle="Settings" element={<Settings />} />

      {/* Notifications */}
      <Route path="notifications" handle="Notifications" element={<Notifications />} />

      {/* Direct Messages (Instagram-style inbox & chat) */}
      <Route path="messages" handle="Messages" element={<Messages />} />
      <Route path="messages/:conversationId" handle="Messages" element={<Messages />} />

      {/* Public Profile */}
      <Route path="profile/:profileId" handle="Profile" element={<PublicProfile />} />
      <Route path="users/:profileId" handle="Profile" element={<PublicProfile />} />
      <Route path=":profileId" handle="Profile" element={<PublicProfile />} />
    </Route>

    {/* Dedicated Admin Control Center (Separate Layout, Pure Black, RBAC) */}
    <Route
      path="/admin"
      element={
        <AdminRoute>
          <AdminLayout />
        </AdminRoute>
      }
    >
      <Route index handle="Platform Overview" element={<AdminOverview />} />
      <Route path="users" handle="User Management" element={<AdminUsers />} />
      <Route path="content" handle="Quizzes & Challenges" element={<AdminContent />} />
      <Route path="marketplace" handle="Marketplace Moderation" element={<AdminMarketplace />} />
      <Route path="seller-applications" handle="Seller Applications" element={<AdminSellerApplications />} />
      <Route path="reports" handle="Moderation Queue" element={<AdminReports />} />
      <Route path="audit-logs" handle="Audit Trail" element={<AdminAuditLogs />} />
      <Route path="theme-manager" handle="Theme Manager" element={<AdminThemeManager />} />
      <Route path="system" handle="System Health & Diagnostics" element={<AdminSystemHealth />} />
    </Route>

    {/* Catch-all route */}
    <Route path="*" element={<Navigate to="/" replace />} />
  </>
);

function RoutedContent() {
  return useRoutes(routes);
}

const searchLabels = {
  dashboard: 'Search your quizzes',
  'question-bank': 'Search your saved questions',
  'my-quizzes': 'Search your quizzes',
  'mapping/:uploadId': 'Search imported rows',
  'result/:attemptId/review': 'Search reviewed questions',
  guide: 'Search guide',
  'how-it-works': 'Search guide',
  create: 'Search creation options',
  challenges: 'Search competitions',
  settings: 'Search settings',
  'settings/:tab': 'Search settings',
  notifications: 'Search notifications',
  messages: 'Search conversations',
  'messages/:conversationId': 'Search this conversation',
  'profile/:profileId': 'Search this profile',
  'users/:profileId': 'Search this profile',
  ':profileId': 'Search this profile',
  users: 'Search users',
  content: 'Search quizzes and challenges',
  marketplace: 'Search marketplace',
  '/marketplace/stores/:slug': 'Search this store',
  'theme-manager': 'Search theme tokens',
};

export default function AppRouter() {
  const location = useLocation();
  const isSearchOpen = useUIStore(state => state.isSearchOpen);
  const match = matchRoutes(routes, location)?.at(-1);
  const title = match?.route.handle || 'QuizFocus';
  const path = match?.route.path;
  const isStandaloneAuthPage = path === '/login' || path === '/register' || path === '/verify-email';
  const advancedSearch = path === 'explore' || path === 'quizzes';
  const searchLabel = path === 'settings/:tab' && ['activity', 'data'].includes(match.params.tab?.toLowerCase())
    ? 'Search your activity' : searchLabels[path];
  const [search, setSearch] = useState({ pathname: location.pathname, query: '' });
  if (search.pathname !== location.pathname) setSearch({ pathname: location.pathname, query: '' });
  const setQuery = query => setSearch({ pathname: location.pathname, query });

  return (
    <PageSearchContext.Provider value={{ query: search.query, setQuery }}>
      {!isStandaloneAuthPage && <PageHeader title={title} searchLabel={searchLabel} advancedSearch={advancedSearch} />}
      <Suspense fallback={<LoadingFallback />}><RoutedContent /></Suspense>
      {advancedSearch && isSearchOpen && (
        <Suspense fallback={null}>
          <GlobalSearchModal />
        </Suspense>
      )}
    </PageSearchContext.Provider>
  );
}

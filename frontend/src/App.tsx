import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import ErrorBoundary from './components/common/error-boundary';
import FallbackErrorComponent from './components/common/fallback-error-component';
import NotFound from './pages/not-found';
import { ProtectedRoute, AdminRoute, RequireAuth } from './shared/components/protected-route';
import { UserRole } from '@common';
import OfflineIndicator from './shared/components/offline-indicator';
import ServerUnreachableBanner from './shared/components/server-unreachable-banner';
import { RouteFallback } from './shared/components/route-fallback';
import { EventCatchUpNotice } from './features/app-hubs/event-catch-up-notice';
import { shouldUseNativeShell } from './shared/components/app-shell/use-native-shell';

// ============================================
// PAUSED FEATURES (2026 scope pivot — see MVP_PIVOT_BACKLOG.md):
// To re-enable Consultations/Messaging:
// 1. Restore the removed lazy imports below / at the top of App.tsx.
// 2. Swap <ConsultationsPausedPage />/<MessagesPausedPage /> back to
//    the original route elements (see git history for this commit).
// 3. Restore the removed items in navigation.ts and sidebar-layout.tsx.
// ============================================

import {
  EventsPage,
  EventDetailPage,
  MarketplacePage,
  CartPage,
  CheckoutPage,
  ProductDetailPage,
  VendorStorefrontPage,
  StoriesPage,
  BundleDetailPage,
  PartnershipsPage,
  PartnershipDetailPage,
  YorubaGlossaryPage,
  GuidancePlansPage,
  PrescriptionApprovalPage,
  PrescriptionHistoryPage,
  PersonalDashboardView,
  PractitionerDashboard,
  InviteClientView,
  VendorDashboardView,
  AdminDashboardView,
  AdvisoryBoardVotingView,
  VendorReviewView,
  ElderOversightPanel,
  LearningPathwaysView,
  PathwayDetailView,
  CommunityMentorshipView,
  VendorProductListView,
  VendorOrderListView,
  MyOrdersView,
  MyDownloadsView,
  BulkOrderView,
  VendorEarningsView,
  VendorAnalyticsView,
  MySeekersView,
  ServiceOfferingView,
  TempleConnectionView,
  CourseManagementView,
  ClientTempleBrowseView,
  BabalawoDiscoveryView,
  OnboardingView,
} from './routes/lazy-views';

import {
  LayoutWrapper,
  AppWrapper,
  HomePage,
  TempleDetailPage,
  TempleManagementPage,
  CircleDetailPage,
  ForumThreadPage,
  AcademyPage,
  CourseDetailPage,
  MyCoursesPage,
  LessonPlayerPage,
  YorubaWordDetailPage,
  EventCreatePage,
  TempleDirectoryPage,
  ForumHomePage,
  SubdomainRedirect,
  WalletPage,
  WalletTransactionsPage,
  PersonalAwoDashboardPage,
} from './routes/page-wrappers';
import { GuidancePlanTrackingView } from './routes/lazy-views';

// Loaded on demand: these were all in the main bundle that every visitor,
// on every page, downloads first.
const SpiritualJourneyView = React.lazy(() => import('./features/client-hub/spiritual-journey-view'));
const CircleDirectory = React.lazy(() => import('./features/circles/circle-directory')); // Import CircleDirectory
const MemberDirectoryView = React.lazy(() => import('./features/community/member-directory-view')); // COMMUNITY_BACKLOG.md FOR-Q2
const MentorshipView = React.lazy(() => import('./features/mentorship/mentorship-view')); // SHOP_BACKLOG.md MSP-023
const RemembranceWallView = React.lazy(() => import('./features/community/remembrance-wall-view')); // COMMUNITY_BACKLOG.md FOR-015
const StorytellingView = React.lazy(() => import('./features/community/storytelling-view')); // COMMUNITY_BACKLOG.md FOR-019
const WellbeingView = React.lazy(() => import('./features/community/wellbeing-view')); // COMMUNITY_BACKLOG.md FOR-017
const DreamJournalView = React.lazy(() => import('./features/community/dream-journal-view')); // COMMUNITY_BACKLOG.md FOR-021
const HealingView = React.lazy(() => import('./features/community/healing-view')); // COMMUNITY_BACKLOG.md FOR-018
const TechHelpView = React.lazy(() => import('./features/community/tech-help-view')); // COMMUNITY_BACKLOG.md FOR-009
const ProfilePage = React.lazy(() => import('./pages/ProfilePage'));
const LoginPage = React.lazy(() => import('./pages/LoginPage'));
const SignupPage = React.lazy(() => import('./pages/SignupPage'));
const QuickAccessPage = React.lazy(() => import('./pages/QuickAccessPage'));
const VerifyEmailPage = React.lazy(() => import('./pages/VerifyEmailPage'));
const ForgotPasswordPage = React.lazy(() => import('./pages/ForgotPasswordPage'));
const ResetPasswordPage = React.lazy(() => import('./pages/ResetPasswordPage'));
const ConfirmEmailChangePage = React.lazy(() => import('./pages/ConfirmEmailChangePage'));
const TermsPage = React.lazy(() => import('./pages/TermsPage'));
const PrivacyPage = React.lazy(() => import('./pages/PrivacyPage'));
const DonatePage = React.lazy(() => import('./pages/DonatePage'));
const AboutPage = React.lazy(() => import('./pages/AboutPage'));
const PodsPage = React.lazy(() => import('./pages/PodsPage'));
const PricingPage = React.lazy(() => import('./pages/PricingPage'));
const SubscriptionConfirmPage = React.lazy(() => import('./pages/SubscriptionConfirmPage'));
const SubscriptionManagePage = React.lazy(() => import('./pages/SubscriptionManagePage'));
const SentryTestPage = React.lazy(() => import('./pages/SentryTestPage'));
const SettingsPage = React.lazy(() => import('./pages/SettingsPage'));
const HelpPage = React.lazy(() => import('./pages/HelpPage'));
const VendorDirectoryPage = React.lazy(() => import('./pages/VendorDirectoryPage'));
const NotificationsPage = React.lazy(() => import('./pages/NotificationsPage'));
const BabalawoLandingPage = React.lazy(() => import('./pages/BabalawoLandingPage'));
const SessionHistoryWithReceipts = React.lazy(() => import('./features/appointments/session-history-with-receipts'));
const ClientSessionNotesPage = React.lazy(() => import('./pages/ClientSessionNotesPage'));
const ConsultationsPausedPage = React.lazy(() => import('./pages/ConsultationsPausedPage'));
const MessagesPausedPage = React.lazy(() => import('./pages/MessagesPausedPage'));
// Native app hubs (audit M1). Registered only when the native shell renders, so
// the website gains no new routes (OD-6).
const ExploreHub = React.lazy(() => import('./features/app-hubs/app-hubs').then((m) => ({ default: m.ExploreHub })));
const CommunityHub = React.lazy(() => import('./features/app-hubs/app-hubs').then((m) => ({ default: m.CommunityHub })));
const CalendarHub = React.lazy(() => import('./features/app-hubs/app-hubs').then((m) => ({ default: m.CalendarHub })));
const ShopHub = React.lazy(() => import('./features/app-hubs/app-hubs').then((m) => ({ default: m.ShopHub })));
const QueueHub = React.lazy(() => import('./features/app-hubs/app-hubs').then((m) => ({ default: m.QueueHub })));
const NativeHome = React.lazy(() => import('./features/app-hubs/native-home').then((m) => ({ default: m.NativeHome })));
const MeHub = React.lazy(() => import('./features/app-hubs/app-hubs').then((m) => ({ default: m.MeHub })));
const NATIVE_SHELL = shouldUseNativeShell();

function App() {
  return (
    // The QueryClient lives in main.tsx. This file used to create a second one
    // here, which shadowed it for every page: its "don't retry 401/403/404"
    // policy never applied (a missing item spun through 3 retries before showing
    // "not found"), and auth/language providers used a different cache.
    <>
      <Router basename={import.meta.env.BASE_URL}>
        <SubdomainRedirect />
        <ErrorBoundary fallback={FallbackErrorComponent}>
          <AppWrapper>
            <div className="App bg-background text-foreground" role="main"> {/* Apply theme variables globally */}
              <OfflineIndicator />
              <ServerUnreachableBanner />
              <EventCatchUpNotice />
              <React.Suspense fallback={<RouteFallback />}>
                <div id="main-content" tabIndex={-1} className="outline-none">
                  <Routes>
                    <Route path="/login" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <LoginPage />
                      </React.Suspense>
                    } />
                    <Route path="/signup" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <SignupPage />
                      </React.Suspense>
                    } />
                    <Route path="/verify-email" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <VerifyEmailPage />
                      </React.Suspense>
                    } />
                    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                    <Route path="/reset-password" element={<ResetPasswordPage />} />
                    <Route path="/confirm-email-change" element={<ConfirmEmailChangePage />} />
                    <Route path="/terms" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <TermsPage />
                      </React.Suspense>
                    } />
                    <Route path="/privacy" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <PrivacyPage />
                      </React.Suspense>
                    } />
                    <Route path="/donate" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <DonatePage />
                      </React.Suspense>
                    } />
                    <Route path="/about" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <AboutPage />
                      </React.Suspense>
                    } />
                    <Route path="/pods" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <PodsPage />
                      </React.Suspense>
                    } />
                    <Route path="/pricing" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <PricingPage />
                      </React.Suspense>
                    } />
                    {/* P0-02: route itself is gated, not just the widget that links to it —
                        previously /quick-access was reachable in production with no guard
                        at all, and its devLogin() fallback could fabricate a fake session
                        client-side even after the backend correctly rejected quick access. */}
                    {process.env.NODE_ENV !== 'production' && (
                      <Route path="/quick-access" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <QuickAccessPage />
                        </React.Suspense>
                      } />
                    )}
                    <Route path="/test-sentry" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <SentryTestPage />
                      </React.Suspense>
                    } />
                    <Route path="/onboarding" element={
                      <React.Suspense fallback={<RouteFallback />}>
                        <OnboardingView />
                      </React.Suspense>
                    } />
                    <Route path="/" element={<HomePage />} />
                    <Route element={<LayoutWrapper />}>
                      {NATIVE_SHELL && (
                        <>
                      <Route path="/app/home" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['CLIENT'] as UserRole[]}><NativeHome /></ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/app/explore" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ExploreHub />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/app/community" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <CommunityHub />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/app/calendar" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <CalendarHub />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/app/shop" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}><ShopHub /></ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/app/queue" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['ADMIN', 'ADVISORY_BOARD_MEMBER'] as UserRole[]}><QueueHub /></ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/app/me" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <RequireAuth><MeHub /></RequireAuth>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                        </>
                      )}
                      <Route path="/subscription/confirm" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <SubscriptionConfirmPage />
                        </React.Suspense>
                      } />
                      <Route path="/subscription/manage" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <SubscriptionManagePage />
                        </React.Suspense>
                      } />
                      <Route path="/notifications" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <NotificationsPage />
                        </React.Suspense>
                      } />
                      <Route path="/settings" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <SettingsPage />
                        </React.Suspense>
                      } />
                      <Route path="/help" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <HelpPage />
                        </React.Suspense>
                      } />
                      <Route path="/vendors" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <VendorDirectoryPage />
                        </React.Suspense>
                      } />
                      {/* VENDOR_BACKLOG.md VND-016: public storefront, distinct from
                          the vendor's own /vendor/dashboard operations views. */}
                      <Route path="/vendors/:vendorId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <VendorStorefrontPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/client/dashboard" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={[UserRole.CLIENT, UserRole.ADMIN]}>
                              <PersonalDashboardView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/client/spiritual-journey" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={[UserRole.CLIENT, UserRole.ADMIN]}>
                              <SpiritualJourneyView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* Byte-identical duplicate of /client/dashboard (the canonical
                          path getDashboardPathForRole actually uses) -- kept as a
                          redirect in case anything still links to the old URL. */}
                      <Route path="/personal-dashboard" element={<Navigate to="/client/dashboard" replace />} />
                      <Route path="/client/consultations" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['CLIENT'] as UserRole[]}>
                              <ConsultationsPausedPage />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/client/temples" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['CLIENT'] as UserRole[]}>
                              <ClientTempleBrowseView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/practitioner/dashboard" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <PractitionerDashboard />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/vendor/dashboard" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorDashboardView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/dashboard" element={<Navigate to="/admin" replace />} />
                      <Route path="/practitioner/earnings-report" element={<Navigate to="/practitioner/earnings" replace />} />
                      <Route path="/admin" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><AdminDashboardView /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/users" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><AdminDashboardView initialTab="users" /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/vendors" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><VendorReviewView /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/verification" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><AdminDashboardView initialTab="verification" /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/quality" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><AdminDashboardView initialTab="quality" /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/health" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><AdminDashboardView initialTab="health" /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/advisory-board" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><AdvisoryBoardVotingView /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/temples" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><AdminDashboardView initialTab="temples" /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/withdrawals" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><AdminDashboardView initialTab="withdrawals" /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/fraud" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><AdminDashboardView initialTab="fraud" /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/admin/content" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AdminRoute><AdminDashboardView initialTab="content" /></AdminRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/temples" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <TempleDirectoryPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/temples/:slug" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <TempleDetailPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/temples/:slug/manage" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO', 'ADMIN'] as UserRole[]}>
                              <TempleManagementPage />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/babalawo" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <BabalawoDiscoveryView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/circles" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <CircleDirectory />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/circles/:slug" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <CircleDetailPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/mentorship" element={
                        <RequireAuth>
                          <React.Suspense fallback={<RouteFallback />}>
                            <ErrorBoundary>
                              <MentorshipView />
                            </ErrorBoundary>
                          </React.Suspense>
                        </RequireAuth>
                      } />
                      <Route path="/directory" element={
                        <RequireAuth>
                          <React.Suspense fallback={<RouteFallback />}>
                            <ErrorBoundary>
                              <MemberDirectoryView />
                            </ErrorBoundary>
                          </React.Suspense>
                        </RequireAuth>
                      } />
                      <Route path="/storytelling" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <StorytellingView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/remembrance-wall" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <RemembranceWallView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/wellbeing" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <WellbeingView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/dreams" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <DreamJournalView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/healing" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <HealingView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/tech-help" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <TechHelpView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/forum" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ForumHomePage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/forum/:threadId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ForumThreadPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/forum/pathways" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <LearningPathwaysView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/forum/pathways/:seriesName" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <PathwayDetailView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/community/mentorship" element={
                        <RequireAuth>
                          <React.Suspense fallback={<RouteFallback />}>
                            <ErrorBoundary>
                              <CommunityMentorshipView />
                            </ErrorBoundary>
                          </React.Suspense>
                        </RequireAuth>
                      } />
                      <Route path="/practitioner/elder-oversight" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <React.Suspense fallback={<RouteFallback />}>
                                <ElderOversightPanel />
                              </React.Suspense>
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/academy" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <AcademyPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/academy/course/:courseId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <CourseDetailPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/academy/my-courses" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <MyCoursesPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/academy/learn/:enrollmentId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <LessonPlayerPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/consultations" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ConsultationsPausedPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/wallet" element={
                        <RequireAuth>
                          <React.Suspense fallback={<RouteFallback />}>
                            <ErrorBoundary>
                              <WalletPage />
                            </ErrorBoundary>
                          </React.Suspense>
                        </RequireAuth>
                      } />
                      <Route path="/wallet/transactions" element={
                        <RequireAuth>
                          <React.Suspense fallback={<RouteFallback />}>
                            <ErrorBoundary>
                              <WalletTransactionsPage />
                            </ErrorBoundary>
                          </React.Suspense>
                        </RequireAuth>
                      } />
                      <Route path="/client/my-awo" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['CLIENT'] as UserRole[]}>
                              <PersonalAwoDashboardPage />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/client/session-history" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['CLIENT'] as UserRole[]}>
                              <React.Suspense fallback={<RouteFallback />}>
                                <SessionHistoryWithReceipts />
                              </React.Suspense>
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/appointments/:appointmentId/notes" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['CLIENT'] as UserRole[]}>
                              <React.Suspense fallback={<RouteFallback />}>
                                <ClientSessionNotesPage />
                              </React.Suspense>
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/practitioner/consultations" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <ConsultationsPausedPage />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/practitioner/calendar" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <ConsultationsPausedPage />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/practitioner/availability" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <ConsultationsPausedPage />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/practitioner/earnings" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <ConsultationsPausedPage />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* Both used to render a bare-bones client list (PractitionerDashboard's
                          'seekers' tab) duplicating the fuller MySeekersView (timeline, notes,
                          invite) one click away in the sidebar -- redirecting instead of
                          maintaining two "my clients" UIs. */}
                      <Route path="/practitioner/seekers" element={<Navigate to="/practitioner/my-seekers" replace />} />
                      <Route path="/practitioner/clients" element={<Navigate to="/practitioner/my-seekers" replace />} />
                      <Route path="/practitioner/clients/invite" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <InviteClientView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* Both used to render a static placeholder card with a dead,
                          onClick-less button, duplicating the real, wired-up pages below. */}
                      <Route path="/practitioner/services" element={<Navigate to="/practitioner/service-offering" replace />} />
                      <Route path="/practitioner/temple" element={<Navigate to="/practitioner/temple-connection" replace />} />
                      <Route path="/practitioner/analytics" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <PractitionerDashboard initialTab="analytics" />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/practitioner/my-seekers" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <MySeekersView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/practitioner/service-offering" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <ServiceOfferingView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/practitioner/temple-connection" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <TempleConnectionView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/practitioner/courses" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO'] as UserRole[]}>
                              <CourseManagementView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/vendor/orders" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorOrderListView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/vendor/orders/:orderId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorOrderListView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* VENDOR_BACKLOG.md VND-001 */}
                      <Route path="/vendor/earnings" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorEarningsView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* VENDOR_BACKLOG.md VND-013 */}
                      <Route path="/vendor/analytics" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorAnalyticsView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/vendor/products" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorProductListView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* Identical duplicate of /vendor/products/new (the one actually
                          linked from the vendor onboarding checklist) -- kept as a redirect. */}
                      <Route path="/vendor/products/add" element={<Navigate to="/vendor/products/new" replace />} />
                      <Route path="/vendor/products/new" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorProductListView mode="create" />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/vendor/products/edit/:productId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorProductListView mode="edit" />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/vendor/insights" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorDashboardView initialTab="revenue" />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/vendor/payouts" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorDashboardView initialTab="payouts" />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/vendor/support" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['VENDOR'] as UserRole[]}>
                              <VendorDashboardView initialTab="support" />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/booking/:babalawoId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ConsultationsPausedPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/booking/:appointmentId/confirmation" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ConsultationsPausedPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/profile" element={
                        <RequireAuth>
                          <React.Suspense fallback={<RouteFallback />}>
                            <ErrorBoundary>
                              <ProfilePage />
                            </ErrorBoundary>
                          </React.Suspense>
                        </RequireAuth>
                      } />
                      <Route path="/profile/:userId" element={
                        <RequireAuth>
                          <React.Suspense fallback={<RouteFallback />}>
                            <ErrorBoundary>
                              <ProfilePage />
                            </ErrorBoundary>
                          </React.Suspense>
                        </RequireAuth>
                      } />
                      <Route path="/events" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <EventsPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/events/create" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <EventCreatePage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/events/:slug" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <EventDetailPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/messages" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <MessagesPausedPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/messages/:otherUserId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <MessagesPausedPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/marketplace" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <MarketplacePage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/marketplace/stories" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <StoriesPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/marketplace/bundles/:bundleId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <BundleDetailPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/marketplace/partnerships" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <PartnershipsPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/marketplace/partnerships/:partnershipId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <PartnershipDetailPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/marketplace/:productId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProductDetailPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/cart" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <CartPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* VENDOR_BACKLOG.md VND-010: no customer-facing order
                          history existed anywhere in the app before this --
                          also the entry point for requesting a return. */}
                      <Route path="/my-orders" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <MyOrdersView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* VENDOR_BACKLOG.md VND-024 */}
                      <Route path="/my-downloads" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <MyDownloadsView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* VENDOR_BACKLOG.md VND-025 */}
                      <Route path="/bulk-order/:productId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ProtectedRoute allowedRoles={['BABALAWO', 'ADMIN'] as UserRole[]}>
                              <BulkOrderView />
                            </ProtectedRoute>
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/checkout" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <CheckoutPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/guidance-plans" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <GuidancePlansPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/guidance-plans/:guidancePlanId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <GuidancePlanTrackingView />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* Guarded per the 2026 scope pivot: this is a pure creation
                          form with no in-app entry point once Consultations is
                          paused, but stays reachable via a typed/bookmarked URL.
                          Without this, a practitioner could load a fully
                          interactive form that only fails on submit (the backend
                          still requires a real COMPLETED appointment) — worse
                          than never seeing the form. Approve/history routes for
                          existing plans are deliberately left untouched below. */}
                      <Route path="/prescriptions/create" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <ConsultationsPausedPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/prescriptions/approve/:id" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <PrescriptionApprovalPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/prescriptions/history" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <PrescriptionHistoryPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/yoruba-word/:wordId" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <YorubaWordDetailPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="/yoruba-glossary" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <YorubaGlossaryPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      {/* Public profile slug route — must be last before 404 */}
                      <Route path="/:slug" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <ErrorBoundary>
                            <BabalawoLandingPage />
                          </ErrorBoundary>
                        </React.Suspense>
                      } />
                      <Route path="*" element={
                        <React.Suspense fallback={<RouteFallback />}>
                          <NotFound />
                        </React.Suspense>
                      } />
                    </Route>
                  </Routes>
                </div>
              </React.Suspense>
            </div>
          </AppWrapper>
        </ErrorBoundary>
      </Router>
    </>
  );
}

export default App;
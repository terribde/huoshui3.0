/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useLayoutEffect, useCallback, useRef, lazy, Suspense } from 'react';
import type { ExperienceTab } from './components/ExperienceGuideModal';
import { Teacher, Review, UserPointTransaction } from './types';
import { INITIAL_TEACHERS, INITIAL_REVIEWS } from './data/mockTeachers';
import { supabaseService } from './services/supabaseService';
import { isSupabaseConfigured } from './lib/supabase';

// Mobile Dedicated Views (Clean, pure Quark layout matching reference image)
import { MobileQuarkHome } from './components/mobile/MobileQuarkHome';
import { MobileSearchHub } from './components/mobile/MobileSearchHub';
import { MobileHotTeachers } from './components/mobile/MobileHotTeachers';
import { MobileUserProfile } from './components/mobile/MobileUserProfile';
import { MobileTeacherSearch } from './components/mobile/MobileTeacherSearch';
import { BottomNav, NavTab } from './components/BottomNav';

// Desktop Dedicated Views (Spacious 2-column wide screen layout)
import { DesktopQuarkHome } from './components/desktop/DesktopQuarkHome';
import { DesktopUserProfile } from './components/desktop/DesktopUserProfile';
import { DesktopTeacherSearch } from './components/desktop/DesktopTeacherSearch';

// Shared Functional Components
import { CourseRecommend } from './components/CourseRecommend';
import { AgentNoticeModal } from './components/AgentNoticeModal';
import { readSiteFuturePollStatus } from './components/SiteFuturePoll';
import { clearPagedQueryCache } from './hooks/usePagedQuery';
import { closeJwAccess, type JwDestination } from './lib/jwAssistant';
import type { AuthModalMode } from './components/AuthModal';

// Keep the startup announcement available immediately; load other dialogs on demand.
const TeacherDetailModal = lazy(() => import('./components/TeacherDetailModal').then(m => ({ default: m.TeacherDetailModal })));
const AiAssistantPage = lazy(() => import('./components/AiAssistantPage').then(m => ({ default: m.AiAssistantPage })));
const ReviewModal = lazy(() => import('./components/ReviewModal').then(m => ({ default: m.ReviewModal })));
const UserPointsModal = lazy(() => import('./components/UserPointsModal').then(m => ({ default: m.UserPointsModal })));
const ExperienceGuideModal = lazy(() => import('./components/ExperienceGuideModal').then(m => ({ default: m.ExperienceGuideModal })));
const AuthModal = lazy(() => import('./components/AuthModal').then(m => ({ default: m.AuthModal })));
const JwAssistantModal = lazy(() => import('./components/JwAssistantModal').then(m => ({ default: m.JwAssistantModal })));
const AdminAuditModal = lazy(() => import('./components/AdminAuditModal').then(m => ({ default: m.AdminAuditModal })));

// Modals are user-triggered, so the split chunk normally arrives immediately.
// Rendering nothing avoids a flash of placeholder inside the open animation.
const LazyFallback = () => null;

import { 
  BookOpen, 
  Search, 
  Sliders, 
  User, 
  Coins, 
  Sparkles,
  LogIn,
  LogOut,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Info,
  X
} from 'lucide-react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import { TAB_VIEW_MOTION, MOBILE_SUBPAGE_MOTION } from './lib/motion';

const isAiPath = () => /^\/ai\/?$/.test(window.location.pathname);

function getRequestedAuthMode() {
  const mode = new URLSearchParams(window.location.search).get('auth');
  return mode === 'login' || mode === 'forgot' ? mode : null;
}

export default function App() {
  // Current logged in user via Supabase Auth
  const [currentUser, setCurrentUser] = useState<any | null>(null);
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [aiLoginRevision, setAiLoginRevision] = useState(0);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(() => Boolean(getRequestedAuthMode()));
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>(() => getRequestedAuthMode() ?? 'login');
  const [jwDestination, setJwDestination] = useState<JwDestination | null>(() => {
    const target = new URLSearchParams(window.location.search).get('jw');
    return target === 'dashboard' || target === 'selection' ? target : null;
  });
  const openJwLogin = useCallback(() => {
    setAuthModalMode('login');
    setIsAuthModalOpen(true);
  }, []);
  const closeJwAssistant = useCallback(() => setJwDestination(null), []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const authMode = getRequestedAuthMode();
    if (url.searchParams.has('jw') || authMode) {
      url.searchParams.delete('jw');
      if (authMode) url.searchParams.delete('auth');
      window.history.replaceState(window.history.state, '', url);
    }
  }, []);

  useEffect(() => {
    if (jwDestination && authReady && !currentUser?.id) openJwLogin();
  }, [jwDestination, authReady, currentUser?.id, openJwLogin]);

  // Core application states
  const [teachers, setTeachers] = useState<Teacher[]>(isSupabaseConfigured ? [] : INITIAL_TEACHERS);
  const [teacherTotal, setTeacherTotal] = useState(isSupabaseConfigured ? 0 : INITIAL_TEACHERS.length);
  const [reviews, setReviews] = useState<Review[]>(isSupabaseConfigured ? [] : INITIAL_REVIEWS);
  const [likedReviewIds, setLikedReviewIds] = useState<Set<string>>(new Set());
  const [pendingLikeIds, setPendingLikeIds] = useState<Set<string>>(new Set());
  const likeRequests = useRef(new Set<string>());
  const likeSyncVersion = useRef(0);
  const [likesLoading, setLikesLoading] = useState(false);
  const [likesReady, setLikesReady] = useState(false);
  const [userPoints, setUserPoints] = useState<number>(0);
  const [hasCheckedInToday, setHasCheckedInToday] = useState<boolean>(false);
  const [isCheckingIn, setIsCheckingIn] = useState<boolean>(false);
  const [isCheckinStatusLoading, setIsCheckinStatusLoading] = useState<boolean>(false);
  const [transactions, setTransactions] = useState<UserPointTransaction[]>([]);

  // Floating feedback Toast system (replaces jarring synchronous alerts)
  const [appToast, setAppToast] = useState<{
    id: number;
    message: string;
    type: 'success' | 'info' | 'error';
  } | null>(null);

  const showAppToast = useCallback((message: string, type: 'success' | 'info' | 'error' = 'info') => {
    const id = Date.now();
    setAppToast({ id, message, type });
    setTimeout(() => {
      setAppToast((prev) => (prev?.id === id ? null : prev));
    }, 4000);
  }, []);

  // Navigation tab
  const [currentTab, setCurrentTab] = useState<NavTab>('home');
  const [initialTeacherSearch, setInitialTeacherSearch] = useState('');
  const [isAiPage, setIsAiPage] = useState(isAiPath);
  const [hasOpenedAi, setHasOpenedAi] = useState(isAiPath);
  const [aiAnim, setAiAnim] = useState<'entering' | 'exiting' | null>(null);
  const isAiPageRef = useRef(isAiPage);
  const aiOpenerRef = useRef<HTMLButtonElement | null>(null);
  const mainPageRef = useRef<HTMLDivElement>(null);
  const [aiPrompt, setAiPrompt] = useState<{ text: string } | null>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [hotTeachersOpen, setHotTeachersOpen] = useState(false);

  // Modals state
  const [shouldCheckSiteNotice] = useState(() => !isAiPath() && !jwDestination && !isAuthModalOpen);
  const [isSiteNoticeOpen, setIsSiteNoticeOpen] = useState(false);
  const [selectedTeacher, setSelectedTeacher] = useState<Teacher | null>(null);
  const openTeacher = (teacher: Teacher) => setSelectedTeacher(teacher);

  useEffect(() => {
    if (!shouldCheckSiteNotice) return;

    const controller = new AbortController();
    const { signal } = controller;
    const cancel = () => controller.abort();
    const timeout = window.setTimeout(cancel, 3000);
    const cleanup = () => {
      window.clearTimeout(timeout);
      cancel();
    };

    // A delayed response should never interrupt someone already using the page.
    for (const event of ['pointerdown', 'keydown', 'click', 'popstate']) {
      window.addEventListener(event, cancel, { capture: true, signal });
    }

    void readSiteFuturePollStatus(signal).then(status => {
      if (!signal.aborted && status?.choice === null) setIsSiteNoticeOpen(true);
    }).catch(() => {
      // The homepage card remains available if the status check fails.
    }).finally(cleanup);

    return cleanup;
  }, [shouldCheckSiteNotice]);

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const openAiPage = (button?: HTMLButtonElement, prompt?: string) => {
    if (isAiPath()) return;
    aiOpenerRef.current = button ?? null;
    if (prompt?.trim()) setAiPrompt({ text: prompt.trim() });
    window.history.replaceState({ ...window.history.state, mainTab: currentTab, mobileSearchOpen, hotTeachersOpen }, '');
    window.history.pushState({ fromMain: true }, '', '/ai');
    setHasOpenedAi(true);
    setAiAnim(prefersReducedMotion() ? null : 'entering');
    setIsAiPage(true);
    setIsSiteNoticeOpen(false);
  };

  const closeAiPage = () => {
    if (window.history.state?.fromMain) {
      window.history.back();
      return;
    }
    window.history.replaceState(null, '', '/');
    setAiAnim(prefersReducedMotion() ? null : 'exiting');
    setIsAiPage(false);
    setMobileSearchOpen(false);
    setHotTeachersOpen(false);
    setCurrentTab('home');
  };

  const openTab = (tab: NavTab) => {
    setMobileSearchOpen(false);
    setHotTeachersOpen(false);
    setCurrentTab(tab);
  };

  useEffect(() => {
    const restorePage = (event: PopStateEvent) => {
      const showAi = isAiPath();
      const wasAi = isAiPageRef.current;
      if (prefersReducedMotion()) {
        setAiAnim(null);
      } else if (showAi && !wasAi) {
        setAiAnim('entering');
      } else if (!showAi && wasAi) {
        setAiAnim('exiting');
      } else {
        setAiAnim(null);
      }
      setIsAiPage(showAi);
      setIsSiteNoticeOpen(false);
      setIsAuthModalOpen(false);
      closeJwAssistant();
      if (showAi) {
        setHasOpenedAi(true);
      } else {
        const state = event.state as { mainTab?: NavTab; mobileSearchOpen?: boolean; hotTeachersOpen?: boolean } | null;
        setCurrentTab(state?.mainTab ?? 'home');
        setMobileSearchOpen(state?.mobileSearchOpen ?? false);
        setHotTeachersOpen(state?.hotTeachersOpen ?? false);
      }
    };
    window.addEventListener('popstate', restorePage);
    return () => window.removeEventListener('popstate', restorePage);
  }, [closeJwAssistant]);

  useLayoutEffect(() => {
    const wasAiPage = isAiPageRef.current;
    isAiPageRef.current = isAiPage;
    if (!wasAiPage || isAiPage) return;

    const opener = aiOpenerRef.current;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    if (!opener || document.activeElement !== opener) mainPageRef.current?.focus({ preventScroll: true });
  }, [isAiPage]);

  useEffect(() => {
    if (!aiAnim) return;
    const timer = window.setTimeout(() => setAiAnim(null), 260);
    return () => window.clearTimeout(timer);
  }, [aiAnim]);

  // Preload frequently used modal chunks on idle so first-open animations never stutter
  useEffect(() => {
    const preload = () => {
      void Promise.allSettled([
        import('./components/TeacherDetailModal'),
        import('./components/ReviewModal'),
        import('./components/AuthModal'),
        import('./components/UserPointsModal'),
        import('./components/ExperienceGuideModal'),
        import('./components/AiAssistantPage'),
      ]);
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(preload, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(preload, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    document.title = isAiPage ? 'AI 助手 · 交大活水' : '交大活水';
  }, [isAiPage]);

  const [isReviewModalOpen, setIsReviewModalOpen] = useState<boolean>(false);
  const [reviewTargetTeacher, setReviewTargetTeacher] = useState<Teacher | null>(null);
  const [isPointsModalOpen, setIsPointsModalOpen] = useState<boolean>(false);
  const [colleges, setColleges] = useState<Array<{ id: string; name: string; code?: string }>>([]);
  const [isExperienceModalOpen, setIsExperienceModalOpen] = useState<boolean>(false);
  const [experienceTab, setExperienceTab] = useState<ExperienceTab>('guides');
  const [isAdminAuditModalOpen, setIsAdminAuditModalOpen] = useState<boolean>(false);
  const [isUserAdmin, setIsUserAdmin] = useState<boolean>(false);
  const [adminCheckError, setAdminCheckError] = useState('');
  const [reviewRevision, setReviewRevision] = useState(0);
  const [pendingReviewCount, setPendingReviewCount] = useState(0);
  useEffect(() => {
    if (!isSupabaseConfigured || !isUserAdmin) { setPendingReviewCount(0); return; }
    let active = true;
    supabaseService.getReviewCounts().then(counts => {
      if (active) setPendingReviewCount(counts.pending);
    }).catch(() => {});
    return () => { active = false; };
  }, [isUserAdmin, reviewRevision]);

  const reviewScopeRef = useRef({ profile: false });
  reviewScopeRef.current = { profile: currentTab === 'profile' };
  const rememberTeachers = useCallback((items: Teacher[]) => {
    setTeachers(previous => Array.from(new Map([...previous, ...items].map(t => [t.id, t])).values()));
  }, []);
  const loadFeaturedTeachers = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    try {
      const result = await supabaseService.getTeachersPage({ pageSize: 20 });
      setTeacherTotal(result.total);
      setTeachers(previous => [...result.items, ...previous.filter(t => !result.items.some(item => item.id === t.id))]);
    } catch (error) { console.warn('教师读取失败', error); }
  }, []);
  useEffect(() => {
    if (selectedTeacher) rememberTeachers([selectedTeacher]);
  }, [selectedTeacher, rememberTeachers]);

  // Automatic Device Detection: Accurately identifies mobile phone vs computer/desktop
  const [deviceInfo, setDeviceInfo] = useState<{ isMobile: boolean; screenWidth: number }>(() => {
    if (typeof window === 'undefined') return { isMobile: false, screenWidth: 1200 };
    const userAgent = navigator.userAgent || '';
    const isMobileUA = /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
    const isSmallScreen = window.innerWidth < 768;
    return {
      isMobile: isMobileUA || isSmallScreen,
      screenWidth: window.innerWidth,
    };
  });

  useEffect(() => {
    const handleResize = () => {
      const userAgent = navigator.userAgent || '';
      const isMobileUA = /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
      const isSmallScreen = window.innerWidth < 768;
      setDeviceInfo({
        isMobile: isMobileUA || isSmallScreen,
        screenWidth: window.innerWidth,
      });
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const currentUserIdRef = useRef<string | null>(null);
  const pointsRequestRef = useRef(0);
  const pointsLoadRef = useRef<{ userId: string; rerun: boolean; promise: Promise<void> } | null>(null);
  const applyCurrentUser = useCallback((user: any | null) => {
    const nextId = user?.id || null;
    if (currentUserIdRef.current !== nextId) {
      if (currentUserIdRef.current) setAiPrompt(null);
      currentUserIdRef.current = nextId;
      setIsUserAdmin(false);
      setAdminCheckError('');
      setIsAdminAuditModalOpen(false);
      pointsRequestRef.current++;
      pointsLoadRef.current = null;
      setUserPoints(0);
      setTransactions([]);
      setHasCheckedInToday(false);
    }
    setCurrentUser(user);
  }, []);

  const loadUserPointsData = useCallback((userId: string, force = true): Promise<void> => {
    const pending = pointsLoadRef.current;
    if (pending?.userId === userId) {
      // A completed mutation needs a new read after any older request finishes.
      if (force) pending.rerun = true;
      return pending.promise;
    }
    const entry = { userId, rerun: false, promise: Promise.resolve() };
    pointsLoadRef.current = entry;
    entry.promise = (async () => {
      do {
        entry.rerun = false;
        const request = ++pointsRequestRef.current;
        setIsCheckinStatusLoading(true);
        try {
          const pointData = await supabaseService.getUserPoints(userId);
          if (pointData && !entry.rerun && request === pointsRequestRef.current && currentUserIdRef.current === userId) {
            setUserPoints(pointData.points);
            setTransactions(pointData.transactions);
            if (typeof pointData.hasCheckedInToday === 'boolean') {
              setHasCheckedInToday(pointData.hasCheckedInToday);
            }
          }
        } catch (err) {
          if (request === pointsRequestRef.current && currentUserIdRef.current === userId) {
            setUserPoints(0);
            setTransactions([]);
            setHasCheckedInToday(false);
          }
          console.warn('Failed to load user points data:', err);
        } finally {
          if (request === pointsRequestRef.current && !entry.rerun) setIsCheckinStatusLoading(false);
        }
      } while (entry.rerun && pointsLoadRef.current === entry && currentUserIdRef.current === userId);
    })().finally(() => {
      if (pointsLoadRef.current === entry) pointsLoadRef.current = null;
    });
    return entry.promise;
  }, []);

  // Refresh reviews from Supabase & local cache (remote status always takes precedence)
  const handleRefreshReviews = useCallback(async () => {
    setReviewRevision(value => value + 1);
    const likeVersion = ++likeSyncVersion.current;
    const userId = currentUserIdRef.current;
    // The homepage never downloads the school-wide review corpus.
    if (userId && reviewScopeRef.current.profile) {
      const ownReviews = await supabaseService.getReviews(undefined, { userId });
      if (currentUserIdRef.current !== userId || likeSyncVersion.current !== likeVersion) return;
      if (ownReviews) setReviews(ownReviews);
      const ids = [...new Set((ownReviews || []).map(r => r.teacherId))];
      const related = await Promise.all(ids.map(id => supabaseService.getTeacherById(id).catch(() => null)));
      if (currentUserIdRef.current === userId) rememberTeachers(related.filter((t): t is Teacher => t !== null));
    }
    if (userId) {
      setLikesLoading(true);
      try {
        const ids = await supabaseService.getMyLikedReviewIds();
        if (currentUserIdRef.current === userId && likeSyncVersion.current === likeVersion) {
          setLikedReviewIds(new Set(ids)); setLikesReady(true);
        }
      } catch {
        if (currentUserIdRef.current === userId && likeSyncVersion.current === likeVersion) setLikesReady(false);
      } finally {
        if (likeSyncVersion.current === likeVersion) setLikesLoading(false);
      }
    }
  }, [rememberTeachers]);

  useEffect(() => {
    setLikedReviewIds(new Set()); setLikesReady(false); setLikesLoading(false);
    if (isSupabaseConfigured) setReviews([]);
    handleRefreshReviews();
  }, [currentUser?.id, handleRefreshReviews]);

  // Sync Supabase Auth, Initial Data, and Realtime Listeners
  useEffect(() => {
    loadFeaturedTeachers();

    // Load colleges list
    if (isSupabaseConfigured) {
      supabaseService.getColleges().then((data) => {
        if (data && data.length > 0) {
          setColleges(data);
        }
      });
    }

    if (!isSupabaseConfigured) return;

    // INITIAL_SESSION restores identity; avoid a second getUser + points load.
    const { data: authListener } = supabaseService.onAuthStateChange((event, session) => {
      const user = session?.user || null;
      if (event === 'SIGNED_OUT') {
        applyCurrentUser(null);
        setUserPoints(0);
        setTransactions([]);
        setHasCheckedInToday(false);
      } else if (user) {
        const identityChanged = currentUserIdRef.current !== user.id;
        applyCurrentUser(user);
        // Leave the Supabase auth callback before starting another auth request.
        setTimeout(() => {
          if (currentUserIdRef.current === user.id && (identityChanged || event === 'INITIAL_SESSION')) {
            loadUserPointsData(user.id, false);
          }
        }, 0);
      }
      setAuthReady(true);
    });

    // Subscribe to real-time reviews changes (e.g. admin approval from another device)
    const reviewsSub = supabaseService.subscribeToReviews(() => {
      handleRefreshReviews();
      const userId = currentUserIdRef.current;
      if (userId) loadUserPointsData(userId);
    });

    // Window focus and visibility listeners for auto background sync
    let lastActiveSync = 0;
    const handleSyncOnActive = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastActiveSync < 1000) return;
      lastActiveSync = Date.now();
      handleRefreshReviews();
      const userId = currentUserIdRef.current;
      if (userId) loadUserPointsData(userId, false);
    };

    window.addEventListener('focus', handleSyncOnActive);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleSyncOnActive();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      authListener?.subscription?.unsubscribe();
      reviewsSub?.unsubscribe();
      window.removeEventListener('focus', handleSyncOnActive);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [handleRefreshReviews, loadUserPointsData, applyCurrentUser, loadFeaturedTeachers]);

  // Re-sync reviews and user points whenever user navigates to the 'profile' tab
  useEffect(() => {
    if (currentTab === 'profile') {
      handleRefreshReviews();
      if (currentUser) {
        loadUserPointsData(currentUser.id, false);
      }
    }
  }, [currentTab, currentUser?.id, handleRefreshReviews, loadUserPointsData]);

  // Recheck on identity/profile entry changes, not every token refresh. A new
  // user object for the same session must not unmount an open audit dialog.
  useEffect(() => {
    let isMounted = true;
    setAdminCheckError('');
    if (!currentUser || !currentUser.email) {
      setIsUserAdmin(false);
      setIsAdminAuditModalOpen(false);
      return;
    }

    supabaseService.checkIsAdmin().then((res) => {
      if (isMounted) {
        setIsUserAdmin(res.isAdmin);
        setAdminCheckError(res.error || '');
        if (!res.isAdmin && !res.error) setIsAdminAuditModalOpen(false);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [currentUser?.id, currentUser?.email, currentTab]);

  const handleOpenAuth = (mode: 'login' | 'register' = 'login') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  };

  const handleLogout = async () => {
    closeJwAssistant();
    if (currentUserIdRef.current) await closeJwAccess(currentUserIdRef.current);
    await supabaseService.signOut();
    applyCurrentUser(null);
    setIsUserAdmin(false);
    setIsAdminAuditModalOpen(false);
    setUserPoints(0);
    setTransactions([]);
    setHasCheckedInToday(false);
  };

  const viewMode: 'mobile' | 'desktop' = deviceInfo.isMobile ? 'mobile' : 'desktop';

  // Points Deduction Handler via unified spend_points RPC function
  const handleDeductPoints = async (
    amount: number,
    reason: string,
    actionCode: 'ai_question' | 'smart_filter' | 'guide_unlock' | string = 'ai_question'
  ): Promise<boolean> => {
    if (!currentUser) {
      handleOpenAuth('login');
      return false;
    }

    const res = await supabaseService.spendPoints(actionCode, reason, amount);
    if (currentUserIdRef.current !== currentUser.id) return false;
    if (!res.success) {
      showAppToast(res.message || '扣除积分失败', 'error');
      return false;
    }

    pointsRequestRef.current++;
    setIsCheckinStatusLoading(false);
    const newBalance = res.newBalance;
    setUserPoints(newBalance);
    // Ledger amounts come from point_rules on the server, not a UI price hint.
    loadUserPointsData(currentUser.id);

    return true;
  };

  // Daily Check-in Handler via handle_daily_checkin RPC function
  const handleCheckIn = async () => {
    if (!currentUser) {
      handleOpenAuth('login');
      return;
    }

    if (isCheckingIn || isCheckinStatusLoading || hasCheckedInToday) {
      if (hasCheckedInToday) {
        showAppToast('您今日已经完成签到啦，明日 00:00 后即可再次签到！', 'info');
      }
      return;
    }

    setIsCheckingIn(true);
    try {
      const res = await supabaseService.handleDailyCheckin(currentUser.id);
      if (currentUserIdRef.current !== currentUser.id) return;
      if (!res.success) {
        showAppToast(res.message || '签到失败，请稍后重试', 'error');
        return;
      }

      pointsRequestRef.current++;
      setIsCheckinStatusLoading(false);
      setHasCheckedInToday(true);
      setUserPoints(res.points);

      if (res.alreadyCheckedIn) {
        showAppToast('您今日已经完成签到啦，明日 00:00 后即可再次签到领取积分！', 'info');
        return;
      }

      setTransactions((prev) => [
        {
          id: `tx_${Date.now()}`,
          action: '每日签到奖励',
          amount: 5,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          balanceAfter: res.points,
        },
        ...prev,
      ]);
      showAppToast('🎉 签到成功！已获得 +5 积分奖励', 'success');
    } catch (err: any) {
      showAppToast(err?.message || '签到异常，请稍后重试', 'error');
    } finally {
      setIsCheckingIn(false);
    }
  };

  // Guarded Review Open: Requires User Login!
  const handleOpenReview = (teacher?: Teacher | null) => {
    if (teacher) rememberTeachers([teacher]);
    if (!currentUser) {
      handleOpenAuth('login');
      return;
    }
    setReviewTargetTeacher(teacher || null);
    setIsReviewModalOpen(true);
  };

  // Submit Review Handler (Audit State Machine: initial status is 'pending')
  const handleSubmitReview = async (
    newReviewData: Omit<Review, 'id' | 'createdAt' | 'likes'>
  ): Promise<{ success: boolean; message?: string }> => {
    if (!currentUser) {
      handleOpenAuth('login');
      return { success: false, message: '请先登录您的西南交大账号' };
    }

    const nickname = currentUser.user_metadata?.nickname || '西南交大学子';
    const nowIso = new Date().toISOString();
    const newReview: Review = {
      ...newReviewData,
      id: `rev_${Date.now()}`,
      userId: currentUser.id,
      userEmail: currentUser.email,
      authorNickname: nickname,
      createdAt: nowIso,
      likes: 0,
      status: 'pending', // 初始状态为待审核
      ratingVersion: 2,
    };

    // Persist to Supabase and cache with full RLS validation
    const res = await supabaseService.submitReview(newReview);
    if (!res.success) {
      return res;
    }

    // Add into current reviews list
    setReviews((prev) => [newReview, ...prev]);

    // Refresh remote reviews list
    handleRefreshReviews();

    return { success: true };
  };

  // Approve review handler: calls approve_review RPC function with server-side validation
  const handleApproveReview = async (reviewId: string, _authorUserId?: string): Promise<{ success: boolean; message?: string }> => {
    const originalReview = reviews.find((r) => r.id === reviewId);

    // 1. Optimistic UI update: Immediately reflect approved status in local React state
    setReviews((prev) =>
      prev.map((r) =>
        r.id === reviewId ? { ...r, status: 'approved', rejectionReason: undefined } : r
      )
    );

    const res = await supabaseService.approveReview(reviewId);

    // Roll back if rejected by database
    if (!res.success) {
      if (originalReview) {
        setReviews((prev) =>
          prev.map((r) => (r.id === reviewId ? originalReview : r))
        );
      }
      return res;
    }

    // 2. Refresh reviews and teachers from remote (DB trigger calculates scores and review counts)
    handleRefreshReviews();
    loadFeaturedTeachers();
    // Approving changes teacher scores, so cached library pages must not be reused.
    clearPagedQueryCache();

    // 3. If current user is author, reload user points (+20 awarded by approve_review function)
    if (currentUser) {
      loadUserPointsData(currentUser.id);
    }

    return res;
  };

  // Reject review handler: calls reject_review RPC function with server-side validation
  const handleRejectReview = async (reviewId: string, reason: string): Promise<{ success: boolean; message?: string }> => {
    const originalReview = reviews.find((r) => r.id === reviewId);

    // 1. Optimistic UI update: Immediately reflect rejected status in local React state
    setReviews((prev) =>
      prev.map((r) =>
        r.id === reviewId ? { ...r, status: 'rejected', rejectionReason: reason } : r
      )
    );

    const res = await supabaseService.rejectReview(reviewId, reason);

    // Roll back if rejected by database
    if (!res.success) {
      if (originalReview) {
        setReviews((prev) =>
          prev.map((r) => (r.id === reviewId ? originalReview : r))
        );
      }
      return res;
    }

    handleRefreshReviews();
    return res;
  };

  // Delete review handler
  const handleDeleteReview = async (reviewId: string, relatedTeacherId?: string) => {
    const teacherId = relatedTeacherId || reviews.find(r => r.id === reviewId)?.teacherId;
    const result = await supabaseService.deleteReview(reviewId);
    if (!result.success) {
      alert(`删除失败：${result.message || '请刷新后核实'}`);
      return;
    }
    setReviews((prev) => prev.filter((r) => r.id !== reviewId));
    clearPagedQueryCache();
    handleRefreshReviews();
    loadFeaturedTeachers();
    if (teacherId) {
      try {
        const teacher = await supabaseService.getTeacherById(teacherId);
        if (teacher) {
          rememberTeachers([teacher]);
          setSelectedTeacher(current => current?.id === teacher.id ? teacher : current);
        }
      } catch (error) { console.warn('删除后教师统计刷新失败', error); }
    }
  };

  // Like review
  const handleLikeReview = async (reviewId: string) => {
    const uid = currentUserIdRef.current;
    if (!uid) { handleOpenAuth('login'); return; }
    if (!likesReady) {
      showAppToast('点赞状态尚未同步，请稍后重试', 'error'); handleRefreshReviews(); return;
    }
    if (likeRequests.current.has(reviewId)) return;
    likeRequests.current.add(reviewId); setPendingLikeIds(new Set(likeRequests.current));
    ++likeSyncVersion.current;
    try {
      const result = await supabaseService.setReviewLike(reviewId, !likedReviewIds.has(reviewId));
      if (currentUserIdRef.current !== uid) return;
      ++likeSyncVersion.current;
      setReviews(prev => prev.map(r => r.id === reviewId ? { ...r, likes: result.likes } : r));
      setLikedReviewIds(prev => { const next=new Set(prev); result.liked ? next.add(reviewId) : next.delete(reviewId); return next; });
    } catch (error) {
      if (currentUserIdRef.current === uid) {
        showAppToast(error instanceof Error ? error.message : '点赞未保存，请重试', 'error');
        handleRefreshReviews();
      }
    } finally {
      likeRequests.current.delete(reviewId); setPendingLikeIds(new Set(likeRequests.current));
      setLikesLoading(false);
    }
  };


  // Filter reviews written by current user (supports user id, email, nickname, and local client submissions)
  const myUserNickname = currentUser?.user_metadata?.nickname;
  const localSubmittedIds = new Set(supabaseService.getLocalReviews().map((r) => r.id));
  const myReviews = currentUser
    ? reviews.filter(
        (r) =>
          (r.userId && r.userId === currentUser.id) ||
          (currentUser.email && r.userEmail === currentUser.email) ||
          (myUserNickname && r.authorNickname === myUserNickname) ||
          localSubmittedIds.has(r.id)
      )
    : [];

  const handleAiBalance = (balance: number) => {
    if (currentUserIdRef.current !== currentUser?.id) return;
    pointsRequestRef.current++;
    setUserPoints(balance);
    setIsCheckinStatusLoading(false);
    if (currentUser?.id) void loadUserPointsData(currentUser.id);
  };

  const handleJwBalance = useCallback((userId: string, balance: number) => {
    if (currentUserIdRef.current !== userId) return;
    pointsRequestRef.current++;
    setUserPoints(balance);
    setIsCheckinStatusLoading(false);
    void loadUserPointsData(userId);
  }, [loadUserPointsData]);

  const hideMainBehindAi = isAiPage && aiAnim === null;
  const mobileScreenKey = hotTeachersOpen ? 'hot' : mobileSearchOpen ? 'search-hub' : 'tabs';

  return (
    <MotionConfig reducedMotion="user">
    <div className={`${isAiPage ? 'min-h-dvh' : 'min-h-screen'} bg-white sm:bg-slate-100/90 text-gray-900 flex flex-col items-center relative`}>
      {/* Top Floating Toast Notification Banner */}
      <AnimatePresence>
        {appToast && (
          <motion.div
            initial={{ opacity: 0, y: -24, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            transition={{ type: 'spring', damping: 25, stiffness: 350 }}
            className={`fixed top-4 left-1/2 -translate-x-1/2 z-[9999] max-w-md w-[92%] sm:w-auto px-4 py-3 rounded-2xl shadow-xl border flex items-center justify-between gap-3 text-sm font-semibold backdrop-blur-md pointer-events-auto ${
              appToast.type === 'success'
                ? 'bg-emerald-50/95 border-emerald-300 text-emerald-900 shadow-emerald-500/10'
                : appToast.type === 'error'
                ? 'bg-rose-50/95 border-rose-300 text-rose-900 shadow-rose-500/10'
                : 'bg-amber-50/95 border-amber-300 text-amber-900 shadow-amber-500/10'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {appToast.type === 'success' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : appToast.type === 'error' ? (
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              ) : (
                <Info className="w-5 h-5 text-amber-600 shrink-0" />
              )}
              <span className="leading-snug">{appToast.message}</span>
            </div>
            <button
              onClick={() => setAppToast(null)}
              className="p-1 rounded-lg hover:bg-black/5 text-gray-400 hover:text-gray-700 transition-colors ml-2 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {/* ========================================================= */}
      {/* 1. MOBILE MODE: Pure, 100% faithful Quark mobile layout   */}
      {/* ========================================================= */}
      {viewMode === 'mobile' && (
        <div ref={mainPageRef} tabIndex={-1} inert={isAiPage} className={hideMainBehindAi ? 'hidden' : 'w-full flex justify-center py-0 sm:py-4'}>
          <div className="w-full max-w-[430px] min-h-screen sm:min-h-[92vh] bg-white sm:rounded-3xl sm:shadow-[0_20px_60px_rgba(0,0,0,0.12)] sm:border sm:border-gray-200/80 relative overflow-x-clip flex flex-col justify-between">
            
            {/* Mobile Subpages & Tab Views with Smooth GPU Transitions */}
            <div className="flex-1 w-full relative overflow-x-clip">
              <AnimatePresence mode="wait" initial={false}>
                {mobileScreenKey === 'hot' ? (
                  <motion.div key="hot" {...MOBILE_SUBPAGE_MOTION} className="w-full">
                    <MobileHotTeachers
                      teachers={teachers}
                      onBack={() => setHotTeachersOpen(false)}
                      onSelectTeacher={openTeacher}
                    />
                  </motion.div>
                ) : mobileScreenKey === 'search-hub' ? (
                  <motion.div key="search-hub" {...MOBILE_SUBPAGE_MOTION} className="w-full">
                    <MobileSearchHub
                      onBack={() => setMobileSearchOpen(false)}
                      teachers={teachers}
                      colleges={colleges}
                      initialSearch={initialTeacherSearch}
                      onSelectTeacher={openTeacher}
                      onOpenReview={(teacher) => handleOpenReview(teacher)}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="tabs"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.09 } }}
                    transition={{ duration: 0.14 }}
                    className="w-full relative overflow-x-clip"
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={currentTab}
                        {...TAB_VIEW_MOTION}
                        className="w-full"
                      >
                  {currentTab === 'home' && (
                    <MobileQuarkHome
                      onOpenNotice={() => setIsSiteNoticeOpen(true)}
                      currentUser={currentUser}
                      onOpenAuth={handleOpenAuth}
                      userPoints={userPoints}
                      onOpenSearch={() => {
                        setInitialTeacherSearch('');
                        setMobileSearchOpen(true);
                      }}
                      onOpenAi={openAiPage}
                      onOpenHotTeachers={() => setHotTeachersOpen(true)}
                      onOpenRecommend={() => setCurrentTab('recommend')}
                      onOpenJwAssistant={() => setJwDestination('dashboard')}
                      onOpenPoints={() => {
                        if (!currentUser) {
                          handleOpenAuth('login');
                        } else {
                          setIsPointsModalOpen(true);
                        }
                      }}
                      onOpenReview={() => handleOpenReview()}
                      onOpenExperienceModal={(tab) => {
                        setExperienceTab(tab || 'guides');
                        setIsExperienceModalOpen(true);
                      }}
                    />
                  )}

                  {currentTab === 'search' && (
                    <MobileTeacherSearch
                      teachers={teachers}
                      colleges={colleges}
                      initialSearch={initialTeacherSearch}
                      onSelectTeacher={openTeacher}
                      onOpenReview={(teacher) => handleOpenReview(teacher)}
                    />
                  )}

                  {currentTab === 'recommend' && (
                    <div className="pt-3 px-3 pb-24">
                      <CourseRecommend
                        teachers={teachers}
                        colleges={colleges}
                        onSelectTeacher={openTeacher}
                        onOpenJwSelection={() => setJwDestination('selection')}
                      />
                    </div>
                  )}

                  {currentTab === 'profile' && (
                    <MobileUserProfile
                      currentUser={currentUser}
                      onOpenAuth={handleOpenAuth}
                      onLogout={handleLogout}
                      userPoints={userPoints}
                      transactions={transactions}
                      hasCheckedInToday={hasCheckedInToday}
                      isCheckingIn={isCheckingIn}
                      isCheckinStatusLoading={isCheckinStatusLoading}
                      onCheckIn={handleCheckIn}
                      onOpenPointsModal={() => {
                        if (!currentUser) {
                          handleOpenAuth('login');
                        } else {
                          setIsPointsModalOpen(true);
                        }
                      }}
                      onOpenReview={() => handleOpenReview()}
                      onSelectTeacher={openTeacher}
                      myReviews={myReviews}
                      teachers={teachers}
                      onOpenAdminAudit={isUserAdmin || adminCheckError ? () => setIsAdminAuditModalOpen(true) : undefined}
                      adminCheckError={adminCheckError}
                      onDeleteReview={handleDeleteReview}
                      onRefreshReviews={handleRefreshReviews}
                      isUserAdmin={isUserAdmin}
                    />
                  )}
                      </motion.div>
                    </AnimatePresence>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Quark Mobile Bottom Navigation Dock */}
            <BottomNav
              currentTab={currentTab}
              onTabChange={openTab}
            />
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 2. DESKTOP MODE: Spacious, full-featured wide screen view */}
      {/* ========================================================= */}
      {viewMode === 'desktop' && (
        <div ref={mainPageRef} tabIndex={-1} inert={isAiPage} className={hideMainBehindAi ? 'hidden' : 'w-full flex flex-col items-center'}>
          {/* Desktop Navigation Header */}
          <header className="w-full bg-white/95 backdrop-blur-md border-b border-gray-200/80 sticky top-0 z-30 shadow-2xs">
            <div className="max-w-6xl mx-auto px-3 lg:px-6 h-16 flex items-center justify-between gap-2">
              {/* Logo */}
              <button
                type="button"
                onClick={() => openTab('home')}
                className="min-h-9 cursor-pointer select-none text-left"
              >
                <span className="flex items-center gap-1.5">
                  <span className="font-extrabold text-base tracking-tight text-gray-950 font-sans">
                    交大活水
                  </span>
                  <span className="px-1.5 py-0.2 rounded-md text-3xs font-bold bg-indigo-50 text-indigo-600 border border-indigo-100">
                    Agent
                  </span>
                </span>
                <span className="hidden lg:block text-3xs text-gray-400 -mt-0.5">
                  交大专属教师评价 · 校园智能助手
                </span>
              </button>

              {/* Desktop Nav Items */}
              <nav aria-label="主导航" className="flex items-center gap-1.5 bg-gray-100/90 p-1.5 rounded-2xl border border-gray-200/60">
                {([
                  { id: 'home' as NavTab, label: '首页推荐', icon: BookOpen },
                  { id: 'search' as NavTab, label: '教师库 (免费)', icon: Search },
                  { id: 'recommend' as NavTab, label: '智能选课', icon: Sliders },
                  { id: 'profile' as NavTab, label: '个人中心', icon: User },
                ]).map(({ id, label, icon: Icon }) => {
                  const isActive = currentTab === id;
                  return (
                    <motion.button
                      key={id}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => openTab(id)}
                      className={`relative flex items-center gap-1.5 px-2.5 lg:px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        isActive
                          ? 'text-gray-950'
                          : 'text-gray-600 hover:text-gray-950 hover:bg-white/50'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="desktopActiveNavPill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 bg-white rounded-xl shadow-xs"
                        />
                      )}
                      <Icon className="w-4 h-4 relative z-10" />
                      <span className="relative z-10">{label}</span>
                    </motion.button>
                  );
                })}
              </nav>

              {/* Auth, Points & AI Quick Buttons */}
              <div className="flex items-center gap-2.5">
                {currentUser ? (
                  <>
                    <motion.div 
                      whileTap={{ scale: 0.93 }}
                      onClick={() => setIsPointsModalOpen(true)}
                      className="flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 px-3 py-1.5 rounded-full border border-amber-200/80 cursor-pointer transition-all shadow-2xs"
                    >
                      <Coins className="w-3.5 h-3.5 text-amber-500" />
                      <span className="font-bold text-xs">{userPoints}</span>
                      <span className="text-3xs text-amber-700">分</span>
                    </motion.div>

                    <div className="flex items-center gap-2 pl-1 border-l border-gray-200">
                      <div 
                        onClick={() => openTab('profile')}
                        className="flex items-center gap-1.5 cursor-pointer p-1 rounded-xl hover:bg-gray-100 transition-colors"
                        title="查看个人中心"
                      >
                        <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-2xs">
                          {(currentUser.user_metadata?.nickname || '交').slice(0, 1)}
                        </div>
                        <span className="hidden lg:block text-xs font-bold text-gray-800 max-w-[80px] truncate">
                          {currentUser.user_metadata?.nickname || '学子'}
                        </span>
                      </div>
                      <button
                        onClick={handleLogout}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                        title="退出登录"
                      >
                        <LogOut className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleOpenAuth('login')}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-gray-50 border border-gray-200 text-xs font-bold text-gray-700 transition-all shadow-2xs"
                    >
                      <LogIn className="w-3.5 h-3.5 text-gray-500" />
                      <span>登录</span>
                    </button>
                    <button
                      onClick={() => handleOpenAuth('register')}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all shadow-2xs"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>注册 (+50积分)</span>
                    </button>
                  </div>
                )}

                {/* Admin Audit Quick Switch - Only visible when an administrator is logged in */}
                {isUserAdmin && (
                  <motion.button
                    whileTap={{ scale: 0.93 }}
                    onClick={() => setIsAdminAuditModalOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900 hover:bg-slate-800 text-slate-100 text-xs font-bold transition-all shadow-2xs cursor-pointer group"
                    title="进入评教审核管理工作台"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-indigo-400 group-hover:scale-110 transition-transform" />
                    <span>管理审核</span>
                    {pendingReviewCount > 0 && (
                      <span className="px-1.5 py-0.2 bg-amber-500 text-slate-950 rounded-full text-4xs font-black animate-pulse">
                        {pendingReviewCount}
                      </span>
                    )}
                  </motion.button>
                )}
              </div>
            </div>
          </header>

          {/* Desktop Views with AnimatePresence */}
          <main className="w-full max-w-6xl mx-auto px-6 py-4 overflow-x-clip relative">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={currentTab}
                {...TAB_VIEW_MOTION}
                className="w-full"
              >
                {currentTab === 'home' && (
                  <DesktopQuarkHome
                    onOpenNotice={() => setIsSiteNoticeOpen(true)}
                    teacherTotal={teacherTotal}
                    currentUser={currentUser}
                    onOpenAuth={handleOpenAuth}
                    teachers={teachers}
                    userPoints={userPoints}
                    onOpenSearch={(query) => {
                      setInitialTeacherSearch(query || '');
                      setCurrentTab('search');
                    }}
                    onOpenRecommend={() => {
                      setCurrentTab('recommend');
                    }}
                    onOpenJwAssistant={() => setJwDestination('dashboard')}
                    onOpenAiChat={openAiPage}
                    onOpenReview={(teacher) => handleOpenReview(teacher)}
                    onOpenPoints={() => {
                      if (!currentUser) {
                        handleOpenAuth('login');
                      } else {
                        setIsPointsModalOpen(true);
                      }
                    }}
                    onOpenExperienceModal={(tab) => {
                      setExperienceTab(tab || 'guides');
                      setIsExperienceModalOpen(true);
                    }}
                    onSelectTeacher={openTeacher}
                  />
                )}

                {currentTab === 'search' && (
                  <div className="pt-2">
                    <DesktopTeacherSearch
                      teachers={teachers}
                      colleges={colleges}
                      initialSearch={initialTeacherSearch}
                      onSelectTeacher={openTeacher}
                      onOpenReview={(teacher) => handleOpenReview(teacher)}
                    />
                  </div>
                )}

                {currentTab === 'recommend' && (
                  <div className="pt-2">
                    <CourseRecommend
                      teachers={teachers}
                      colleges={colleges}
                      onSelectTeacher={openTeacher}
                      onOpenJwSelection={() => setJwDestination('selection')}
                    />
                  </div>
                )}

                {currentTab === 'profile' && (
                  <DesktopUserProfile
                    currentUser={currentUser}
                    onOpenAuth={handleOpenAuth}
                    onLogout={handleLogout}
                    userPoints={userPoints}
                    transactions={transactions}
                    hasCheckedInToday={hasCheckedInToday}
                    isCheckingIn={isCheckingIn}
                    isCheckinStatusLoading={isCheckinStatusLoading}
                    onCheckIn={handleCheckIn}
                    onOpenPointsModal={() => {
                      if (!currentUser) {
                        handleOpenAuth('login');
                      } else {
                        setIsPointsModalOpen(true);
                      }
                    }}
                    onOpenReview={() => handleOpenReview()}
                    onSelectTeacher={openTeacher}
                    myReviews={myReviews}
                    teachers={teachers}
                    onOpenAdminAudit={isUserAdmin || adminCheckError ? () => setIsAdminAuditModalOpen(true) : undefined}
                    adminCheckError={adminCheckError}
                    onDeleteReview={handleDeleteReview}
                    onRefreshReviews={handleRefreshReviews}
                    isUserAdmin={isUserAdmin}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      )}

      {hasOpenedAi && (
        <Suspense fallback={isAiPage ? <p role="status" className="p-6 text-sm text-slate-500">正在加载 AI 助手…</p> : null}>
          <AiAssistantPage
            key={currentUser?.id || 'guest'}
            isActive={isAiPage}
            isMobile={viewMode === 'mobile'}
            onBack={closeAiPage}
            authReady={authReady}
            loginRevision={aiLoginRevision}
            userId={currentUser?.id || null}
            userPoints={userPoints}
            prompt={aiPrompt}
            onPromptChange={setAiPrompt}
            onLogin={() => handleOpenAuth('login')}
            onBalance={handleAiBalance}
            animState={aiAnim}
            onAnimEnd={() => setAiAnim(null)}
          />
        </Suspense>
      )}

      {/* ========================================================= */}
      {/* ========================================================= */}
      {/* Shared Modals (Suspense wraps each AnimatePresence so exit plays reliably and modals stay isolated) */}
      {/* ========================================================= */}
      {/* 1. 教师主页 / 详细六维评测 Modal */}
      <Suspense fallback={<LazyFallback />}>
        <AnimatePresence>
          {selectedTeacher && (
            <TeacherDetailModal
              key="teacher-detail-modal"
              teacher={teachers.find(t => t.id === selectedTeacher.id) || selectedTeacher}
              reviews={reviews}
              onClose={() => setSelectedTeacher(null)}
              onOpenReview={(t) => handleOpenReview(t)}
              onLikeReview={handleLikeReview}
              likedReviewIds={likedReviewIds}
              pendingLikeIds={pendingLikeIds}
              refreshToken={reviewRevision}
              likesLoading={likesLoading}
            />
          )}
        </AnimatePresence>
      </Suspense>

      {/* 3. 评价打分 Modal */}
      <Suspense fallback={<LazyFallback />}>
        <AnimatePresence>
          {isReviewModalOpen && (
            <ReviewModal
              key="review-modal"
              isOpen={isReviewModalOpen}
              onClose={() => setIsReviewModalOpen(false)}
              teachers={teachers}
              preselectedTeacher={reviewTargetTeacher}
              currentUser={currentUser}
              onSubmitReview={handleSubmitReview}
            />
          )}
        </AnimatePresence>
      </Suspense>

      {/* 4. 积分中心 Modal */}
      <Suspense fallback={<LazyFallback />}>
        <AnimatePresence>
          {isPointsModalOpen && (
            <UserPointsModal
              key="points-modal"
              isOpen={isPointsModalOpen}
              onClose={() => setIsPointsModalOpen(false)}
              points={userPoints}
              transactions={transactions}
              hasCheckedInToday={hasCheckedInToday}
              isCheckingIn={isCheckingIn}
              isCheckinStatusLoading={isCheckinStatusLoading}
              onCheckIn={handleCheckIn}
              onOpenReview={() => handleOpenReview()}
            />
          )}
        </AnimatePresence>
      </Suspense>

      {/* 6. 网站介绍 / 经验攻略 / 教务通知 */}
      <Suspense fallback={<LazyFallback />}>
        <AnimatePresence>
          {isExperienceModalOpen && (
            <ExperienceGuideModal
              key="experience-guide-modal"
              isOpen={isExperienceModalOpen}
              onClose={() => setIsExperienceModalOpen(false)}
              defaultTab={experienceTab}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <AnimatePresence>
        {isSiteNoticeOpen && (
          <AgentNoticeModal key="agent-notice-modal" onClose={() => setIsSiteNoticeOpen(false)} />
        )}
      </AnimatePresence>

      {/* 7. Supabase 用户认证 Modal (登录 / 注册) */}
      <Suspense fallback={<LazyFallback />}>
        <AnimatePresence>
          {isAuthModalOpen && (
            <AuthModal
              key="auth-modal"
              isOpen={isAuthModalOpen}
              onClose={(reason) => {
                setIsAuthModalOpen(false);
                if (reason !== 'authenticated') closeJwAssistant();
              }}
              initialMode={authModalMode}
              colleges={colleges}
              onAuthSuccess={(user) => {
                applyCurrentUser(user);
                setAiLoginRevision(value => value + 1);
                loadUserPointsData(user.id, false);
                setIsAuthModalOpen(false);
              }}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <Suspense fallback={<LazyFallback />}>
        {jwDestination && authReady && currentUser?.id && !isAuthModalOpen && (
          <JwAssistantModal
            key={`${currentUser.id}:${jwDestination}`}
            userId={currentUser.id}
            target={jwDestination}
            onClose={closeJwAssistant}
            onLoginRequired={openJwLogin}
            onBalance={handleJwBalance}
            onOpenPoints={() => {
              closeJwAssistant();
              setIsPointsModalOpen(true);
            }}
          />
        )}
      </Suspense>

      {/* 8. 管理员审核后台工作台 Modal */}
      <Suspense fallback={<LazyFallback />}>
        <AnimatePresence>
          {isAdminAuditModalOpen && currentUser && (
            <AdminAuditModal
              key="admin-audit-modal"
              isOpen={isAdminAuditModalOpen}
              onClose={() => setIsAdminAuditModalOpen(false)}
              reviews={reviews}
              teachers={teachers}
              onApproveReview={handleApproveReview}
              onRejectReview={handleRejectReview}
              onDeleteReview={handleDeleteReview}
              onRefreshReviews={handleRefreshReviews}
              currentUserEmail={currentUser?.email}
              currentUserId={currentUser?.id}
            />
          )}
        </AnimatePresence>
      </Suspense>
    </div>
    </MotionConfig>
  );
}

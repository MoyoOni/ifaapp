/**
 * The native app shell (audit M1 / UX-02): app bar, five-tab bottom
 * navigation (rail on tablets), per-tab history, Android back handling and
 * deep-link routing. Rendered only inside the iOS/Android app
 * (shouldUseNativeShell); the website keeps SidebarLayout unchanged (OD-6).
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, Search } from 'lucide-react';
import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { tapHaptic, setBackHandler, onAppLink } from '@/lib/native';
import { useAuth } from '@/shared/hooks/use-auth';
import { SearchModal } from '@/shared/components/search-modal';
import { getAppTabs, tabForPath, type AppTab, type TabId } from './tab-config';
import { rememberPath, destinationForTab, resetTab, saveScroll, scrollFor, clearTabStacks } from './tab-stacks';

const TITLES: Partial<Record<TabId, string>> = {
  explore: 'Explore',
  community: 'Community',
  calendar: 'Calendar',
  shop: 'Shop',
  queue: 'Queue',
  me: 'Me',
};

export const NativeAppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const role = user?.role as string | undefined;
  const navigate = useNavigate();
  const location = useLocation();
  const path = `${location.pathname}${location.search}`;

  const tabs = useMemo(() => getAppTabs(isAuthenticated ? role : undefined), [isAuthenticated, role]);
  const activeTab = tabForPath(path, isAuthenticated ? role : undefined);
  const active = tabs.find((t) => t.id === activeTab) ?? tabs[0];
  const isTabRoot = location.pathname === active.root;

  // Remember where each tab is, and the scroll position of the page being left.
  const previousPath = useRef(path);
  const restoreOnNextRender = useRef(false);
  useEffect(() => {
    if (previousPath.current !== path) saveScroll(previousPath.current, window.scrollY);
    previousPath.current = path;
    rememberPath(activeTab, path);
    if (restoreOnNextRender.current) {
      restoreOnNextRender.current = false;
      const y = scrollFor(path);
      requestAnimationFrame(() => window.scrollTo(0, y));
    }
  }, [path, activeTab]);

  // A different member must not inherit this member's places.
  const lastUserId = useRef(user?.id);
  useEffect(() => {
    if (lastUserId.current && lastUserId.current !== user?.id) clearTabStacks();
    lastUserId.current = user?.id;
  }, [user?.id]);

  // Deep links (OS, notification taps) open inside the right tab.
  useEffect(() => onAppLink((link) => navigate(link.path)), [navigate]);

  // Android back: pop within the tab, then go to Home, then leave the app.
  useEffect(() => {
    setBackHandler(() => {
      if (document.querySelector('[role="dialog"],[role="alertdialog"]')) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return true;
      }
      if (!isTabRoot) {
        window.history.back();
        return true;
      }
      if (activeTab !== 'home') {
        navigate(tabs[0].root);
        return true;
      }
      return false; // Home root: the OS closes the app
    });
    return () => setBackHandler(null);
  }, [isTabRoot, activeTab, navigate, tabs]);

  const { data: unread } = useQuery<{ count: number }>({
    queryKey: ['notifications-unread-count', user?.id],
    queryFn: async () => (await api.get('/notifications/unread-count')).data,
    enabled: isAuthenticated && !!user?.id,
    staleTime: 60_000,
  });

  const onTab = (tab: AppTab) => {
    tapHaptic();
    if (tab.id === activeTab) {
      navigate(resetTab(tab.id, tab.root));
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    restoreOnNextRender.current = true;
    navigate(destinationForTab(tab.id, tab.root));
  };

  const [searchOpen, setSearchOpen] = React.useState(false);
  const title = activeTab === 'home' ? 'Ìlú Àṣẹ' : TITLES[activeTab] ?? 'Ìlú Àṣẹ';

  return (
    <div className="min-h-dvh bg-background text-foreground">
      {/* sticky top-0: on Android, index.css moves sticky/fixed bars below the status bar. */}
      <header className="sticky top-0 z-40 bg-card/95 backdrop-blur-md border-b border-border md:pl-20">
        <div className="h-14 px-4 flex items-center gap-2">
          <h1 className={cn('flex-1 truncate text-foreground', activeTab === 'home' ? 'font-serif text-xl font-bold' : 'text-lg font-semibold')}>
            {title}
          </h1>
          <button
            type="button"
            aria-label="Search"
            onClick={() => setSearchOpen(true)}
            className="h-11 w-11 inline-flex items-center justify-center rounded-full text-foreground hover:bg-muted active:bg-muted"
          >
            <Search size={22} />
          </button>
          {isAuthenticated && (
            <button
              type="button"
              aria-label={unread?.count ? `Notifications, ${unread.count} unread` : 'Notifications'}
              onClick={() => navigate('/notifications')}
              className="relative h-11 w-11 inline-flex items-center justify-center rounded-full text-foreground hover:bg-muted active:bg-muted"
            >
              <Bell size={22} />
              {!!unread?.count && (
                <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold leading-[18px] text-center">
                  {unread.count > 99 ? '99+' : unread.count}
                </span>
              )}
            </button>
          )}
        </div>
      </header>

      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />

      <main className="md:pl-20 pb-[calc(4.5rem+var(--app-inset-bottom))] md:pb-6">{children}</main>

      {/* Phone: bottom tab bar. Tablet (≥ 768px): navigation rail. */}
      <nav
        aria-label="Main"
        className="fixed bottom-0 left-0 right-0 z-40 bg-card/95 backdrop-blur-md border-t border-border md:top-0 md:right-auto md:w-20 md:border-t-0 md:border-r"
      >
        <ul className="flex md:flex-col md:pt-[calc(4.5rem+var(--app-inset-top))] md:gap-2">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab;
            return (
              <li key={tab.id} className="flex-1 md:flex-none">
                <button
                  type="button"
                  onClick={() => onTab(tab)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'w-full min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors',
                    isActive ? 'text-primary font-semibold' : 'text-muted-foreground',
                  )}
                >
                  <tab.icon size={24} strokeWidth={isActive ? 2.4 : 1.8} aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
};

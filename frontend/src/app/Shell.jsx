import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Outlet, matchPath, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/useAuth';
import { useReviewQueue } from '../api/queries';
import { summarizeQueue } from '../features/verify/queueSummary';
import { hasAccess } from '../utils/rbac';
import { cx } from '../design-system';
import { ROUTES, navFor, navItemForPath } from './routes';
import Rail from './Rail';
import TopBar from './TopBar';
import CommandPalette from './CommandPalette';
import AskPolicySheet from './AskPolicySheet';
import ErrorBoundary from './ErrorBoundary';
import PageLoading from './PageLoading';

const RAIL_KEY = 'ci.rail';
const readRailOpen = () => {
  try {
    const saved = localStorage.getItem(RAIL_KEY);
    if (saved) return saved === 'open';
  } catch { /* fall through */ }
  return typeof window !== 'undefined' && window.innerWidth >= 1280;
};

/** The signed-in frame: rail, top bar, section sub-navigation, ⌘K palette, page outlet. */
export default function Shell() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [railOpen, setRailOpen] = useState(readRailOpen);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);

  const navItems = useMemo(() => navFor(user?.role), [user?.role]);
  const active = navItemForPath(navItems, pathname);
  const route = ROUTES.find((r) => matchPath(r.path, pathname));

  const canReview = hasAccess(user?.role, 'review');
  const queue = useReviewQueue({ enabled: canReview });
  const verifyCount = canReview && queue.data ? summarizeQueue(queue.data.items).total : 0;

  useEffect(() => {
    document.title = route ? `${route.title} · Clinical Intelligence` : 'Clinical Intelligence';
  }, [route]);

  const canAskPolicy = hasAccess(user?.role, 'policyChat');
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if ((e.metaKey || e.ctrlKey) && e.key === '/' && canAskPolicy) {
        e.preventDefault();
        setPolicyOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canAskPolicy]);

  const toggleRail = useCallback(() => setRailOpen((o) => {
    try { localStorage.setItem(RAIL_KEY, o ? 'collapsed' : 'open'); } catch { /* ignore */ }
    return !o;
  }), []);

  const signOut = useCallback(() => logout(), [logout]);
  const sections = active?.sections?.length > 1 ? active.sections : null;

  return (
    <div className="flex h-screen overflow-hidden bg-canvas text-fg">
      <a
        href="#main"
        className="sr-only z-[70] rounded-md bg-accent px-3 py-2 text-accent-fg focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to main content
      </a>
      <Rail
        items={navItems}
        activeId={active?.id}
        open={railOpen}
        onToggle={toggleRail}
        badges={{ verify: verifyCount }}
        user={user}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar title={route?.title} user={user} onOpenSearch={() => setPaletteOpen(true)} onSignOut={signOut} />
        {sections && (
          <nav aria-label={`${active.label} sections`} className="flex h-10 shrink-0 items-end gap-1 border-b border-border bg-surface px-4">
            {sections.map((s) => {
              const current = s.to === pathname;
              return (
                <Link
                  key={s.to}
                  to={s.to}
                  aria-current={current ? 'page' : undefined}
                  className={cx(
                    '-mb-px flex h-10 items-center border-b-2 px-3 text-body no-underline',
                    current ? 'border-accent font-semibold text-fg' : 'border-transparent text-fg-secondary hover:text-fg',
                  )}
                >
                  {s.label}
                </Link>
              );
            })}
          </nav>
        )}
        <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-auto focus:outline-none">
          <ErrorBoundary key={pathname}>
            <Suspense fallback={<PageLoading />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        navItems={navItems}
        user={user}
        onSignOut={signOut}
        onAskPolicy={canAskPolicy ? () => setPolicyOpen(true) : null}
      />
      {canAskPolicy && <AskPolicySheet open={policyOpen} onOpenChange={setPolicyOpen} />}
    </div>
  );
}

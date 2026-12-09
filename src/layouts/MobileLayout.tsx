import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Menu, Moon, ShieldCheck, Sun, X } from 'lucide-react';
import { MOBILE_BOTTOM_ROUTES, PRIMARY_NAV_ITEMS } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { signOutUser } from '@/services/authService';
import { BrandMark, NetworkStatusPill, RoleBadge } from '@/components/common/BrandMark';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';

export function MobileLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const {
    context,
    activeBusinessId,
    setActiveBusinessId,
    getRole,
    hasPermission,
    isPlatformAdmin,
  } = useAuthStore();
  const { theme, toggleTheme, isOnline } = useUiStore();
  const [moreOpen, setMoreOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const role = getRole();
  const canOpenAdmin = isPlatformAdmin();
  const memberships = context?.memberships ?? [];
  const hasMultipleBusinesses = memberships.length > 1;

  const bottomItems = PRIMARY_NAV_ITEMS.filter(
    (item) =>
      (MOBILE_BOTTOM_ROUTES as readonly string[]).includes(item.to) &&
      (!item.requiredPermission || hasPermission(item.requiredPermission))
  );

  const moreItems = PRIMARY_NAV_ITEMS.filter(
    (item) =>
      !(MOBILE_BOTTOM_ROUTES as readonly string[]).includes(item.to) &&
      (!item.requiredPermission || hasPermission(item.requiredPermission))
  );

  const isMoreRouteActive = moreItems.some((item) => location.pathname.startsWith(item.to));

  const handleSignOut = async () => {
    try {
      setSigningOut(true);
      await signOutUser();
      setMoreOpen(false);
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Compact Mobile Top Header */}
      <header className="sticky top-0 z-30 flex min-h-[3.5rem] items-center justify-between gap-2 border-b bg-card/95 px-3.5 py-1.5 safe-top backdrop-blur">
        <div className="min-w-0 flex-1">
          <BrandMark />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <NetworkStatusPill isOnline={isOnline} />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </header>

      {/* Main Touch-Friendly Scroll Area (leaves room for bottom nav + safe area) */}
      <main className="flex-1 px-3.5 py-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]">
        <Outlet />
      </main>

      {/* Bottom Navigation Bar: Home, Tables, Billing, Reports, More */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t bg-card/95 safe-bottom backdrop-blur"
      >
        <div className="grid h-16 grid-flow-col auto-cols-fr items-stretch">
          {bottomItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors',
                    isActive ? 'text-primary font-semibold' : 'text-muted-foreground'
                  )
                }
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="w-full truncate text-center">
                  {item.mobileLabel ?? item.label}
                </span>
              </NavLink>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((prev) => !prev)}
            className={cn(
              'flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors',
              moreOpen || isMoreRouteActive ? 'text-primary font-semibold' : 'text-muted-foreground'
            )}
          >
            {moreOpen ? <X className="h-5 w-5 shrink-0" /> : <Menu className="h-5 w-5 shrink-0" />}
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Bottom Sheet */}
      {moreOpen && (
        <div className="fixed inset-0 z-[35] flex flex-col justify-end bg-slate-950/50 pb-[calc(4rem+env(safe-area-inset-bottom,0px))]">
          <div
            className="flex-1"
            onClick={() => setMoreOpen(false)}
            aria-hidden="true"
          />
          <div className="max-h-[82dvh] overflow-y-auto rounded-t-2xl border-t bg-card p-4 shadow-2xl space-y-4">
            <div className="mx-auto h-1 w-10 rounded-full bg-border" aria-hidden="true" />
            <div className="flex items-center justify-between rounded-xl bg-secondary/60 p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
                  {context?.profile?.full_name ?? 'Staff User'}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {context?.membership?.display_title || context?.profile?.email}
                </p>
              </div>
              <RoleBadge role={role} />
            </div>

            {hasMultipleBusinesses && (
              <div className="space-y-1">
                <p className="text-[11px] font-medium text-muted-foreground">Switch Business</p>
                <Select
                  value={activeBusinessId ?? context?.business?.id ?? ''}
                  onChange={(e) => {
                    setActiveBusinessId(e.target.value);
                    queryClient.invalidateQueries();
                    setMoreOpen(false);
                  }}
                >
                  {memberships.map((m) => (
                    <option key={m.business_id} value={m.business_id}>
                      {m.business_name} ({m.role})
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              {moreItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMoreOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-[52px] items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-medium transition-colors',
                        isActive
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'bg-card text-foreground hover:bg-secondary'
                      )
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>

            {canOpenAdmin && (
              <Button
                variant="secondary"
                size="touch"
                className="w-full"
                onClick={() => {
                  setMoreOpen(false);
                  navigate('/admin');
                }}
              >
                <ShieldCheck className="h-5 w-5 text-primary" />
                Super Admin Console
              </Button>
            )}

            <Button
              variant="destructive"
              size="touch"
              className="w-full"
              onClick={handleSignOut}
              disabled={signingOut}
            >
              <LogOut className="h-5 w-5" />
              {signingOut ? 'Signing out...' : 'Sign Out'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

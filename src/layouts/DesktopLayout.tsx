import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, LogOut, Moon, Sun, UserCheck } from 'lucide-react';
import { PRIMARY_NAV_ITEMS } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { signOutUser } from '@/services/authService';
import { BrandMark, NetworkStatusPill, RoleBadge } from '@/components/common/BrandMark';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function DesktopLayout() {
  const navigate = useNavigate();
  const { context, getRole, hasPermission } = useAuthStore();
  const { theme, toggleTheme, sidebarCollapsed, toggleSidebar, isOnline } = useUiStore();
  const [signingOut, setSigningOut] = useState(false);

  const role = getRole();
  const visibleNav = PRIMARY_NAV_ITEMS.filter(
    (item) => !item.requiredPermission || hasPermission(item.requiredPermission)
  );

  const handleSignOut = async () => {
    try {
      setSigningOut(true);
      await signOutUser();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Left Sidebar Navigation */}
      <aside
        className={cn(
          'sticky top-0 flex h-screen flex-col border-r bg-card transition-all duration-150',
          sidebarCollapsed ? 'w-20' : 'w-64'
        )}
      >
        <div className="flex h-16 items-center justify-between border-b px-4">
          <BrandMark compact={sidebarCollapsed} />
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                    sidebarCollapsed && 'justify-center px-2'
                  )
                }
              >
                <Icon className="h-5 w-5 shrink-0" />
                {!sidebarCollapsed && (
                  <span className="flex-1 truncate">{item.label}</span>
                )}
                {!sidebarCollapsed && item.phaseBadge && (
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 opacity-75">
                    {item.phaseBadge}
                  </Badge>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t p-3">
          {!sidebarCollapsed && context?.profile && (
            <div className="mb-2.5 rounded-xl bg-secondary/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold">
                  {context.profile.full_name}
                </span>
                <RoleBadge role={role} />
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {context.membership?.display_title || context.profile.email}
              </p>
            </div>
          )}
          <Button
            variant="outline"
            className={cn('w-full', sidebarCollapsed ? 'px-0 justify-center' : 'justify-start')}
            onClick={handleSignOut}
            disabled={signingOut}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>}
          </Button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b bg-card/95 px-6 backdrop-blur">
          <div className="flex items-center gap-3">
            <h1 className="text-base font-semibold text-foreground">
              {context?.business?.name ?? 'Hotel New Onkar'}
            </h1>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {context?.business
                ? `${context.business.village_city}, ${context.business.district}`
                : 'Nimgaon Gangarda, Ahilyanagar'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <NetworkStatusPill isOnline={isOnline} />
            {role && (
              <div className="hidden items-center gap-1.5 rounded-lg border bg-secondary/40 px-2.5 py-1 text-xs font-medium md:flex">
                <UserCheck className="h-3.5 w-3.5 text-primary" />
                <span className="capitalize">{role} Access</span>
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </div>
        </header>

        <main className="flex-1 p-6">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

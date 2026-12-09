import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
} from 'lucide-react';
import { PRIMARY_NAV_ITEMS } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { signOutUser } from '@/services/authService';
import { BrandMark, NetworkStatusPill, RoleBadge } from '@/components/common/BrandMark';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';

export function DesktopLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { context, activeBusinessId, setActiveBusinessId, getRole, hasPermission, isPlatformAdmin } =
    useAuthStore();
  const { theme, toggleTheme, sidebarCollapsed, toggleSidebar, isOnline } = useUiStore();
  const [signingOut, setSigningOut] = useState(false);

  const role = getRole();
  const canOpenAdmin = isPlatformAdmin();
  const memberships = context?.memberships ?? [];
  const hasMultipleBusinesses = memberships.length > 1;

  const handleSwitchBusiness = (nextId: string) => {
    setActiveBusinessId(nextId);
    queryClient.invalidateQueries();
  };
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
        <div
          className={cn(
            'flex h-16 items-center border-b',
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between gap-2 px-4'
          )}
        >
          {!sidebarCollapsed && <BrandMark />}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground"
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
                title={sidebarCollapsed ? item.label : undefined}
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

        <div className="space-y-2 border-t p-3">
          {!sidebarCollapsed && context?.profile && (
            <div className="mb-1 rounded-xl bg-secondary/60 p-3">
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
          {canOpenAdmin && (
            <Button
              variant="secondary"
              className={cn('w-full', sidebarCollapsed ? 'px-0 justify-center' : 'justify-start')}
              onClick={() => navigate('/admin')}
              title="Techflow Pilot Super Admin Console"
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
              {!sidebarCollapsed && <span>Super Admin</span>}
            </Button>
          )}
          <Button
            variant="outline"
            className={cn('w-full', sidebarCollapsed ? 'px-0 justify-center' : 'justify-start')}
            onClick={handleSignOut}
            disabled={signingOut}
            title={sidebarCollapsed ? 'Sign Out' : undefined}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>}
          </Button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b bg-card/95 px-4 backdrop-blur lg:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {hasMultipleBusinesses ? (
              <Select
                aria-label="Active Business Workspace"
                className="h-9 max-w-[230px] text-sm font-semibold"
                value={activeBusinessId ?? context?.business?.id ?? ''}
                onChange={(e) => handleSwitchBusiness(e.target.value)}
              >
                {memberships.map((m) => (
                  <option key={m.business_id} value={m.business_id}>
                    {m.business_name} ({m.role})
                  </option>
                ))}
              </Select>
            ) : (
              <h1 className="truncate text-base font-semibold text-foreground">
                {context?.business?.name ?? 'Techflow Pilot'}
              </h1>
            )}
            <span className="hidden truncate text-xs text-muted-foreground md:inline">
              {context?.business
                ? [context.business.village_city, context.business.district]
                    .filter(Boolean)
                    .join(', ')
                : 'Run Your Restaurant Smarter'}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 lg:gap-3">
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

        <main className="flex-1 p-4 md:p-6">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

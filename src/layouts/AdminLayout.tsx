import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  Building2,
  ClipboardList,
  LogOut,
  Moon,
  PlusCircle,
  ReceiptText,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { signOutUser } from '@/services/authService';
import { NetworkStatusPill } from '@/components/common/BrandMark';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const ADMIN_NAV_ITEMS = [
  { label: 'Businesses', to: '/admin', icon: Building2, end: true },
  { label: 'Add Business', to: '/admin/businesses/new', icon: PlusCircle, end: true },
  { label: 'Edit Invoices', to: '/admin/invoices', icon: ReceiptText, end: true },
  { label: 'Platform Audit', to: '/admin/audit', icon: ClipboardList, end: true },
];

export function AdminLayout() {
  const navigate = useNavigate();
  const { context } = useAuthStore();
  const { theme, toggleTheme, isOnline } = useUiStore();
  const [signingOut, setSigningOut] = useState(false);

  const hasPosMembership = Boolean(context?.membership?.is_active);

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
    <div className="flex min-h-screen flex-col bg-background text-foreground lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:flex-col lg:border-r lg:bg-card">
        <div className="flex h-16 items-center gap-2.5 border-b px-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight">Techflow Pilot</p>
            <p className="truncate text-[11px] font-medium text-muted-foreground">
              Super Admin Console
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {ADMIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="space-y-2.5 border-t p-3">
          {context?.profile && (
            <div className="rounded-xl bg-secondary/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold">{context.profile.full_name}</span>
                <Badge variant="default" className="text-[10px]">
                  Super Admin
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{context.profile.email}</p>
            </div>
          )}

          {hasPosMembership && (
            <Button
              variant="secondary"
              className="w-full justify-start gap-2"
              onClick={() => navigate('/')}
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span>Open Tenant POS</span>
            </Button>
          )}

          <Button
            variant="outline"
            className="w-full justify-start gap-2"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            <LogOut className="h-4 w-4" />
            <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b bg-card/95 px-4 safe-top backdrop-blur lg:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <span className="truncate text-sm font-bold">Techflow Pilot Admin</span>
            </div>
            <div className="hidden min-w-0 lg:block">
              <p className="truncate text-sm font-semibold">Techflow Pilot Control Center</p>
              <p className="truncate text-xs text-muted-foreground">
                Run Your Restaurant Smarter • Tenant Operational Data Isolated
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <NetworkStatusPill isOnline={isOnline} />
            {hasPosMembership && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 lg:hidden"
                onClick={() => navigate('/')}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                POS
              </Button>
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
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={handleSignOut}
              disabled={signingOut}
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Mobile quick nav */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar border-b bg-card px-4 py-2 lg:hidden">
          {ADMIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium',
                    isActive
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'bg-background text-muted-foreground'
                  )
                }
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </NavLink>
            );
          })}
        </div>

        <main className="flex-1 p-4 lg:p-6">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { isSupabaseConfigured } from '@/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { AUTH_CONTEXT_QUERY_KEY } from '@/hooks/useAuthContext';
import { signOutUser } from '@/services/authService';
import type { PermissionKey } from '@/types/pos';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export function ProtectedRoute({ requiredPermission }: { requiredPermission?: PermissionKey }) {
  const location = useLocation();
  const queryClient = useQueryClient();
  const { session, context, isInitialized, hasPermission } = useAuthStore();

  if (!isInitialized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm font-medium text-muted-foreground">Loading POS session...</p>
        </div>
      </div>
    );
  }

  if (!isSupabaseConfigured || !session) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Wait briefly if session exists and context is still hydrating
  if (!context) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm font-medium text-muted-foreground">Verifying role & permissions...</p>
        </div>
      </div>
    );
  }

  // Pure Super Admin without a tenant POS membership goes straight to /admin
  if (!context.membership && context.is_platform_admin) {
    return <Navigate to="/admin" replace />;
  }

  // User authenticated in Supabase Auth, but has no active business membership
  if (!context.membership || !context.membership.is_active) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="max-w-md border-destructive/40">
          <CardHeader>
            <div className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="h-5 w-5" />
              <CardTitle>Account Not Assigned</CardTitle>
            </div>
            <CardDescription>
              Your user account is authenticated, but has no active staff membership assigned yet.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Ask your business Owner or Techflow Pilot administrator to assign your account to an active business.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                className="flex-1 gap-2"
                onClick={() => queryClient.invalidateQueries({ queryKey: AUTH_CONTEXT_QUERY_KEY })}
              >
                <RefreshCw className="h-4 w-4" />
                Retry Access Check
              </Button>
              <Button
                variant="outline"
                className="flex-1"
                onClick={async () => {
                  await signOutUser();
                  useAuthStore.getState().reset();
                }}
              >
                Sign Out
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Handle suspended / inactive / pending / archived business accounts clearly
  if (
    context.business &&
    context.business.status &&
    context.business.status !== 'active'
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="max-w-md border-amber-300 dark:border-amber-800">
          <CardHeader>
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <ShieldAlert className="h-5 w-5" />
              <CardTitle className="capitalize">
                Business Account {context.business.status}
              </CardTitle>
            </div>
            <CardDescription>
              {context.business.name} is currently marked as <strong>{context.business.status}</strong>.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Operational POS access is paused while this business account is not active. Please contact Techflow Pilot support or your platform administrator.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                className="flex-1 gap-2"
                onClick={() => queryClient.invalidateQueries({ queryKey: AUTH_CONTEXT_QUERY_KEY })}
              >
                <RefreshCw className="h-4 w-4" />
                Recheck Status
              </Button>
              <Button
                variant="outline"
                className="flex-1"
                onClick={async () => {
                  await signOutUser();
                  useAuthStore.getState().reset();
                }}
              >
                Sign Out
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (requiredPermission && !hasPermission(requiredPermission)) {
    return (
      <Card className="mx-auto max-w-lg border-destructive/30">
        <CardHeader>
          <div className="flex items-center gap-2 text-destructive">
            <ShieldAlert className="h-5 w-5" />
            <CardTitle>Access Restricted</CardTitle>
          </div>
          <CardDescription>
            Your role ({context.membership.role}) does not have permission to access this module.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Required permission: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{requiredPermission}</code>.
            Contact the Owner if you need access.
          </p>
        </CardContent>
      </Card>
    );
  }

  return <Outlet />;
}

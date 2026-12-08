import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { isSupabaseConfigured } from '@/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { signOutUser } from '@/services/authService';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export function PlatformAdminRoute() {
  const location = useLocation();
  const navigate = useNavigate();
  const { session, context, isInitialized } = useAuthStore();

  if (!isInitialized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm font-medium text-muted-foreground">
            Verifying platform administrator session...
          </p>
        </div>
      </div>
    );
  }

  if (!isSupabaseConfigured || !session) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!context) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm font-medium text-muted-foreground">
            Checking Techflow Pilot Super Admin authorization...
          </p>
        </div>
      </div>
    );
  }

  if (!context.is_platform_admin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="max-w-md border-destructive/40">
          <CardHeader>
            <div className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="h-5 w-5" />
              <CardTitle>Platform Admin Access Required</CardTitle>
            </div>
            <CardDescription>
              This control plane is restricted to authorized Techflow Pilot Super Administrators.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 sm:flex-row">
            {context.membership ? (
              <Button className="flex-1" onClick={() => navigate('/')}>
                Return to POS Workspace
              </Button>
            ) : null}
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
          </CardContent>
        </Card>
      </div>
    );
  }

  return <Outlet />;
}

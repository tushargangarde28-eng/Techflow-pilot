import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Lock, Mail, Moon, ShieldCheck, Sun, Utensils } from 'lucide-react';
import { isSupabaseConfigured } from '@/supabase/client';
import { signInWithEmail } from '@/services/authService';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { SupabaseSetupBanner } from '@/components/common/SupabaseSetupBanner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid staff email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session, isInitialized } = useAuthStore();
  const { theme, toggleTheme } = useUiStore();

  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  if (isInitialized && session) {
    const redirectTo =
      (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/';
    return <Navigate to={redirectTo} replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    setAuthError(null);
    try {
      await signInWithEmail(values.email, values.password);
      navigate('/', { replace: true });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in. Check credentials.');
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col justify-center bg-background px-4 py-8 sm:px-6">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label="Toggle theme"
        className="absolute right-4 top-4 rounded-xl border bg-card p-2.5 text-muted-foreground shadow-sm hover:text-foreground"
      >
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
            <Utensils className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Hotel New Onkar</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Smart POS &amp; Management System • Nimgaon Gangarda, Ahilyanagar
          </p>
        </div>

        {!isSupabaseConfigured && <SupabaseSetupBanner />}

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-lg">Staff Sign In</CardTitle>
            <CardDescription>
              Sign in with your Owner, Manager, or Cashier account credentials.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email Address</Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="owner@hotelnewonkar.in"
                    className="pl-9"
                    disabled={!isSupabaseConfigured || isSubmitting}
                    {...register('email')}
                  />
                </div>
                {errors.email && (
                  <p className="text-xs font-medium text-destructive">{errors.email.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    className="pl-9 pr-10"
                    disabled={!isSupabaseConfigured || isSubmitting}
                    {...register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-3 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.password && (
                  <p className="text-xs font-medium text-destructive">{errors.password.message}</p>
                )}
              </div>

              {authError && (
                <div
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs font-medium text-destructive"
                >
                  {authError}
                </div>
              )}

              <Button
                type="submit"
                size="touch"
                className="w-full"
                disabled={!isSupabaseConfigured || isSubmitting}
              >
                {isSubmitting ? 'Signing in...' : 'Sign In to POS'}
              </Button>
            </form>

            <div className="mt-5 flex items-center gap-2 rounded-xl bg-secondary/60 px-3 py-2.5 text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
              <span>
                Server-enforced Row Level Security protects all billing, stock, and audit data.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

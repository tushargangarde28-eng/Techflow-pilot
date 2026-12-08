import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Capacitor } from '@capacitor/core';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Laptop,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
  Utensils,
} from 'lucide-react';
import { isSupabaseConfigured } from '@/supabase/client';
import { signInWithEmail } from '@/services/authService';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { SupabaseSetupBanner } from '@/components/common/SupabaseSetupBanner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid staff email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session, context, isInitialized } = useAuthStore();
  const { theme, toggleTheme } = useUiStore();

  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() => {
    if (Capacitor.isNativePlatform()) return true;
    if (typeof window !== 'undefined') {
      return window.matchMedia?.('(display-mode: standalone)').matches ?? false;
    }
    return false;
  });
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [installNotice, setInstallNotice] = useState<string | null>(null);

  const androidApkUrl = import.meta.env.VITE_ANDROID_APK_URL?.trim();

  useEffect(() => {
    if (isInstalled) return;
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setInstallNotice('Techflow Pilot app installed! Launch it anytime from your home screen.');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [isInstalled]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  if (isInitialized && session) {
    const fallbackRoute =
      context?.is_platform_admin && !context?.membership ? '/admin' : '/';
    const redirectTo =
      (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || fallbackRoute;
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

  const handleInstallClick = async () => {
    setInstallNotice(null);
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstallPrompt(null);
        setInstallNotice('Installing Techflow Pilot app...');
      }
      return;
    }
    setInstallGuideOpen(true);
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
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Techflow Pilot</h1>
          <p className="mt-1 text-sm text-muted-foreground">Run Your Restaurant Smarter.</p>
        </div>

        {!isSupabaseConfigured && <SupabaseSetupBanner />}

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-lg">Sign In</CardTitle>
            <CardDescription>
              Sign in with your Business Owner, Manager, Cashier, or Platform Admin credentials.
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
                    placeholder="owner@yourrestaurant.in"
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

            {/* Install / Download Application Option */}
            {!isInstalled && (
              <div className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Smartphone className="h-3.5 w-3.5 text-primary shrink-0" />
                      Install Techflow Pilot App
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Use full-screen on Android, iPhone, or Desktop POS.
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 text-xs bg-card"
                      onClick={handleInstallClick}
                    >
                      <Download className="h-3.5 w-3.5 text-primary" />
                      {installPrompt ? 'Install' : 'Install Guide'}
                    </Button>
                    {androidApkUrl && (
                      <a
                        href={androidApkUrl}
                        download
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
                      >
                        <Download className="h-3.5 w-3.5" />
                        APK
                      </a>
                    )}
                  </div>
                </div>

                {installNotice && (
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    {installNotice}
                  </p>
                )}
              </div>
            )}

            <div className="mt-4 flex items-center gap-2 rounded-xl bg-secondary/60 px-3 py-2.5 text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
              <span>
                Server-enforced Row Level Security protects all billing, stock, and audit data.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Fallback Cross-Platform Install Instructions Dialog */}
      <Dialog open={installGuideOpen} onOpenChange={setInstallGuideOpen}>
        <DialogContent className="sm:max-w-md" onClose={() => setInstallGuideOpen(false)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Download className="h-5 w-5 text-primary" />
              Install Techflow Pilot App
            </DialogTitle>
            <DialogDescription>
              Install Techflow Pilot as a standalone POS application on your device:
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <div className="rounded-xl border bg-secondary/40 p-3 space-y-1">
              <p className="font-semibold flex items-center gap-1.5 text-foreground">
                <Smartphone className="h-4 w-4 text-primary" />
                Android (Chrome)
              </p>
              <p className="text-muted-foreground">
                Tap the browser <strong>⋮ Menu</strong> (top right) and select{' '}
                <strong>Install app</strong> or <strong>Add to Home screen</strong>.
              </p>
            </div>

            <div className="rounded-xl border bg-secondary/40 p-3 space-y-1">
              <p className="font-semibold flex items-center gap-1.5 text-foreground">
                <Smartphone className="h-4 w-4 text-primary" />
                iPhone / iPad (Safari)
              </p>
              <p className="text-muted-foreground">
                Tap the <strong>Share</strong> icon in Safari and choose{' '}
                <strong>Add to Home Screen</strong>.
              </p>
            </div>

            <div className="rounded-xl border bg-secondary/40 p-3 space-y-1">
              <p className="font-semibold flex items-center gap-1.5 text-foreground">
                <Laptop className="h-4 w-4 text-primary" />
                Windows / Mac Desktop (Chrome / Edge)
              </p>
              <p className="text-muted-foreground">
                Click the <strong>Install app</strong> icon in the right side of the browser
                address bar, or open browser menu → <strong>Save and share → Install page as app</strong>.
              </p>
            </div>

            {androidApkUrl && (
              <a
                href={androidApkUrl}
                download
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
              >
                <Download className="h-4 w-4" />
                Download Android APK
              </a>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

import { AlertTriangle, Database, Terminal } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function SupabaseSetupBanner() {
  return (
    <Card className="border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <CardTitle className="text-base">Supabase Project Connection Required</CardTitle>
        </div>
        <CardDescription className="text-amber-900/80 dark:text-amber-200/80">
          Add your real Supabase project URL and publishable key to authenticate staff and connect to PostgreSQL.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs sm:text-sm text-amber-950 dark:text-amber-100">
        <div className="rounded-lg border border-amber-200 bg-white/80 p-3 dark:border-amber-900 dark:bg-slate-900/60">
          <p className="mb-1.5 flex items-center gap-1.5 font-semibold">
            <Terminal className="h-4 w-4" /> 1. Configure Environment Variables
          </p>
          <p className="text-muted-foreground">
            Copy <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">.env.example</code> to{' '}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">.env.local</code> and set:
          </p>
          <pre className="mt-2 overflow-x-auto rounded-md bg-slate-900 p-2.5 font-mono text-xs text-slate-100">
{`VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY`}
          </pre>
        </div>
        <div className="rounded-lg border border-amber-200 bg-white/80 p-3 dark:border-amber-900 dark:bg-slate-900/60">
          <p className="mb-1 flex items-center gap-1.5 font-semibold">
            <Database className="h-4 w-4" /> 2. Apply SQL Migrations & Seed Data
          </p>
          <p className="text-muted-foreground">
            Run the SQL files in <code className="font-mono text-xs">supabase/migrations/</code> and{' '}
            <code className="font-mono text-xs">supabase/seed.sql</code> in your Supabase project, then create your Owner user in Supabase Auth and link them in{' '}
            <code className="font-mono text-xs">public.business_members</code>.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

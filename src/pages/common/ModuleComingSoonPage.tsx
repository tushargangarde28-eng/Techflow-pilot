import { Clock3 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export function ModuleComingSoonPage({
  title,
  phase,
  description,
}: {
  title: string;
  phase: string;
  description: string;
}) {
  return (
    <Card className="mx-auto max-w-2xl">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Clock3 className="h-5 w-5 text-primary" />
            {title}
          </CardTitle>
          <Badge variant="outline">{phase}</Badge>
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        Database tables and Row Level Security policies for this module are already provisioned in{' '}
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">supabase/migrations/</code>.
        UI workflows and atomic RPCs for this module will be activated in <strong>{phase}</strong>.
      </CardContent>
    </Card>
  );
}

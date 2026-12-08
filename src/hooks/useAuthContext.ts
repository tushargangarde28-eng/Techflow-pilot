import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '@/supabase/client';
import { fetchMyBusinessContext } from '@/services/authService';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

export const AUTH_CONTEXT_QUERY_KEY = ['auth', 'business-context'] as const;

export function useAuthInitialization() {
  const queryClient = useQueryClient();
  const { session, activeBusinessId, setSession, setContext, setInitialized, reset } =
    useAuthStore();
  const { theme, setIsOnline } = useUiStore();

  // Sync initial theme class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Network online/offline listener
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setIsOnline]);

  // Supabase Auth session listener
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setInitialized(true);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session ?? null);
      if (!data.session) {
        setContext(null);
      }
      setInitialized(true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
      if (!nextSession) {
        reset();
        queryClient.removeQueries({ queryKey: AUTH_CONTEXT_QUERY_KEY });
      } else {
        queryClient.invalidateQueries({ queryKey: AUTH_CONTEXT_QUERY_KEY });
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [queryClient, reset, setContext, setInitialized, setSession]);

  const contextQuery = useQuery({
    queryKey: [...AUTH_CONTEXT_QUERY_KEY, session?.user?.id, activeBusinessId],
    queryFn: () => fetchMyBusinessContext(activeBusinessId),
    enabled: isSupabaseConfigured && Boolean(session?.user?.id),
    staleTime: 60_000,
    retry: 1,
  });

  useEffect(() => {
    if (contextQuery.data !== undefined) {
      setContext(contextQuery.data);
    }
  }, [contextQuery.data, setContext]);

  // Keep browser tab title reflecting active tenant business or Techflow Pilot platform
  useEffect(() => {
    const bizName = contextQuery.data?.business?.name;
    document.title = bizName
      ? `${bizName} – Techflow Pilot`
      : 'Techflow Pilot – Run Your Restaurant Smarter';
  }, [contextQuery.data?.business?.name]);

  return {
    session,
    contextQuery,
  };
}

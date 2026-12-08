import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';
import type { AppRole, BusinessContext, PermissionKey } from '@/types/pos';

interface AuthState {
  session: Session | null;
  context: BusinessContext | null;
  activeBusinessId: string | null;
  isInitialized: boolean;
  setSession: (session: Session | null) => void;
  setContext: (context: BusinessContext | null) => void;
  setActiveBusinessId: (businessId: string | null) => void;
  setInitialized: (initialized: boolean) => void;
  reset: () => void;
  getRole: () => AppRole | null;
  isPlatformAdmin: () => boolean;
  hasPermission: (key: PermissionKey) => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  context: null,
  activeBusinessId: null,
  isInitialized: false,
  setSession: (session) => set({ session }),
  setContext: (context) => set({ context }),
  setActiveBusinessId: (activeBusinessId) => set({ activeBusinessId }),
  setInitialized: (isInitialized) => set({ isInitialized }),
  reset: () => set({ session: null, context: null, activeBusinessId: null, isInitialized: true }),
  getRole: () => get().context?.membership?.role ?? null,
  isPlatformAdmin: () => Boolean(get().context?.is_platform_admin),
  hasPermission: (key) => {
    const ctx = get().context;
    if (!ctx?.membership?.is_active) return false;
    if (ctx.business && ctx.business.status !== 'active' && !ctx.business.is_active) return false;
    if (ctx.membership.role === 'owner') return true;
    return Boolean(ctx.permissions?.[key]);
  },
}));

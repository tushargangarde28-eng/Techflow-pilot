import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark';

interface UiState {
  theme: ThemeMode;
  sidebarCollapsed: boolean;
  isOnline: boolean;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  toggleSidebar: () => void;
  setIsOnline: (online: boolean) => void;
}

const getInitialTheme = (): ThemeMode => {
  if (typeof window === 'undefined') return 'light';
  const saved = window.localStorage.getItem('hno_ui_theme');
  return saved === 'dark' ? 'dark' : 'light';
};

export const useUiStore = create<UiState>((set) => ({
  theme: getInitialTheme(),
  sidebarCollapsed: false,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  setTheme: (theme) => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('hno_ui_theme', theme);
    }
    set({ theme });
  },
  toggleTheme: () =>
    set((state) => {
      const next: ThemeMode = state.theme === 'light' ? 'dark' : 'light';
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next === 'dark');
      }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('hno_ui_theme', next);
      }
      return { theme: next };
    }),
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setIsOnline: (isOnline) => set({ isOnline }),
}));

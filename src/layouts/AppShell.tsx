import { useIsMobile } from '@/hooks/useMediaQuery';
import { DesktopLayout } from '@/layouts/DesktopLayout';
import { MobileLayout } from '@/layouts/MobileLayout';

export function AppShell() {
  const isMobile = useIsMobile();
  return isMobile ? <MobileLayout /> : <DesktopLayout />;
}

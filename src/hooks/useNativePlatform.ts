import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { Network } from '@capacitor/network';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useUiStore } from '@/stores/uiStore';

export function useNativePlatform() {
  const setIsOnline = useUiStore((s) => s.setIsOnline);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    StatusBar.setBackgroundColor({ color: '#0F2942' }).catch(() => undefined);
    StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);

    Network.getStatus()
      .then((status) => setIsOnline(status.connected))
      .catch(() => undefined);

    const listenerPromise = Network.addListener('networkStatusChange', (status) => {
      setIsOnline(status.connected);
    });

    return () => {
      listenerPromise.then((handle) => handle.remove()).catch(() => undefined);
    };
  }, [setIsOnline]);
}

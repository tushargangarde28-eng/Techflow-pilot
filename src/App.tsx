import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthInitialization } from '@/hooks/useAuthContext';
import { useNativePlatform } from '@/hooks/useNativePlatform';
import { AppRouter } from '@/routes/AppRouter';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function AppBootstrap() {
  useAuthInitialization();
  useNativePlatform();
  return <AppRouter />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppBootstrap />
    </QueryClientProvider>
  );
}

export default App;

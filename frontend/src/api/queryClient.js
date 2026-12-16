import { QueryClient } from '@tanstack/react-query';

// Errors a retry cannot fix: let them surface at once.
const NO_RETRY = new Set([400, 401, 403, 404, 409, 422]);

export const createQueryClient = () => new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (count, error) => count < 2 && !NO_RETRY.has(error?.response?.status),
      refetchOnWindowFocus: true,
    },
    mutations: { retry: false },
  },
});

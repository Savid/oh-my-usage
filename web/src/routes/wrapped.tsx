import { createFileRoute } from '@tanstack/react-router';
import { WrappedPage } from '@/pages/wrapped/WrappedPage';
export const Route = createFileRoute('/wrapped')({
  component: WrappedPage,
  head: () => ({ meta: [{ title: 'omp Wrapped | oh-my-usage' }] }),
});

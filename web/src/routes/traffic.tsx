import type { JSX } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { isGroupBy, type GroupBy } from '@/lib/breakdown';
import { isMetric, type Metric } from '@/lib/metrics';
import { TrafficPage } from '@/pages/traffic/TrafficPage';

function Traffic(): JSX.Element {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <TrafficPage
      metric={search.metric}
      onMetric={metric => void navigate({ search: { ...search, metric }, replace: true })}
      by={search.by}
      onBy={by => void navigate({ search: { ...search, by }, replace: true })}
    />
  );
}

export const Route = createFileRoute('/traffic')({
  // What the charts show and how the traffic is broken down travel in the
  // link, so the homepage's choices open here.
  validateSearch: (search: Record<string, unknown>): { metric?: Metric; by?: GroupBy } => ({
    ...(isMetric(search.metric) ? { metric: search.metric } : {}),
    ...(isGroupBy(search.by) ? { by: search.by } : {}),
  }),
  component: Traffic,
  head: () => ({ meta: [{ title: 'Traffic | oh-my-usage' }] }),
});

import type { JSX } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { SessionPage } from '@/pages/sessions/SessionPage';

function Session(): JSX.Element {
  const { source, sessionId } = Route.useParams();

  return <SessionPage source={source} sessionId={sessionId} />;
}

export const Route = createFileRoute('/sessions/$source/$sessionId')({
  component: Session,
  head: () => ({ meta: [{ title: 'Session | oh-my-usage' }] }),
});

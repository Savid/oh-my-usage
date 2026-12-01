import type { JSX } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { ThreadPage } from '@/pages/threads/ThreadPage';

function Thread(): JSX.Element {
  const { source, threadId } = Route.useParams();

  return <ThreadPage source={source} threadId={threadId} />;
}

export const Route = createFileRoute('/threads/$source/$threadId')({
  component: Thread,
  head: () => ({ meta: [{ title: 'Thread | oh-my-usage' }] }),
});

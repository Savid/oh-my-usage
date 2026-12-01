import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, server, within } from '@/test-utils';
import { threadHandlers } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { ThreadPage } from './ThreadPage';

const THREAD = 'T-01a22ffc-571c-7628-8229-fd8109e1a25f';

describe('ThreadPage', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens on the thread, what it cost and how often it started over, then its requests', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_MS);
    server.use(threadHandlers.ok);
    render(<ThreadPage source="amp" threadId={THREAD} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Thread' })).toBeInTheDocument();
    expect(await screen.findByText('$96.40')).toBeInTheDocument();
    expect(screen.getByText(THREAD)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Amp' })).toHaveAttribute(
      'href',
      `https://ampcode.com/threads/${THREAD}`
    );
    expect(screen.getByText(/^claude-opus-5 · amp on omp-key-proxy · from /)).toHaveTextContent(/last 40 s ago$/);
    expect(
      screen.getByText('Started over 2 times. On Anthropic each restart writes the whole history to the cache again.')
    ).toBeInTheDocument();

    // The fixture holds 5 of the thread's 412 requests; the daemon flagged the two restarts among them.
    const requests = within(screen.getByRole('region', { name: 'Requests' }));
    expect(requests.getByText('newest 5 of 412')).toBeInTheDocument();
    expect(requests.getAllByText('started over')).toHaveLength(2);
    expect(requests.getAllByText('▲')).toHaveLength(2);
  });

  it('keeps the thread and says so when oh-my-usage stops answering', async () => {
    server.use(threadHandlers.ok);
    const { client } = render(<ThreadPage source="amp" threadId={THREAD} />);
    expect(await screen.findByText('$96.40')).toBeInTheDocument();

    server.use(threadHandlers.down);
    await client.refetchQueries();

    expect(await screen.findByText('Lost contact with oh-my-usage')).toBeInTheDocument();
    expect(screen.getByText('$96.40')).toBeInTheDocument();
  });

  it('says plainly when no request of the thread is stored', async () => {
    server.use(threadHandlers.missing);
    render(<ThreadPage source="amp" threadId="T-gone" />);

    expect(await screen.findByText(/^No request of this thread is stored/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See the threads on the Traffic page.' })).toHaveAttribute(
      'href',
      '/traffic'
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says it is loading, and when oh-my-usage did not answer', async () => {
    server.use(threadHandlers.pending);
    const { unmount } = render(<ThreadPage source="amp" threadId={THREAD} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the thread…');
    unmount();

    server.use(threadHandlers.down);
    render(<ThreadPage source="amp" threadId={THREAD} />);
    expect(await screen.findByText('Could not load the thread')).toBeInTheDocument();
  });
});

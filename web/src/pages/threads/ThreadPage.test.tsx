import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, server, within } from '@/test-utils';
import { threadHandlers } from '@/test-utils/handlers';
import { NOW_MS } from '@/test-utils/time';
import { ThreadPage } from './ThreadPage';

const THREAD = 'T-01a22ffc-571c-7628-8229-fd8109e1a25f';

describe('ThreadPage', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens on the thread, what it cost and how large it grew, beside its requests drawn', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_MS);
    server.use(threadHandlers.long);
    render(<ThreadPage source="amp" threadId={THREAD} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Thread' })).toBeInTheDocument();
    // The figure, and the chip that draws the cost so far.
    expect(await screen.findAllByText('$30.36')).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 2, name: THREAD })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open in Amp/ })).toHaveAttribute(
      'href',
      `https://ampcode.com/threads/${THREAD}`
    );
    expect(
      screen.getByText('Started over 2 times. On Anthropic each restart writes the whole history to the cache again.')
    ).toBeInTheDocument();

    const usage = within(screen.getByRole('region', { name: 'Usage · per request' }));
    expect(usage.getByRole('img', { name: /^Context of each request/ })).toBeInTheDocument();
    fireEvent.click(usage.getByRole('button', { name: /^Spent/ }));
    expect(usage.getByRole('img', { name: 'Cost so far at API prices' })).toBeInTheDocument();

    expect(within(screen.getByRole('region', { name: 'Cache' })).getByText('97%')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Biggest misses' })).getAllByRole('listitem')).toHaveLength(3);
  });

  it('lists the newest requests first, all on request, or only the misses', async () => {
    server.use(threadHandlers.long);
    render(<ThreadPage source="amp" threadId={THREAD} />);

    const requests = within(await screen.findByRole('region', { name: 'Requests, newest first' }));
    // A header and the newest thirty.
    expect(requests.getAllByRole('row')).toHaveLength(31);
    expect(requests.getAllByRole('row')[1]).toHaveAttribute('title', 'req-140');

    fireEvent.click(requests.getByRole('button', { name: 'Show all 140' }));
    expect(requests.getAllByRole('row')).toHaveLength(141);

    fireEvent.click(requests.getByRole('button', { name: 'Misses 3' }));
    expect(
      requests
        .getAllByRole('row')
        .slice(1)
        .map(row => row.getAttribute('title'))
    ).toEqual(['req-121', 'req-096', 'req-048']);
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

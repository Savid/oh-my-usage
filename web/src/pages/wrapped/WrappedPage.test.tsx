import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen, server } from '@/test-utils';
import { wrappedHandlers, wrappedFixture } from '@/test-utils/handlers';
import { buildCards } from './cards';
import { cardImage } from './card-svg';
import { WrappedPage } from './WrappedPage';
describe('Wrapped', () => {
  it('navigates the year with the keyboard and preserves the starred selection', async () => {
    server.use(wrappedHandlers.ok);
    render(<WrappedPage />);
    expect(await screen.findByText('omp crew presents')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 's' });
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByText('Time & devotion')).toBeInTheDocument();
    expect(screen.getByText('g save 1 as gif')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Previous card' }));
    expect(screen.getByText('s ★ unstar')).toBeInTheDocument();
  });
  it('distinguishes loading, empty history and errors', async () => {
    server.use(wrappedHandlers.empty);
    const view = render(<WrappedPage />);
    expect(screen.getByRole('status')).toHaveTextContent('Wrapping up');
    expect(await screen.findByText(/No recorded gateway/)).toBeInTheDocument();
    view.unmount();
    server.use(wrappedHandlers.down);
    render(<WrappedPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load Wrapped');
  });
  it('leaves gaps in the calendar, counts the longest run and uses all input for the cache share', () => {
    const cards = buildCards(wrappedFixture);
    expect(cards.find(c => c.id === 'streak')?.hero).toBe('3');
    expect(cards.find(c => c.id === 'cache')?.hero).toBe('80%');
    expect(cards.find(c => c.id === 'hour')?.hero).toBe('21:00');
    expect(cards.find(c => c.id === 'receipt')?.hero).toBe('$300.00');
  });
  it('removes client names from the entire share deck and escapes labels in the artwork', () => {
    const report = { ...wrappedFixture, clients: [{ name: '<private-client>&', counts: wrappedFixture.counts }] };
    const card = buildCards(report).find(c => c.id === 'clients')!;
    expect(decodeURIComponent(cardImage(card, 1500))).toContain('&lt;private-client&gt;&amp;');
    expect(JSON.stringify(buildCards(report, true))).not.toContain('private-client');
  });
});

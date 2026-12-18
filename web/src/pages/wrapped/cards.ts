import type { Wrapped, WrappedGroup } from '@/api';
import type { WrappedCard, WrappedVisual, WrappedCategory } from './deck';

const num = (n: number): string => n.toLocaleString('en-US');
const compact = (n: number): string => n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const percent = (n: number): string => n.toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 1 });
const money = (n: number): string => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const monthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const hour = (n: number): string => String(n).padStart(2, '0') + ':00';
const peak = (values: number[]): number => values.indexOf(Math.max(...values));
function bars(values: number[], labels: string[]): WrappedVisual {
  const i = peak(values);
  return { kind: 'bars', values, labels, hot: [i], peak: compact(values[i]!) };
}
function meters(groups: WrappedGroup[], total: number): WrappedVisual {
  return {
    kind: 'meters',
    rows: groups.slice(0, 6).map(({ name, counts }) => ({
      label: name || 'Unspecified',
      value: counts.requests / total,
      text: percent(counts.requests / total),
    })),
  };
}
function ring(value: number, caption: string): WrappedVisual {
  return { kind: 'ring', value, label: percent(value), caption };
}
function streak(days: number[]): { length: number; end: number } {
  let best = 0,
    end = 0,
    run = 0;
  days.forEach((n, i) => {
    run = n > 0 ? run + 1 : 0;
    if (run > best) {
      best = run;
      end = i;
    }
  });
  return { length: best, end };
}

/** Build a frozen deck from the observed calendar, using aggregate data only.
 * Share mode substitutes labels before any card text or chart is built. */
export function buildCards(r: Wrapped, share = false): WrappedCard[] {
  const { year, days, hours, counts: c } = r;
  if (!c.requests) return [];
  const active = days.filter(Boolean).length;
  const first = days.findIndex(Boolean),
    last = days.findLastIndex(Boolean);
  const date = (day: number): Date => new Date(Date.UTC(year, 0, day + 1));
  const label = (day: number): string =>
    date(day).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  const coverage = 'Recorded requests · ' + label(first) + ' – ' + label(last) + ', ' + year;
  const range = streak(days);
  const start = range.end - range.length + 1;
  const models = r.models.filter(g => g.name);
  const clients = r.clients.map((g, i) => ({
    ...g,
    name: share ? 'Client ' + (i + 1) : g.name.replace(/^key:/, '') || 'Unspecified',
  }));
  const cards: WrappedCard[] = [];
  function add(
    category: WrappedCategory,
    id: string,
    kicker: string,
    hero: string,
    unit: string,
    copy: string,
    visual: WrappedVisual,
    foot?: string
  ): void {
    cards.push({ id, category, kicker, hero, unit, copy, visual, foot, ord: '' });
  }
  add(
    'intro',
    'intro',
    'omp crew presents',
    String(year),
    'omp Wrapped ' + year,
    num(active) +
      ' active ' +
      (active === 1 ? 'day' : 'days') +
      '. ' +
      num(c.requests) +
      (c.requests === 1 ? ' request.' : ' requests.') +
      ' One gateway. Here’s your year.',
    {
      kind: 'stars',
      scroller:
        '*** omp Wrapped ' +
        year +
        ' *** ' +
        num(c.requests) +
        ' requests · ' +
        models.length +
        ' models *** greetz to every subagent who never complained *** press → to start ***',
    },
    coverage
  );
  const months = monthNames.map(() => 0);
  const weekdays = Array<number>(7).fill(0);
  days.forEach((n, i) => {
    const d = date(i);
    months[d.getUTCMonth()]! += n;
    weekdays[d.getUTCDay()]! += n;
  });
  const month = peak(months),
    busy = peak(hours),
    day = peak(days);
  const week = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  add(
    'time',
    'days',
    'Time & devotion',
    num(active),
    'active days',
    'Your busiest day was ' + label(day) + ', with ' + num(days[day]!) + ' requests.',
    ring(active / days.length, 'of the calendar year'),
    coverage
  );
  add(
    'time',
    'streak',
    'The streak',
    num(range.length),
    range.length === 1 ? 'day' : 'days in a row',
    'Your longest run of recorded activity stretched from ' + label(start) + ' to ' + label(range.end) + '.',
    {
      kind: 'grid',
      rows: 7,
      cells: days.map((n, i) => (i >= start && i <= range.end ? 2 : n ? 1 : 0)),
      legend: ['Streak', 'Active', 'No record'],
    },
    'January to December · one column per week'
  );
  add(
    'time',
    'month',
    'Your biggest month',
    monthNames[month]!,
    '',
    num(months[month]!) + ' requests went through the gateway that month.',
    bars(
      months,
      monthNames.map(s => s.slice(0, 3))
    )
  );
  add(
    'time',
    'week',
    'Your weekly rhythm',
    week[peak(weekdays)]!,
    'busiest weekday',
    num(Math.max(...weekdays)) + ' requests fell on this day of the week.',
    bars(weekdays, week)
  );
  add(
    'time',
    'hour',
    'Your hour',
    hour(busy),
    'peak hour',
    num(hours[busy]!) +
      ' requests finished between ' +
      hour(busy) +
      ' and ' +
      hour((busy + 1) % 24) +
      ' in your local time.',
    bars(
      hours,
      hours.map((_, i) => (i % 3 ? '' : String(i)))
    )
  );
  const input = c.inputTokens + c.cacheWriteTokens + c.cacheReadTokens;
  const tokens = input + c.outputTokens;
  add(
    'voice',
    'requests',
    'You kept it busy',
    num(c.requests),
    'gateway requests',
    'A single prompt can lead to many calls. On active days you averaged ' + num(Math.round(c.requests / active)) + '.',
    { kind: 'line', values: months.map(n => n || null), labels: monthNames.map(s => s.slice(0, 3)) },
    'Requests per active month'
  );
  if (tokens)
    add(
      'voice',
      'tokens',
      'You wrote a library',
      compact(tokens),
      'tokens processed',
      num(c.outputTokens) + ' tokens came back. The rest were input, including cached context.',
      {
        kind: 'summary',
        rows: [
          { label: 'Fresh input', value: num(c.inputTokens) },
          { label: 'Cache writes', value: num(c.cacheWriteTokens) },
          { label: 'Cache reads', value: num(c.cacheReadTokens) },
          { label: 'Output', value: num(c.outputTokens) },
        ],
      }
    );
  if (c.outputTokens)
    add(
      'voice',
      'output',
      'In reply',
      compact(c.outputTokens),
      'output tokens',
      'An average of ' + num(Math.round(c.outputTokens / c.requests)) + ' output tokens per request.',
      {
        kind: 'books',
        count: Math.min(18, Math.ceil(c.outputTokens / Math.ceil(c.outputTokens / 18))),
        caption: 'Each spine represents up to ' + compact(Math.ceil(c.outputTokens / 18)) + ' output tokens.',
      }
    );
  const top = models[0];
  if (top) {
    add(
      'models',
      'favorite',
      'Ride or die',
      num(top.counts.requests),
      top.name,
      percent(top.counts.requests / c.requests) + ' of all your gateway requests went to this model.',
      meters(models, c.requests),
      'Top models by share of requests'
    );
    add(
      'models',
      'models',
      'The explorer',
      num(models.length),
      models.length === 1 ? 'model' : 'different models',
      'You used ' + r.providers.filter(p => p.name).length + ' named providers. Here’s how the requests split.',
      meters(r.providers, c.requests),
      'Top providers by share of requests'
    );
  }
  const prices = r.providers.toSorted((a, b) => b.counts.costUsd - a.counts.costUsd);
  const charges = prices
    .slice(0, 5)
    .map(g => ({ label: (g.name || 'Unspecified').slice(0, 24), value: money(g.counts.costUsd) }));
  if (prices.length > 5)
    charges.push({ label: 'Others', value: money(prices.slice(5).reduce((n, p) => n + p.counts.costUsd, 0)) });
  add(
    'models',
    'receipt',
    'The receipt',
    money(c.costUsd),
    'at API prices',
    'What the recorded tokens would cost at published rates. Subscription fees are separate.',
    {
      kind: 'receipt',
      title: 'OMP GATEWAY · ' + year,
      lines: charges,
      total: { label: 'Estimated USD', value: money(c.costUsd) },
      note: 'For comparison only · no payment due',
    }
  );
  if (input)
    add(
      'agent',
      'cache',
      'The memory game',
      percent(c.cacheReadTokens / input),
      'of input read from cache',
      num(c.cacheReadTokens) + ' tokens came from previously cached context.',
      ring(c.cacheReadTokens / input, 'cache reads')
    );
  if (r.peakContext)
    add(
      'agent',
      'context',
      'Your deepest read',
      compact(r.peakContext),
      'input tokens in one call',
      'The largest context you sent, counting both fresh and cached input.',
      {
        kind: 'summary',
        rows: [
          { label: 'Peak', value: num(r.peakContext) },
          { label: 'Mean', value: num(Math.round(input / c.requests)) },
        ],
      }
    );
  if (r.toolCalls)
    add(
      'agent',
      'tools',
      'The agent at work',
      num(r.toolCalls),
      'tool-use responses',
      'The model stopped to ask for tools on ' + percent(r.toolCalls / c.requests) + ' of your requests.',
      ring(r.toolCalls / c.requests, 'tool use')
    );
  if (r.sessions) {
    add(
      'projects',
      'sessions',
      'Your conversations',
      num(r.sessions),
      'named sessions',
      'These are the conversations your clients identified. Calls without a thread ID only count towards the gateway totals.',
      {
        kind: 'summary',
        rows: [
          { label: 'Sessions', value: num(r.sessions) },
          { label: 'Longest', value: num(r.longest) + ' calls' },
        ],
      }
    );
    add(
      'projects',
      'marathon',
      'Your marathon',
      num(r.longest),
      'requests in one session',
      'Your busiest named conversation accounted for ' + percent(r.longest / c.requests) + ' of your calls.',
      ring(r.longest / c.requests, 'of all requests')
    );
  }
  if (clients.length)
    add(
      'projects',
      'clients',
      'Your crew',
      num(clients.length),
      clients.length === 1 ? 'client' : 'clients',
      (clients[0]?.name ?? '') + ' sent the most requests. Here’s how the gateway traffic split.',
      meters(clients, c.requests),
      'Top clients by share of requests'
    );
  add(
    'outro',
    'outro',
    'omp Wrapped ' + year,
    'GG',
    'that’s a wrap',
    'Thanks for building with omp. See you in ' + (year + 1) + '.',
    {
      kind: 'summary',
      rows: [
        { label: 'Active days', value: num(active) },
        { label: 'Requests', value: num(c.requests) },
        { label: 'Tokens', value: compact(tokens) },
        { label: 'Top model', value: top?.name || '—' },
        { label: 'Streak', value: num(range.length) + (range.length === 1 ? ' day' : ' days') },
        { label: 'API value', value: money(c.costUsd) },
      ],
    },
    coverage
  );
  return cards.map(card => {
    if (card.category === 'intro' || card.category === 'outro') return card;
    const group = cards.filter(item => item.category === card.category);
    return { ...card, ord: group.indexOf(card) + 1 + '/' + group.length };
  });
}

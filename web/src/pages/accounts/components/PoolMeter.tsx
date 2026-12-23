import type { JSX } from 'react';
import clsx from 'clsx';
import type { PoolForecast } from '@/api';
import { ProviderIcon } from '@/components/Data/ProviderIcon';
import { providerName, type LimitSeverity } from '@/lib/accounts';
import { formatPercent, formatShort } from '@/lib/format';
import { providerTone } from '@/lib/providerTones';
import type { PoolMeterProps } from './PoolMeter.types';

const figureClasses: Record<LimitSeverity, string> = {
  normal: 'text-foreground',
  warn: 'text-warn',
  danger: 'text-danger',
};

// A mark and a word go with the colour, so the state never rests on colour alone.
const severityMarks: Record<LimitSeverity, string | undefined> = { normal: undefined, warn: '▲', danger: '■' };
const severityWords: Record<LimitSeverity, string> = {
  normal: 'used',
  warn: 'used, near limit',
  danger: 'used, spent',
};

/** At or under this share wasted, a pool is on pace and says so quietly. */
const ON_PACE = 0.05;

/** At or over this share wasted, the waste is worth a word and a mark: capacity paid for and not used. */
const MUCH = 0.4;

/** A pool's verdict: a few words, its tone, and the whole sentence. */
interface Verdict {
  short: string;
  tone: 'quiet' | 'flag' | 'warn';
  said: string;
}

const verdictClasses: Record<Verdict['tone'], string> = {
  quiet: 'text-muted',
  flag: 'font-semibold text-warn',
  warn: 'font-semibold text-warn',
};

/** About a share, for a forecast: `~30%`. */
function about(share: number): string {
  return `~${formatPercent(share)}`;
}

/**
 * Whether a pool lasts, in a few words: `▲ out in 2d 8h` when no seat would
 * have capacity left before resets bring it back; `▲ may run out` when only
 * busy demand runs it dry; else how much capacity resets unused, `on pace`
 * when next to none, `~30% wasted`, and `▼ ~60% wasted` when much.
 */
function verdictOf(forecast: PoolForecast, now: number): Verdict {
  // A run-out already past is an old forecast, not a verdict.
  const runOutAt = forecast.runOutAt && Date.parse(forecast.runOutAt) > now ? forecast.runOutAt : undefined;
  const mayRunOutAt = forecast.mayRunOutAt && Date.parse(forecast.mayRunOutAt) > now ? forecast.mayRunOutAt : undefined;
  if (runOutAt) {
    const within = formatShort(Date.parse(runOutAt) - now);
    return {
      short: `▲ out in ${within}`,
      tone: 'warn',
      said: `At this pace every seat is spent in ${within}, before resets bring capacity back.`,
    };
  }

  const { p10, p50, p90 } = forecast.wasted;
  const range = `${formatPercent(p10)}–${formatPercent(p90)} likely to go unused before resets.`;
  if (mayRunOutAt) {
    const within = formatShort(Date.parse(mayRunOutAt) - now);
    return {
      short: '▲ may run out',
      tone: 'warn',
      said: `It may run out in ${within} if demand runs high; ${range}`,
    };
  }
  if (p50 <= ON_PACE) return { short: 'on pace', tone: 'quiet', said: `On pace: ${range}` };
  if (p50 >= MUCH) return { short: `▼ ${about(p50)} wasted`, tone: 'flag', said: `Much capacity unused: ${range}` };
  return { short: `${about(p50)} wasted`, tone: 'quiet', said: range };
}

/**
 * One line of the totals, one glance each: the provider, how much of its main
 * window is used across its accounts (a meter in its colour and a figure),
 * and one short verdict on whether it lasts, from the server's simulation of
 * the pool. With a forecast the meter runs on, faint, to where the pool will
 * stand when capacity first comes back, to its end in the warning colour when
 * it runs out. The window, the seats, the next reset and the waste's range
 * are in the line's name and on hover.
 */
export function PoolMeter({ pool, now, forecast }: PoolMeterProps): JSX.Element {
  const { severity } = pool;
  const tone = providerTone(pool.provider);
  const reset = pool.nextReset ? formatShort(Date.parse(pool.nextReset) - now) : undefined;
  const mark = severityMarks[severity];
  const used = Math.min(1, pool.usedFraction);
  const verdict = forecast && verdictOf(forecast, now);
  // What was left out is said, so the verdict is not taken for the whole pool's.
  const partial =
    forecast && forecast.seatsLeftOut > 0
      ? ` Forecast from ${forecast.seats} of ${forecast.seats + forecast.seatsLeftOut} seats: the rest have old usage or too little history.`
      : '';
  const runsOut = verdict?.short.startsWith('▲ out') ?? false;
  const ahead = forecast && (runsOut ? 1 : Math.max(used, Math.min(1, forecast.ahead)));
  const name = providerName(pool.provider);
  // The window, the seats and the next reset: heard after the name, and on hover.
  const details = [
    pool.label,
    pool.seats > 1 ? `${pool.seats} seats` : undefined,
    reset ? `${pool.staggered ? 'next reset' : 'resets'} in ${reset}` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  const about = `${name} ${details}`;

  return (
    <li
      data-testid="pool"
      title={verdict ? `${about}. ${verdict.said}${partial}` : about}
      data-severity={severity}
      className="flex min-w-0 items-center gap-2 sm:gap-3"
    >
      <span className="flex w-28 min-w-0 shrink-0 items-center gap-2 sm:w-36">
        <ProviderIcon provider={pool.provider} decorative size="md" />
        <span className="truncate text-caption font-semibold tracking-caps uppercase">{name}</span>
        <span className="sr-only"> {details}</span>
      </span>

      {/* The filled part is what is used, in the provider's colour; the figure beside it carries the state.
          The forecast runs on from it, faint. */}
      <span className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-sm">
        <svg aria-hidden="true" viewBox="0 0 100 1" preserveAspectRatio="none" className="block size-full">
          <rect width="100" height="1" className={tone.track} />
          {ahead !== undefined && ahead > used && (
            <rect
              data-testid="pool-forecast"
              x={used * 100}
              width={(ahead - used) * 100}
              height="1"
              fillOpacity={runsOut ? 0.6 : 0.4}
              className={runsOut ? 'fill-warn' : tone.fill}
            />
          )}
          <rect width={used * 100} height="1" className={tone.fill} />
        </svg>
      </span>

      <span
        className={clsx(
          'flex w-12 shrink-0 items-baseline justify-end gap-1 text-title font-semibold tabular-nums sm:w-14',
          figureClasses[severity]
        )}
      >
        {mark && (
          <span aria-hidden="true" className="text-caption">
            {mark}
          </span>
        )}
        {formatPercent(pool.usedFraction)}
        <span className="sr-only">{severityWords[severity]}</span>
      </span>

      <span className="w-24 shrink-0 truncate text-right text-micro tabular-nums sm:w-28">
        {verdict && (
          <span data-testid="verdict" className={verdictClasses[verdict.tone]}>
            <span aria-hidden="true">{verdict.short}</span>
            <span className="sr-only">
              {verdict.said}
              {partial}
            </span>
          </span>
        )}
      </span>
    </li>
  );
}

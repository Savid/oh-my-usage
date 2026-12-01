import type { JSX } from 'react';
import clsx from 'clsx';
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

/**
 * One line of the totals: how much of a provider's main window is used across
 * all its accounts, as a figure and a meter in its colour, and how long until
 * it resets. With a forecast, the meter runs on, faint, to where the pool
 * will stand when capacity first comes back, and a few words under it say
 * so (`→ 81%`), or, when every seat is spent before then, when it runs dry
 * (`▲ dry in 2d`, in the warning colour, the meter run on to its end).
 * Lines stack so their figures fall in columns.
 */
export function PoolMeter({ pool, now, forecast }: PoolMeterProps): JSX.Element {
  const { severity } = pool;
  const tone = providerTone(pool.provider);
  const reset = pool.nextReset ? formatShort(Date.parse(pool.nextReset) - now) : undefined;
  const mark = severityMarks[severity];
  const used = Math.min(1, pool.usedFraction);
  const ahead = forecast && (forecast.dryAt !== undefined ? 1 : Math.max(used, Math.min(1, forecast.atReset)));
  const until = forecast ? formatShort(forecast.nextReset - now) : undefined;

  return (
    <li
      aria-label={`${providerName(pool.provider)} ${pool.label}`}
      data-severity={severity}
      className="flex min-w-0 items-center gap-2 sm:gap-3"
    >
      <div className="flex w-32 min-w-0 shrink-0 items-center gap-2 sm:w-40">
        <ProviderIcon provider={pool.provider} decorative size="md" />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-caption font-semibold tracking-caps uppercase">
            {providerName(pool.provider)}
          </span>
          <span className="truncate text-micro text-muted">
            {pool.label}
            {pool.seats > 1 && ` · ${pool.seats} seats`}
          </span>
        </div>
      </div>

      {/* The filled part is what is used, in the provider's colour; the figure beside it carries the state.
          The forecast runs on from it, faint, with its words just under it, so the line keeps its height. */}
      <div className="relative min-w-8 flex-1">
        <div className="h-1.5 overflow-hidden rounded-sm">
          <svg aria-hidden="true" viewBox="0 0 100 1" preserveAspectRatio="none" className="block size-full">
            <rect width="100" height="1" className={tone.track} />
            {ahead !== undefined && ahead > used && (
              <rect
                data-testid="pool-forecast"
                x={used * 100}
                width={(ahead - used) * 100}
                height="1"
                fillOpacity={forecast?.dryAt === undefined ? 0.4 : 0.6}
                className={forecast?.dryAt === undefined ? tone.fill : 'fill-warn'}
              />
            )}
            <rect width={used * 100} height="1" className={tone.fill} />
          </svg>
        </div>
        <span className="absolute inset-x-0 top-full mt-0.5 truncate text-right text-micro tabular-nums">
          {forecast &&
            (forecast.dryAt !== undefined ? (
              <span className="text-warn">
                <span aria-hidden="true">▲ dry in {formatShort(forecast.dryAt - now)}</span>
                <span className="sr-only">
                  At this pace every seat is spent in {formatShort(forecast.dryAt - now)}, before capacity comes back in{' '}
                  {until}
                </span>
              </span>
            ) : (
              <span className="text-muted">
                <span aria-hidden="true">
                  → <span className="font-semibold text-foreground">{formatPercent(forecast.atReset)}</span>
                </span>
                <span className="sr-only">
                  At this pace {formatPercent(forecast.atReset)} used when capacity comes back in {until}
                </span>
              </span>
            ))}
        </span>
      </div>

      <span
        className={clsx(
          'flex w-14 shrink-0 items-baseline justify-end gap-1 text-title font-semibold tabular-nums sm:w-16',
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

      <span className="w-16 shrink-0 text-right text-micro whitespace-nowrap text-muted tabular-nums sm:w-20">
        {reset && (
          <>
            {pool.staggered ? 'next ' : 'in '}
            <span className="text-caption font-semibold text-foreground">{reset}</span>
          </>
        )}
      </span>
    </li>
  );
}

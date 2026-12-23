import type { JSX } from 'react';
import { Link } from '@tanstack/react-router';
import { ProviderIcon } from '@/components/Data/ProviderIcon';
import { Panel } from '@/components/Layout/Panel';
import { accountTitle } from '@/lib/accounts';
import { formatShort } from '@/lib/format';
import { planAge, plannedResets } from '@/lib/resetPlan';
import type { PlannedResetsProps } from './PlannedResets.types';

/**
 * The saved resets the gateway plans to spend across the fleet, one line each,
 * the one it must spend soonest first: by when at the latest, whose, and what
 * comes before it. Nothing when it plans none.
 */
export function PlannedResets({ accounts, now }: PlannedResetsProps): JSX.Element | null {
  const entries = plannedResets(accounts, now);
  if (entries.length === 0) return null;

  const old = planAge(accounts, now);

  return (
    <Panel
      title="Planned resets"
      count={entries.length}
      aside={
        old === undefined ? (
          'soonest first'
        ) : (
          <span className="text-warn">
            <span aria-hidden="true">▲ </span>plan {formatShort(old)} old
          </span>
        )
      }
    >
      <ol className="flex flex-col divide-y divide-border">
        {entries.map(({ account, line, when }) => (
          <li key={account.id} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 px-4 py-2 text-caption">
            <span className="w-full shrink-0 font-medium tabular-nums sm:w-48">{when}</span>
            <span className="flex w-full min-w-0 items-center gap-2 text-muted sm:w-64 sm:shrink-0">
              <ProviderIcon provider={account.provider} />
              <Link
                to="/accounts/$accountId"
                params={{ accountId: account.id }}
                title={accountTitle(account)}
                className="min-w-0 truncate text-foreground underline-offset-4 hover:underline"
              >
                {accountTitle(account)}
              </Link>
            </span>
            <span className="min-w-0 basis-full text-muted lg:flex-1 lg:basis-0">{line}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

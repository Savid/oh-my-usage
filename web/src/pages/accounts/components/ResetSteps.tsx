import type { JSX } from 'react';
import clsx from 'clsx';
import { Panel } from '@/components/Layout/Panel';
import { formatDateTime, formatShort } from '@/lib/format';
import { planAge, planSteps, type PlanStep } from '@/lib/resetPlan';
import type { ResetStepsProps } from './ResetSteps.types';

// A mark and a word go with each step's state.
const marks: Record<PlanStep['state'], { mark: string; word: string }> = {
  done: { mark: '✓', word: 'Done' },
  now: { mark: '●', word: 'Now' },
  next: { mark: '○', word: 'Then' },
};

function when(step: PlanStep & { at: number }, now: number): string {
  const away = step.at > now ? `in ${formatShort(step.at - now)}` : `${formatShort(now - step.at)} ago`;
  return `${step.by ? 'by ' : ''}${formatDateTime(step.at)}, ${away}`;
}

/**
 * What the gateway plans for an account's saved reset, as dated steps: the one
 * under way marked, the ones to come after it, and a reset just spent before
 * it. Side by side where there is room, one under the other where there is
 * not. Nothing when it plans none and spent none lately.
 */
export function ResetSteps({ account, now }: ResetStepsProps): JSX.Element | null {
  const steps = planSteps(account, now);
  if (steps.length === 0) return null;

  const old = planAge([account], now);

  return (
    <Panel
      title="What happens next"
      aside={
        old === undefined ? (
          'saved reset, as the gateway plans it'
        ) : (
          <span className="text-warn">
            <span aria-hidden="true">▲ </span>plan {formatShort(old)} old
          </span>
        )
      }
    >
      <ol className="flex flex-col divide-y divide-border lg:flex-row lg:divide-x lg:divide-y-0">
        {steps.map(step => {
          const { mark, word } = marks[step.state];
          const { at } = step;
          return (
            <li
              key={step.title}
              aria-current={step.state === 'now' ? 'step' : undefined}
              className="flex min-w-0 flex-1 flex-col gap-0.5 px-4 py-2.5"
            >
              <p
                className={clsx(
                  'text-micro tracking-caps uppercase',
                  step.state === 'now' ? 'font-semibold text-accent' : 'text-muted'
                )}
              >
                <span aria-hidden="true">{mark} </span>
                {word}
              </p>
              <p className={clsx('text-body', step.state === 'now' ? 'font-semibold' : 'font-medium')}>{step.title}</p>
              {at !== undefined && <p className="text-caption tabular-nums">{when({ ...step, at }, now)}</p>}
              {step.note && <p className="text-caption text-muted">{step.note}</p>}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

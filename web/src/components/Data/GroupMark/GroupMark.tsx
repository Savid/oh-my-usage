import type { JSX } from 'react';
import clsx from 'clsx';
import { ProviderIcon } from '@/components/Data/ProviderIcon';
import type { GroupMarkProps } from './GroupMark.types';

/**
 * What stands for a group beside its name and figures: a provider's own mark,
 * or for a session or a client a dot in the colour its part of the chart is
 * drawn in; the rest added up, a hollow one. Decoration: the name says who.
 */
export function GroupMark({ group }: GroupMarkProps): JSX.Element {
  if (group.provider) return <ProviderIcon provider={group.provider} decorative />;

  return (
    <svg aria-hidden="true" viewBox="0 0 10 10" className={clsx('size-2.5 shrink-0', group.tone.icon)}>
      {group.other ? (
        <circle cx="5" cy="5" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      ) : (
        <circle cx="5" cy="5" r="4.5" fill="currentColor" />
      )}
    </svg>
  );
}

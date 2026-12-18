import { useEffect, useEffectEvent, useMemo, useRef, useState, type JSX } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { getWrappedOptions } from '@/api/@tanstack/react-query.gen';
import type { Wrapped } from '@/api';
import { cardImage, WRAPPED_ENTRANCE_MS } from './card-svg';
import { buildCards } from './cards';
import { wrappedKeyAction, WRAPPED_TRANSITION_MS, WRAPPED_NOTICE_MS, type WrappedKeyAction } from './deck';
import { soundtrack } from './sound';
import styles from './wrapped.module.css';

export function WrappedPage(): JSX.Element {
  const [today] = useState(() => new Date(Date.now()));
  const current = today.getFullYear();
  const [year, setYear] = useState(() => (today.getMonth() === 0 && today.getDate() <= 15 ? current - 1 : current));
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const report = useQuery({
    ...getWrappedOptions({ query: { year, zone } }),
    staleTime: 60000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const navigate = useNavigate();
  const close = useEffectEvent(() => {
    void navigate({ to: '/' });
  });
  useEffect(() => {
    function key(event: KeyboardEvent): void {
      if (event.key === 'Escape' || event.key === 'q') close();
    }
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  return (
    <section aria-label="omp Wrapped" className={styles.page}>
      <h1 className="sr-only">omp Wrapped</h1>
      <div className={styles.toolbar}>
        <select aria-label="Report year" value={year} onChange={e => setYear(Number(e.target.value))}>
          {[current, current - 1].map(y => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <Link to="/" aria-keyshortcuts="Escape">
          <span aria-hidden="true">esc × </span>close<span className="sr-only"> Wrapped</span>
        </Link>
      </div>
      {report.isPending ? (
        <p role="status">Wrapping up your {year}…</p>
      ) : report.isError ? (
        <div role="alert">
          Could not load Wrapped.{' '}
          <button type="button" onClick={() => void report.refetch()}>
            Try again
          </button>
        </div>
      ) : !report.data.counts.requests ? (
        <p>No recorded gateway requests in {year}.</p>
      ) : (
        <Presentation key={year} report={report.data} />
      )}
    </section>
  );
}

function Presentation({ report }: { report: Wrapped }): JSX.Element {
  const cards = useMemo(() => buildCards(report), [report]);
  const [position, setPosition] = useState({ index: 0, from: -1 });
  const { index, from } = position;
  const [paused, setPaused] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const [stars, setStars] = useState(() => new Set<string>());
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const stopRef = useRef<(() => void) | undefined>(undefined);
  const exportingRef = useRef<AbortController | undefined>(undefined);
  const imageRef = useRef<HTMLImageElement>(null);
  const touchRef = useRef<number | undefined>(undefined);
  const card = cards[index]!;
  const last = index === cards.length - 1;
  const starred = stars.has(card.id);
  useEffect(
    () => () => {
      stopRef.current?.();
      exportingRef.current?.abort();
    },
    []
  );
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(''), WRAPPED_NOTICE_MS);
    return () => clearTimeout(id);
  }, [notice]);
  useEffect(() => {
    if (from < 0) return;
    const timer = setTimeout(() => setPosition({ index, from: -1 }), WRAPPED_TRANSITION_MS);
    return () => clearTimeout(timer);
  }, [index, from]);
  useEffect(() => {
    const img = imageRef.current;
    if (!img || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let age = 0;
    const timer = window.setInterval(() => {
      age += 50;
      img.src = cardImage(card, age);
      if (age >= WRAPPED_ENTRANCE_MS && card.category !== 'intro') clearInterval(timer);
    }, 50);
    return () => clearInterval(timer);
  }, [card]);

  async function download(): Promise<void> {
    if (exportingRef.current) return;
    const controller = new AbortController();
    exportingRef.current = controller;
    setSaving(true);
    setPaused(true);
    try {
      const { saveGif } = await import('./share');
      await saveGif(report, stars.size ? stars : new Set([card.id]), controller.signal);
      setNotice('GIF downloaded');
    } catch {
      if (!controller.signal.aborted) setNotice('Could not export GIF');
    } finally {
      exportingRef.current = undefined;
      setSaving(false);
    }
  }
  function act(action: WrappedKeyAction): void {
    switch (action) {
      case 'prev':
      case 'next': {
        const to = index + (action === 'prev' ? -1 : 1);
        if (to >= 0 && to < cards.length) setPosition({ index: to, from: index });
        break;
      }
      case 'pause':
        setPaused(!paused);
        break;
      case 'mute':
        if (stopRef.current) {
          stopRef.current();
          stopRef.current = undefined;
          setPlaying(false);
        } else {
          try {
            stopRef.current = soundtrack();
            setPlaying(true);
          } catch {
            setNotice('Audio unavailable');
          }
        }
        break;
      case 'star': {
        const ids = new Set(stars);
        if (starred) ids.delete(card.id);
        else ids.add(card.id);
        setStars(ids);
        break;
      }
      case 'share':
        void download();
        break;
    }
  }
  const keyboard = useEffectEvent((event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLSelectElement) return;
    if (
      (event.key === ' ' || event.key === 'Enter') &&
      (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement)
    )
      return;
    const action = wrappedKeyAction(event.key === ' ' ? 'space' : event.key.toLowerCase().replace(/^arrow/, ''));
    if (action && action !== 'close') {
      event.preventDefault();
      act(action);
    }
  });
  useEffect(() => {
    const key = (e: KeyboardEvent): void => keyboard(e);
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  return (
    <>
      <div className={styles.frame}>
        <div className={styles.progress} data-paused={paused} aria-hidden="true">
          {cards.map((c, i) => (
            <div key={c.id} data-done={i < index || (last && i === index)}>
              {i === index && !last && <span onAnimationEnd={() => act('next')} />}
            </div>
          ))}
        </div>
        <div
          className={styles.deck}
          data-back={from > index}
          data-last={last}
          onTouchStart={e => {
            touchRef.current = e.touches[0]?.clientX;
          }}
          onTouchEnd={e => {
            const delta = (e.changedTouches[0]?.clientX ?? 0) - (touchRef.current ?? 0);
            if (touchRef.current !== undefined && Math.abs(delta) > 45) act(delta > 0 ? 'prev' : 'next');
            touchRef.current = undefined;
          }}
        >
          {from >= 0 && <img alt="" className={styles.leaving} src={cardImage(cards[from]!, WRAPPED_ENTRANCE_MS)} />}
          <img
            key={card.id}
            ref={imageRef}
            alt=""
            className={styles.entering}
            src={cardImage(card, WRAPPED_ENTRANCE_MS)}
          />
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            <h2>{card.kicker}</h2>
            <p>
              {card.hero} {card.unit}
            </p>
            <p>{card.copy}</p>
            {card.visual.kind === 'meters' &&
              card.visual.rows.map(row => (
                <p key={row.label}>
                  {row.label} {row.text}
                </p>
              ))}
            {card.visual.kind === 'summary' &&
              card.visual.rows.map(row => (
                <p key={row.label}>
                  {row.label} {row.value}
                </p>
              ))}
            {card.visual.kind === 'receipt' &&
              card.visual.lines.map(row => (
                <p key={row.label}>
                  {row.label} {row.value}
                </p>
              ))}
            {card.foot && <p>{card.foot}</p>}
          </div>
          {starred && <span className={styles.star}>★</span>}
          <button
            type="button"
            className={styles.prev}
            aria-label="Previous card"
            disabled={!index}
            onClick={() => act('prev')}
          />
          <button
            type="button"
            className={styles.next}
            aria-label={last ? 'Replay' : 'Next card'}
            onClick={() => (last ? setPosition({ index: 0, from: index }) : act('next'))}
          />
        </div>
      </div>
      <div className={styles.keys}>
        <span className={styles.hint}>← → or click to step</span>
        {last ? (
          <button type="button" onClick={() => setPosition({ index: 0, from: index })}>
            ↻ replay
          </button>
        ) : (
          <button type="button" onClick={() => act('pause')}>
            {paused ? 'p ▶ play' : 'p Ⅱ pause'}
          </button>
        )}
        <button type="button" aria-pressed={playing} onClick={() => act('mute')}>
          {playing ? 'm ♪ mute' : 'm ♪ unmute'}
        </button>
        <button type="button" aria-pressed={starred} onClick={() => act('star')}>
          {starred ? 's ★ unstar' : 's ☆ star'}
        </button>
        <button type="button" disabled={saving} onClick={() => act('share')}>
          {saving ? 'saving…' : stars.size ? 'g save ' + stars.size + ' as gif' : 'g save gif'}
        </button>
        <span>
          {index + 1} / {cards.length}
        </span>
      </div>
      <span role="status" className={styles.notice}>
        {notice}
      </span>
    </>
  );
}

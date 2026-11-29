import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import { useFloatingPosition } from '../../components/useFloatingPosition';

export type MoviePanelKind = 'scene' | 'music' | 'film' | 'media';
/**
 * A non-blocking settings window in the detached prompt editor's style: it opens centered, moves by its title bar and resizes at the
 * corner; the page stays usable (no backdrop, no focus trap). Escape or × closes it; opening another card switches its content.
 * When settings are hidden below the fold, a *More below* bar sits at the bottom edge (click: scroll down), so nothing is missed.
 */
export function MoviePanel({ title, kind, onClose, children }: { title: string; kind: MoviePanelKind; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n();
  const floating = useFloatingPosition<HTMLElement>();
  const body = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 8);
    check();
    el.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    // The content grows (a player loads, a section opens) and the window is resized at its corner.
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
    watch?.observe(el); if (el.firstElementChild) watch?.observe(el.firstElementChild);
    return () => { el.removeEventListener('scroll', check); window.removeEventListener('resize', check); watch?.disconnect(); };
  }, [children]);
  useEffect(() => {
    // A viewer or dialog on top takes Escape first.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return <section ref={floating.ref} style={floating.style} className={`wb-prompt-overlay movie-panel is-${kind}`} role="dialog" aria-modal="false" aria-label={title} data-movie-panel={kind}>
    <header className="wb-prompt-overlay-bar movie-panel-head" onPointerDown={floating.onPointerDown} data-movie-panel-bar>
      <span>{title}</span>
      <button type="button" data-movie-panel-close aria-label={t('wizards.movie.panel.close')} title={t('wizards.movie.panel.close')} onClick={onClose}>✕</button>
    </header>
    <div className="movie-panel-body" ref={body}>{children}</div>
    {more && <button type="button" className="movie-panel-more" data-movie-panel-more tabIndex={-1} aria-hidden="true" onClick={() => body.current?.scrollBy({ top: Math.round(body.current.clientHeight * 0.8), behavior: 'smooth' })}>{t('wizards.movie.panel.more')}</button>}
  </section>;
}

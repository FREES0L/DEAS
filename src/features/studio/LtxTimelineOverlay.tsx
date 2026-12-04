import { useEffect, useId, useRef } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import { cleanTimelinePrompt, defaultLtxTimeline, newTimelineSegment, timelineSeconds, type LtxTimeline } from '../../lib/ltxTimeline';
import './continuity-overlay.css';

export interface LtxTimelineOverlayProps { value: LtxTimeline; onChange: (t: LtxTimeline) => void; onClose: () => void; /** Seconds the Video controls ask for (the new time of a continuation). */ targetSeconds: number; passes: number; disabled?: boolean }

/** LTX 2.x prompt timeline (Prompt Relay): consecutive segments, each with its own seconds and prompt; compiled to the DaSiWa LTX Director node. */
export function LtxTimelineOverlay({ value, onChange, onClose, targetSeconds, passes, disabled = false }: LtxTimelineOverlayProps) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    closeButton.current?.focus();
    return () => { if (d.open) d.close(); };
  }, []);
  const total = timelineSeconds(value);
  const patch = (id: string, p: Partial<LtxTimeline['segments'][number]>) => onChange({ ...value, segments: value.segments.map(s => s.id === id ? { ...s, ...p } : s) });
  const move = (i: number, by: -1 | 1) => { const segments = [...value.segments]; [segments[i], segments[i + by]] = [segments[i + by], segments[i]]; onChange({ ...value, segments }); };
  const dismiss = () => { if (dialog.current?.open) dialog.current.close(); onClose(); };
  return <dialog ref={dialog} className="continuity-overlay" data-ltx-timeline aria-labelledby={titleId} onCancel={e => { e.preventDefault(); dismiss(); }}>
    <header className="continuity-overlay-header"><h2 id={titleId}>{t('studio.run.ltxTimeline.title')}</h2>
      <button ref={closeButton} type="button" onClick={dismiss}>{t('studio.close')}</button></header>
    <div className="continuity-overlay-body">
      <div className="wb-options">
        <label className="wb-option"><span className="wb-option-row wb-cont-check"><input type="checkbox" data-ltx-timeline-enabled aria-label={t('studio.run.ltxTimeline.enabled')} checked={value.enabled} disabled={disabled} onChange={e => onChange({ ...value, enabled: e.target.checked })} />{t('studio.run.ltxTimeline.enabled')}</span></label>
        <label className="wb-option"><span>{t('studio.run.ltxTimeline.epsilon')}</span>
          <input type="number" data-ltx-timeline-epsilon aria-label={t('studio.run.ltxTimeline.epsilon')} min={0.0001} max={0.99} step={0.001} disabled={disabled} value={value.epsilon} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0.0001 && n <= 0.99) onChange({ ...value, epsilon: n }); }} />
          <small>{t('studio.run.ltxTimeline.epsilonHint')}</small></label>
      </div>
      <label className="wb-option"><span>{t('studio.run.ltxTimeline.global')}</span>
        <textarea data-ltx-timeline-global aria-label={t('studio.run.ltxTimeline.global')} maxLength={4000} disabled={disabled} value={value.globalPrompt} onChange={e => onChange({ ...value, globalPrompt: cleanTimelinePrompt(e.target.value) })} />
        <small>{t('studio.run.ltxTimeline.globalHint')}</small></label>
      <div className="wb-ltx-timeline-bar" data-ltx-timeline-bar role="img" aria-label={t('studio.run.ltxTimeline.total', { seconds: total.toFixed(1), target: String(targetSeconds) })}>
        {value.segments.map((s, i) => <span key={s.id} data-ltx-hue={i % 6} style={{ flex: s.seconds }} title={`${i + 1}: ${s.seconds} s`} />)}
      </div>
      <p className="media-help" data-ltx-timeline-total>{t('studio.run.ltxTimeline.total', { seconds: total.toFixed(1), target: String(targetSeconds) })}</p>
      {value.segments.length < 2 && <p role="alert" className="media-help">{t('studio.run.ltxTimeline.needsTwo')}</p>}
      {passes !== 1 && <p role="alert" className="media-help">{t('studio.run.ltxTimeline.needsOnePass')}</p>}
      <ol className="wb-cont-steps">{value.segments.map((s, i) => <li key={s.id} data-ltx-segment={i}>
        <span className="wb-cont-index" data-ltx-hue={i % 6}>{i + 1}</span>
        <label><span>{t('studio.run.ltxTimeline.seconds')}</span><input type="number" aria-label={`${t('studio.run.ltxTimeline.segment', { n: String(i + 1) })}: ${t('studio.run.ltxTimeline.seconds')}`} min={0.1} max={60} step={0.5} disabled={disabled} value={s.seconds} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0.1 && n <= 60) patch(s.id, { seconds: n }); }} /></label>
        <label className="wb-cont-action"><span>{t('studio.run.ltxTimeline.prompt')}</span><textarea aria-label={`${t('studio.run.ltxTimeline.segment', { n: String(i + 1) })}: ${t('studio.run.ltxTimeline.prompt')}`} maxLength={4000} disabled={disabled} value={s.prompt} onChange={e => patch(s.id, { prompt: cleanTimelinePrompt(e.target.value) })} /></label>
        <span className="wb-cont-state"><button type="button" aria-label={t('studio.run.ltxTimeline.up')} disabled={disabled || i === 0} onClick={() => move(i, -1)}>↑</button><button type="button" aria-label={t('studio.run.ltxTimeline.down')} disabled={disabled || i === value.segments.length - 1} onClick={() => move(i, 1)}>↓</button></span>
        <button type="button" aria-label={t('studio.run.ltxTimeline.remove')} disabled={disabled || value.segments.length <= 2} onClick={() => onChange({ ...value, segments: value.segments.filter(x => x.id !== s.id) })}>✕</button>
      </li>)}</ol>
      <div className="wb-cont-actions">
        <button type="button" className="wb-dock-action" data-ltx-timeline-add disabled={disabled || value.segments.length >= 32} onClick={() => onChange({ ...value, segments: [...value.segments, newTimelineSegment()] })}>{t('studio.run.ltxTimeline.add')}</button>
        <button type="button" className="wb-dock-action" data-ltx-timeline-reset disabled={disabled} onClick={() => onChange(defaultLtxTimeline())}>{t('studio.run.ltxTimeline.reset')}</button>
      </div>
      <p className="media-help">{t('studio.run.ltxTimeline.hint')}</p>
    </div>
  </dialog>;
}

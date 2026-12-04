import { useI18n } from '../../i18n/I18nProvider';
import type { ContinuityPlan, ContinuityStep } from '../../lib/continuity';
import { cleanSegmentPrompt, newGeneration, newSegment, segmentsOf, segmentsSeconds, storyDefaultEpsilon, withSegments } from '../../lib/ltxTimeline';

export interface LtxStoryCardsProps { plan: ContinuityPlan; onChange: (plan: ContinuityPlan) => void; locked: boolean; running: boolean; nextIndex?: number; passes: number; /** Reference images a segment can pin (path + display name). */ guides?: { path: string; name: string }[] }

/** LTX storyboard: one card per generation (a Continuity step); a card's segments are consecutive prompts, two or more run as Prompt Relay. */
export function LtxStoryCards({ plan, onChange, locked, running, nextIndex, passes, guides = [] }: LtxStoryCardsProps) {
  const { t } = useI18n();
  const edit = (id: string, fn: (s: ContinuityStep) => ContinuityStep) => onChange({ ...plan, steps: plan.steps.map(s => s.id === id ? fn(s) : s) });
  const segs = (s: ContinuityStep, fn: (list: ReturnType<typeof segmentsOf>) => ReturnType<typeof segmentsOf>) => edit(s.id, x => withSegments(x, fn(segmentsOf(x))));
  const origin = (i: number): string => i === 0
    ? (plan.source && plan.source.kind !== 'video' ? t('studio.run.story.continuesCheckpoint', { id: plan.source.clipId.slice(0, 12) }) : t('studio.run.story.take'))
    : t('studio.run.story.continues', { n: String(i) });
  return <div className="wb-story" data-story>
    <p className="media-help" data-story-global>{t('studio.run.story.globalNote')}</p>
    <label className="wb-option"><span>{t('studio.run.ltxTimeline.epsilon')}</span>
      <input type="number" data-story-epsilon aria-label={t('studio.run.ltxTimeline.epsilon')} min={0.0001} max={0.99} step={0.001} disabled={locked} value={plan.ltxEpsilon ?? storyDefaultEpsilon}
        onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0.0001 && n <= 0.99) onChange({ ...plan, ltxEpsilon: n }); }} />
      <small>{t('studio.run.ltxTimeline.epsilonHint')}</small></label>
    <ol className="wb-cont-steps wb-story-cards">{plan.steps.map((step, i) => {
      const list = segmentsOf(step), done = !!step.clipId, frozen = locked || done, relay = list.length >= 2;
      return <li key={step.id} className="wb-story-card" data-step={i} data-done={done} data-story-card>
        <header className="wb-story-card-head">
          <strong>{t('studio.run.story.generation', { n: String(i + 1) })}</strong>
          <span>{origin(i)}</span>
          <span className="wb-cont-state">{done ? <>✓ <code>{step.clipId!.slice(0, 12)}</code></> : running && nextIndex === i ? t('studio.run.running') : t('studio.run.cont.planned')}</span>
          <button type="button" aria-label={t('studio.run.story.removeGeneration')} disabled={locked} onClick={() => onChange({ ...plan, steps: plan.steps.filter(x => x.id !== step.id) })}>✕</button>
        </header>
        <div className="wb-ltx-timeline-bar" role="img" aria-label={t('studio.run.ltxTimeline.total', { seconds: segmentsSeconds(list).toFixed(1), target: segmentsSeconds(list).toFixed(1) })}>
          {list.map((s, k) => <span key={s.id} data-ltx-hue={k % 6} style={{ flex: s.seconds }} title={`${k + 1}: ${s.seconds} s`} />)}
        </div>
        <ul className="wb-story-segments">{list.map((s, k) => <li key={s.id} data-story-segment={k}>
          <span className="wb-cont-index" data-ltx-hue={k % 6}>{k + 1}</span>
          <label><span>{t('studio.run.ltxTimeline.seconds')}</span><input type="number" min={0.1} max={60} step={0.5} disabled={frozen} value={s.seconds}
            aria-label={`${t('studio.run.story.generation', { n: String(i + 1) })} · ${t('studio.run.ltxTimeline.segment', { n: String(k + 1) })}: ${t('studio.run.ltxTimeline.seconds')}`}
            onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0.1 && n <= 60) segs(step, l => l.map(x => x.id === s.id ? { ...x, seconds: n } : x)); }} /></label>
          <label className="wb-cont-action"><span>{t('studio.run.ltxTimeline.prompt')}</span><textarea maxLength={4000} disabled={frozen} value={s.prompt}
            aria-label={`${t('studio.run.story.generation', { n: String(i + 1) })} · ${t('studio.run.ltxTimeline.segment', { n: String(k + 1) })}: ${t('studio.run.ltxTimeline.prompt')}`}
            onChange={e => segs(step, l => l.map(x => x.id === s.id ? { ...x, prompt: cleanSegmentPrompt(e.target.value) } : x))} /></label>
          <span className="wb-cont-state">
            <button type="button" aria-label={t('studio.run.ltxTimeline.up')} disabled={frozen || k === 0} onClick={() => segs(step, l => { const c = [...l]; [c[k - 1], c[k]] = [c[k], c[k - 1]]; return c; })}>↑</button>
            <button type="button" aria-label={t('studio.run.ltxTimeline.down')} disabled={frozen || k === list.length - 1} onClick={() => segs(step, l => { const c = [...l]; [c[k + 1], c[k]] = [c[k], c[k + 1]]; return c; })}>↓</button>
            <button type="button" aria-label={t('studio.run.ltxTimeline.remove')} disabled={frozen || list.length <= 1} onClick={() => segs(step, l => l.filter(x => x.id !== s.id))}>✕</button>
          </span>
          <div className="wb-story-guide" data-story-guide>
            <label><span>{t('studio.run.story.guide')}</span>
              <select data-story-guide-image disabled={frozen} value={s.guide?.path ?? ''}
                aria-label={`${t('studio.run.story.generation', { n: String(i + 1) })} · ${t('studio.run.ltxTimeline.segment', { n: String(k + 1) })}: ${t('studio.run.story.guide')}`}
                onChange={e => segs(step, l => l.map(x => { if (x.id !== s.id) return x; const { guide, ...rest } = x; void guide; return e.target.value ? { ...rest, guide: { path: e.target.value, at: x.guide?.at ?? 'start' as const } } : rest; }))}>
                <option value="">{t('studio.run.story.guideNone')}</option>
                {s.guide && !guides.some(g => g.path === s.guide!.path) && <option value={s.guide.path}>{s.guide.path.split('/').pop()}</option>}
                {guides.map(g => <option key={g.path} value={g.path}>{g.name}</option>)}
              </select></label>
            {s.guide && <label><span>{t('studio.run.story.guideAt')}</span>
              <select data-story-guide-at disabled={frozen} value={s.guide.at} onChange={e => segs(step, l => l.map(x => x.id === s.id && x.guide ? { ...x, guide: { ...x.guide, at: e.target.value === 'end' ? 'end' as const : 'start' as const } } : x))}>
                <option value="start">{t('studio.run.story.guideStart')}</option><option value="end">{t('studio.run.story.guideEnd')}</option>
              </select></label>}
            {s.guide && !guides.some(g => g.path === s.guide!.path) && <small role="status">{t('studio.run.story.guideMissing')}</small>}
          </div>
        </li>)}</ul>
        <div className="wb-cont-actions">
          <button type="button" className="wb-dock-action" data-story-add-segment disabled={frozen || list.length >= 32} onClick={() => segs(step, l => [...l, newSegment()])}>{t('studio.run.ltxTimeline.add')}</button>
          <small data-story-total>{t('studio.run.story.total', { seconds: segmentsSeconds(list).toFixed(1) })}</small>
        </div>
        {relay && passes !== 1 && <p role="alert" className="media-help">{t('studio.run.ltxTimeline.needsOnePass')}</p>}
      </li>;
    })}</ol>
    <div className="wb-cont-actions">
      <button type="button" className="wb-dock-action" data-story-add disabled={locked || plan.steps.length >= 50} onClick={() => onChange({ ...plan, steps: [...plan.steps, newGeneration()] })}>{t('studio.run.story.addGeneration')}</button>
    </div>
  </div>;
}

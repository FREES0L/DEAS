import type { LtxTimelineBlock } from './videoIntent.ts';

/** Studio-side LTX 2.x prompt timeline (Prompt Relay): consecutive segments over the sampled window, each with its own prompt. */
export interface LtxTimeline { enabled: boolean; globalPrompt: string; epsilon: number; segments: { id: string; seconds: number; prompt: string }[] }
export const ltxTimelineDefaultEpsilon = 0.001;
export const newTimelineSegment = (seconds = 2): LtxTimeline['segments'][number] => ({ id: crypto.randomUUID(), seconds, prompt: '' });
export const defaultLtxTimeline = (): LtxTimeline => ({ enabled: false, globalPrompt: '', epsilon: ltxTimelineDefaultEpsilon, segments: [newTimelineSegment(), newTimelineSegment()] });
export const isLtxTimeline = (v: unknown): v is LtxTimeline => {
  const t = v as LtxTimeline;
  return !!t && typeof t === 'object' && typeof t.enabled === 'boolean' && typeof t.globalPrompt === 'string' && t.globalPrompt.length <= 4000
    && typeof t.epsilon === 'number' && t.epsilon >= 0.0001 && t.epsilon <= 0.99 && Array.isArray(t.segments) && t.segments.length <= 32
    && t.segments.every(s => !!s && typeof s.id === 'string' && typeof s.seconds === 'number' && s.seconds >= 0.1 && s.seconds <= 60 && typeof s.prompt === 'string' && s.prompt.length <= 4000);
};
/** `|` separates segments inside the node; it never reaches a prompt. */
export const cleanTimelinePrompt = (p: string): string => p.replace(/\|/g, ',');
export const timelineSeconds = (t: LtxTimeline): number => t.segments.reduce((sum, s) => sum + s.seconds, 0);
/** The intent block, only for an active timeline of at least two segments. */
export function timelineBlock(t: LtxTimeline): LtxTimelineBlock | undefined {
  if (!t.enabled || t.segments.length < 2) return undefined;
  const global = cleanTimelinePrompt(t.globalPrompt).trim();
  return { ...(global ? { globalPrompt: global } : {}), ...(t.epsilon === ltxTimelineDefaultEpsilon ? {} : { epsilon: t.epsilon }),
    segments: t.segments.map(s => ({ seconds: s.seconds, prompt: cleanTimelinePrompt(s.prompt).trim() })) };
}

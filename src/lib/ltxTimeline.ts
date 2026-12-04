import type { ContinuityStep } from './continuity.ts';
import type { LtxTimelineBlock } from './videoIntent.ts';

/** LTX 2.x storyboard: a generation (Continuity step) holds consecutive prompt segments; two or more compile to Prompt Relay. */
export type StorySegment = NonNullable<ContinuityStep['segments']>[number];
export const storyDefaultEpsilon = 0.001;
export const newSegment = (seconds = 2, prompt = ''): StorySegment => ({ id: crypto.randomUUID(), seconds, prompt });
/** `|` separates segments inside the node; it never reaches a prompt. */
export const cleanSegmentPrompt = (p: string): string => p.replace(/\|/g, ',');
export const isSegments = (v: unknown): v is StorySegment[] => Array.isArray(v) && v.length >= 1 && v.length <= 32
  && v.every(s => !!s && typeof s.id === 'string' && typeof s.seconds === 'number' && s.seconds >= 0.1 && s.seconds <= 60 && typeof s.prompt === 'string' && s.prompt.length <= 4000);
/** A step's segments; a step without any (older plans, the H3 shape) is one segment carrying its seconds and action. */
export const segmentsOf = (s: ContinuityStep): StorySegment[] => s.segments?.length ? s.segments : [{ id: `${s.id}-0`, seconds: s.seconds, prompt: s.action }];
export const segmentsSeconds = (segments: readonly StorySegment[]): number => Math.round(segments.reduce((sum, s) => sum + s.seconds, 0) * 100) / 100;
/** The step with new segments: its seconds are their total and, with a single segment, its action is that prompt (what a non-relay run sends). */
export function withSegments(step: ContinuityStep, segments: StorySegment[]): ContinuityStep {
  return { ...step, segments, seconds: Math.min(60, Math.max(0.1, segmentsSeconds(segments))), action: segments.length === 1 ? segments[0].prompt : '' };
}
export const newGeneration = (seconds = 5): ContinuityStep => withSegments({ id: crypto.randomUUID(), seconds, action: '' }, [newSegment(seconds)]);
/** The intent's `ltx.timeline`, for a generation with at least two segments. */
export function storyTimelineBlock(step: ContinuityStep | undefined, epsilon?: number): LtxTimelineBlock | undefined {
  const segments = step?.segments;
  if (!segments || segments.length < 2) return undefined;
  return { ...(epsilon === undefined || epsilon === storyDefaultEpsilon ? {} : { epsilon }),
    segments: segments.map(s => ({ seconds: s.seconds, prompt: cleanSegmentPrompt(s.prompt).trim() })) };
}

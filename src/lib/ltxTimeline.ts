import type { ContinuityStep } from './continuity.ts';
import type { LtxTimelineBlock } from './videoIntent.ts';

/** LTX 2.x storyboard: a generation (Continuity step) holds consecutive prompt segments; two or more compile to Prompt Relay. */
export type StorySegment = NonNullable<ContinuityStep['segments']>[number];
export const storyDefaultEpsilon = 0.001;
export const newSegment = (seconds = 2, prompt = ''): StorySegment => ({ id: crypto.randomUUID(), seconds, prompt });
/** `|` separates segments inside the node; it never reaches a prompt. */
export const cleanSegmentPrompt = (p: string): string => p.replace(/\|/g, ',');
export const isSegments = (v: unknown): v is StorySegment[] => Array.isArray(v) && v.length >= 1 && v.length <= 32
  && v.every(s => !!s && typeof s.id === 'string' && typeof s.seconds === 'number' && s.seconds >= 0.1 && s.seconds <= 60 && typeof s.prompt === 'string' && s.prompt.length <= 4000
    && (s.guide === undefined || !!s.guide && typeof s.guide.path === 'string' && s.guide.path.length > 0 && s.guide.path.length <= 4096 && (s.guide.at === 'start' || s.guide.at === 'end')));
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
/**
 * Window frames of the Reference images the segments pin: a segment's first frame (`start`) or last frame (`end`; the very last
 * segment's end is the window's last frame, -1). A continuation's window starts with its `base` pinned overlap frames.
 */
export function guidePlacements(segments: readonly StorySegment[], fps: number, base: number, windowFrames: number): { path: string; frame: number }[] {
  const out: { path: string; frame: number }[] = [];
  let at = 0;
  segments.forEach((s, i) => {
    if (s.guide) {
      const frame = s.guide.at === 'start' ? base + Math.round(at * fps) : i === segments.length - 1 ? -1 : base + Math.round((at + s.seconds) * fps) - 1;
      out.push({ path: s.guide.path, frame: frame === -1 ? -1 : Math.max(base, Math.min(windowFrames - 1, frame)) });
    }
    at += s.seconds;
  });
  return out;
}
/** Smallest segment the drag handles leave (the validator's floor is 0.1 s) and the drag snap. */
export const segmentFloor = 0.5;
export const segmentSnap = 0.25;
/**
 * Moves the boundary between segment `k` and `k + 1` by `delta` seconds: the pair keeps its total, each side keeps at
 * least `segmentFloor`, and the moved boundary snaps to `segmentSnap` from the generation start.
 */
export function moveBoundary(segments: readonly StorySegment[], k: number, delta: number): StorySegment[] {
  const a = segments[k], b = segments[k + 1];
  if (!a || !b || !Number.isFinite(delta)) return [...segments];
  const before = segments.slice(0, k).reduce((sum, s) => sum + s.seconds, 0), pair = a.seconds + b.seconds;
  const lo = Math.min(segmentFloor, pair / 2), hi = pair - lo;
  const snapped = Math.round((before + a.seconds + delta) / segmentSnap) * segmentSnap - before;
  const left = Math.round(Math.min(hi, Math.max(lo, snapped)) * 100) / 100;
  return segments.map((s, i) => i === k ? { ...s, seconds: left } : i === k + 1 ? { ...s, seconds: Math.round((pair - left) * 100) / 100 } : s);
}
/** The positive prompt of a plain (one-segment) LTX generation: the main prompt, then the segment's own text. */
export function joinedPrompt(main: string, segment: string): string {
  const m = main.trim(), s = segment.trim();
  return m && s ? `${m}, ${s}` : s || m;
}

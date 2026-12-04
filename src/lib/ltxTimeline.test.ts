import { expect, test } from 'vitest';
import { cleanTimelinePrompt, defaultLtxTimeline, isLtxTimeline, timelineBlock, timelineSeconds } from './ltxTimeline';

test('the timeline is off by default and only an active one with two segments reaches the intent', () => {
  const t = defaultLtxTimeline();
  expect(t.enabled).toBe(false);
  expect(isLtxTimeline(t)).toBe(true);
  expect(timelineBlock(t)).toBeUndefined();
  const on = { ...t, enabled: true, segments: [{ id: 'a', seconds: 2, prompt: ' walks | runs ' }, { id: 'b', seconds: 3, prompt: 'stops' }] };
  expect(timelineBlock(on)).toEqual({ segments: [{ seconds: 2, prompt: 'walks , runs' }, { seconds: 3, prompt: 'stops' }] });
  expect(timelineSeconds(on)).toBe(5);
  expect(timelineBlock({ ...on, epsilon: 0.5, globalPrompt: ' night ' })).toMatchObject({ globalPrompt: 'night', epsilon: 0.5 });
  expect(timelineBlock({ ...on, segments: on.segments.slice(0, 1) })).toBeUndefined();
  expect(cleanTimelinePrompt('a|b')).toBe('a,b');
});
test('stored timelines are validated', () => {
  const ok = defaultLtxTimeline();
  expect(isLtxTimeline({ ...ok, epsilon: 5 })).toBe(false);
  expect(isLtxTimeline({ ...ok, segments: [{ id: 'a', seconds: 0, prompt: '' }] })).toBe(false);
  expect(isLtxTimeline({ ...ok, enabled: 'yes' })).toBe(false);
});

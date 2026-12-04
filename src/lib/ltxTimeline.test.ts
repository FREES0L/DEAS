import { expect, test } from 'vitest';
import { isContinuityPlan, defaultPlan } from './continuity';
import { cleanSegmentPrompt, joinedPrompt, moveBoundary, newGeneration, newSegment, segmentsOf, storyTimelineBlock, withSegments } from './ltxTimeline';

test('a generation keeps seconds and the single-segment action in step with its segments', () => {
  const g = newGeneration(5);
  expect(g).toMatchObject({ seconds: 5, action: '' });
  const two = withSegments(g, [newSegment(2, 'walks'), newSegment(3, 'stops')]);
  expect(two).toMatchObject({ seconds: 5, action: '' });
  expect(withSegments(two, [two.segments![0]])).toMatchObject({ seconds: 2, action: 'walks' });
  expect(segmentsOf({ id: 'x', seconds: 4, action: 'old' })).toEqual([{ id: 'x-0', seconds: 4, prompt: 'old' }]);
});
test('only two or more segments become the relay block, with the plan epsilon and no pipe characters', () => {
  const two = withSegments(newGeneration(), [newSegment(2, ' a | b '), newSegment(3, 'c')]);
  expect(storyTimelineBlock(two)).toEqual({ segments: [{ seconds: 2, prompt: 'a , b' }, { seconds: 3, prompt: 'c' }] });
  expect(storyTimelineBlock(two, 0.5)).toMatchObject({ epsilon: 0.5 });
  expect(storyTimelineBlock(two, 0.001)).not.toHaveProperty('epsilon');
  expect(storyTimelineBlock(withSegments(two, [two.segments![0]]))).toBeUndefined();
  expect(storyTimelineBlock(undefined)).toBeUndefined();
  expect(cleanSegmentPrompt('a|b')).toBe('a,b');
});
test('plans with segments (up to 60 s) and an epsilon validate; bad segments do not', () => {
  const step = withSegments(newGeneration(), [newSegment(40, 'a'), newSegment(10, 'b')]);
  expect(isContinuityPlan({ ...defaultPlan(), steps: [step], ltxEpsilon: 0.2 })).toBe(true);
  expect(isContinuityPlan({ ...defaultPlan(), steps: [{ ...step, seconds: 61 }] })).toBe(false);
  expect(isContinuityPlan({ ...defaultPlan(), steps: [{ ...step, segments: [{ id: 'a', seconds: 0, prompt: '' }] }] })).toBe(false);
  expect(isContinuityPlan({ ...defaultPlan(), ltxEpsilon: 5 })).toBe(false);
});

import { guidePlacements } from './ltxTimeline';
test('pinned reference images take the first or last frame of their segment, after the continuation overlap', () => {
  const seg = (seconds: number, guide?: { path: string; at: 'start' | 'end' }) => ({ ...newSegment(seconds), ...(guide ? { guide } : {}) });
  const segments = [seg(2, { path: '/a.png', at: 'start' }), seg(2, { path: '/b.png', at: 'end' }), seg(1, { path: '/c.png', at: 'end' }), seg(1)];
  expect(guidePlacements(segments, 24, 0, 145)).toEqual([{ path: '/a.png', frame: 0 }, { path: '/b.png', frame: 95 }, { path: '/c.png', frame: 119 }]);
  expect(guidePlacements(segments, 24, 25, 170)).toEqual([{ path: '/a.png', frame: 25 }, { path: '/b.png', frame: 120 }, { path: '/c.png', frame: 144 }]);
  expect(guidePlacements([seg(3, { path: '/z.png', at: 'end' })], 24, 0, 73)).toEqual([{ path: '/z.png', frame: -1 }]);
  expect(isContinuityPlan({ ...defaultPlan(), steps: [withSegments(newGeneration(), [seg(2, { path: '/a.png', at: 'start' })])] })).toBe(true);
  expect(isContinuityPlan({ ...defaultPlan(), steps: [withSegments(newGeneration(), [{ ...seg(2), guide: { path: '', at: 'start' } }])] })).toBe(false);
});

test('moveBoundary keeps the pair total, the floor and the snap', () => {
  const s = [newSegment(2, 'a'), newSegment(3, 'b'), newSegment(1, 'c')];
  const moved = moveBoundary(s, 0, 0.6);
  expect(moved.map(x => x.seconds)).toEqual([2.5, 2.5, 1]);
  expect(moveBoundary(s, 0, -10).map(x => x.seconds)).toEqual([0.5, 4.5, 1]);
  expect(moveBoundary(s, 1, 10).map(x => x.seconds)).toEqual([2, 3.5, 0.5]);
  expect(moveBoundary(s, 2, 1)).toEqual(s);
});

test('joinedPrompt puts the main prompt first; an empty side falls back to the other', () => {
  expect(joinedPrompt('red coat, café', 'she turns')).toBe('red coat, café, she turns');
  expect(joinedPrompt('red coat', '  ')).toBe('red coat');
  expect(joinedPrompt('', 'she turns')).toBe('she turns');
});

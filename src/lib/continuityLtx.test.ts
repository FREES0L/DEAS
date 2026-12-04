import { describe, expect, test } from 'vitest';
import { defaultPlan, isContinuityPlan, isLtxClipFrames, newStep, nextLtxStep, pinStep } from './continuity';
import { isLtxOverlapFrames, ltxOverlapFrames } from './videoIntent';

describe('LTX continuity plan', () => {
  test('overlaps and clip lengths are 8k+1', () => {
    expect(ltxOverlapFrames.every(n => isLtxOverlapFrames(n) && (n - 1) % 8 === 0)).toBe(true);
    expect([22, 24, 8, 81].some(isLtxOverlapFrames)).toBe(false);
    expect([9, 73, 97, 145].every(isLtxClipFrames)).toBe(true);
    expect([5, 8, 96, 4.5].some(isLtxClipFrames)).toBe(false);
  });
  test('the plan keeps both grids apart and accepts an 8k+1 source length', () => {
    const plan = { ...defaultPlan(), overlapFrames: 22 as const, ltxOverlapFrames: 33 as const, source: { clipId: 'clip_1', endpoint: 'http://127.0.0.1:1', frames: 97 } };
    expect(isContinuityPlan(plan)).toBe(true);
    expect(isContinuityPlan({ ...plan, ltxOverlapFrames: 22 })).toBe(false);
    expect(isContinuityPlan({ ...plan, source: { ...plan.source, frames: 98 } })).toBe(false);
  });
  test('steps emit the ltx block: a take captures, a continuation pins its source and overlap', () => {
    const one = { ...newStep(4) }, two = { ...newStep(3) };
    let plan = { ...defaultPlan(), session: 'ltx-a', steps: [one, two] };
    expect(nextLtxStep(plan)).toEqual({ index: 0, continuity: { session: 'ltx-a', sourceId: '', capture: true } });
    plan = pinStep(plan, 0, 'clip_1', 'job1');
    expect(nextLtxStep(plan)).toEqual({ index: 1, continuity: { session: 'ltx-a', sourceId: 'clip_1', capture: true, overlapFrames: 25 } });
    plan = { ...plan, ltxOverlapFrames: 41 };
    expect(nextLtxStep(plan)?.continuity.overlapFrames).toBe(41);
    expect(nextLtxStep(pinStep(plan, 1, 'clip_2', 'job2'))).toBeNull();
    expect(nextLtxStep({ ...plan, source: { clipId: 'a'.repeat(64), endpoint: 'http://x', kind: 'video' } })).toBeNull();
  });
});

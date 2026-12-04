import { isContinuityPlan, type ContinuityPlan } from './continuity';
import { readPref, writePref } from './preferences';

/** Saved plans: MiniMax H3 Continuity keeps the original key, the LTX Storyboard has its own. */
export const h3PlanKey='studio.run.continuity', ltxPlanKey='studio.run.continuity.ltx';
const optionalPlan=(v:unknown):v is ContinuityPlan|null=>v===null||isContinuityPlan(v);
/**
 * Until 0.3.87 both families shared one saved plan, so LTX generations showed up in the H3 panel. Once, before the plans are
 * read: a shared plan carrying LTX storyboard data (segments, LTX overlap or softness) moves to the LTX key, and the H3 copy
 * keeps only its own steps, settings and session; its source is dropped when segments show the plan was last an LTX one.
 */
export function splitContinuityPlans():void{
 if(readPref(ltxPlanKey,null,optionalPlan))return;
 const shared=readPref(h3PlanKey,null,optionalPlan);
 if(!shared)return;
 const segments=shared.steps.some(s=>s.segments);
 if(!segments&&shared.ltxOverlapFrames===undefined&&shared.ltxEpsilon===undefined)return;
 writePref(ltxPlanKey,shared);
 const {ltxOverlapFrames,ltxEpsilon,source,...h3}=shared;void ltxOverlapFrames;void ltxEpsilon;
 writePref(h3PlanKey,{...h3,...(source&&!segments?{source}:{}),steps:h3.steps.filter(s=>!s.segments)});
}

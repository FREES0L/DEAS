import {adopt,dock,evidence,heldJob,historicalImage,imageModels,mossNodes,mountMoss,openHistoryRecord,recentHistoryRecord,sessionModel,sessionSettings} from './Workbench.testHarness';
import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {invoke} from '@tauri-apps/api/core';
import {Workbench} from './Workbench';
import {I18nProvider} from '../../i18n/I18nProvider';
import {scanModels} from '../../lib/models';
import {checkRecipePrerequisites} from '../../lib/recipePrerequisites';
import {autoRefine,runWorkbenchJob,uploadMask} from '../../lib/jobs';
import {readImageMetadata} from '../../lib/imageMetadata';
import {lyingSigmaSamplingNodes} from '../../lib/lyingSigma';

const negative=()=>document.querySelector<HTMLTextAreaElement>('[data-run-negative]')!;
const run=()=>screen.getByRole('button',{name:'Run'});

test.each([undefined,'','19, 22'])('history restores MOSS skip layers exactly, including absence (%s)',async skipLayers=>{
 const record=recentHistoryRecord({...historicalImage,checkpoint:'moss.safetensors',diffusion:{family:'moss-image',clipType:'moss_image',textEncoder:'qwen3.5_9b.safetensors',vae:'flux2-vae.safetensors'},...(skipLayers===undefined?{}:{skipLayers})});
 vi.mocked(invoke).mockImplementation(async command=>command==='native_jobs_history'?{schemaVersion:1,records:[record],readOnly:false,error:null}:{path:'/input',parent:'/',entries:[],truncated:false});
 await mountMoss();
 fireEvent.change(document.querySelector('[data-moss-skip-layers]')!,{target:{value:'7'}});
 await openHistoryRecord();fireEvent.click(document.querySelector('[data-history-apply]')!);
 fireEvent.click(screen.getByRole('button',{name:'Close history'}));
 expect(document.querySelector('[data-moss-skip-layers]')).toHaveProperty('value',skipLayers??'');
 expect(runWorkbenchJob).not.toHaveBeenCalled();
});


test.each([false,true])('metadata reuse restores linked MOSS SLG or clears absent layers (%s)',async linked=>{
 vi.mocked(invoke).mockImplementation(async command=>command==='native_jobs_history'?{schemaVersion:1,records:[],readOnly:false,error:null}:{path:'/out',parent:'/',entries:[{name:'meta.png',path:'/out/meta.png',kind:'file',media:'image',size:1,modified:1}],truncated:false});
 vi.mocked(readImageMetadata).mockResolvedValue([['prompt',JSON.stringify({
  sampler:{class_type:'KSampler',inputs:{model:[linked?'slg':'model',0],seed:123,steps:50}},
  slg:{class_type:'SkipLayerGuidanceDiTSimple',inputs:{model:['model',0],double_layers:'',single_layers:'19, 22',start_percent:0,end_percent:1}},
  model:{class_type:'UNETLoader',inputs:{unet_name:'moss.safetensors'}}
 })]]);
 await mountMoss();fireEvent.change(document.querySelector('[data-moss-skip-layers]')!,{target:{value:'7'}});
 fireEvent.click(await screen.findByRole('button',{name:'meta.png'}));
 fireEvent.click(document.querySelector('[data-more]')!);fireEvent.click(document.querySelector('[data-more-apply]')!);
 await waitFor(()=>expect(document.querySelector('[data-moss-skip-layers]')).toHaveProperty('value',linked?'19, 22':''));
 expect(runWorkbenchJob).not.toHaveBeenCalled();
});

test.each(['','  ','authored negative'])('same-kind model switches preserve exact negative (%j), including remembered drafts',async value=>{
 localStorage.setItem('deas.pref.studio.run.negative',JSON.stringify(value));
 await mountMoss();expect(negative().value).toBe(value);
 sessionModel('a.safetensors');
 fireEvent.change(negative(),{target:{value}});
 sessionModel('moss.safetensors');expect(negative().value).toBe(value);
 sessionModel('a.safetensors');expect(negative().value).toBe(value);
 sessionModel('moss.safetensors');expect(negative().value).toBe(value);
 expect(runWorkbenchJob).not.toHaveBeenCalled();
});

test('genuine initial MOSS defaults still seed the card negative',async()=>{
 vi.mocked(scanModels).mockResolvedValue([
  {category:'diffusion_models',name:'moss.safetensors',family:'moss-image',path:'/m/moss',size:1,info:null},
  {category:'text_encoders',name:'qwen3.5_9b.safetensors',path:'/m/e',size:1,info:null},
  {category:'vae',name:'flux2-vae.safetensors',path:'/m/v',size:1,info:null}
 ]);
 vi.mocked(checkRecipePrerequisites).mockResolvedValue({...evidence,allowlist:{...evidence.allowlist,nodes:mossNodes,diffusionModels:['moss.safetensors'],clipTypes:['moss_image']}});
 render(<I18nProvider><Workbench endpoint={evidence.baseUrl} roots={{models:'/m'}}/></I18nProvider>);
 await screen.findByRole('option',{name:'moss.safetensors'});
 dock('Models');fireEvent.click(await screen.findByRole('button',{name:'moss.safetensors'}));
 expect(negative().value).toContain('jpeg artifact');
 expect(screen.getByLabelText('Steps')).toHaveProperty('value','50');
});

test('every active LoRA is sent: more than twenty are not capped, disabled ones stay out, the saved selection is untouched',async()=>{
 const loras=Array.from({length:30},(_,i)=>({name:`style-${i}.safetensors`,strength:1,enabled:i!==25}));
 localStorage.setItem('deas.pref.studio.run.loras',JSON.stringify(loras));
 vi.mocked(scanModels).mockResolvedValue([...imageModels,...loras.map(l=>({category:'loras',name:l.name,family:'sdxl',path:'/m/'+l.name,size:1,info:null}))]);
 vi.mocked(checkRecipePrerequisites).mockResolvedValue({...evidence,allowlist:{...evidence.allowlist,nodes:[...evidence.allowlist.nodes,'LoraLoader'],loras:loras.map(l=>l.name)}});
 vi.mocked(runWorkbenchJob).mockResolvedValue(heldJob('many-loras','failed'));
 render(<I18nProvider><Workbench endpoint={evidence.baseUrl} roots={{models:'/m'}}/></I18nProvider>);
 await waitFor(()=>expect(run()).toHaveProperty('disabled',false));
 expect(screen.queryByText(/LoRAs are active/)).toBeNull();
 expect(JSON.parse(localStorage.getItem('deas.pref.studio.run.loras')!)).toHaveLength(30);
 fireEvent.click(run());await waitFor(()=>expect(runWorkbenchJob).toHaveBeenCalledOnce());
 expect(vi.mocked(runWorkbenchJob).mock.lastCall![1]).toHaveProperty('loras',loras.filter(l=>l.enabled).map(({name,strength})=>({name,strength})));
});

test('manual SAM refinement omits enabled Lying Sigma without changing its authoring preference',async()=>{
 const sam='SAM3/sam3.1.safetensors';
 for(const [key,value] of Object.entries({samTargets:'eyes',samCheckpoint:sam,lyingSigma:{factor:-0.05,startPercent:0.25,endPercent:0.9}}))localStorage.setItem('deas.pref.studio.run.'+key,JSON.stringify(value));
 vi.mocked(scanModels).mockResolvedValue(imageModels);
 vi.mocked(checkRecipePrerequisites).mockResolvedValue({...evidence,allowlist:{...evidence.allowlist,nodes:[...evidence.allowlist.nodes,...lyingSigmaSamplingNodes,'SAM3_Detect'],checkpoints:[...evidence.allowlist.checkpoints,sam]}});
 vi.mocked(invoke).mockResolvedValue({path:'/out',parent:'/',entries:[{name:'source.png',path:'/out/source.png',kind:'file',media:'image',size:1,modified:1}],truncated:false});
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,blob:async()=>new Blob()})));
 vi.stubGlobal('createImageBitmap',vi.fn(async()=>({width:1024,height:640,close:vi.fn()})));
 vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(done=>done({arrayBuffer:async()=>new Uint8Array([1,2]).buffer} as Blob));
 vi.mocked(uploadMask).mockResolvedValue('source-upload.png');
 vi.mocked(autoRefine).mockResolvedValue({job:null,skipped:0});
 render(<I18nProvider><Workbench endpoint={evidence.baseUrl} roots={{models:'/m',output:'/out'}}/></I18nProvider>);
 fireEvent.click(await screen.findByRole('button',{name:'source.png'}));adopt();
 const source=screen.getByRole('img',{name:'source.png'});Object.defineProperties(source,{naturalWidth:{value:1024},naturalHeight:{value:640}});fireEvent.load(source);
 dock('Post-Processing');
 const refine=document.querySelector<HTMLButtonElement>('.wb-post [data-sam="refine"]')!;
 await waitFor(()=>expect(refine.disabled).toBe(false));fireEvent.click(refine);
 await waitFor(()=>expect(autoRefine).toHaveBeenCalledOnce());
 const intent=vi.mocked(autoRefine).mock.lastCall![1];
 expect(intent).not.toHaveProperty('lyingSigma');expect(intent).toMatchObject({inputImage:'source-upload.png',width:1024,height:640});
 expect(JSON.parse(localStorage.getItem('deas.pref.studio.run.lyingSigma')!)).toHaveProperty('factor',-0.05);
 expect(runWorkbenchJob).not.toHaveBeenCalled();
});

test('issue #68: a listed model file no pipeline can run is named in the picker with its reason, not dropped',async()=>{
 vi.mocked(scanModels).mockResolvedValue([...imageModels,{category:'diffusion_models',name:'probe.safetensors',path:'/m/probe',size:1,info:null},{category:'checkpoints',name:'broken.safetensors',path:'/m/broken',size:1,info:null,metadataError:'bad header'}]);
 vi.mocked(checkRecipePrerequisites).mockResolvedValue(evidence);
 render(<I18nProvider><Workbench endpoint={evidence.baseUrl} roots={{models:'/m'}}/></I18nProvider>);
 await screen.findByRole('option',{name:'a.safetensors'});
 const group=document.querySelector('[data-model-picker] optgroup[data-not-offered]')!;
 expect(group.getAttribute('label')).toBe('Not usable (2)');
 const options=[...group.querySelectorAll('option')];
 expect(options.map(o=>o.textContent)).toEqual([expect.stringMatching(/^broken\.safetensors — /),'probe.safetensors — Unknown architecture — no recipe can load it.']);
 expect(options.every(o=>o.disabled)).toBe(true);
 fireEvent.change(document.querySelector('[data-model-picker]')!,{target:{value:options[1].value}});
 expect(document.querySelector('[data-model-picker]')).toHaveProperty('value','a.safetensors');
});

test('a job admitted from the TVE tab appears in an idle, already mounted Studio queue',async()=>{
 const {readCurrentWorkbench,pollWorkbench}=await import('../../lib/jobs');
 const {collection}=await import('./Workbench.testHarness');
 vi.mocked(scanModels).mockResolvedValue(imageModels);vi.mocked(checkRecipePrerequisites).mockResolvedValue(evidence);
 const tve={...heldJob('tve-upscale','running',evidence.baseUrl),intent:{recipeId:'video-enhance',version:1,sourceVideo:'deas-input-1.mp4',frameRate:60,seed:1,videoPost:{upscaleModel:'2x.safetensors'}} as never,progress:{value:10,max:3600}};
 let admitted=false;
 vi.mocked(readCurrentWorkbench).mockImplementation(async()=>collection(admitted?[tve]:[]));
 vi.mocked(pollWorkbench).mockImplementation(async()=>collection(admitted?[tve]:[]));
 render(<I18nProvider><Workbench endpoint={evidence.baseUrl} roots={{models:'/m'}}/></I18nProvider>);
 await screen.findByRole('option',{name:'a.safetensors'});
 await new Promise(r=>setTimeout(r,1200));
 const polls=vi.mocked(pollWorkbench).mock.calls.length;
 await new Promise(r=>setTimeout(r,1200));
 expect(vi.mocked(pollWorkbench).mock.calls.length).toBe(polls); // idle: nothing to follow
 expect(document.querySelector('[data-job-id="tve-upscale"]')).toBeNull();
 admitted=true;
 window.dispatchEvent(new Event('deas:workbench-admitted'));
 await waitFor(()=>expect(document.querySelector('[data-job-id="tve-upscale"]')).not.toBeNull(),{timeout:3000});
},15_000);

import { expect, test } from 'vitest';
import families from '../families/builtin.json' with { type: 'json' };
import { componentFiles, defaultComponentOverrides, isComponentOverrides } from './modelComponents';
import type { LocalModel } from './models';
const model=(category:string,name:string,component?:string):LocalModel=>({category,name,component,path:'/models/'+category+'/'+name,size:1,info:null});
const family={textEncoders:['qwen_3_600m'],vaes:['wan_2.1_vae'],components:{textEncoders:['qwen3-0.6b'],vaes:['wan-2.1-vae']}};
test('header compatibility survives renaming and rejects a misleading name with a different architecture',()=>{
 const files=[model('text_encoders','dasiwaAnima_luminousLabyrinthV1_txt.safetensors','qwen3-0.6b'),model('clip','qwen_3_600m-wrong.safetensors','qwen3-vl-8b'),model('vae','vae.safetensors','wan-2.1-vae')];
 expect(componentFiles(files,family,'textEncoders')).toEqual(['dasiwaAnima_luminousLabyrinthV1_txt.safetensors']);
 expect(componentFiles(files,family,'vaes')).toEqual(['vae.safetensors']);
 expect(componentFiles(files,family,'textEncoders',true)).toHaveLength(2);
 expect(componentFiles(files,family,'vaes',true)).toEqual(['vae.safetensors']);
});
test('unknown formats keep filename hints, while All files is bounded to the slot category',()=>{
 const files=[model('text_encoders','qwen_3_600m.gguf'),model('clip','renamed.safetensors'),model('checkpoints','not-an-encoder.safetensors'),model('vae','wan_2.1_vae.safetensors')];
 expect(componentFiles(files,family,'textEncoders')).toEqual(['qwen_3_600m.gguf']);
 expect(componentFiles(files,family,'textEncoders',true)).toEqual(['qwen_3_600m.gguf','renamed.safetensors']);
 expect(componentFiles(files,family,'audioVaes',true)).toEqual(['wan_2.1_vae.safetensors']);
});
test('MOSS maps only matching companion identities and leaves renamed packed encoders to an explicit category override',()=>{
 const moss=families.find(f=>f.id==='moss-image')!;
 expect(moss).toMatchObject({multiple:16,clipType:'moss_image',pipelines:['t2i','i2i']});
 expect(moss.lora.length).toBeGreaterThan(0);
 const files=[model('text_encoders','renamed.safetensors','qwen3.5-9b'),model('text_encoders','mossImage_sft_txt_int4.safetensors'),model('clip','qwen3.5_9b_wrong.safetensors','qwen3-vl-8b'),model('vae','renamed-vae.safetensors','flux2-vae'),model('vae','flux2-vae-wrong.safetensors','wan-2.1-vae')];
 expect(componentFiles(files,moss,'textEncoders')).toEqual(['renamed.safetensors']);
 expect(componentFiles(files,moss,'vaes')).toEqual(['renamed-vae.safetensors']);
 expect(componentFiles(files,moss,'textEncoders',true)).toContain('mossImage_sft_txt_int4.safetensors');
 expect(componentFiles(files,moss,'vaes',true)).not.toContain('mossImage_sft_txt_int4.safetensors');
});

test('Windows model subfolders do not satisfy filename hints and exact model identifiers survive selection',()=>{
 const files=[model('text_encoders','qwen_3_600m\\unrelated.gguf'),model('text_encoders','folder\\qwen_3_600m.gguf')];
 expect(componentFiles(files,family,'textEncoders')).toEqual(['folder\\qwen_3_600m.gguf']);
});

test('a truncated safetensors is never offered for automatic selection', () => {
  const files=[{...model('text_encoders','minimax_h3_text_encoder (1).safetensors'),integrity:'truncated'},model('text_encoders','minimax_h3_text_encoder.safetensors')];
  expect(componentFiles(files,{textEncoders:['minimax_h3']},'textEncoders')).toEqual(['minimax_h3_text_encoder.safetensors']);
});

test('metadata and evidence conflicts exclude components even from explicit All files',()=>{
 const files=[{...model('vae','wan_2.1_vae.safetensors','wan-2.1-vae'),metadataError:'stale'}, {...model('vae','wan_2.1_vae_conflict.safetensors','wan-2.1-vae'),familyEvidence:'conflict' as const}];
 expect(componentFiles(files,family,'vaes',true)).toEqual([]);
});

test('component overrides default off and restored values require every boolean flag', () => {
 expect(Object.values(defaultComponentOverrides).every(value=>value===false)).toBe(true);
 expect(isComponentOverrides({...defaultComponentOverrides,textEncoders:true})).toBe(true);
 for(const value of [null,{},[],{...defaultComponentOverrides,textEncoders:'true'},{...defaultComponentOverrides,other:true}])expect(isComponentOverrides(value)).toBe(false);
});

test('auto-selection ranks by family pattern order: H3 defaults to the blending video VAE, not the windowed Sol decoder',()=>{
 const h3=families.find(f=>f.id==='minimax-h3')!;
 const files=[model('vae','MiniMaxH3/minimax_h3_audio_vae_fp32.safetensors'),model('vae','MiniMaxH3/minimax_h3_sol_vae_fp16.safetensors'),model('vae','MiniMaxH3/minimax_h3_video_vae_int8_convrot.safetensors'),model('vae','MiniMaxH3/minimax_h3_video_vae_fp16.safetensors')];
 const vaes=componentFiles(files,h3,'vaes');
 expect(vaes[0]).toContain('minimax_h3_video_vae_fp16');
 expect(vaes[1]).toContain('minimax_h3_video_vae_int8');
 expect(vaes[2]).toContain('minimax_h3_sol_vae');
 expect(componentFiles(files,h3,'audioVaes')).toEqual(['MiniMaxH3/minimax_h3_audio_vae_fp32.safetensors']);
});
test('componentMiss names the searched folders, the accepted identities and why each found file was passed over (#72/#74)',async()=>{
 const {componentMiss}=await import('./modelComponents');
 const files=[model('vae','sdxl_vae.safetensors','sdxl-vae'),model('vae','renamed.safetensors'),model('vae','wan_2.1_vae.gguf'),model('vae','wan_2.1_vae.safetensors','wan-2.1-vae'),model('text_encoders','t5.safetensors','t5-xxl'),{...model('vae','broken.safetensors'),integrity:'truncated'}];
 const miss=componentMiss(files,family,'vaes');
 expect(miss).toMatchObject({folders:['vae'],identities:['wan-2.1-vae'],patterns:['wan_2.1_vae'],total:4});
 expect(miss.candidates).toEqual([{name:'sdxl_vae.safetensors',reason:'header',detail:'sdxl-vae'},{name:'renamed.safetensors',reason:'name'},{name:'wan_2.1_vae.gguf',reason:'gguf'}]);
 expect(componentMiss(files,family,'vaes',10).candidates.at(-1)).toEqual({name:'broken.safetensors',reason:'blocked',detail:'integrity'});
 expect(componentMiss(files,family,'textEncoders')).toMatchObject({folders:['text_encoders','clip'],total:1,candidates:[{name:'t5.safetensors',reason:'header',detail:'t5-xxl'}]});
 expect(componentMiss([],family,'textEncoders')).toMatchObject({total:0,candidates:[]});
});

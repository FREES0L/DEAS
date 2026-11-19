import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { ModelPreview } from './ModelPreview';
import type { LocalModel } from '../../lib/models';
vi.mock('@tauri-apps/api/core',()=>({convertFileSrc:(path:string)=>'asset://'+path,isTauri:()=>true,invoke:vi.fn(async()=>{})}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
const model:LocalModel={category:'loras',name:'a.safetensors',path:'/models/a',size:1,localPreview:'/previews/a.jpg',info:{sha256:'',size:1,fetchedAt:1,civitai:{modelId:1,versionId:1,name:'A',version:'1',modelType:'LORA',category:'loras',nsfw:false,trainedWords:[],preview:'https://example.invalid/a.png'}}};
it('uses indexed JPG previews, falls back on failure and logs only the operation',()=>{
 const view=render(<ModelPreview model={model} fallback={<span>No preview</span>}/>);
 expect(view.container.querySelector('img')).toHaveProperty('src','asset:///previews/a.jpg');
 fireEvent.error(view.container.querySelector('img')!);expect(view.container.querySelector('img')).toHaveProperty('src','https://example.invalid/a.png');
 fireEvent.error(view.container.querySelector('img')!);expect(screen.getByText('No preview')).toBeTruthy();
 expect(vi.mocked(invoke).mock.calls).toEqual([['native_logs_library_error',{operation:'preview'}],['native_logs_library_error',{operation:'preview'}]]);
 view.rerender(<ModelPreview model={{...model,localPreview:'/previews/b.webp'}} fallback={<span>No preview</span>}/>);
 expect(view.container.querySelector('img')).toHaveProperty('src','asset:///previews/b.webp');
});
it('retries a previously failed cover after explicit refresh without changing provider URLs',()=>{
 const view=render(<ModelPreview model={model} fallback={<span>No preview</span>}/>);
 fireEvent.error(view.container.querySelector('img')!);fireEvent.error(view.container.querySelector('img')!);
 expect(screen.getByText('No preview')).toBeTruthy();
 view.rerender(<ModelPreview model={{...model,previewRevision:123}} fallback={<span>No preview</span>}/>);
 expect(view.container.querySelector('img')).toHaveProperty('src','asset:///previews/a.jpg?deas_preview=123');
 fireEvent.error(view.container.querySelector('img')!);expect(view.container.querySelector('img')).toHaveProperty('src','https://example.invalid/a.png');
});
it('prefers the local MP4 and falls back to a provider video with playback controls',()=>{
 const clip={...model,localPreview:'/previews/a.MP4',info:{...model.info!,civitai:{...model.info!.civitai!,preview:'https://image.civitai.com/layout-fixture/video',previewKind:'video' as const}}};
 const view=render(<ModelPreview model={clip} videoControls fallback={<span>No preview</span>}/>);
 const video=()=>view.container.querySelector('video')!;
 expect(video().getAttribute('src')).toBe('asset:///previews/a.MP4');
 expect(video().controls).toBe(true);
 expect(video().muted).toBe(true);
 fireEvent.error(video());
 expect(video().getAttribute('src')).toBe('https://image.civitai.com/layout-fixture/video');
});

it('never renders a WebKit video on the Linux desktop: native player for an unblurred local cover, fallback otherwise',async()=>{
 const agent=vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15');
 try{
  const { I18nProvider }=await import('../../i18n/I18nProvider');
  const clip={...model,localPreview:'/previews/a.mp4',info:{...model.info!,civitai:{...model.info!.civitai!,preview:'https://image.civitai.com/layout-fixture/video.mp4',previewKind:'video' as const}}};
  const card=render(<ModelPreview model={clip} fallback={<span>No preview</span>}/>);
  expect(card.container.querySelector('video')).toBeNull();expect(screen.getByText('No preview')).toBeTruthy();card.unmount();
  const remote=render(<ModelPreview model={{...clip,localPreview:undefined}} videoControls fallback={<span>No preview</span>}/>);
  expect(remote.container.querySelector('video')).toBeNull();remote.unmount();
  const detail=render(<I18nProvider><ModelPreview model={clip} videoControls fallback={<span>No preview</span>}/></I18nProvider>);
  expect(detail.container.querySelector('video')).toBeNull();
  expect(detail.container.querySelector('[data-native-video]')).toBeTruthy();
 }finally{agent.mockRestore();}
});

it('local patch: a Linux model tile shows a video cover as its native still frame and falls back when extraction fails',async()=>{
 const agent=vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15');
 try{
  vi.mocked(invoke).mockImplementation(async(cmd:string,args?:unknown)=>cmd==='native_media_reference_thumbnail'?((args as {path:string}).path.endsWith('ok.webm')?'/cache/still.png':Promise.reject(new Error('ffmpeg'))):undefined);
  const view=render(<ModelPreview model={{...model,localPreview:'/previews/ok.webm'}} fallback={<span>No preview</span>}/>);
  expect(screen.getByText('No preview')).toBeTruthy();
  await vi.waitFor(()=>expect(view.container.querySelector('img')).toHaveProperty('src','asset:///cache/still.png'));
  expect(vi.mocked(invoke)).toHaveBeenCalledWith('native_media_reference_thumbnail',{path:'/previews/ok.webm',seconds:0});
  expect(view.container.querySelector('video')).toBeNull();
  view.rerender(<ModelPreview model={{...model,localPreview:'/previews/bad.mp4'}} fallback={<span>No preview</span>}/>);
  await vi.waitFor(()=>expect(screen.getByText('No preview')).toBeTruthy());
  expect(view.container.querySelector('img')).toBeNull();
 }finally{agent.mockRestore();vi.mocked(invoke).mockImplementation(async()=>{});}
});

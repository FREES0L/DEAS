import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { LocalModel } from '../../lib/models';
import { reportLibraryError } from '../../features/downloads/libraryDiagnostics';
import { NativeVideo, nativeVideo } from '../../features/studio/NativeVideo';

function remoteVideo(model?:LocalModel) {
 const info=model?.info?.civitai;
 return info?.previewKind==='video'||/\.mp4(?:[?#]|$)/i.test(info?.preview??'');
}

// Local patch: .webm covers count too (LoRA Manager saves both).
const LOCAL_VIDEO=/\.(mp4|webm)$/i;

export function hasVideoCover(model:LocalModel) {
 return model.localPreview?LOCAL_VIDEO.test(model.localPreview):remoteVideo(model);
}

/** Local patch: a video cover's tile is a cached native still frame, so the WebView never decodes the video. */
const stills=new Map<string,Promise<string>>();
function still(path:string){let s=stills.get(path);if(!s){s=invoke<string>('native_media_reference_thumbnail',{path,seconds:0}).then(p=>typeof p==='string'&&p?convertFileSrc(p):Promise.reject(new Error('no still')));s.catch(()=>stills.delete(path));stills.set(path,s);}return s;}

function StillCover({path,className,fallback}:{path:string;className?:string;fallback:ReactNode}) {
 const [frame,setFrame]=useState<{path:string;src:string}>();
 useEffect(()=>{let alive=true;still(path).then(src=>{if(alive)setFrame({path,src});},()=>{if(alive){setFrame({path,src:''});reportLibraryError('preview');}});return()=>{alive=false;};},[path]);
 const src=frame?.path===path?frame.src:'';
 return src?<img className={className} src={src} alt="" loading="lazy" decoding="async" onError={()=>setFrame({path,src:''})}/>:<>{fallback}</>;
}

function VideoCover({src,className,controls,onError}:{src:string;className?:string;controls:boolean;onError:()=>void}) {
 const video=useRef<HTMLVideoElement>(null);
 const [visible,setVisible]=useState(()=>controls||typeof IntersectionObserver==='undefined');
 const [hovered,setHovered]=useState(false);
 const ready=controls||visible||hovered;
 useEffect(()=>{
  if(ready||!video.current||typeof IntersectionObserver==='undefined')return;
  const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))setVisible(true);});
  observer.observe(video.current);
  return ()=>observer.disconnect();
 },[ready]);
 useEffect(()=>{
  const element=video.current;
  if(!element||controls||!ready)return;
  if(hovered&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
   void element.play().catch(()=>{});
  }else if(!element.paused){
   element.pause();
  }
 },[controls,hovered,ready,src]);
 return <video ref={video} className={className} src={ready?src:undefined} preload="metadata"
  muted playsInline loop controls={controls} aria-hidden={controls?undefined:true}
  onPointerEnter={()=>{if(!controls){setVisible(true);setHovered(true);}}}
  onPointerLeave={()=>setHovered(false)} onError={onError}/>;
}

/** Reuse indexed local covers first, then cached CivitAI URLs. */
export function ModelPreview({model,className,fallback,videoControls=false}:{model?:LocalModel;className?:string;fallback:ReactNode;videoControls?:boolean}) {
 const asset=model?.localPreview?convertFileSrc(model.localPreview):undefined,local=asset&&model?.previewRevision?`${asset}${asset.includes('?')?'&':'?'}deas_preview=${model.previewRevision}`:asset,remote=model?.info?.civitai?.preview;
 const [failed,setFailed]=useState<string[]>([]);
 useEffect(()=>setFailed([]),[local,remote,model?.previewRevision]);
 const src=[local,remote].find((url):url is string=>!!url&&!failed.includes(url));
 if(!src)return <>{fallback}</>;
 const fail=()=>{setFailed(old=>[...old,src]);reportLibraryError('preview');};
 const video=src===local?LOCAL_VIDEO.test(model?.localPreview??''):remoteVideo(model);
 // Linux desktop: WebKitGTK cannot play asset:// video and every <video> starts a GStreamer
 // pipeline (crash-prone with many cards). Use the native libmpv player for an unblurred local
 // cover in the details view only; cards show the cover's still frame (local patch) and
 // provider-only video keeps the fallback.
 if(video&&nativeVideo()){
  const file=src===local&&model?.localPreview;
  if(videoControls&&file)return <NativeVideo source={{path:file}} label={model.name} loop muted/>;
  return file?<StillCover path={file} className={className} fallback={fallback}/>:<>{fallback}</>;
 }
 return video?<VideoCover key={src} className={className} src={src} controls={videoControls} onError={fail}/>:
  <img className={className} src={src} alt="" loading="lazy" decoding="async" onError={fail}/>;
}

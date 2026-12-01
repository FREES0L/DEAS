"""Real GTK/libmpv audio-only playback check (Linux, debug build, isolated profile).
Usage: python tools/verify_native_audio.py BINARY AUDIO_FILE [SCRATCH_DIR]
Opens the file through the real `native_video_open` + audio-only bounds (as NativeVideo audioOnly does for a FLAC output) on the
bundled splash page, muted, and requires the playback clock to advance. Launches and terminates only its own process.
Regression for: a generated FLAC (YuE2 / ACE-Step) never started in the Studio preview because an audio-only surface is never shown,
so the file was only loaded when a (hidden) GL surface realized.
"""
import json, os, signal, subprocess, sys, tempfile
from pathlib import Path

PROBE = r'''
(() => {
 if(!location.pathname.endsWith('/splash.html')){location.replace('/splash.html');return;}
 const invoke=window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const report=payload=>invoke('plugin:event|emit',{event:'deas-video-probe',payload});
 document.addEventListener('DOMContentLoaded',()=>{(async()=>{
  let id;
  try{
   document.querySelector('#root')?.setAttribute('style','display:none');
   const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;background:#202020;z-index:2147483647;padding:80px;';
   const el=document.createElement('div');el.style.cssText='display:block;width:400px;height:240px;background:#444';host.append(el);document.body.append(host);
   await invoke('native_startup_ready');await sleep(1200);
   id=crypto.randomUUID();
   await invoke('native_video_open',{id,source:{path:AUDIO},autoPlay:true,repeat:false,muted:true});
   const r=el.getBoundingClientRect();
   await invoke('native_video_update',{id,action:{kind:'bounds',x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height),visible:true,audioOnly:true}});
   let last;for(let i=0;i<40;i++){await sleep(200);last=await invoke('native_video_update',{id,action:{kind:'status'}});if(last.position>1)break;}
   await report({phase:'done',status:last});
  }catch(e){await report({phase:'failed',error:String(e)});}
  finally{if(id)await invoke('native_video_update',{id,action:{kind:'close'}}).catch(()=>{});await invoke('plugin:window|destroy',{label:'main'});}
 })();},{once:true});
})();
'''

def main():
    assert sys.platform == 'linux', 'Linux only'
    binary, audio, *rest = sys.argv[1:]
    out = Path(rest[0]) if rest else Path(tempfile.mkdtemp(prefix='deas-audio-probe-'))
    out.mkdir(parents=True, exist_ok=True)
    (out / 'probe.js').write_text(PROBE.replace('AUDIO', json.dumps(str(Path(audio).resolve()))), encoding='utf-8')
    env = dict(os.environ, GDK_BACKEND='x11', DEAS_VIDEO_TEST_SCRIPT=str(out / 'probe.js'), DEAS_VIDEO_PROBE='1',
               LIBGL_ALWAYS_SOFTWARE='1', WEBKIT_DISABLE_DMABUF_RENDERER='1',
               XDG_CONFIG_HOME=str(out / 'config'), XDG_DATA_HOME=str(out / 'data'), XDG_CACHE_HOME=str(out / 'cache'))
    p = subprocess.Popen([str(Path(binary).resolve())], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)
    result = None
    try:
        for line in p.stdout:
            if 'DEAS_VIDEO_PROBE ' in line:
                r = json.loads(line.split('DEAS_VIDEO_PROBE ', 1)[1])
                if r['phase'] in ('done', 'failed'):
                    result = r
                    break
    finally:
        try:
            os.killpg(p.pid, signal.SIGTERM); p.wait(timeout=5)
        except Exception:
            try: os.killpg(p.pid, signal.SIGKILL)
            except ProcessLookupError: pass
    print(json.dumps(result))
    status = (result or {}).get('status') or {}
    assert result and result['phase'] == 'done' and status.get('duration', 0) > 0 and status.get('position', 0) > 1, 'audio did not play'
    print('PASS: audio-only playback advanced to', status['position'], 's of', status['duration'], 's')

main()

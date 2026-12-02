import {cleanup,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,expect,test} from 'vitest';
import {ComponentPicker} from './ComponentPicker';
import {I18nProvider} from '../../i18n/I18nProvider';
import {componentMiss} from '../../lib/modelComponents';
import type {LocalModel} from '../../lib/models';

beforeEach(()=>localStorage.setItem('deas.locale.v1','en'));
afterEach(cleanup);
const model=(category:string,name:string,component?:string):LocalModel=>({category,name,component,path:'/m/'+name,size:1,info:null});
const family={vaes:['wan_2.1_vae'],components:{vaes:['wan-2.1-vae']}};
const picker=(models:LocalModel[],files:string[]=[])=>render(<I18nProvider><ComponentPicker label="VAE" value="" automatic={files[0]??''} files={files} all={false} onAll={()=>{}} onChange={()=>{}} miss={componentMiss(models,family,'vaes')}/></I18nProvider>);

test('an empty slot names the searched folder, what it accepts and why each found file was passed over (#72/#74)',()=>{
 picker([model('vae','sdxl_vae.safetensors','sdxl-vae'),model('vae','renamed.safetensors')]);
 const text=document.querySelector('[data-component-miss]')?.textContent??'';
 expect(text).toContain('Searched vae/ for a file this family accepts: wan-2.1-vae, *wan_2.1_vae*.');
 expect(text).toContain('2 files there do not match: sdxl_vae.safetensors (header is sdxl-vae); renamed.safetensors (no recognised header, name does not match).');
});

test('an empty folder says DEAS lists nothing there and how to register the library',()=>{
 picker([]);
 expect(screen.getByText(/DEAS lists no file in vae\/\. Add your library under Backend → Settings/)).toBeTruthy();
});

test('a slot with a matching file shows no explanation',()=>{
 picker([model('vae','v.safetensors','wan-2.1-vae')],['v.safetensors']);
 expect(document.querySelector('[data-component-miss]')).toBeNull();
});

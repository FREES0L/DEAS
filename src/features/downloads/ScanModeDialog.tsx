import { useEffect, useRef } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import '../../components/confirmDialog.css';

/** Scan Files asks first: a full rescan of every listed file, or only the files without a found CivitAI record. Escape/Cancel starts nothing. */
export function ScanModeDialog({onDone}:{onDone:(mode:'full'|'missing'|null)=>void}) {
 const {t}=useI18n();const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{dialog.current?.showModal();},[]);
 return <dialog ref={dialog} className="confirm-dialog" data-scan-mode aria-label={t('downloads.installed.scanMode')} onCancel={e=>{e.preventDefault();onDone(null);}}>
  <p>{t('downloads.installed.scanModeHelp')}</p>
  <div className="confirm-actions">
   <button type="button" autoFocus data-scan-missing onClick={()=>onDone('missing')}>{t('downloads.installed.scanMissing')}</button>
   <button type="button" data-scan-full onClick={()=>onDone('full')}>{t('downloads.installed.scanFull')}</button>
   <button type="button" onClick={()=>onDone(null)}>{t('app.cancel')}</button>
  </div>
 </dialog>;
}

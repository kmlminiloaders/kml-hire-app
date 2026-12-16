import { bookingSettings, financeSettings, invoiceSettings } from "./business-settings.js";

export const businessSettingsScript=String.raw`
const sharedSettingKeys=${JSON.stringify([...bookingSettings,...financeSettings])};
const sharedInvoiceKeys=${JSON.stringify(invoiceSettings)};
let sharedRevision=0,sharedRead=false,sharedDirty=false,sharedBusy=false,sharedEdits=0;

function sharedStatus(text){document.getElementById('sharedSettingsStatus').textContent=text;}

function applySharedSettings(result,reloadForm=true){
 sharedRead=true;sharedRevision=result.revision;sharedDirty=!reloadForm;
 for(const button of document.querySelectorAll('[data-save-settings]'))button.disabled=!result.canEdit;
 if(result.settings){
  Object.assign(db.settings,result.settings);
  refreshBondDefaults();
  if(reloadForm)loadSettings();
  persist();
  sharedStatus('Business settings synced · revision '+result.revision+'.'+(reloadForm?'':' Newer fields on this screen are still unsaved.'));
 }else{
  loadSettings();
  sharedStatus(result.canEdit?'Review this device’s settings before publishing the first shared copy.':'Waiting for the owner to publish shared settings.');
 }
}

function canRefreshSettings(){
 return !sharedDirty&&!['newjob','quotes','dryhire','invoices'].some(id=>document.getElementById(id).classList.contains('active'));
}

async function refreshSharedSettings(explicit=false){
 if(!staffScope.sharedSettings||sharedBusy||!explicit&&!canRefreshSettings())return;
 if(explicit&&sharedDirty&&!confirm('Load the latest cloud settings and discard the unsaved fields on this screen?'))return;
 const edits=sharedEdits;
 sharedBusy=true;
 try{
  const result=await apiCall('/api/business-settings');
  if(edits===sharedEdits&&(explicit||canRefreshSettings())&&(!sharedRead||explicit||result.revision!==sharedRevision))applySharedSettings(result);
 }catch(error){sharedStatus('Could not load shared settings. '+error.message);}
 finally{sharedBusy=false;}
}

async function publishSharedSettings(next){
 if(sharedBusy||!sharedRead){sharedStatus('Load the cloud settings before publishing.');return;}
 if(!sharedRevision&&!confirm('Publish this device’s saved business settings for all authorised devices?'))return;
 const settings=Object.fromEntries(sharedSettingKeys.map(key=>[key,next[key]]));
 settings.attachmentRates=attachmentRates().map((entry,index)=>next.attachmentRates?.[index]??entry.rate);
 settings.invoice=Object.fromEntries(sharedInvoiceKeys.map(key=>[key,next.invoice?.[key]??(key==='terms'?7:'')]));
 const edits=sharedEdits;
 sharedBusy=true;sharedStatus('Saving business settings…');
 try{
  const result=await apiCall('/api/business-settings',{method:'POST',body:JSON.stringify({settings,revision:sharedRevision})});
  applySharedSettings(result,edits===sharedEdits);
 }catch(error){sharedStatus('Could not save shared settings. '+error.message);}
 finally{sharedBusy=false;}
}

function installSharedSettings(){
 if(!staffScope.sharedSettings)return;
 document.getElementById('sharedSettingsCard').hidden=false;
 for(const button of document.querySelectorAll('[data-save-settings]'))button.disabled=true;
 document.getElementById('settings').addEventListener('input',event=>{
  if(/^(set|invABN|invAccount|invBSB|invTerms)/.test(event.target.id)){sharedDirty=true;sharedEdits++;}
 });
 refreshSharedSettings();
 window.addEventListener('online',()=>refreshSharedSettings());
 setInterval(()=>{if(!document.hidden)refreshSharedSettings();},15000);
}
`;

export const privatePhotoScript = String.raw`
const hirePhotoKinds=[['before','Before hire'],['after','After hire']];
const customerPhotoKinds=[['licence','Driver licence'],['vehicle','Vehicle registration']];

async function preparePrivatePhoto(file){
 const preview=URL.createObjectURL(file),image=new Image();
 try{
  image.src=preview;
  try{await image.decode();}catch{throw Error('This device could not open the image. Take a new photo or choose a JPEG or PNG.');}
  const scale=Math.min(1,2200/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.86));
  if(!jpeg||jpeg.size>3*1024*1024)throw Error('This image is too large to save. Choose a smaller photo.');
  return jpeg;
 }finally{URL.revokeObjectURL(preview);}
}

function photoControl(text){
 const button=document.createElement('button');
 button.type='button';button.className='btn';button.textContent=text;
 return button;
}

function privatePhotoGroup(recordId,kind,label){
 const group=document.createElement('details');group.className='private-photo-group';
 const summary=document.createElement('summary');summary.textContent=label;
 const picker=document.createElement('input');picker.type='file';picker.accept='image/*';picker.setAttribute('aria-label','Choose '+label.toLowerCase()+' photo');
 const upload=photoControl('Save photo'),more=photoControl('Show more photos');
 upload.disabled=true;more.hidden=true;
 const status=document.createElement('p');status.className='muted';status.setAttribute('role','status');
 const list=document.createElement('ul');
 group.append(summary,picker,upload,status,list,more);
 const path='/api/photos/'+kind+'/'+encodeURIComponent(recordId);
 let pendingId,pendingImage,loaded=false,next=null,listRequest=0;
 picker.addEventListener('change',()=>{
  pendingId=null;pendingImage=null;
  upload.disabled=!picker.files.length;
  status.textContent=picker.files.length?'Photo selected. Tap Save photo to upload.':'';
 });
 async function load(reset){
  if(!reset&&more.disabled)return;
  const serial=++listRequest;
  more.disabled=true;
  try{
   const page=await apiCall(path+(reset?'':'?cursor='+encodeURIComponent(next)));
   if(serial!==listRequest)return;
   if(reset)list.replaceChildren();
   for(const photo of page.photos){
    const item=document.createElement('li'),link=document.createElement('a');
    link.href=path+'/'+encodeURIComponent(photo.id);link.rel='noopener noreferrer';link.target='_blank';
    link.textContent='View photo · '+new Date(photo.uploaded).toLocaleString('en-AU',{timeZone:'Australia/Perth',dateStyle:'medium',timeStyle:'short'});
    item.append(link);list.append(item);
   }
   if(!list.children.length){const item=document.createElement('li');item.textContent='No saved photos.';list.append(item);}
   loaded=true;next=page.next;more.hidden=!next;
  }catch(e){if(serial===listRequest)status.textContent='Could not load photos. '+e.message;}
  finally{if(serial===listRequest)more.disabled=false;}
 }
 group.addEventListener('toggle',()=>{if(group.open&&!loaded)load(true);});
 more.addEventListener('click',()=>load(false));
 upload.addEventListener('click',async()=>{
  const file=picker.files[0];if(!file)return;
  picker.disabled=true;upload.disabled=true;status.textContent='Saving photo to the cloud…';
  try{
   pendingImage??=await preparePrivatePhoto(file);
   pendingId??=crypto.randomUUID();
   await apiCall(path+'/'+pendingId,{method:'PUT',headers:{'Content-Type':'image/jpeg'},body:pendingImage});
   pendingId=null;pendingImage=null;picker.value='';
   status.textContent='Photo saved to the cloud.';
   await load(true);
  }catch(e){status.textContent='Could not confirm the photo was saved. '+e.message;}
  finally{picker.disabled=false;upload.disabled=!picker.files.length;}
 });
 return group;
}

async function showPrivatePhotos(containerId,scope,recordId){
 const container=document.getElementById(containerId);
 if(container.dataset.record===(recordId||''))return;
 container.dataset.record=recordId||'';container.hidden=true;container.replaceChildren();
 if(!recordId)return;
 const serial=String(Number(container.dataset.serial||0)+1);
 container.dataset.serial=serial;
 try{
  const allowed=await apiCall('/api/photos');
  if(container.dataset.serial!==serial||container.dataset.record!==recordId||!allowed[scope])return;
  const title=document.createElement('h3');title.textContent=scope==='hire'?'Machine condition photos':'Private customer photos';
  const kinds=scope==='hire'?hirePhotoKinds:customerPhotoKinds;
  container.append(title,...kinds.map(([kind,label])=>privatePhotoGroup(recordId,kind,label)));
  container.hidden=false;
 }catch{if(container.dataset.serial===serial)delete container.dataset.record;}
}
`;

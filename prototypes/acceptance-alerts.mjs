// Notification intent model. No network, credentials, subscriptions or Worker registration.
export function acceptanceAlerts(){
 const pending=new Map(),seen=new Set();
 function observe(before,after,devices){
  if(before?.status!=='sent'||!before.id||before.id!==after?.id||
    after.status!=='accepted'||!after.accepted_at)return;
  for(const device of devices){
   if(!device?.optedIn||!device.id||!device.sub||device.assignedRole!=='owner')continue;
   const key=JSON.stringify([after.id,after.accepted_at,device.id,device.sub]);
   if(seen.has(key))continue;
   seen.add(key);
   pending.set(key,{deviceId:device.id,sub:device.sub,tag:crypto.randomUUID(),attempts:0});
  }
 }
 async function flush(lookup,deliver){
  for(const [key,event] of pending){
   if(event.busy)continue;
   event.busy=true;
   try{
    const device=await lookup(event.deviceId);
    if(!device?.optedIn||device.id!==event.deviceId||device.sub!==event.sub||device.assignedRole!=='owner'){
     pending.delete(key);continue;
    }
    event.attempts++;
    const status=await deliver(device.id,{type:'quote-accepted',tag:event.tag});
    if((status>=200&&status<300)||[404,410].includes(status)||event.attempts>=3)pending.delete(key);
   }finally{
    event.busy=false;
    if(event.attempts>=3)pending.delete(key);
   }
  }
 }
 return {observe,flush};
}

// Adapter for synthetic PushEvent and NotificationEvent objects. No customer data or arbitrary links.
export function attachAcceptanceHandler(scope){
 scope.addEventListener('push',event=>{
  let payload;
  try{payload=event.data.json()}catch{return}
  if(payload?.type!=='quote-accepted'||typeof payload.tag!=='string'||!/^[-a-f0-9]{36}$/.test(payload.tag))return;
  event.waitUntil(scope.registration.showNotification('KML Hire Manager',{
   body:'A quote was accepted. Open KML to review.',tag:payload.tag,renotify:false
  }));
 });
 scope.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(scope.clients.openWindow('/'));
 });
}

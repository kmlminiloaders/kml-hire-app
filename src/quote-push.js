// One designated owner device. A payload-free Web Push ping keeps the quote private.
export function enabledPush(env) {
  return env.KML_QUOTE_PUSH === "true" && env.KML_PUSH_STORE &&
    env.KML_PUSH_OWNER_SUB && env.KML_VAPID_JWK && env.KML_VAPID_PUBLIC &&
    env.KML_PUSH_CONTACT?.startsWith("mailto:") && env.KML_PUSH_OWNER_EMAIL &&
    JSON.parse(env.KML_STAFF_ROLES || "{}")[env.KML_PUSH_OWNER_EMAIL] === "owner";
}

export function deviceOwner(env, identity) {
  try {
    return !!enabledPush(env) && identity?.sub === env.KML_PUSH_OWNER_SUB &&
      identity.email?.toLowerCase() === env.KML_PUSH_OWNER_EMAIL;
  } catch { return false; }
}

function endpointURL(value) {
  const url = new URL(value);
  if (value.length > 2048 || url.username || url.password || url.hash ||
      !["https://fcm.googleapis.com","https://updates.push.services.mozilla.com",
        "https://web.push.apple.com"].includes(url.origin) || url.pathname === "/") throw Error();
  return url;
}

export async function registerDevice(req, env) {
  try {
    const endpoint = endpointURL((await req.json()).endpoint).href;
    await env.KML_PUSH_STORE.put("quote-device",JSON.stringify({
      endpoint, sub:env.KML_PUSH_OWNER_SUB, email:env.KML_PUSH_OWNER_EMAIL
    }),{expirationTtl:90*86400});
    return Response.json({ok:true});
  } catch { return Response.json({error:"Device registration unavailable."},{status:400}); }
}

const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const utf8 = data => new TextEncoder().encode(data);
const part = data => encode(utf8(JSON.stringify(data)));

export async function pushAcceptance(env) {
  try {
    if (!enabledPush(env)) return;
    const device = await env.KML_PUSH_STORE.get("quote-device","json");
    if (!device || device.sub !== env.KML_PUSH_OWNER_SUB || device.email !== env.KML_PUSH_OWNER_EMAIL) return;
    const url = endpointURL(device.endpoint);
    const key = await crypto.subtle.importKey("jwk",JSON.parse(env.KML_VAPID_JWK),
      {name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
    const data = part({typ:"JWT",alg:"ES256"})+"."+part({
      aud:url.origin,exp:Math.floor(Date.now()/1000)+3600,sub:env.KML_PUSH_CONTACT
    });
    const signature = await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,utf8(data));
    const result = await fetch(url.href,{method:"POST",redirect:"error",signal:AbortSignal.timeout(4000),
      headers:{Authorization:"vapid t="+data+"."+encode(new Uint8Array(signature))+", k="+env.KML_VAPID_PUBLIC,
        TTL:"600",Urgency:"high"},body:new Uint8Array(0)});
    if (!result.ok) throw Error();
  } catch { console.warn("Owner notification unavailable. Check push registration."); }
}

export const serviceWorker = `
self.addEventListener('push',event=>event.waitUntil(
  self.registration.showNotification('KML Hire Manager',{body:'A quote was accepted. Open the app to review.',silent:false})
));
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(clients.openWindow('/'));
});
`;

export const deviceControls = String.raw`function deviceControls(key) {
  const button=document.getElementById('quoteDevice');
  const status=document.getElementById('quoteSoundStatus');
  if (!key || !navigator.serviceWorker || !window.PushManager || !window.Notification) return;
  button.hidden=false;
  button.onclick=async()=>{
    button.disabled=true;
    try {
      if (await Notification.requestPermission()!=='granted') throw Error();
      const reg=await navigator.serviceWorker.register('/quote-alerts/sw.js');
      const worker=reg.installing||reg.waiting||reg.active;
      if (!reg.active) await new Promise((resolve,reject)=>{
        const timer=setTimeout(reject,15000);
        worker.onstatechange=()=>{if(worker.state==='activated'){clearTimeout(timer);resolve();}};
      });
      const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      await apiCall('/api/quote-device',{method:'POST',body:JSON.stringify({endpoint:sub.endpoint})});
      status.textContent='This device replaces the previous one for 90 days. Disable notifications in browser settings to stop.';
    } catch {status.textContent='Device alerts unavailable. Check permissions and sign-in.';}
    finally {button.disabled=false;}
  };
}`;

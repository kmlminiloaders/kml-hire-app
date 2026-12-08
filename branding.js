import { brandVersion, encodedBrandAssets } from "./brand-assets.js";

export { brandVersion };
export const brandPath = `/brand/${brandVersion}/`;
const publicOrigin = "https://quotes.kmlminiloaders.com.au";
const artwork = "kml-artwork.jpg";
const decoded = new Map();

export const publicBrandUrl = name => publicOrigin + brandPath + name;

function assetBytes(name) {
 if (!decoded.has(name)) decoded.set(name, Uint8Array.from(atob(encodedBrandAssets[name]), byte => byte.charCodeAt(0)));
 return decoded.get(name);
}

export const brandArtworkBytes = () => assetBytes(artwork);

export function brandedArtwork(inline = false) {
 const src = inline ? "data:image/jpeg;base64," + encodedBrandAssets[artwork] : publicBrandUrl(artwork);
 return `<img src="${src}" alt="Kendenup Mini Loaders" width="240" height="160" style="display:block;width:240px;max-width:100%;height:auto">`;
}

export function brandAssetResponse(path, method) {
 if (!path.startsWith(brandPath) || !["GET", "HEAD"].includes(method)) return null;
 const name = path.slice(brandPath.length);
 if (!Object.hasOwn(encodedBrandAssets, name)) return null;
 const contentType = name.endsWith(".jpg") ? "image/jpeg" : name.endsWith(".ico") ? "image/x-icon" : "image/png";
 return new Response(method === "HEAD" ? null : assetBytes(name), {headers:{
  "Content-Type":contentType,
  "Cache-Control":"public, max-age=31536000, immutable",
  "Access-Control-Allow-Origin":"*",
  "Cross-Origin-Resource-Policy":"cross-origin",
  "X-Content-Type-Options":"nosniff",
 }});
}

export function installedAppManifest(method) {
 const icons = [192,512].map(size => ({src:publicBrandUrl(`icon-${size}.png`),sizes:`${size}x${size}`,type:"image/png",purpose:"any"}));
 icons.push({src:publicBrandUrl("icon-maskable-512.png"),sizes:"512x512",type:"image/png",purpose:"maskable"});
 const body = {name:"KML Hire Manager",short_name:"KML Hire",description:"Kendenup Mini Loaders hire and business manager",
  id:"/",start_url:"/",scope:"/",display:"standalone",background_color:"#101719",theme_color:"#101719",icons};
 return new Response(method === "HEAD" ? null : JSON.stringify(body), {headers:{
  "Content-Type":"application/manifest+json",
  "Cache-Control":"no-cache",
  "X-Content-Type-Options":"nosniff",
 }});
}

// Spotimix service worker: works offline. It keeps the app shell, the song list and playlists from the last
// online visit, and songs you chose to save. Saved songs play without a connection.
// The player is served from /player on the Synx site, so the worker talks to the same site it runs on.
const SHELL="spotimix-shell-v1";
const MEDIA="spotimix-media-v1";
const SYNX=self.location.origin;               // the Synx server that holds the music (same site)
const BASE=new URL(self.registration.scope).pathname; // "/player/"

self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k!==SHELL&&k!==MEDIA)await caches.delete(k);
 await self.clients.claim();
})()));

self.addEventListener("fetch",e=>{
 const req=e.request;
 if(req.method!=="GET")return;
 const url=new URL(req.url);

 // Songs and covers: use a saved copy when there is one.
 if(url.origin===SYNX&&url.pathname.startsWith("/api/music/play/")){e.respondWith(media(req));return}
 // Song list, cover links and playlists: fresh when online, last copy when offline.
 if(url.origin===SYNX&&url.pathname.startsWith("/api/music/")){e.respondWith(networkFirst(req));return}
 if(url.origin!==self.location.origin)return;

 if(req.mode==="navigate"){e.respondWith(navigate(req));return}
 e.respondWith(staleWhileRevalidate(req));
});

// The page asks for a song to be saved, or removed, or asks which songs are saved.
self.addEventListener("message",e=>{
 const {type,url}=e.data||{};
 e.waitUntil((async()=>{
  const cache=await caches.open(MEDIA);
  const reply=msg=>e.source&&e.source.postMessage(msg);
  if(type==="save-song"){
   try{
    const res=await fetch(url); // full file, no Range header, so the whole song is stored
    if(!res.ok)throw new Error("Could not save this song");
    await cache.put(url,res);
    reply({type:"saved",url,ok:true});
   }catch(err){reply({type:"saved",url,ok:false,error:err.message})}
  }
  if(type==="remove-song"){await cache.delete(url);reply({type:"removed",url})}
  if(type==="list-songs"){reply({type:"songs",urls:(await cache.keys()).map(r=>r.url)})}
 })());
});

// Answers Range requests from the saved copy, so seeking works offline too.
async function media(req){
 const cache=await caches.open(MEDIA);
 const hit=await cache.match(req.url);
 if(!hit)return fetch(req);
 const range=req.headers.get("Range");
 if(!range)return hit;
 const blob=await hit.blob();
 const m=/bytes=(\d*)-(\d*)/.exec(range);
 if(!m)return hit;
 let start=m[1]===""?blob.size-Number(m[2]):Number(m[1]);
 let end=m[2]===""||m[1]===""?blob.size-1:Number(m[2]);
 end=Math.min(end,blob.size-1);
 return new Response(blob.slice(start,end+1),{status:206,headers:{
  "Content-Type":hit.headers.get("Content-Type")||"audio/mpeg",
  "Content-Range":`bytes ${start}-${end}/${blob.size}`,
  "Content-Length":String(end-start+1),
  "Accept-Ranges":"bytes"
 }});
}

async function networkFirst(req){
 const cache=await caches.open(SHELL);
 try{
  const res=await fetch(req);
  if(res.ok)cache.put(req.url,res.clone());
  return res;
 }catch{
  return (await cache.match(req.url))||new Response(JSON.stringify({error:"Offline"}),{status:503,headers:{"Content-Type":"application/json"}});
 }
}

async function navigate(req){
 const cache=await caches.open(SHELL);
 try{
  const res=await fetch(req);
  if(res.ok)cache.put(BASE+"index.html",res.clone());
  return res;
 }catch{
  return (await cache.match(BASE+"index.html"))||new Response("Offline. Open Spotimix once while online to save the app.",{status:503});
 }
}

async function staleWhileRevalidate(req){
 const cache=await caches.open(SHELL);
 const hit=await cache.match(req);
 const net=fetch(req).then(res=>{if(res.ok)cache.put(req,res.clone());return res}).catch(()=>null);
 return hit||(await net)||new Response("",{status:503});
}

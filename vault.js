// Locations discovered for potentially unlicensed rentals are published encrypted (vault/).
// Everything else on the page is public. The password is remembered in a cookie shared by all pages on this site.
// Include in <head>, before any script that loads data. Files are written by tools/vault.mjs.
(function(){
 if(window.StvrVault)return
 const root=new URL('.',document.currentScript.src),COOKIE='stvr_vault',te=new TextEncoder()
 const realFetch=window.fetch.bind(window)
 const saved=()=>{const m=document.cookie.match(/(?:^|; )stvr_vault=([^;]*)/);try{return m?decodeURIComponent(m[1]):''}catch{return ''}}
 const save=v=>{document.cookie=COOKIE+'='+encodeURIComponent(v)+'; path=/; max-age='+(v?34560000:0)+'; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')}
 const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
 let key=null
 const manifest=realFetch(new URL('vault/manifest.json',root),{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('vault '+r.status);return r.json()})
 async function derive(password,m){
  const base=await crypto.subtle.importKey('raw',te.encode(password.trim().toLowerCase()),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:b64(m.salt),iterations:m.iterations},base,{name:'AES-GCM',length:256},false,['decrypt'])
 }
 const decrypt=(k,buf)=>crypto.subtle.decrypt({name:'AES-GCM',iv:buf.slice(0,12)},k,buf.slice(12))
 async function tryPassword(password){
  const m=await manifest,k=await derive(password,m)
  try{await decrypt(k,b64(m.check).buffer);return k}catch{return null}
 }
 const ready=(async()=>{const p=saved();if(p)key=await tryPassword(p);return !!key})().catch(()=>false)
 // Path inside this site ('live/data.json') when the vault holds a full copy of it, else ''.
 async function held(url){
  const u=new URL(url,document.baseURI)
  if(u.origin!==root.origin||!u.pathname.startsWith(root.pathname))return ''
  let p=decodeURIComponent(u.pathname.slice(root.pathname.length));if(p===''||p.endsWith('/'))p+='index.html'
  return (await manifest).files[p]?p:''
 }
 async function full(path){
  const m=await manifest,r=await realFetch(new URL('vault/'+m.files[path].blob,root))
  if(!r.ok)throw Error('vault '+r.status)
  const plain=await decrypt(key,await r.arrayBuffer())
  return new Response(new Response(plain).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
 }
 const types={json:'application/json',geojson:'application/json',js:'text/javascript',csv:'text/csv',html:'text/html',pdf:'application/pdf'}
 const typeOf=p=>types[p.split('.').pop().toLowerCase()]||'application/octet-stream'
 window.fetch=async function(input,init){
  const url=typeof input==='string'||input instanceof URL?input:input.url
  let path=''
  try{path=await held(url)}catch{}
  if(path&&await ready){
   const m=await manifest
   return new Response(await full(path),{headers:{'content-type':typeOf(path),etag:m.files[path].blob}})
  }
  return realFetch(input,init)
 }
 // <script src> added by page code
 const src=Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype,'src')
 Object.defineProperty(HTMLScriptElement.prototype,'src',{configurable:true,enumerable:true,get:src.get,set(v){
  const el=this;let u;try{u=new URL(v,document.baseURI)}catch{}
  if(!u||u.origin!==root.origin||!/\.js$/.test(u.pathname)){src.set.call(el,v);return}
  held(u.href).then(async p=>{src.set.call(el,p&&await ready?URL.createObjectURL(new Blob([await full(p)],{type:'text/javascript'})):v)}).catch(()=>src.set.call(el,v))
 }})
 // links to protected downloads
 const onClick=async e=>{
  const a=e.target.closest&&e.target.closest('a[href]');if(!a||!/\.(csv|json|pdf)([?#]|$)/i.test(a.href)||a.dataset.vaultOk)return
  let u;try{u=new URL(a.href)}catch{return}
  if(u.origin!==root.origin||!u.pathname.startsWith(root.pathname))return
  e.preventDefault()
  const path=await held(a.href).catch(()=>'')
  if(path&&await ready){
   const url=URL.createObjectURL(new Blob([await full(path)],{type:typeOf(path)})),d=document.createElement('a')
   d.href=url;if(!/\.pdf$/i.test(path))d.download=path.split('/').pop();else d.target='_blank'
   d.dataset.vaultOk=1;document.body.append(d);d.click();d.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)
  }else if(path&&/\.pdf$/i.test(path)){show(true)}
  else{a.dataset.vaultOk=1;a.click();delete a.dataset.vaultOk}
 }
 document.addEventListener('click',onClick,true)
 let bar
 function show(focus){
  if(!bar||!bar.isConnected)build()
  bar.hidden=false;if(focus)bar.querySelector('input')?.focus()
 }
 async function build(){
  const old=bar;bar=document.createElement('div');old?.remove()
  bar.id='stvr-vault';bar.setAttribute('role','region');bar.setAttribute('aria-label','Protected locations')
  bar.style.cssText='position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:99999;max-width:min(560px,94vw);width:max-content;box-sizing:border-box;background:#123a3d;color:#fff;border-radius:10px;padding:10px 14px;font:14px/1.4 system-ui,sans-serif;box-shadow:0 3px 16px #0006'
  document.body.append(bar)
  const open=await ready,el=bar
  if(open){
   el.style.padding='5px 10px';el.style.fontSize='12px'
   el.innerHTML='🔓 Unlicensed locations shown <button type="button">Lock</button>'
   el.querySelector('button').onclick=()=>{save('');location.reload()}
  }else{
   const n=(await manifest.catch(()=>({}))).hidden
   el.innerHTML='<form style="margin:0"><button type="button" aria-label="Dismiss" style="float:right;margin-left:10px">✕</button>🔒 '+(n?Number(n).toLocaleString()+' potentially unlicensed rental':'Potentially unlicensed rental')+' locations are hidden. Everything else is shown.<div style="display:flex;gap:6px;margin-top:7px"><input type="password" autocomplete="current-password" aria-label="Password" placeholder="Password" style="flex:1;min-width:0"><button>Show them</button></div><div role="alert"></div></form>'
   el.querySelector('[aria-label=Dismiss]').onclick=()=>{el.hidden=true}
   el.querySelector('form').onsubmit=async e=>{
    e.preventDefault();const v=el.querySelector('input').value,msg=el.querySelector('[role=alert]')
    msg.textContent='Checking…'
    try{if(await tryPassword(v)){save(v.trim().toLowerCase());location.reload()}else msg.textContent='That password did not work.'}
    catch{msg.textContent='Could not check the password. Refresh and try again.'}
   }
  }
  el.querySelectorAll('button,input').forEach(x=>x.style.cssText+=';font:inherit;padding:5px 9px;border-radius:6px;border:1px solid #9fc4bb;background:#fff;color:#153738;cursor:pointer')
 }
 window.StvrVault={ready,show}
 // A page whose own HTML is protected is swapped for its full version once unlocked.
 let swapped=false
 async function start(){
  const path=await held(location.href.split(/[?#]/)[0]).catch(()=>'')
  if(path&&/\.html$/.test(path)&&!swapped&&await ready){
   swapped=true;const html=new TextDecoder().decode(await full(path))
   document.open();document.write(html);document.close()
   document.addEventListener('click',onClick,true) // document.open() drops listeners
   if(document.readyState==='loading')await new Promise(r=>document.addEventListener('DOMContentLoaded',r,{once:true}))
  }
  show()
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start()
})()

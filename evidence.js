// Photo evidence viewer shared by the static match page and the live map.
// Evidence.button(ids) returns a "View photo evidence" button for rental ids like "A123" (Airbnb) or "V456" (Vrbo).
// The gallery opens on top of the page; clicking a pair shows it large with green match lines. Esc steps back.
(function(){
 const base=new URL('.',document.currentScript.src).href
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 let data=null
 const ready=fetch(base+'evidence.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(d=>{data=d;tagStatic()}).catch(()=>{})
 const css=document.createElement('style')
 css.textContent=`.ev-btn{background:#176858;color:#fff;border:0;border-radius:6px;padding:7px 11px;margin:6px 0;cursor:pointer;font:inherit}
.ev-over{position:fixed;inset:0;z-index:100000;background:#0b1117f2;color:#e8f0f4;overflow:auto;font:15px/1.45 system-ui,sans-serif}
.ev-top{position:sticky;top:0;background:#0b1117;padding:10px 16px;display:flex;gap:12px;align-items:center;border-bottom:1px solid #2b3b47;z-index:1}
.ev-top b{flex:1}.ev-x{background:#33475a;color:#fff;border:0;border-radius:6px;padding:8px 13px;cursor:pointer;font-size:15px}
.ev-body{max-width:1100px;margin:auto;padding:12px 16px 40px}.ev-body h3{margin:18px 0 4px}.ev-body a{color:#8fd3ff}
.ev-pair{margin:12px 0}.ev-pair img{width:100%;display:block;cursor:zoom-in;border-radius:4px;background:#000}
.ev-pair small{color:#a9bac6}.ev-zoom{position:fixed;inset:0;z-index:100001;background:#000e;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:#dfe}
.ev-zoom canvas{max-width:98vw;max-height:88vh}`
 document.head.append(css)
 const has=ids=>data&&ids.some(i=>data.index[i])
 const entriesFor=ids=>[...new Set(ids.flatMap(i=>data.index[i]||[]))]
 window.Evidence={
  button(ids){ids=(ids||[]).map(String);return has(ids)?`<button class="ev-btn" data-evidence="${esc(ids.join(','))}">View photo evidence</button>`:''},
  open
 }
 document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-evidence]');if(b){e.preventDefault();e.stopPropagation();open(b.dataset.evidence.split(','))}},true)
 let keyHandler=null
 function setKeys(f){if(keyHandler)document.removeEventListener('keydown',keyHandler,true);keyHandler=f;if(f)document.addEventListener('keydown',f,true)}
 async function open(ids){await ready;if(data)openEntries(entriesFor(ids))}
 async function openEntries(entryIds){
  await ready;if(!data)return
  document.querySelector('.ev-over')?.remove()
  const o=document.createElement('div');o.className='ev-over'
  o.innerHTML='<div class="ev-top"><b>Photo evidence</b><button class="ev-x">Close ✕</button></div><div class="ev-body">Loading…</div>'
  document.body.append(o)
  const close=()=>{o.remove();setKeys(null)}
  o.querySelector('.ev-x').onclick=close
  setKeys(e=>{if(e.key==='Escape'&&!document.querySelector('.ev-zoom')){e.stopPropagation();close()}})
  const body=o.querySelector('.ev-body'),all=[]
  const ents=await Promise.all(entryIds.map(id=>fetch(base+'evidence/'+id+'.json').then(r=>r.json()).catch(()=>null)))
  body.innerHTML=ents.filter(Boolean).map(en=>{
   const start=all.length;all.push(...en.pairs)
   return `<h3>${esc(en.rental)} ↔ ${esc(en.property)}</h3><p><a href="${esc(en.url)}" target="_blank" rel="noopener">${esc(en.label)} listing ↗</a> · ${en.basis?esc(en.basis)+' · ':''}${en.matched} matched photo pairs from ${Number(en.compared).toLocaleString()} comparisons · strongest ${en.pairs.length} shown · rental photo on the left</p>`+
    en.pairs.map((p,i)=>`<div class="ev-pair"><img loading="lazy" data-i="${start+i}" src="${base+esc(p.img)}" alt="Rental and property photos side by side"><small>${p.n} matching features · ${esc(p.m)} · click for match lines</small></div>`).join('')
  }).join('')||'<p>No photo evidence published for this listing yet.</p>'
  body.querySelectorAll('img[data-i]').forEach(im=>im.onclick=()=>zoom(all,+im.dataset.i,()=>setKeys(e=>{if(e.key==='Escape'){e.stopPropagation();close()}})))
 }
 function zoom(all,i,back){
  document.querySelector('.ev-zoom')?.remove()
  const z=document.createElement('div');z.className='ev-zoom'
  const cv=document.createElement('canvas'),cap=document.createElement('div');z.append(cv,cap);document.body.append(z)
  const p=all[i],done=()=>{z.remove();back()},go=d=>zoom(all,(i+d+all.length)%all.length,back)
  setKeys(e=>{e.stopPropagation();if(e.key==='Escape')done();else if(e.key==='ArrowRight')go(1);else if(e.key==='ArrowLeft')go(-1)})
  z.onclick=done
  cap.textContent=`Pair ${i+1} of ${all.length} · ${p.n} matching features · ${p.p.length?p.p.length+' match lines':'no match lines for this pair'} · ← → next · Esc or click to go back`
  const im=new Image();im.src=base+p.img
  im.decode().then(()=>{
   const k=Math.min(innerWidth*.98/im.naturalWidth,innerHeight*.86/im.naturalHeight,2.5)
   const W=Math.round(im.naturalWidth*k),H=Math.round(im.naturalHeight*k),L=W*p.s,R=W-L
   cv.width=W;cv.height=H;const c=cv.getContext('2d');c.drawImage(im,0,0,W,H)
   c.strokeStyle='rgba(40,255,100,.8)';c.fillStyle='#3f6';c.lineWidth=1.3
   for(const [x,y,u,v] of p.p){c.beginPath();c.moveTo(x*L,y*H);c.lineTo(L+u*R,v*H);c.stroke();c.beginPath();c.arc(x*L,y*H,2.2,0,7);c.arc(L+u*R,v*H,2.2,0,7);c.fill()}
  }).catch(()=>cap.textContent='Photo unavailable')
 }
 // Static page: a searchable list of every user-approved match with photo evidence, above the match cards.
 function evidenceList(box){
  const ents=Object.entries(data.entries).sort((a,b)=>a[1].property.localeCompare(b[1].property))
  const sec=document.createElement('section');sec.className='ev-list'
  sec.innerHTML=`<style>.ev-list{border:1px solid #9bb;border-radius:8px;padding:10px 14px;margin:12px 0}.ev-list li{margin:4px 0}.ev-list input{margin:6px 0;padding:6px;width:min(420px,90%)}</style>
<details><summary><b>Photo evidence · ${ents.length} matches</b> (photo-review approvals, plus license / parcel matches where at least two photo pairs agree; every photo compared, strongest pairs with match lines)</summary>
<input placeholder="Filter by address or listing ID"><ul></ul></details>`
  const ul=sec.querySelector('ul'),inp=sec.querySelector('input')
  const draw=()=>{const q=inp.value.toLowerCase();ul.innerHTML=ents.filter(([,e])=>(e.rental+' '+e.property).toLowerCase().includes(q)).slice(0,300)
   .map(([id,e])=>`<li>${esc(e.rental)} → ${esc(e.property)} · ${e.matched} matched photo pairs <button class="ev-btn" data-evidence-entry="${esc(id)}">View photo evidence</button></li>`).join('')}
  inp.oninput=draw;draw();box.before(sec)
 }
 document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-evidence-entry]');if(b){e.preventDefault();openEntries([b.dataset.evidenceEntry])}},true)
 // Static page: add the button to each match card ("Airbnb <id> → address").
 function tagStatic(){
  autoTag()
  const box=document.getElementById('matches');if(!box||!data)return
  evidenceList(box)
  const tag=()=>box.querySelectorAll('article').forEach(a=>{
   if(a.dataset.ev)return;a.dataset.ev=1
   const m=(a.querySelector('h2')?.textContent||'').match(/Airbnb\s+(\d+)/)
   const html=m&&Evidence.button(['A'+m[1]]);if(html)a.querySelector('h2').insertAdjacentHTML('afterend',html)})
  tag();new MutationObserver(tag).observe(box,{childList:true})
 }
 // Every page: next to any Airbnb / Vrbo link (map popups, cards, table rows) add the button when that
 // listing has published evidence, unless a button for it is already there.
 const idOf=h=>{let m=h.match(/airbnb\.[a-z.]+\/rooms\/(?:plus\/)?(\d+)/i);if(m)return 'A'+m[1];m=h.match(/vrbo\.com\/(?:[a-z-]+\/)*(\d{4,})/i);return m?'V'+m[1]:null}
 const PLACE='.leaflet-popup-content,article,tr,li,aside,section,details,[class*=card],[class*=panel],[id*=panel],[id*=detail]'
 function autoTag(){
  if(!data)return
  document.querySelectorAll('a[href*="airbnb."]:not([data-ev-seen]),a[href*="vrbo.com"]:not([data-ev-seen])').forEach(a=>{
   a.dataset.evSeen=1
   if(a.closest('.ev-over,.ev-list'))return
   const id=idOf(a.href);if(!id||!data.index[id])return
   // look for an existing button up to the enclosing popup/card/row, or 4 levels up
   let box=a.parentElement
   for(let n=0;box&&box!==document.body;n++,box=box.parentElement){
    if([...box.querySelectorAll('[data-evidence]')].some(b=>b.dataset.evidence.split(',').includes(id)))return
    if(n>=4||box.matches(PLACE))break
   }
   a.insertAdjacentHTML('afterend',' '+Evidence.button([id]))
  })
 }
 let queued=false
 new MutationObserver(()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;autoTag()})}}).observe(document.documentElement,{childList:true,subtree:true})
})()

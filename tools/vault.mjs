// Encrypts the locations discovered for potentially unlicensed rentals before they are published.
//
//   node tools/vault.mjs lock      write public copies without those locations, plus encrypted full copies in vault/
//   node tools/vault.mjs unlock    put the full files back in this folder (do this before running the other tools)
//   node tools/vault.mjs check     fail if a protected location is readable in a managed file
//
// Password: STVR_VAULT_PASSWORD, default "visitor". Never commit while unlocked: run lock first.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import {webcrypto as wc, createHash} from 'node:crypto'
const ROOT=path.resolve(import.meta.dirname,'..'),V=path.join(ROOT,'vault'),MAN=path.join(V,'manifest.json')
const cfg=JSON.parse(fs.readFileSync(path.join(ROOT,'tools/vault.config.json'),'utf8'))
const password=(process.env.STVR_VAULT_PASSWORD||'visitor').trim().toLowerCase()
const abs=p=>path.join(ROOT,p),has=p=>fs.existsSync(abs(p)),read=p=>fs.readFileSync(abs(p))
const write=(p,b)=>{fs.mkdirSync(path.dirname(abs(p)),{recursive:true});fs.writeFileSync(abs(p),b)}
// line endings are ignored so a Windows checkout still compares equal
const sha=b=>createHash('sha256').update(Buffer.from(b).toString('latin1').replace(/\r\n/g,'\n'),'latin1').digest('hex')
const man=fs.existsSync(MAN)?JSON.parse(fs.readFileSync(MAN,'utf8')):{salt:Buffer.from(wc.getRandomValues(new Uint8Array(16))).toString('base64'),iterations:200000,files:{}}
const base=await wc.subtle.importKey('raw',Buffer.from(password),'PBKDF2',false,['deriveKey'])
const key=await wc.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:Buffer.from(man.salt,'base64'),iterations:man.iterations},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
const enc=async b=>{const iv=wc.getRandomValues(new Uint8Array(12));return Buffer.concat([iv,Buffer.from(await wc.subtle.encrypt({name:'AES-GCM',iv},key,b))])}
const dec=async b=>Buffer.from(await wc.subtle.decrypt({name:'AES-GCM',iv:b.subarray(0,12)},key,b.subarray(12)))
if(man.check)await dec(Buffer.from(man.check,'base64')).catch(()=>{console.error('Wrong password for this vault');process.exit(1)})
const stored=async p=>zlib.gunzipSync(await dec(fs.readFileSync(path.join(V,man.files[p].blob))))

const J=b=>JSON.parse(b.toString('utf8').replace(/^\uFEFF/,''))
const digits=x=>String(x??'').replace(/^[^0-9]*/,'').replace(/[^0-9].*$/,'')
const street=a=>String(a||'').toUpperCase().split(',')[0].split('_')[0].split('/').pop().replace(/[^A-Z0-9]+/g,' ').trim()
const TYPES={DRIVE:'DR',STREET:'ST',AVENUE:'AVE',COURT:'CT',LANE:'LN',ROAD:'RD',CIRCLE:'CIR',PLACE:'PL',BOULEVARD:'BLVD',TERRACE:'TER',TRAIL:'TRL',POINT:'PT',EAST:'E',WEST:'W',NORTH:'N',SOUTH:'S'}
const norm=t=>String(t).toUpperCase().replace(/[^A-Z0-9]+/g,' ').split(' ').map(w=>TYPES[w]||w).join(' ')
const warned=new Set // flagged on any current map
const flags={ids:new Set,streets:new Set,realtor:new Set}
const flagStreet=a=>{const s=norm(street(a));if(/^\d+ [A-Z0-9]+ [A-Z0-9]/.test(s))flags.streets.add(s)}
const hitId=t=>(String(t).match(/\d{5,20}/g)||[]).some(x=>flags.ids.has(x))
const hitStreet=t=>{const n=' '+norm(t)+' ';for(const s of flags.streets)if(n.includes(' '+s+' '))return true;return false}
const hitRealtor=t=>{for(const r of flags.realtor)if(t.includes(r))return true;return false}
const hit=t=>hitId(t)||hitStreet(t)||hitRealtor(t)

// split CSV text into raw records, keeping quoted line breaks
function csvRows(t){const out=[];let s=0,q=false;for(let i=0;i<t.length;i++){const c=t[i];if(c==='"')q=!q;else if(c==='\n'&&!q){out.push(t.slice(s,i+1));s=i+1}}if(s<t.length)out.push(t.slice(s));return out}
const LICENSED=/^(license_shown|license_not_shown)$/
const redact={
 map(b){const d=J(b),hidden={total:0,by:{}},keep=[],gone=new Set
  for(const r of d.records){if(r.status==='warning'||r.protect||r.platforms.some(p=>warned.has(digits(p[1])))){hidden.total++;const j=r.j||r.area;hidden.by[j]=(hidden.by[j]||0)+1;if(r.pin)gone.add(r.pin)}else keep.push(r)}
  const used=new Set(keep.map(r=>r.pin));for(const p of gone)if(!used.has(p)&&!d.parcels[p]?.licenses.length)delete d.parcels[p]
  d.records=keep;d.hidden=hidden;return JSON.stringify(d)},
 evidence(b){const d=J(b),gone=new Set
  for(const [k,es] of Object.entries(d.index))if(flags.ids.has(digits(k)))es.forEach(e=>gone.add(e))
  for(const [k,e] of Object.entries(d.entries))if(hitId(e.rental)||hitStreet(e.property))gone.add(k)
  for(const k of gone)delete d.entries[k]
  for(const k of Object.keys(d.index)){d.index[k]=d.index[k].filter(e=>!gone.has(e));if(flags.ids.has(digits(k))||!d.index[k].length)delete d.index[k]}
  return JSON.stringify(d)},
 rows(b){const d=J(b),f=r=>LICENSED.test(r.category)?!hitId(r.airbnb):!hit(JSON.stringify(r))
  const out=Array.isArray(d)?d.filter(f):Object.fromEntries(Object.entries(d).map(([k,v])=>[k,['records','matches','images','manual_locations'].includes(k)?v.filter(f):k==='county_likely_unlicensed'?[]:v]))
  return JSON.stringify(out,null,1)+'\n'},
 listings(b){const d=J(b);for(const k of Object.keys(d.listings))if(hitId(k))delete d.listings[k];return JSON.stringify(d)},
 csv(b){const [h,...r]=csvRows(b.toString('utf8'));return h+r.filter(x=>/(^|,)(license_shown|license_not_shown)(,)/.test(x)?!hitId(x):!hit(x)).join('')},
 csvAll(b){return csvRows(b.toString('utf8'))[0]},
 articles(b){return b.toString('utf8').replace(/<article[\s\S]*?<\/article>/g,a=>/data-licensed="0"/.test(a)||hit(a)?'':a)},
 tables(b){const t=b.toString('utf8'),i=t.indexOf('('),j=t.lastIndexOf(')'),d=JSON.parse(t.slice(i+1,j));for(const x of d.tables)x.rows=x.rows.filter(r=>r.licensed!==false&&!hit(r.html));return t.slice(0,i+1)+JSON.stringify(d)+t.slice(j)},
 page(b,p){return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Protected match</title><script src="'+'../'.repeat(p.split('/').length-1)+'vault.js"></script></head><body style="font:17px system-ui;max-width:700px;margin:40px auto;padding:20px"><h1>Protected match</h1><p>This potentially unlicensed rental location is hidden. Enter the password below to see it.</p></body></html>\n'},
 remove(){return null}
}
// Which rentals are protected. Reads full (unlocked) files; a rental the current map shows as licensed is never flagged from older lists.
function collect(full){
 const s=cfg.flags,licensed=new Set
 const maps=(s.maps||[]).map(f=>J(full(f)))
 for(const m of maps)for(const r of m.records)if(r.status==='warning'||r.protect){ // protect: no longer counted as unlicensed, still kept private
  for(const p of r.platforms){const id=digits(p[1]);if(id){flags.ids.add(id);warned.add(id)}}
  if(m.parcels[r.pin])flagStreet(m.parcels[r.pin].address)}
 for(const m of maps)for(const r of m.records)if(['shown','hidden','mid'].includes(r.status))for(const p of r.platforms){const id=digits(p[1]);if(id&&!warned.has(id))licensed.add(id)}
 for(const x of s.licensedIds||[])licensed.add(x)
 for(const x of extra){flags.ids.add(x);licensed.delete(x)}
 for(const f of s.audits||[]){const d=J(full(f));for(const r of Array.isArray(d)?d:d.records)if(r.category==='unlicensed'&&!licensed.has(r.airbnb)){flags.ids.add(r.airbnb);flagStreet(r.address)}}
 for(const f of s.countyList||[])for(const r of J(full(f)).county_likely_unlicensed)if(!licensed.has(r.airbnb)){flags.ids.add(r.airbnb);flagStreet(r.street||r.address)}
 for(const f of s.catalogs||[])for(const r of J(full(f)))if(/^No normalized-list/.test(r.license_context)&&!licensed.has(r.airbnb)){flags.ids.add(r.airbnb);flags.realtor.add(r.realtor)}
}
function expand(f){ // {glob:'evidence/*.json'}
 if(f.path)return [f.path]
 const dir=path.dirname(f.glob),ext=path.extname(f.glob),names=new Set(fs.existsSync(abs(dir))?fs.readdirSync(abs(dir)).filter(n=>n.endsWith(ext)):[])
 for(const p of Object.keys(man.files))if(path.posix.dirname(p)===dir&&p.endsWith(ext))names.add(path.posix.basename(p))
 return [...names].sort().map(n=>dir+'/'+n)
}
async function fullFiles(){ // path -> full bytes, from the folder unless the folder holds the public copy we wrote
 const out=new Map
 for(const f of cfg.files)for(const p of expand(f)){
  const m=man.files[p],cur=has(p)?read(p):null
  if(m&&(!cur||sha(cur)===m.public))out.set(p,await stored(p));else if(cur)out.set(p,cur)
 }
 return out
}
// Listings flagged on another site's current map: kept encrypted. Replace with: lock --extra-ids=<json file>
const EXTRA=path.join(V,'extra.bin'),extraArg=process.argv.find(a=>a.startsWith('--extra-ids='))
const extra=extraArg?JSON.parse(fs.readFileSync(extraArg.slice(12),'utf8')):fs.existsSync(EXTRA)?JSON.parse(await dec(fs.readFileSync(EXTRA))):[]
if(extraArg){fs.mkdirSync(V,{recursive:true});fs.writeFileSync(EXTRA,await enc(Buffer.from(JSON.stringify(extra))))}
const cmd=process.argv[2]
if(cmd==='unlock'){let n=0;for(const p of Object.keys(man.files)){write(p,await stored(p));n++}console.log('Restored',n,'full files. Run lock before committing.')}
else if(cmd==='lock'||cmd==='check'){
 const files=await fullFiles();collect(p=>files.get(p)||read(p))
 if(cmd==='check'){
  let bad=0;for(const f of cfg.files)for(const p of expand(f)){if(!has(p))continue
   const want=apply(f,p,files.get(p));if(want===undefined)continue
   if(want===null||sha(want)!==sha(read(p))){console.log('EXPOSED',p);bad++}}
  console.log(bad?bad+' files need locking':'All managed files are locked');process.exit(bad?1:0)
 }
 const next={},old=man.files
 for(const f of cfg.files)for(const p of expand(f)){
  const b=files.get(p);if(!b)continue
  const pub=apply(f,p,b);if(pub===undefined){if(old[p])write(p,b);continue}
  const o=old[p]
  if(o&&!sameRecords(f,b,await stored(p))&&!process.argv.includes('--force')){console.error('Refusing: '+p+' was edited while locked and lost its protected rows. Run unlock, reapply the edit, then lock (or --force).');process.exit(1)}
  let blob=o?.blob
  if(!o||!(await stored(p)).equals(b)){blob=createHash('sha256').update(p+man.salt).digest('hex').slice(0,20)+'.bin';fs.mkdirSync(V,{recursive:true});fs.writeFileSync(path.join(V,blob),await enc(zlib.gzipSync(b,{level:9})))}
  if(pub===null)fs.rmSync(abs(p),{force:true});else write(p,pub)
  next[p]={blob,public:pub===null?'':sha(pub)}
 }
 for(const [p,o] of Object.entries(old))if(!next[p])fs.rmSync(path.join(V,o.blob),{force:true})
 man.files=next;man.hidden=cfg.flags.maps?J(read(cfg.flags.maps[0])).hidden.total:cfg.hidden
 man.check??=(await enc(Buffer.from('ok'))).toString('base64')
 fs.writeFileSync(MAN,JSON.stringify(man)+'\n')
 console.log('Locked',Object.keys(next).length,'files;',flags.ids.size,'listing IDs and',flags.streets.size,'addresses protected')
}else{console.error('Usage: node tools/vault.mjs lock|unlock|check');process.exit(2)}
// undefined: nothing to protect in this file. null: remove the public copy.
function apply(f,p,b){
 if(f.kind==='page'||f.kind==='remove'){const t=f.kind==='remove'?path.basename(p):b.toString('utf8');const e=f.by&&J(b);if(!(e?hitId(e.rental)||hitStreet(e.property):hit(t)))return undefined}
 return redact[f.kind](b,p)
}
// a file edited while locked no longer holds the protected rows the vault has
function sameRecords(f,b,o){if(!['csv','rows','csvAll'].includes(f.kind))return true
 const n=x=>{const t=x.toString('utf8');return [...flags.ids].filter(i=>t.includes(i)).length};return !(n(o)>0&&n(b)===0)}

// Candidate rankings are screening aids, never verification or probabilities.
window.CandidateFinder=(()=>{
 const base='candidate_data/', cache=new Map(), tileCache=new Map();
 const get=path=>{if(!cache.has(path)){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);const request=fetch(path,{signal:controller.signal}).then(r=>{if(!r.ok)throw Error('Could not load '+path);return r.json()}).catch(e=>{cache.delete(path);throw e}).finally(()=>clearTimeout(timer));cache.set(path,request)}return cache.get(path)};
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const pin=x=>String(x||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const num=x=>x===null||x===undefined||x===''||!Number.isFinite(Number(x))?null:Number(x);
 const name=x=>String(x||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z]+/g)||[];
 const searchText=x=>String(x??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
 const searchValues=x=>x==null?'':Array.isArray(x)?x.map(searchValues).join(' '):typeof x==='object'?Object.values(x).map(searchValues).join(' '):String(x);
 const matchedOwnerNames=(host,owner,nick)=>{
  const words=name(host),other=name(owner);if(!words.length||!other.length)return new Set();
  if(words.length>4||/\b(llc|inc|properties|rentals|management|hosting|realty|trust|company)\b/i.test(host))return new Set();
  const hostNames=words.filter(w=>w.length>=2&&!['and','the','with','host','by'].includes(w));
  return new Set(other.filter(w=>hostNames.some(h=>w===h||(nick[h]||[]).includes(w))));
 };
 const highlightOwner=(owner,matches)=>String(owner||'Unavailable').split(/(\p{L}+)/u).map(part=>matches.has(name(part)[0])?'<span class="owner-name-match">'+esc(part)+'</span>':esc(part)).join('');
 // Distance to polygon boundary, or zero when inside; coordinates are projected locally to meters.
 function distance(point,geometry){
  if(!geometry||!['Polygon','MultiPolygon'].includes(geometry.type))return Infinity;
  const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
  const sx=111320*Math.cos(point[0]*Math.PI/180),sy=110574;
  let min=Infinity,inside=false;
  for(const poly of polygons){let inOuter=false,inHole=false;
   poly.forEach((ring,idx)=>{let inRing=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
     const a=ring[j],b=ring[i],ax=(a[0]-point[1])*sx,ay=(a[1]-point[0])*sy,bx=(b[0]-point[1])*sx,by=(b[1]-point[0])*sy;
     if(((ay>0)!==(by>0))&&(0<(bx-ax)*(-ay)/(by-ay)+ax))inRing=!inRing;
     const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));
     min=Math.min(min,Math.hypot(ax+t*dx,ay+t*dy));
    }
    if(idx===0)inOuter=inRing;else if(inRing)inHole=true;
   });if(inOuter&&!inHole)inside=true;
  }
  return inside?0:min;
 }
 async function render(container,aid,record,registry,jurisdiction){
  container.textContent='Loading nearby property candidates…';
  try{
   const [manifest,details,nick,ownership]=await Promise.all([get('nearby_parcels/manifest.json'),get(base+'listing_details.json?v=truenas-type-details-2'),get(base+'nicknames.json'),get(base+'ownership_indicators.json?v=2025-1').catch(()=>null)]);
   const lat=record.center[0],lon=record.center[1],dlat=550/110574,dlon=550/(111320*Math.cos(lat*Math.PI/180)),wanted=[];
   for(let x=Math.floor((lon-dlon)*50);x<=Math.floor((lon+dlon)*50);x++)for(let y=Math.floor((lat-dlat)*50);y<=Math.floor((lat+dlat)*50);y++){
    const file=manifest.tiles[`${x},${y}`];if(file){if(!tileCache.has(file))tileCache.set(file,get('nearby_parcels/'+file).catch(error=>{tileCache.delete(file);throw error}));wanted.push(tileCache.get(file))}
   }
   const tiles=await Promise.all(wanted), features=new Map();
   for(const tile of tiles)for(const f of tile.features){const id=f.properties?.OBJECTID??pin(f.properties?.PIN);if(!features.has(id)){const dist=distance(record.center,f.geometry);if(dist<=550)features.set(id,{f,dist})}}
   const rows=[...features.values()].sort((a,b)=>a.dist-b.dist||String(a.f.properties?.PIN).localeCompare(String(b.f.properties?.PIN)));
   const buckets=[...new Set(rows.map(r=>pin(r.f.properties?.PIN)).filter(Boolean).map(p=>[...p].reduce((a,c)=>a+c.charCodeAt(0),0)%64))];
   const loaded=[];
   for(let i=0;i<buckets.length;i+=6)loaded.push(...await Promise.all(buckets.slice(i,i+6).map(n=>get(base+'properties-'+String(n).padStart(2,'0')+'.json'))));
   const byPin=Object.assign({},...loaded);
   const licenses=new Map();for(const license of registry.records){const p=pin(license.sagis_pin||license.parcel_pin);if(p){if(!licenses.has(p))licenses.set(p,[]);licenses.get(p).push(license)}}
   const listing=details[aid]||{},host=listing.host||record.host_name,bed=num(listing.bedrooms??record.bedrooms),bath=num(listing.bathrooms??record.bathrooms);
   rows.forEach((row,i)=>{
    const p=row.f.properties||{},data=byPin[pin(p.PIN)]||{},assessor=data.assessor||{},real=data.realtor||[],matchedLicenses=licenses.get(pin(p.PIN))||[];
    const rb=real.map(x=>num(x.bed)).filter(x=>x!==null),rba=real.map(x=>num(x.bath)).filter(x=>x!==null);
    const ab=num(assessor.bed),af=num(assessor.full),ah=num(assessor.half),assBath=af===null||ah===null?null:af+ah*.5;
    const bedMatch=bed!==null&&(rb.includes(bed)||ab===bed),bathMatch=bath!==null&&(rba.includes(bath)||assBath===bath);
    const bothMatch=bed!==null&&bath!==null&&((ab===bed&&assBath===bath)||real.some(x=>num(x.bed)===bed&&num(x.bath)===bath));
    const nameMatches=matchedOwnerNames(host,assessor.owner||p.Owner,nick),nameMatch=nameMatches.size>0,nearest=record.radius_meters===0&&i===0;
    const indicator=ownership?.parcels?.[pin(p.PIN)]||null;
    row.businessOwner=indicator?.[0]===1;row.businessKnown=indicator?.[0]===0||indicator?.[0]===1;
    row.mailingStatus=indicator?.[1]||'unknown';row.differentMail=row.mailingStatus.startsWith('different_');
    row.ownerParcelCount=Number.isFinite(indicator?.[2])?indicator[2]:null;row.multipleParcels=row.ownerParcelCount>1;
    row.permitHosts=[...new Set(matchedLicenses.filter(x=>['licensed','source_listed'].includes(x.license_state)).flatMap(x=>[x.host_name,x.host,x.operator_name,x.licensee_name,x.renewal_fields?.['Rental Agent Name'],x.renewal_fields?.['Business Name']].filter(v=>typeof v==='string'&&v.trim()).map(v=>v.trim())))];
    row.signals=[nameMatch&&'Host / owner name',bathMatch&&'Bathrooms',nearest&&'Nearest parcel (0 m radius)',bedMatch&&'Bedrooms',bothMatch&&'Bedrooms and bathrooms',row.businessOwner&&'Business / trust owner name',row.differentMail&&(row.mailingStatus==='different_po_box'?'Mailing address is a PO box':'Different mailing address'),row.multipleParcels&&'Same recorded owner on '+row.ownerParcelCount+' parcels'].filter(Boolean);
    row.score=row.signals.length;row.assessor=assessor;row.real=real;row.licenses=matchedLicenses;row.bed=ab;row.bath=assBath;row.nameMatches=nameMatches;row.bedMatch=bedMatch;row.bathMatch=bathMatch;row.nameMatch=nameMatch;
    row.searchText=searchText(searchValues([p,assessor,real,matchedLicenses,row.permitHosts,row.signals]));
    row.exactLicensed=record.radius_meters===0&&row.dist<0.01&&matchedLicenses.some(x=>['licensed','source_listed'].includes(x.license_state));
   });
   rows.sort((a,b)=>(record.radius_meters===0?a.dist-b.dist:0)||Number(b.exactLicensed)-Number(a.exactLicensed)||b.score-a.score||a.dist-b.dist);
   const card=(r)=>{const p=r.f.properties||{},address=p.PropAddress_Full||'Address unavailable',city=p.PropAddress_City||'',url='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([address,city,'GA'].join(', ')),first=r.f.geometry.type==='Polygon'?r.f.geometry.coordinates[0][0]:r.f.geometry.coordinates[0][0][0],street='https://www.google.com/maps/@?api=1&map_action=pano&viewpoint='+encodeURIComponent(first[1]+','+first[0]),mailLabel=({same:'same',different_street:'different street',different_unit:'different unit',different_state:'different state',different_po_box:'PO box',unknown:'unknown'})[r.mailingStatus]||'unknown';
    return `<article class="candidate-card"><b>${esc(address)}${city?', '+esc(city):''}</b><br><b>Listing jurisdiction:</b> ${esc(jurisdiction||'Unknown')}<br>${r.permitHosts.length?'<b>Permit agent / business:</b> '+esc(r.permitHosts.join(', '))+'<br>':''}${r.exactLicensed?'<b>0 m center inside a licensed parcel</b><br>':''}<span aria-label="${r.score} matching signals">${'🟩'.repeat(r.score)||'No matching signals'}</span> · ${Math.round(r.dist)} m to parcel<br>${r.signals.length?esc(r.signals.join(' · '))+'<br>':''}Parcel: ${esc(p.PIN||'Unavailable')}<br>Owner: ${highlightOwner(r.assessor.owner||p.Owner,r.nameMatches)}<br>${ownership?'<small>2025 ownership: '+(r.businessKnown?(r.businessOwner?'Business / trust name':'No business / trust name clue'):'Owner type unknown')+' · Mailing: '+esc(mailLabel)+' · Same recorded owner: '+(r.ownerParcelCount??'?')+' parcels</small><br>':''}Assessor: ${r.bed??'?'} bedrooms · ${r.bath??'?'} bathrooms<br>${r.real.length?'Realtor: '+r.real.map(x=>esc(x.bed??'?')+' bedrooms / '+esc(x.bath??'?')+' bathrooms').join('; ')+'<br>':''}${r.licenses.length?'<details><summary>License records ('+r.licenses.length+')</summary>'+r.licenses.map(x=>'<p><b>'+esc(x.permit||'Permit number unavailable')+'</b> · '+esc(x.license_state==='licensed'||x.license_state==='source_listed'?'Listed as licensed':'Status requires review')+(x.unit?' · unit '+esc(x.unit):'')+(x.expiration?' · expires '+esc(x.expiration):'')+(x.approved_capacity?' · capacity '+esc(x.approved_capacity):'')+(x.status?' · source status '+esc(x.status):'')+'</p>'+(x.renewal_match_note?'<p>'+esc(x.renewal_match_note)+'</p>':'')+(x.renewal_fields?'<dl>'+Object.entries(x.renewal_fields).filter(([k,v])=>v!==null&&v!=="").map(([k,v])=>'<dt><b>'+esc(k)+'</b></dt><dd>'+esc(v)+'</dd>').join('')+'</dl>':'')+'<small>Source: '+esc(x.renewal_source||x.source_file||'saved registry')+'</small>').join('')+'</details>':'No license record linked to parcel<br>'}<button type="button" class="candidate-share" data-share-candidate="${esc(pin(p.PIN))}">Copy link to this candidate</button><br><a href="${url}" target="_blank" rel="noopener">Google Maps</a> · <a href="${street}" target="_blank" rel="noopener">Street View</a>${r.real.filter(x=>/^https:\/\/www\.realtor\.com\//i.test(x.url||'')).map(x=>' · <a href="'+esc(x.url)+'" target="_blank" rel="noopener">Realtor</a>').join('')}</article>`};
   const radius=num(record.radius_meters),limit=radius!==null&&radius>=0?radius*1.1:null;
   const options=[bath!==null?`<label><input type="checkbox" value="bathMatch" checked> Matching bathrooms (${esc(bath)})</label>`:'',bed!==null?`<label><input type="checkbox" value="bedMatch" checked> Matching bedrooms (${esc(bed)})</label>`:'',host&&name(host).length?`<label><input type="checkbox" value="nameMatch"> Host name or nickname match (${esc(host)})</label>`:'',limit!==null?`<label><input type="checkbox" value="withinRadius"> Within privacy radius + 10% (${Math.round(limit)} m${limit>550?'; results limited to 550 m':''})</label>`:'',ownership?'<label><input type="checkbox" value="businessOwner"> Business or trust owner name</label><label><input type="checkbox" value="differentMail"> Different mailing address</label><label><input type="checkbox" value="multipleParcels"> Same recorded owner on multiple parcels</label>':''].join('');
   container.innerHTML=`<h4>Nearby property / license candidates (${rows.length})</h4><p>Within 550 m of the saved map center. Green squares mark review clues, not a probability or verified address. Room counts can describe a whole parcel or building. Ownership clues use the 2025 parcel digest; a PO box, different mailing address or repeated name does not establish occupancy, ownership identity, or license status.</p>${ownership?'':'<p>Ownership indicators are unavailable; other candidate clues remain available.</p>'}<p>Listing: host ${esc(host||'unavailable')} · ${bed??'?'} bedrooms · ${bath??'?'} bathrooms</p><label class="candidate-search-label">Search property information <input class="candidate-search" type="search" placeholder="Address, owner, parcel or license" autocomplete="off"></label>${options?`<fieldset class="candidate-filters"><legend>Show only candidates with:</legend>${options}</fieldset>`:''}<p class="candidate-count" aria-live="polite"></p><div class="candidate-results"></div>`;
   const filters=[...container.querySelectorAll('.candidate-filters input')],search=container.querySelector('.candidate-search'),results=container.querySelector('.candidate-results'),count=container.querySelector('.candidate-count');
   const params=new URLSearchParams(location.search),sharedPin=params.get('airbnb')===String(aid)?pin(params.get('candidate')):'';
   let sharedCandidate=sharedPin&&rows.some(row=>pin(row.f.properties?.PIN)===sharedPin)?sharedPin:'';
   if(sharedCandidate)filters.forEach(input=>{input.checked=false});
   function update(){
    const selected=filters.filter(input=>input.checked),query=searchText(search.value),tokens=query?query.split(' '):[],visible=rows.filter(row=>{const p=row.f.properties||{},matches=tokens.every(token=>row.searchText.includes(token))||Boolean(query&&pin(p.PIN).includes(pin(query)));return (!sharedCandidate||pin(p.PIN)===sharedCandidate)&&(!query||matches)&&selected.every(input=>input.value==='withinRadius'?limit!==null&&row.dist<=limit:row[input.value])});
    count.textContent=`Showing ${visible.length} of ${rows.length} candidates`;
    results.innerHTML=visible.length?visible.slice(0,20).map(card).join('')+(visible.length>20?`<details><summary>Show remaining ${visible.length-20} candidates</summary>${visible.slice(20).map(card).join('')}</details>`:''):`<p>${rows.length?'No candidates match the selected criteria.':'No parcels found within 550 m.'}</p>`;
    container.dispatchEvent(new Event('candidate-results-updated',{bubbles:true}));
   }
   const change=()=>{sharedCandidate='';update()};filters.forEach(input=>input.addEventListener('change',change));search.addEventListener('input',change);update();
  }catch(error){container.textContent='Candidates unavailable: '+(error.name==='AbortError'?'loading timed out; close and reopen this listing to retry':error.message)}
 }
 async function highlightOwnerName(owner,host){const nick=await get(base+'nicknames.json');return highlightOwner(owner,matchedOwnerNames(host,owner,nick))}
 return {render,highlightOwnerName};
})();

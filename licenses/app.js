const escHtml=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const visibleText=value=>String(value??'').replace(/[‒–—―⸺⸻]/g,'-');
const esc=value=>escHtml(visibleText(value));
const labels={license_not_shown:'License number not detected in listing',unlicensed:'Potentially unlicensed (no license record found)',review:'License status unresolved',outside_scope:'License list unavailable',license_shown:'License shown'},colors={license_not_shown:'#087e8b',unlicensed:'#c32d40',review:'#b88213',outside_scope:'#77818c',license_shown:'#3869af'};
const midTermLabel='Mid-term rental · conditional STVR exemption';
const midTermColor='#7939a8';
const missingNumberWithPermit=r=>!r.conflicting_property_matches&&r.license_display==='not_shown_in_saved_text'&&Boolean(r.matched_permits);
const listingStatus=r=>(r.no_license_warning?'⚠️ No active license record found at verified address · ':'')+(r.rental_term_note?midTermLabel:r.category==='license_not_shown'&&r.license_display==='shown'?'License number detected · registry match unresolved':(r.category==='license_not_shown'||(r.category==='review'&&missingNumberWithPermit(r)))?labels.license_not_shown:r.license_marker_status||labels[r.category]);
const privacyRadiusText=radius=>!Number.isFinite(radius)?'Unavailable':
 radius===0?'0 m (Airbnb marks this location as exact)':radius+' m';
const privacyRadiusField=radius=>'<b>Airbnb privacy radius:</b> '+esc(privacyRadiusText(radius));
const airbnbRooms=row=>'<b>Airbnb bedrooms:</b> '+esc(row.bedrooms??'Not recorded')+'<br><b>Airbnb bathrooms:</b> '+esc(row.bathrooms??'Not recorded');
const normalizeSearch=value=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
const searchQuery=value=>{const raw=String(value??'').trim(),match=raw.match(/(?:https?:\/\/)?(?:www\.)?airbnb\.[^/\s]+\/rooms\/(\d+)/i);return match?match[1]:normalizeSearch(raw)};
function permitEvidence(result){
 if(!result?.displayed?.length)return '';
 const entries=result.displayed.map(item=>'<li>'+esc(item.displayed)+(item.normalized&&normalizeSearch(item.displayed)!==normalizeSearch(item.normalized)?' → '+esc(item.normalized):'')+(item.scope==='separate'?' · described as a separate rental':'')+(item.source_ids?.length?' · listed in saved registry':' · not matched to a saved registry record')+'</li>').join('');
 return '<h4>License numbers in saved listing text</h4><ul>'+entries+'</ul>';
}
function propertyJurisdiction(row,features){
 if(!row.coordinate_basis||!row.latitude||!row.longitude)return null;
 const x=Number(row.longitude),y=Number(row.latitude);if(!Number.isFinite(x)||!Number.isFinite(y))return null;
 let boundary=false;
 const ringContains=ring=>{let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [ax,ay]=ring[j],[bx,by]=ring[i],cross=(x-ax)*(by-ay)-(y-ay)*(bx-ax);
  if(Math.abs(cross)<1e-12&&x>=Math.min(ax,bx)&&x<=Math.max(ax,bx)&&y>=Math.min(ay,by)&&y<=Math.max(ay,by))boundary=true;
  if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
 }return inside};
 const names=[];
 for(const feature of features){const g=feature.geometry,polygons=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];
  if(polygons.some(poly=>ringContains(poly[0])&&!poly.slice(1).some(ringContains)))names.push(feature.properties.NAME);
 }
 return !boundary&&names.length===1?names[0]:null;
}
function savedHostDetails(row){
 if(!row.host_name)return '<p>Host information was unavailable in the saved scrape.</p>';
 const profile=row.host_profile_url?` · <a href="${escHtml(row.host_profile_url)}" target="_blank" rel="noopener">Airbnb host profile</a>`:'';
 const details=(row.host_details||[]).map(esc).join('<br>');
 return `<p><b>Saved Airbnb host:</b> ${esc(row.host_name)}${profile}${details?'<br>'+details:''}</p>`;
}
function popupContent(r){
 const value=x=>x===undefined||x===null||x===''?'Not recorded':esc(x);
 const reportBase='https://docs.google.com/forms/d/e/1FAIpQLSf0UzTMk7k2NIsRYuNL54MmFjRmVHlXTXGVMsBnyUZYjNoJzA/viewform';
 const report=(license='')=>reportBase+'?'+new URLSearchParams({usp:'pp_url','entry.1013247072':r.airbnb_url,'entry.1545663527':r.address,'entry.1993836701':license});
 const dead='https://docs.google.com/forms/d/e/1FAIpQLSfdo8vwaQGlBQY8P_gHeZVdnGilHoVvnaqqDawClCIzfo7FDQ/viewform?'+new URLSearchParams({usp:'pp_url','entry.84751625':r.airbnb_url});
 const complaint='https://stvr-doorman.github.io/chatham_county_stvr_map/complaint_intro.html?'+new URLSearchParams({address:r.address,unit:r.unit||'',municipality:r.jurisdiction,host_name:r.host_name||'',url:r.airbnb_url,rental_type:r.rental_type||'',lat:r.latitude,lng:r.longitude});
 const button=(url,label,extra='')=>'<a class="popup-action '+extra+'" target="_blank" rel="noopener" href="'+escHtml(url)+'">'+esc(label)+'</a>';
 const addressLabel=r.address_label||(r.address_only?'User-corrected address':r.conflicting_property_matches?'Conflicting verified address matches':'Photo-verified address');
 const status=listingStatus(r);
 const capacity=r.advertised_over_capacity>0?`<p><b>Advertised over listed capacity by ${esc(r.advertised_over_capacity)}</b><br>Airbnb advertises ${esc(r.advertised_capacity)} guests. ${r.combined_license_capacity?`The unit permits list ${esc(r.combined_license_capacity)} combined.<br>${r.capacity_permits.map(p=>`Unit ${esc(p.unit)} · ${esc(p.permit)} · ${esc(p.capacity)}`).join('<br>')}`:`The permit limit is ${esc(r.legal_limit)} guests.`}</p>`:'';

 return `<section class="listing-popup"><h3>${esc(r.listing_title||'Airbnb '+r.airbnb)}</h3><div>${value(r.rental_type)}</div><p><b>Jurisdiction:</b> ${esc(r.jurisdiction||'Unknown')}<br><b>Host:</b> ${value(r.host_name)}<br><b>${addressLabel}:</b> ${esc(r.address)} ${esc(r.unit)}<br><b>Advertised capacity:</b> ${value(r.advertised_capacity)}<br>${airbnbRooms(r)}<br>${privacyRadiusField(r.privacy_radius_meters)}<br><b>Legal limit:</b> ${r.legal_limit?esc(r.legal_limit)+' (license record)':'Not established'}</p><p class="popup-status" style="border-color:${r.rental_term_note?midTermColor:colors[(r.category==='review'&&missingNumberWithPermit(r))?'license_not_shown':r.category]}">${esc(status)}${r.reported_on?' · Reported':''}${r.removed_on||r.removed_reason?' · Removed':''}</p>${r.removed_reason||r.removed_on?savedHostDetails(r):''}${capacity}${r.removed_reason?`<p><b>☠️ Removed:</b> ${esc(r.removed_reason)}</p>`:r.removed_on?`<p><b>Removed:</b> Listing reported removed from Airbnb (${esc(r.removed_on)}).</p>`:''}${r.reported_on?`<p><b>Reported:</b> ${esc(r.report_note||'Complaint submitted, per reviewer')} (${esc(r.reported_on)}).</p>`:''}<p><b>Licensing jurisdiction:</b> ${esc(r.jurisdiction)}${r.jurisdiction_basis?'<br><small>'+esc(r.jurisdiction_basis)+'</small>':''}<br>${esc(r.category==='outside_scope'?'No local license list in this audit':r.matched_permits||((r.licensed_exact_unit||r.licensed_parcel_association)?'Listed as licensed · permit number not supplied':'No matching active license record'))}</p>${permitEvidence(r.permit_detection)}${r.rental_term_note?`<p><b>Rental term:</b> ${esc(r.rental_term_note)} ${button(r.rental_term_source,'Savannah STVR rules')}</p>`:''}${r.license_unit_evidence?`<p><b>Licensed unit:</b> ${esc(r.license_unit_evidence)} ${button(r.license_unit_source,r.license_unit_source_label||'Rental operator listing')}</p>`:''}${r.parcel_license_note?`<p><b>Permit scope:</b> ${esc(r.parcel_license_note)}</p>`:r.category==='review'&&missingNumberWithPermit(r)?'<p><b>Permit scope:</b> Address association; coverage for this specific rental unit remains unresolved.</p>':''}${r.licensed_parcel_association?`<p><b>License basis:</b> ${esc(r.license_match_basis)}. Presumed parcel-level coverage.</p>`:''}<p><b>Address proof:</b><br>${r.address_correction_note?esc(r.address_correction_note):'User-confirmed photo match to the Realtor property. This is the research address, not an exact address disclosed by Airbnb.'}</p><div class="popup-actions">${r.realtor_url?button(r.realtor_url,r.property_label?(r.property_label==='Google Maps'?'Google Maps address search':r.property_label+' listing'):r.address_only?'Realtor property listing':'Realtor listing (evidence 1)'):''}${r.address_proof_url?button(r.address_proof_url,r.address_only?'Address evidence (Google Maps)':'Address correction (Zillow)'):''}${(r.additional_property_links||[]).map(x=>button(x.url,x.label+' listing')).join('')}${r.photo_match_evidence?button(r.photo_match_evidence,'Photo match (evidence 2)'):''}${r.report_pdf?button(r.report_pdf,r.report_receipt_only?'View submission receipt (PDF)':'View complaint and receipt (PDF)'):''}${button(r.airbnb_url,'View listing')}</div><div class="popup-actions secondary-actions">${button(report(),'Report address info','secondary')}${button(report(r.matched_permits||''),'Report license info','secondary')}${button(dead,'Report dead listing','secondary')}${button(complaint,'Submit a complaint','secondary')}</div>${r.rental_term_note?'':`<small>${esc(r.classification_note)}</small>`}</section>`;
}
async function main(){const response=await fetch('license_audit.json'),data=await response.json();
 const manualResponse=await fetch('manual_license_audit.json?t='+Date.now(),{cache:'no-store'});if(!manualResponse.ok)throw Error('User-confirmed matches unavailable');
 const manualRecords=await manualResponse.json(),overriddenIds=new Set(manualRecords.filter(x=>x.override_previous).map(x=>String(x.airbnb)));data.records=data.records.filter(x=>!overriddenIds.has(String(x.airbnb)));for(const row of manualRecords)if(!data.records.some(existing=>String(existing.airbnb)===String(row.airbnb)&&existing.normalized_address===row.normalized_address))data.records.push(row);
 let permitMatches={};try{const response=await fetch('permit_matches.json?t='+Date.now(),{cache:'no-store'});if(response.ok)permitMatches=(await response.json()).listings||{}}catch{}
 for(const row of data.records){const detection=permitMatches[String(row.airbnb)];if(!detection)continue;
  row.permit_detection=detection;if(detection.displayed.some(x=>x.normalized)){row.license_display='shown';row.displayed_numbers=detection.displayed.filter(x=>x.normalized).map(x=>x.displayed).join(' | ')}
  const sameParcel=detection.status==='linked'&&String(row.assessor_pin||'').replace(/[^a-z0-9]/gi,'').toUpperCase()===detection.parcel_pin;
  if(sameParcel&&row.category==='license_not_shown'){row.category='license_shown';row.classification_note='License number detected in saved listing text and associated with this parcel in the saved registry.'}
 }
 const boundaryResponse=await fetch('municipalities.geojson');if(!boundaryResponse.ok)throw Error('Property jurisdiction boundaries unavailable');const boundaries=await boundaryResponse.json();
 for(const row of data.records){const actual=propertyJurisdiction(row,boundaries.features);if(!actual)continue;
  if(actual!==row.jurisdiction){row.jurisdiction=actual;row.agency='';row.category='review';row.matched_permits='';row.numeric_license_matches='';row.licensed_exact_unit=false;row.licensed_parcel_association=false;row.legal_limit='';row.advertised_over_capacity=null;row.combined_license_capacity=null;row.capacity_permits=[];row.classification_note='Property jurisdiction corrected from the real property coordinates; license coverage needs review.'}
  row.jurisdiction_basis='Real property coordinates and SAGIS municipal boundaries';
 }
 const registryResponse=await fetch('registry/licensed_locations.json?v=renewals-2026-1');if(!registryResponse.ok)throw Error('License registry unavailable');
 const registryRecords=(await registryResponse.json()).records,normalizePin=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const activePins=new Set(),activeAddresses=new Set();
 for(const license of registryRecords)if(['licensed','source_listed'].includes(license.license_state)){
  const jurisdiction=String(license.jurisdiction||'').toUpperCase(),pin=normalizePin(license.sagis_pin||license.parcel_pin);
  if(pin)activePins.add(jurisdiction+'|'+pin);
  if(license.normalized_address)activeAddresses.add(jurisdiction+'|'+normalizeSearch(license.normalized_address));
 }
 for(const row of data.records){
  const jurisdiction=String(row.jurisdiction||'').toUpperCase(),pin=normalizePin(row.assessor_pin),address=normalizeSearch(row.normalized_address);
  row.no_license_warning=Boolean(row.coordinate_basis&&!row.conflicting_property_matches&&row.category!=='outside_scope'&&jurisdiction&&jurisdiction!=='UNKNOWN'&&
   !row.matched_permits&&!row.licensed_exact_unit&&!row.licensed_parcel_association&&(pin||address)&&
   !(pin&&activePins.has(jurisdiction+'|'+pin))&&!(address&&activeAddresses.has(jurisdiction+'|'+address)));
 }
 let roomDetails={};
 try{const response=await fetch('candidate_data/listing_details.json?v=truenas-type-details-2');if(response.ok)roomDetails=await response.json()}catch{}
 for(const row of data.records){const detail=roomDetails[String(row.airbnb)]||{};
  row.host_name=row.host_name||detail.host;row.bedrooms=row.bedrooms??detail.bedrooms;row.bathrooms=row.bathrooms??detail.bathrooms;
  row.advertised_capacity=row.advertised_capacity??detail.occupancy;row.listing_title=row.listing_title||detail.title;row.rental_type=row.rental_type||detail.rental_type;
 }
 const selected=document.body.dataset.category||'all';let records=data.records.filter(r=>selected==='all'||(r.category===selected&&!(selected==='license_not_shown'&&r.license_display==='shown'))||(selected==='license_not_shown'&&r.category==='review'&&missingNumberWithPermit(r)));document.getElementById('summary').textContent=`${records.length} user-confirmed listing/property associations · refreshed ${new Date(data.generated_unix*1000).toLocaleString()}`;
const links=r=>`<a href="${escHtml(r.airbnb_url)}" target="_blank" rel="noopener">Airbnb listing</a> · <a href="${escHtml(r.realtor_url)}" target="_blank" rel="noopener">${escHtml(r.property_label==='Google Maps'?'Google Maps address search':(r.property_label||'Realtor')+' listing')}</a>${(r.additional_property_links||[]).map(x=>` · <a href="${escHtml(x.url)}" target="_blank" rel="noopener">${escHtml(x.label)} listing</a>`).join('')}`;
function render(){const query=searchQuery(document.getElementById('search')?.value||''),rows=records.filter(r=>normalizeSearch([r.airbnb,r.address,r.jurisdiction,r.host_name,r.listing_title,r.airbnb_url].join(' ')).includes(query));document.getElementById('rows').innerHTML=rows.map(r=>`<tr data-airbnb="${escHtml(r.airbnb)}"><td><a href="${escHtml(r.airbnb_url)}">${esc(r.airbnb)}</a><br>${esc(r.address)} ${esc(r.unit)}<br>${esc(r.address_label||(r.address_only?'User-corrected address':r.conflicting_property_matches?'Conflicting verified address matches':'Photo-verified address'))}</td><td>${esc(listingStatus(r))}<br>${esc(r.jurisdiction)}</td><td>${esc(r.matched_permits||'No active record matched')}<br>${esc(r.source_status)}</td><td>${esc(r.license_display)}<br>${esc(r.displayed_numbers)}</td><td>${links(r)}<br>${esc(r.classification_note)}${r.rental_term_note?'<br>'+esc(r.rental_term_note):''}</td></tr>`).join('');if(window.applyMapIssueTableFilter)window.applyMapIssueTableFilter()}
render();if(document.getElementById('search'))document.getElementById('search').oninput=render;
if(document.getElementById('map')){
 const rejected=await renderMap(records,permitMatches,roomDetails);
 records=records.filter(row=>!rejected.has(row));
 document.getElementById('summary').textContent=`${records.length} listing/property associations · refreshed ${new Date(data.generated_unix*1000).toLocaleString()}`;
 render();
}
}

async function renderMap(listings,permitMatches={},roomDetails={}){
 const map=L.map('map',{preferCanvas:true,zoomControl:false}).setView([32.03,-81.1],11);
 const urlParams=new URLSearchParams(location.search);
 L.control.zoom({position:'topright'}).addTo(map);
 const restoredView=window.setupMapMemory?window.setupMapMemory(map):false;
 const linkLat=Number(urlParams.get('lat')),linkLon=Number(urlParams.get('lon')),linkZoom=Number(urlParams.get('zoom'));
 if(urlParams.has('lat')&&urlParams.has('lon')&&Number.isFinite(linkLat)&&Number.isFinite(linkLon)&&Math.abs(linkLat)<=90&&Math.abs(linkLon)<=180)
  map.setView([linkLat,linkLon],Number.isFinite(linkZoom)&&linkZoom>=0&&linkZoom<=19?linkZoom:17,{animate:false});
 L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',maxZoom:19}).addTo(map);
 const overlays={}, markers=[], issueLayers=[];let selectedHost='',searchParcelPins=null,searchParcelRows=null;
 const trackIssueLayer=(owner,item,ids=[])=>{issueLayers.push({owner,item,ids:ids.filter(Boolean).map(String)});return item};
 const group=name=>overlays[name]??=(L.layerGroup().addTo(map));
 const link=(url,label)=>'<a href="'+escHtml(url)+'" target="_blank" rel="noopener">'+esc(label)+'</a>';
 const key=(street,unit)=>JSON.stringify([street,unit||'']);
 const licensed=r=>['licensed','source_listed'].includes(r.license_state);
 const arcLicensed=r=>!!r.permit&&/(^|;\s*)Licensed STR($|;)/i.test(r.status);
 const mapElement=map.getContainer();
 function sharedURL({listingId,parcelPin,candidatePin,point}={}){
  const url=new URL(location.href);url.search='';url.hash='';const center=point||map.getCenter();
  url.searchParams.set('lat',center.lat.toFixed(6));url.searchParams.set('lon',center.lng.toFixed(6));url.searchParams.set('zoom',String(map.getZoom()));
  if(listingId)url.searchParams.set('airbnb',listingId);
  if(parcelPin)url.searchParams.set('parcel',parcelPin);
  if(candidatePin)url.searchParams.set('candidate',candidatePin);
  return url.toString();
 }
 async function copyLink(button,url){
  try{await navigator.clipboard.writeText(url);button.textContent='Link copied';setTimeout(()=>{if(button.isConnected)button.textContent=button.dataset.label||'Copy link'},2200)}
  catch{window.prompt('Copy this link:',url)}
 }
 document.getElementById('copy-map-link')?.addEventListener('click',event=>copyLink(event.currentTarget,sharedURL()));
 mapElement.addEventListener('click',event=>{
  const button=event.target.closest('[data-share-candidate]');if(!button)return;
  event.stopPropagation();const listingId=map._popup?.options?.listingId;
  if(listingId)copyLink(button,sharedURL({listingId,candidatePin:button.dataset.shareCandidate}));
 });
 const popupPadding=12;
 function visibleMapBounds(){
  const bounds=mapElement.getBoundingClientRect();
  return {
   left:Math.max(0,bounds.left),top:Math.max(0,bounds.top),
   right:Math.min(document.documentElement.clientWidth,bounds.right),
   bottom:Math.min(document.documentElement.clientHeight,bounds.bottom)
  };
 }
 const popupOptions=()=> {
  const bounds=visibleMapBounds();
  return {minWidth:0,maxWidth:Math.max(40,Math.min(460,bounds.right-bounds.left-72)),
   maxHeight:Math.max(40,Math.min(300,bounds.bottom-bounds.top-72)),autoPan:false};
 };
 let openPopup=null;
 let fittingPopup=false;
 map.on('popupopen',({popup})=>{
  openPopup=popup;
  fittingPopup=true;
  let bounds=visibleMapBounds();
  if(bounds.bottom-bounds.top<160){
   mapElement.scrollIntoView({block:'center',inline:'nearest'});
   bounds=visibleMapBounds();
  }
  L.setOptions(popup,popupOptions());
  popup.update();
  const card=popup.getElement().getBoundingClientRect();
  const shift=(start,end,min,max)=>start<min?start-min:end>max?end-max:0;
  const dx=shift(card.left,card.right,bounds.left+popupPadding,bounds.right-popupPadding);
  const dy=shift(card.top,card.bottom,bounds.top+popupPadding,bounds.bottom-popupPadding);
  if(dx||dy)map.panBy([dx,dy],{animate:false});
  if(popup.options.listingId||popup.options.parcelPin){
   const wrapper=popup.getElement().querySelector('.leaflet-popup-content-wrapper');
   if(wrapper&&!wrapper.querySelector('.popup-copy-link')){
    const button=document.createElement('button');button.type='button';button.className='popup-copy-link';button.textContent='Copy link';
    L.DomEvent.disableClickPropagation(button);button.addEventListener('click',()=>copyLink(button,sharedURL({listingId:popup.options.listingId,parcelPin:popup.options.parcelPin,point:popup.getLatLng()})));wrapper.prepend(button);
   }
  }
  fittingPopup=false;
 });
 map.on('popupclose',({popup})=>{
  if(openPopup===popup)openPopup=null;
 });
 map.on('moveend',()=>{
  const popup=openPopup;
  if(!popup||fittingPopup)return;
  requestAnimationFrame(()=>{
   if(openPopup!==popup)return;
   const card=popup.getElement().getBoundingClientRect();
   const bounds=visibleMapBounds();
   if(card.right<=bounds.left||card.left>=bounds.right||card.bottom<=bounds.top||card.top>=bounds.bottom)
    map.closePopup(popup);
  });
 });
 const green='#168047',yellow='#ffd54d',purple='#7950a5';
 const reportSlash='<path d="M4 4 L18 18" stroke="#c81724" stroke-width="3.2"/>';
 const renderMarker=content=>`<svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true">${content}</svg>`;
 const skullIcon=()=>L.divIcon({className:'removed-marker',iconSize:[22,22],iconAnchor:[11,11],html:'<span style="display:block;font-size:16px;line-height:22px;text-align:center">☠️</span>'});
 function point(row,layer,content,ring,fill,radius,triangle=false){
  if(row.latitude==null||row.longitude==null||row.latitude===''||row.longitude==='')return;
  const coords=[Number(row.latitude),Number(row.longitude)];
  if(!coords.every(Number.isFinite))return;
  const removed=Boolean(row.removed_on||row.removed_reason),reported=Boolean(row.reported_on),warning=Boolean(row.no_license_warning);
  const over=Number(row.advertised_over_capacity)||0;
  const iconShape=over>0
   ?`<circle cx="11" cy="11" r="9" fill="#c81724" stroke="#8d111b" stroke-width="2"/><text x="11" y="15" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">${over}</text>`
   :triangle
   ?`<path d="M11 2 L20 19 H2 Z" fill="${midTermColor}" stroke="${ring}" stroke-width="2"/>`
   :`<circle cx="11" cy="11" r="8" fill="${fill}" stroke="${ring}" stroke-width="2.5"/>`;
  const slash=reported?reportSlash:'';
  const marker=(triangle||reported||removed||over>0||warning?L.marker(coords,{title:visibleText(content.title),icon:removed&&!reported?skullIcon():L.divIcon({
   className:removed?'removed-marker':over>0?'over-capacity-marker':reported?'reported-marker':'mid-term-marker',
   iconSize:[22,22],iconAnchor:[11,11],
   html:renderMarker(removed?'<text x="11" y="17" text-anchor="middle" font-size="16">☠️</text>'+slash:warning?'<text x="11" y="17" text-anchor="middle" font-size="18">⚠️</text>'+slash:
    over>0&&reported?'<circle cx="11" cy="11" r="9" fill="#fff" stroke="#c81724" stroke-width="2"/>'+slash+
     `<text x="11" y="15" text-anchor="middle" fill="#181818" font-size="13" font-weight="bold">${over}</text>`:
    iconShape+slash)
  })}):L.circleMarker(coords,{radius,color:ring,weight:2.5,fillColor:fill,fillOpacity:.9})).addTo(layer);
  trackIssueLayer(layer,marker,row.airbnb?[row.airbnb]:[]);
  const entry={marker,layer,content,radius};
  markers.push(entry);
  marker.on('click',()=>{
   if(row.airbnb)selectedHost=scrapes[String(row.airbnb)]?.host_name||roomDetails[String(row.airbnb)]?.host||row.host_name||'';
   const center=map.latLngToLayerPoint(marker.getLatLng());
   const neighbors=markers.filter(other=>other!==entry&&map.hasLayer(other.layer)&&other.layer.hasLayer(other.marker)&&
    center.distanceTo(map.latLngToLayerPoint(other.marker.getLatLng()))<=radius+other.radius);
   const nearby=neighbors.map(other=>'<details><summary>'+esc(other.content.title)+'</summary>'+other.content.html+'</details>').join('');
   L.popup({...popupOptions(),listingId:row.airbnb?String(row.airbnb):null}).setLatLng(marker.getLatLng())
    .setContent(content.html+(nearby?'<hr><h4>Other markers here</h4>'+nearby:'')).openOn(map);
  });
  return marker;
 }
 const [registry,sources,boundaries,parcels,outsideOverlay]=await Promise.all(['registry/licensed_locations.json?v=renewals-2026-1','map_sources.json','municipalities.geojson','licensed_parcels.geojson?v=renewals-2026-1','savannah_outside_stvr_overlay.geojson'].map(async path=>{
  const response=await fetch(path);if(!response.ok)throw Error('Map source unavailable: '+path);return response.json();
 }));
 const scrapes=sources.airbnb_scrapes?.listings||{};
 for(const [aid,result] of Object.entries(permitMatches))if(scrapes[aid]&&result.displayed.some(item=>item.normalized))scrapes[aid]={...scrapes[aid],display_status:'shown',displayed_numbers:result.displayed.filter(item=>item.normalized).map(item=>item.displayed)};
 let listingJurisdictions={};
 try{const response=await fetch('candidate_data/listing_jurisdictions.json?v=2');if(response.ok)listingJurisdictions=await response.json()}catch{}
 for(const [aid,result] of Object.entries(permitMatches))if(result.status==='linked'&&!listingJurisdictions[aid]?.matched)listingJurisdictions[aid]={jurisdiction:result.jurisdiction,basis:'permit',matched:true};
 let zeroRadiusUnclaimed=null;
 try{const response=await fetch('candidate_data/zero_radius_unclaimed_license.json?v=renewals-2026-1');if(response.ok)zeroRadiusUnclaimed=await response.json()}catch{}
 let zeroRadiusNear10=null;
 try{const response=await fetch('candidate_data/zero_radius_near_licensed_10m.json?v=renewals-2026-1');if(response.ok)zeroRadiusNear10=(await response.json()).listings}catch{}
 let privacyLicenseCoverage=null;
 try{const response=await fetch('candidate_data/privacy_radius_license_coverage.json?v=renewals-2026-1');if(response.ok){const data=await response.json();privacyLicenseCoverage={assessed:new Set(data.assessed),covered:new Set(data.covered)}}}catch{}
 for(const [aid,detail] of Object.entries(roomDetails))if(scrapes[aid]){
  scrapes[aid]={...scrapes[aid],host_name:detail.host||scrapes[aid].host_name,
   bedrooms:detail.bedrooms??scrapes[aid].bedrooms,bathrooms:detail.bathrooms??scrapes[aid].bathrooms,
   occupancy:scrapes[aid].occupancy??detail.occupancy,title:scrapes[aid].title||detail.title,rental_type:scrapes[aid].rental_type||detail.rental_type};
 }
 const propertyPoint=row=>row.latitude!==''&&row.longitude!==''&&
  row.latitude!=null&&row.longitude!=null&&[Number(row.latitude),Number(row.longitude)].every(Number.isFinite)
  ?[Number(row.latitude),Number(row.longitude)]:null;
 const outOfRange=(aid,property)=>{
  const record=scrapes[aid];
  if(listings.some(row=>String(row.airbnb)===String(aid)&&row.override_out_of_range))return false;
  return Boolean(property&&record?.center&&Number.isFinite(record.radius_meters)&&
   map.distance(record.center,property)>record.radius_meters+50);
 };
 const rejected=new Set(listings.filter(row=>outOfRange(row.airbnb,propertyPoint(row))));
 const rejectedIds=new Set([...rejected].map(row=>row.airbnb));
 listings=listings.filter(row=>!rejected.has(row))
  .map(row=>({...row,removed_reason:scrapes[row.airbnb]?.removed_reason,
   privacy_radius_meters:scrapes[row.airbnb]?.radius_meters,
   host_name:scrapes[row.airbnb]?.host_name||roomDetails[row.airbnb]?.host||row.host_name,
   bedrooms:scrapes[row.airbnb]?.bedrooms??roomDetails[row.airbnb]?.bedrooms??row.bedrooms,bathrooms:scrapes[row.airbnb]?.bathrooms??roomDetails[row.airbnb]?.bathrooms??row.bathrooms,
   advertised_capacity:row.advertised_capacity??scrapes[row.airbnb]?.occupancy??roomDetails[row.airbnb]?.occupancy,
   listing_title:row.listing_title||scrapes[row.airbnb]?.title||roomDetails[row.airbnb]?.title,
   host_profile_url:scrapes[row.airbnb]?.host_profile_url,host_details:scrapes[row.airbnb]?.host_details}));
 const geometryLayer=L.layerGroup().addTo(map);
 const scrapeLayer=L.layerGroup();
 overlays['Airbnb centers, privacy circles and property links']=geometryLayer;
 overlays['Latest scrape · additional Airbnb centers']=scrapeLayer;
 const centerColor='#2269af',centerRenderer=L.canvas({padding:.25});
 const privacyPane=map.createPane('privacy-circles');
 privacyPane.style.zIndex=405;privacyPane.style.opacity='.3';privacyPane.style.pointerEvents='none';
 const privacyRenderer=L.canvas({padding:.25,pane:'privacy-circles'});
 const selectedPrivacyPane=map.createPane('selected-privacy-circle');
 selectedPrivacyPane.style.zIndex=410;selectedPrivacyPane.style.pointerEvents='none';
 const selectedPrivacyRenderer=L.canvas({padding:.25,pane:'selected-privacy-circle'});
 let selectedPrivacyCircle=null;
 function clearSelectedPrivacy(){
  if(selectedPrivacyCircle){map.removeLayer(selectedPrivacyCircle);selectedPrivacyCircle=null}
  privacyPane.style.visibility='';
 }
 map.on('popupopen',({popup})=>{
  clearSelectedPrivacy();
  const aid=popup.options.listingId;if(!aid)return;
  const record=scrapes[String(aid)];if(!record?.center)return;
  privacyPane.style.visibility='hidden';
  if(Number.isFinite(record.radius_meters)&&record.radius_meters>0&&!record.removed_reason)
   selectedPrivacyCircle=L.circle(record.center,{radius:record.radius_meters,color:centerColor,weight:2,opacity:.9,fillOpacity:.08,interactive:false,pane:'selected-privacy-circle',renderer:selectedPrivacyRenderer}).addTo(map);
 });
 map.on('popupclose',clearSelectedPrivacy);
 const centerPane=map.createPane('airbnb-centers');
 centerPane.style.zIndex=625;
 const centerIcon=L.divIcon({className:'airbnb-center-marker',iconSize:[14,14],iconAnchor:[7,7],
  html:'<span style="display:block;width:10px;height:10px;margin:2px;box-sizing:border-box;border:2px solid #2269af;border-radius:50%;background:#fff"></span>'});
 const reportedIds=new Set(listings.filter(row=>row.reported_on).map(row=>row.airbnb));
 const reportedCenterIcon=L.divIcon({className:'airbnb-center-marker reported-marker',iconSize:[22,22],iconAnchor:[11,11],
  html:renderMarker('<circle cx="11" cy="11" r="5" fill="#fff" stroke="#2269af" stroke-width="2"/>'+reportSlash)});
 const approximateIds=new Set();
 const propertyMarkers=new Map();
 function geometry(aid,record,property,layer,permitContext='',lineColor=centerColor,ignoreRange=false){
  if(!record?.center)return;
  if(!ignoreRange&&outOfRange(aid,property))property=null;
  const center=record.center;
  const radius=record.radius_meters;
  const companyLink=link('https://www.airbnb.com/rooms/'+aid,'Airbnb listing');
  const displayed=(record.displayed_numbers||[]).join(', ');
  const html='<h3>'+esc(record.title||'Airbnb '+aid)+'</h3><p>'+esc(record.center_source)+
   '<br><b>Jurisdiction:</b> '+esc(listingJurisdictions[aid]?.jurisdiction||'Unknown')+'<br><b>Host:</b> '+esc(record.host_name||roomDetails[aid]?.host||'Unavailable')+
   (record.removed_reason?'<br><b>☠️ Removed from Airbnb</b> · '+esc(record.removed_reason):'')+
   '<br>'+privacyRadiusField(radius)+(property?'<br>Distance to linked property: '+Math.round(map.distance(center,property))+' m':'')+
   (record.rental_type?'<br>'+esc(record.rental_type):'')+'<br>'+airbnbRooms(record)+
   (record.occupancy!=null?'<br>Advertised capacity: '+esc(record.occupancy):'')+
   (displayed?'<br>Displayed license numbers: '+esc(displayed):'')+'</p>'+(record.removed_reason?savedHostDetails(record):'')+permitContext+companyLink;
  if(radius>0&&!record.removed_reason)trackIssueLayer(layer,L.circle(center,{radius,color:centerColor,weight:1.25,opacity:.7,fillOpacity:.2,
   interactive:false,pane:'privacy-circles',renderer:privacyRenderer}).addTo(layer),[aid]);
  if(property)trackIssueLayer(layer,L.polyline([center,property],{color:lineColor,dashArray:'5 5',weight:2,opacity:.9,
   interactive:false,renderer:centerRenderer}).addTo(layer),[aid]);
  const marker=L.marker(center,{pane:'airbnb-centers',icon:record.removed_reason?skullIcon():reportedIds.has(aid)?reportedCenterIcon:centerIcon,
   title:(record.removed_reason?'Removed from Airbnb: ':'Airbnb location: ')+visibleText(record.title||aid)});
  marker.on('click',()=>{
   selectedHost=record.host_name||roomDetails[aid]?.host||'';
   const linkedMarker=property&&propertyMarkers.get(aid);
   if(linkedMarker)linkedMarker.fire('click');
   else {
    const content=document.createElement('div');
    content.innerHTML=html+(property?'':'<div class="nearby-candidates">Loading nearby property candidates…</div>');
    const popup=L.popup({...popupOptions(),listingId:String(aid)}).setLatLng(center).setContent(content).openOn(map);
    const target=content.querySelector('.nearby-candidates');
    if(target)target.addEventListener('candidate-results-updated',()=>{
     if(!popup.isOpen())return;
     const content=popup.getElement()?.querySelector('.leaflet-popup-content'),scrollTop=content?.scrollTop;
     popup._updateLayout();popup._updatePosition();
     if(content&&scrollTop!=null)content.scrollTop=scrollTop;
    });
    if(target&&window.CandidateFinder)window.CandidateFinder.render(target,aid,record,registry,listingJurisdictions[aid]?.jurisdiction).catch(()=>{target.textContent='Property candidates could not be loaded. Close and reopen the listing to retry.'});
    else if(target)target.textContent='Property candidates are unavailable. Reload the page and try again.';
   }
  }).addTo(layer);
  trackIssueLayer(layer,marker,[aid]);
  approximateIds.add(aid);
  return marker;
 }
 const registryById=new Map(registry.records.map(row=>[row.source_id,row]));
 const registryByAddress=new Map(),registryByPermit=new Map();
 for(const row of registry.records){
  const k=key(row.normalized_address,row.unit);
  if(!registryByAddress.has(k))registryByAddress.set(k,[]);
  registryByAddress.get(k).push(row);
  if(row.permit){
   if(!registryByPermit.has(row.permit))registryByPermit.set(row.permit,[]);
   registryByPermit.get(row.permit).push(row);
  }
 }
 const arcByAddress=new Map(sources.county_arcgis.map(row=>[key(row.street,row.unit),row]));
 const flags=new Map(sources.county_likely_unlicensed.map(row=>[row.airbnb,row]));
 function registryInfo(rows){
  if(!rows.length)return '';
  const seen=new Set(),unique=rows.filter(row=>{const key=row.source_id||JSON.stringify([row.jurisdiction,row.permit,row.unit,row.source_file]);if(seen.has(key))return false;seen.add(key);return true});
  return '<h4>License records</h4>'+unique.map(row=>{
   const fields=row.renewal_fields||{},hasFields=Object.keys(fields).some(k=>fields[k]!==''&&fields[k]!=null);
   const details=Object.entries(fields).filter(([key,value])=>value!==''&&value!=null).map(([key,value])=>'<dt><b>'+esc(key)+'</b></dt><dd>'+esc(value)+'</dd>').join('');
   return '<section class="parcel-license-record"><b>'+esc(row.permit||'Permit number unavailable')+'</b> · '+esc(row.jurisdiction)+' · '+esc(licensed(row)?'Listed as licensed':row.license_state==='expired_in_source'?'Expired in source':'Source status requires review')+
    (row.unit?' · unit '+esc(row.unit):'')+(row.approved_capacity?' · capacity '+esc(row.approved_capacity):'')+(row.expiration?' · expires '+esc(row.expiration):'')+
    '<br><small>Source: '+esc(row.renewal_source||row.source_file||'saved registry')+'</small>'+(row.renewal_match_note?'<p>'+esc(row.renewal_match_note)+'</p>':'')+(hasFields?'<dl>'+details+'</dl>':'')+'</section>';
  }).join('');
 }
 const arcInfo=row=>row?'<h4>Chatham County ArcGIS</h4><ul>'+row.records.map(r=>
  '<li>'+esc(r.status||'Status not supplied')+(r.permit?' · '+esc(r.permit):'')+' · '+link(r.source_url,'Layer '+r.layer)+'</li>').join('')+'</ul>':'';
 const flagInfo=row=>row?'<p><b>Chatham County likely-unlicensed listings:</b> This Airbnb appears on the '+link(row.source_url,'source list')+'.</p>':'';
 const represented=new Set(), mergedSourceIds=new Set(), mergedListings=new Map();
 const requestedListing=urlParams.get('airbnb');
 const alreadyLinked=new Set();
 let requestedPin=null;
 function listingMarker(row,content,isLicensed,groupName){
  const fill=isLicensed&&row.jurisdiction==='POOLER'?green:row.license_display==='not_shown_in_saved_text'?yellow:colors[row.category];
  const midTerm=Boolean(row.rental_term_note);
  const marker=point(row,group(groupName),content,isLicensed?green:midTerm?'#4a2069':colors[row.category],fill,8,midTerm);
  if(marker)propertyMarkers.set(row.airbnb,marker);
  if(row.airbnb===requestedListing&&marker)requestedPin=marker;
 }
 for(const row of listings){
  const k=key(row.normalized_address,row.unit),arc=arcByAddress.get(k);
  const permits=(row.matched_permits||'').split(' | ').filter(Boolean);
  const pins=(row.assessor_pin||'').split(' | ').filter(Boolean);
  const exactAddress=(registryByAddress.get(k)||[]).filter(r=>r.jurisdiction===row.jurisdiction);
  const permitRows=permits.flatMap(permit=>registryByPermit.get(permit)||[]).filter(r=>
   r.jurisdiction===row.jurisdiction&&licensed(r)&&
   (r.normalized_address===row.normalized_address||pins.includes(r.sagis_pin||r.parcel_pin))&&
   (!pins.length||!(r.sagis_pin||r.parcel_pin)||pins.includes(r.sagis_pin||r.parcel_pin)));
  const direct=!row.conflicting_property_matches&&row.licensed_exact_unit;
  const distinctPermits=[...new Set(permitRows.map(r=>r.permit))];
  // A single unit-specific permit on the verified parcel is useful address evidence.
  // Its coverage is only attributed to the unit named in the license record.
  const parcelOnly=!direct&&!row.conflicting_property_matches&&!row.unit&&row.category==='review'&&
   distinctPermits.length===1&&permitRows.every(r=>r.unit&&pins.includes(r.sagis_pin||r.parcel_pin)&&
    r.normalized_address===row.normalized_address);
  const candidateRows=direct?[...new Set([...exactAddress.filter(r=>licensed(r)&&(!permits.length||permits.includes(r.permit))&&
    (!pins.length||!(r.sagis_pin||r.parcel_pin)||pins.includes(r.sagis_pin||r.parcel_pin))),
    ...permitRows.filter(r=>r.unit===(row.unit||''))])]:parcelOnly?permitRows:exactAddress;
  const licenseRows=candidateRows.filter(r=>!outOfRange(row.airbnb,propertyPoint(r)));
  const canMerge=(direct||parcelOnly)&&licenseRows.length>0;
  const status=parcelOnly&&canMerge?'Licensed parcel · listing coverage unresolved':
   direct&&row.license_display==='unknown'?'Listed as licensed · listing display unknown':'';
  const scoped=parcelOnly&&canMerge?{
   ...row,license_marker_status:status,classification_note:'',
   parcel_license_note:`The permit on file covers the ${licenseRows[0].unit}.${licenseRows[0].approved_capacity?' Listed capacity: '+licenseRows[0].approved_capacity+'.':''} Coverage for this Airbnb listing is unresolved.`
  }:{...row,license_marker_status:status};
  const displayedMatch=row.numeric_license_matches?'<p>Displayed license matched to the property record: '+esc(row.numeric_license_matches)+'</p>':'';
  const content={title:'Airbnb '+row.airbnb+' · '+row.address,
   html:popupContent(scoped)+displayedMatch+flagInfo(flags.get(row.airbnb))+arcInfo(arc)+registryInfo(licenseRows)};
  if(canMerge){
   licenseRows.forEach(record=>mergedSourceIds.add(record.source_id));
   const special=row.reported_on||row.removed_on||row.removed_reason||row.rental_term_note||row.advertised_over_capacity>0;
   const mergeKey=JSON.stringify([licenseRows.map(r=>r.source_id).sort(),special?row.airbnb:null]);
   if(!mergedListings.has(mergeKey))mergedListings.set(mergeKey,[]);
   mergedListings.get(mergeKey).push({row,content,licenseRows});
  }else{
   const isLicensed=Boolean(row.licensed_exact_unit||row.licensed_parcel_association);
   if(!row.conflicting_property_matches){
    geometry(row.airbnb,scrapes[row.airbnb],propertyPoint(row),geometryLayer);
    alreadyLinked.add(row.airbnb);
   }
   listingMarker(row,content,isLicensed,row.rental_term_note?'Reported mid-term rentals':row.address_only?'Research address matches':'Photo-verified Airbnb matches');
  }
  if(row.latitude!==''&&row.longitude!=='')represented.add(row.airbnb);
 }
 for(const entries of mergedListings.values()){
  const chosen=entries.find(entry=>entry.row.airbnb===requestedListing)||entries[0];
  const other=entries.filter(entry=>entry!==chosen).map(entry=>'<details><summary>'+esc(entry.content.title)+'</summary>'+entry.content.html+'</details>').join('');
  const mapped=chosen.licenseRows.find(r=>r.map_status==='mapped');
  const row=mapped?{...chosen.row,latitude:mapped.latitude,longitude:mapped.longitude}:chosen.row;
  for(const entry of entries){
   const property=entry.licenseRows.find(r=>r.map_status==='mapped')||entry.row;
   geometry(entry.row.airbnb,scrapes[entry.row.airbnb],propertyPoint(property),geometryLayer);
   alreadyLinked.add(entry.row.airbnb);
  }
  listingMarker(row,{title:chosen.content.title,html:chosen.content.html+(other?'<hr><h4>Other listings at this licensed address</h4>'+other:'')},
   true,'Licensed Airbnb matches');
  const sharedMarker=propertyMarkers.get(chosen.row.airbnb),tracked=issueLayers.find(x=>x.item===sharedMarker);
  if(tracked)tracked.ids=entries.map(entry=>String(entry.row.airbnb));
  if(propertyMarkers.has(chosen.row.airbnb))for(const entry of entries)propertyMarkers.set(entry.row.airbnb,propertyMarkers.get(chosen.row.airbnb));
 }
 for(const row of sources.manual_locations||[]){
  if(represented.has(row.airbnb)||rejectedIds.has(row.airbnb))continue;
  if(outOfRange(row.airbnb,propertyPoint(row))){
   rejectedIds.add(row.airbnb);
   continue;
  }
  geometry(row.airbnb,scrapes[row.airbnb],propertyPoint(row),geometryLayer);
  alreadyLinked.add(row.airbnb);
  const records=(registryByAddress.get(key(row.street,row.unit))||[]).filter(r=>r.jurisdiction===row.jurisdiction);
  const title='Airbnb '+row.airbnb+' · '+row.address;
  const current={...row,removed_reason:scrapes[row.airbnb]?.removed_reason,
   privacy_radius_meters:scrapes[row.airbnb]?.radius_meters,
   bedrooms:scrapes[row.airbnb]?.bedrooms??row.bedrooms,bathrooms:scrapes[row.airbnb]?.bathrooms??row.bathrooms,
   host_name:scrapes[row.airbnb]?.host_name||row.host_name,
   host_profile_url:scrapes[row.airbnb]?.host_profile_url,host_details:scrapes[row.airbnb]?.host_details};
  const marker=point(current,group('Research address matches'),{title,html:popupContent({
   ...current,listing_title:row.title,address_label:'Research address',category:'review',
   airbnb_url:'https://www.airbnb.com/rooms/'+row.airbnb,
   address_correction_note:'Mapped to SAGIS parcel '+row.parcel_pin+'.'
  })+registryInfo(records)},records.some(licensed)?green:'#255b93','#c9e3ff',8);
  if(marker)propertyMarkers.set(row.airbnb,marker);
  if(row.airbnb===requestedListing)requestedPin=marker;
 }
 // Permit-derived associations remain distinct from user-confirmed photo matches.
 for(const [aid,result] of Object.entries(permitMatches)){
  if(result.status!=='linked'||alreadyLinked.has(aid)||approximateIds.has(aid))continue;
  const record=scrapes[aid];if(!record?.center)continue;
  const property=[Number(result.latitude),Number(result.longitude)];if(!property.every(Number.isFinite))continue;
  const allSourceIds=[...new Set(result.displayed.flatMap(item=>item.source_ids||[]))];
  const licenseRows=allSourceIds.map(id=>registryById.get(id)).filter(Boolean);
  const title=(record.title||'Airbnb '+aid)+' · '+result.address;
  const context='<p>Property location associated with a license number found in saved listing text.</p>'+permitEvidence(result)+registryInfo(licenseRows);
  const centerMarker=geometry(aid,record,property,geometryLayer,context,green,true);
  const addressSearch='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(result.address+', '+result.jurisdiction+', GA');
  const html='<section class="listing-popup"><h3>'+esc(record.title||'Airbnb '+aid)+'</h3><p><b>Address from license record:</b> '+esc(result.address)+
   '<br><b>Licensing jurisdiction:</b> '+esc(result.jurisdiction)+'<br>'+privacyRadiusField(record.radius_meters)+'<br>'+airbnbRooms(record)+'</p>'+context+
   '<p>License-number association from saved records; verify current license and unit details.</p>'+link(addressSearch,'Google Maps address search')+' · '+link('https://www.airbnb.com/rooms/'+aid,'Airbnb listing')+'</section>';
  const marker=point({airbnb:aid,latitude:property[0],longitude:property[1]},group('Airbnb permit-number matches'),{title,html},green,'#fff',8)||centerMarker;
  if(marker)propertyMarkers.set(aid,marker);
  if(aid===requestedListing&&marker)requestedPin=marker;
 }
 const reviewedIds=new Set(listings.map(row=>row.airbnb));
 const countyFlagged=new Set(sources.county_likely_unlicensed.map(row=>row.airbnb));
 for(const [aid,record] of Object.entries(scrapes)){
  if(alreadyLinked.has(aid)||approximateIds.has(aid))continue;
  const permitIds=record.pooler_permits||[];
  const permitRows=permitIds.map(id=>registryById.get(id)).filter(r=>r&&!outOfRange(aid,propertyPoint(r)));
  if(record.removed_reason&&!permitRows.length){
   const marker=geometry(aid,record,null,group('Removed Airbnb listings'));
   if(aid===requestedListing&&marker&&!requestedPin)requestedPin=marker;
  }else if(!reviewedIds.has(aid)&&!rejectedIds.has(aid)&&permitRows.length===1){
   const permit=permitRows[0],property=propertyPoint(permit);
   const title=(record.title||'Airbnb '+aid)+' · '+permit.address;
   const permitContext='<p>Linked by displayed permit number to '+esc(permit.address)+'.</p>'+registryInfo(permitRows);
   const centerMarker=geometry(aid,record,property,geometryLayer,permitContext,licensed(permit)?green:centerColor);
   const html='<h3>'+esc(title)+'</h3><p>Airbnb displayed '+esc(record.displayed_numbers.join(', '))+
    '. Linked by permit number to the Pooler register.<br>'+privacyRadiusField(record.radius_meters)+'<br>'+airbnbRooms(record)+'</p>'+
    (record.removed_reason?savedHostDetails(record):'')+registryInfo(permitRows)+
    link('https://www.airbnb.com/rooms/'+aid,'Airbnb listing');
   const marker=property?point({...permit,airbnb:aid,removed_reason:record.removed_reason},group('Pooler · displayed permit matches'),{title,html},
    licensed(permit)?green:purple,licensed(permit)?green:'#fff',7):centerMarker;
   if(property&&marker)propertyMarkers.set(aid,marker);
   if(aid===requestedListing&&marker)requestedPin=marker;
  }else if(reviewedIds.has(aid)||rejectedIds.has(aid)||countyFlagged.has(aid)||permitRows.length){
   const candidateText=permitRows.length>1?'<p>Multiple Pooler permit matches need review.</p>'+registryInfo(permitRows):'';
   const marker=geometry(aid,record,null,geometryLayer,candidateText);
   if(aid===requestedListing&&marker&&!requestedPin)requestedPin=marker;
  }else{
   const marker=geometry(aid,record,null,scrapeLayer);
   if(aid===requestedListing&&marker){
    scrapeLayer.addTo(map);
    requestedPin=marker;
   }
  }
 }
 const registryGroups=new Map();
 for(const row of registry.records){
  if(row.map_status!=='mapped')continue;
  const k=JSON.stringify([row.jurisdiction,row.normalized_address,row.unit,row.latitude,row.longitude]);
  if(!registryGroups.has(k))registryGroups.set(k,[]);
  registryGroups.get(k).push(row);
 }
 const registryPositions=new Set();
 for(const grouped of registryGroups.values()){
  const row=grouped[0],k=key(row.normalized_address,row.unit),arc=row.jurisdiction==='UNINCORPORATED'?arcByAddress.get(k):null;
  if(arc)registryPositions.add(k);
  const rows=grouped.filter(r=>!mergedSourceIds.has(r.source_id));
  if(!rows.length)continue;
  const title=row.normalized_address+(row.unit?' · '+row.unit:'');
  const jurisdiction=row.jurisdiction==='UNINCORPORATED'?'Chatham County':row.jurisdiction;
  const isLicensed=rows.some(licensed)||Boolean(arc?.records.some(arcLicensed));
  point(row,group('License list · '+jurisdiction),{title,html:'<h3>'+esc(title)+'</h3><p>Mapped jurisdiction: '+esc(row.actual_jurisdiction||'Unknown')+'</p>'+registryInfo(rows)+arcInfo(arc)+
   '<p>'+esc(row.match_note)+'</p>'+link('registry/index.html','License lists and CSVs')},isLicensed?green:purple,isLicensed&&row.jurisdiction==='POOLER'?green:'#fff',5);
 }
 for(const row of sources.county_arcgis){
  const k=key(row.street,row.unit);
  if(registryPositions.has(k))continue;
  const title=row.street+(row.unit?' · '+row.unit:'');
  point(row,group('Additional Chatham County ArcGIS points'),{title,html:'<h3>'+esc(title)+'</h3>'+arcInfo(row)},
   row.records.some(arcLicensed)?green:purple,'#fff',5);
 }
 for(const row of sources.county_likely_unlicensed){
  if(represented.has(row.airbnb))continue;
  const title=row.address||'Airbnb '+row.airbnb,k=key(row.street,row.unit),arc=arcByAddress.get(k);
  const rows=(registryByAddress.get(k)||[]).filter(r=>r.jurisdiction==='UNINCORPORATED');
  const isLicensed=rows.some(licensed)||Boolean(arc?.records.some(arcLicensed));
  point(row,group('Chatham County likely-unlicensed list'),{title,html:'<h3>'+esc(title)+'</h3>'+
   '<p>Approximate listing point · '+esc(row.jurisdiction||'Jurisdiction unknown')+'<br>'+airbnbRooms(scrapes[row.airbnb]||row)+'</p>'+flagInfo(row)+arcInfo(arc)+registryInfo(rows)+
   link('https://www.airbnb.com/rooms/'+row.airbnb,'Airbnb listing')},isLicensed?green:purple,'#e1c9ff',6);
 }
 const palette={'SAVANNAH':'#245cb0','THUNDERBOLT':'#188353','TYBEE ISLAND':'#9645a5','UNINCORPORATED':'#6e654e',
  'POOLER':'#b64624','GARDEN CITY':'#96710e','PORT WENTWORTH':'#0b7f8e','BLOOMINGDALE':'#a04060','VERNONBURG':'#4853a3'};
 map.createPane('jurisdiction-boundaries');
 map.getPane('jurisdiction-boundaries').style.zIndex=350;
 map.getPane('jurisdiction-boundaries').style.pointerEvents='none';
 const jurisdictionFillOpacity=.28;
 const jurisdictionAreas=L.geoJSON(boundaries,{pane:'jurisdiction-boundaries',renderer:L.svg({pane:'jurisdiction-boundaries'}),interactive:false,
  style:feature=>{
   const color=palette[feature.properties.NAME]||'#687280';
   return {color,weight:2,opacity:.85,fill:true,fillColor:color,fillOpacity:jurisdictionFillOpacity};
  }}).addTo(map);
 overlays['Jurisdiction shading (SAGIS)']=jurisdictionAreas;
 map.createPane('savannah-stvr-zoning');
 const zoningPane=map.getPane('savannah-stvr-zoning');
 zoningPane.style.zIndex=360;
 zoningPane.style.pointerEvents='none';
 const outlinePane=map.createPane('savannah-stvr-outline');
 outlinePane.style.zIndex=380;
 outlinePane.style.pointerEvents='none';
 const zoningFill=L.geoJSON(outsideOverlay,{
  filter:feature=>feature.properties.role!=='boundary',
  pane:'savannah-stvr-zoning',renderer:L.svg({pane:'savannah-stvr-zoning'}),interactive:false,
  style:{stroke:false,fillColor:'#efc42b',fillOpacity:.23}
 });
 const zoningOutline=L.geoJSON(outsideOverlay,{
  filter:feature=>feature.properties.role==='boundary',
  pane:'savannah-stvr-outline',renderer:L.svg({pane:'savannah-stvr-outline'}),interactive:false,
  style:{color:'#59616b',weight:3,opacity:.95,fill:false}
 });
 overlays['Savannah outside the STVR overlay']=L.layerGroup([zoningFill,zoningOutline]).addTo(map);
 map.createPane('licensed-parcels');
 map.getPane('licensed-parcels').style.zIndex=370;
 // The map's other canvas layers can cover this pane. Route map clicks to the
 // visible parcel geometry so empty canvas pixels never swallow parcel clicks.
 map.getPane('licensed-parcels').style.pointerEvents='none';
 const normalizeParcelPin=x=>String(x||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const parcelHouseNumber=address=>String(address||'').trim().match(/^\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?\b/)?.[0]||'';
 const licensesByParcel=new Map();
 for(const row of registry.records){const id=normalizeParcelPin(row.sagis_pin||row.parcel_pin);if(id&&row.map_status==='mapped'){if(!licensesByParcel.has(id))licensesByParcel.set(id,[]);licensesByParcel.get(id).push(row)}}
 let licensedDigestPromise;
 const parcelDetailCache=new Map();
 async function licensedParcelDetails(pinValue,knownDigest=null){
  const id=normalizeParcelPin(pinValue);if(!id)return null;
  if(knownDigest){const bucket=[...id].reduce((sum,c)=>sum+c.charCodeAt(0),0)%64;const response=await fetch('candidate_data/properties-'+String(bucket).padStart(2,'0')+'.json');const properties=response.ok?await response.json():{};return {data:properties[id]||{},digest:knownDigest}}
  if(!parcelDetailCache.has(id))parcelDetailCache.set(id,(async()=>{
   const bucket=[...id].reduce((sum,c)=>sum+c.charCodeAt(0),0)%64;
   const [properties,digests]=await Promise.all([
    fetch('candidate_data/properties-'+String(bucket).padStart(2,'0')+'.json').then(r=>r.ok?r.json():{}),
    licensedDigestPromise||(licensedDigestPromise=fetch('candidate_data/licensed_parcel_details.json?v=renewals-2026-1').then(r=>{if(!r.ok)throw Error('Licensed parcel details unavailable');return r.json()}).catch(error=>{licensedDigestPromise=null;throw error}))
   ]);
   return {data:properties[id]||{},digest:digests[id]||null};
  })().catch(error=>{parcelDetailCache.delete(id);throw error}));
  return parcelDetailCache.get(id);
 }
 function appendLicensedDetails(layer,pinValue,records,initial,knownDigest=null){
  const content=document.createElement('div');content.innerHTML=initial+registryInfo(records)+'<div class="licensed-parcel-extra">Loading property details…</div>';
  layer.bindPopup(content,{...popupOptions(),parcelPin:normalizeParcelPin(pinValue)});
  layer.on('popupopen',event=>{
   const popup=event.popup;
   licensedParcelDetails(pinValue,knownDigest).then(result=>{
    const node=popup.isOpen()?popup.getElement()?.querySelector('.licensed-parcel-extra'):null;if(!node)return;
    const details=result?.data||{},digest=result?.digest,assessor=details.assessor||{},realtor=details.realtor||[];
    const parts=[];
    if(digest){const owners=[digest.Owner,digest.Owner2].filter(Boolean);parts.push('<p><b>Parcel:</b> '+esc(digest.PIN||pinValue)+(owners.length?'<br><b>Owner:</b> '+owners.map(owner=>'<span data-parcel-owner="1">'+esc(owner)+'</span>').join(' / '):'')+(digest.Property_Use?'<br><b>Property use code:</b> '+esc(digest.Property_Use):'')+(digest.YearBuilt?'<br><b>Year built:</b> '+esc(digest.YearBuilt):'')+'</p>')}
    if(Object.keys(assessor).length){const total=assessor.full!=null&&assessor.half!=null&&assessor.full!==''&&assessor.half!==''&&Number.isFinite(Number(assessor.full))&&Number.isFinite(Number(assessor.half))?Number(assessor.full)+Number(assessor.half)*.5:null;parts.push('<p><b>Assessor'+(assessor.year?' ('+esc(assessor.year)+')':'')+':</b> '+esc(assessor.bed??'?')+' bedrooms · '+esc(total??'?')+' bathrooms · '+esc(assessor.full??'?')+' full baths · '+esc(assessor.half??'?')+' half baths</p>')}
    if(realtor.length)parts.push('<p><b>Realtor:</b><br>'+realtor.map(r=>esc(r.bed??'?')+' bedrooms · '+esc(r.bath??'?')+' bathrooms'+(r.full!=null?' · '+esc(r.full)+' full':'')+(r.half!=null?' · '+esc(r.half)+' half':'')+(/^https:\/\/www\.realtor\.com\//i.test(r.url||'')?' · '+link(r.url,'Realtor listing'):'')).join('<br>')+'</p>');
    node.innerHTML=parts.join('')||'<p>No additional property details are available in the saved data.</p>';
    if(selectedHost&&window.CandidateFinder)for(const owner of node.querySelectorAll('[data-parcel-owner]'))window.CandidateFinder.highlightOwnerName(owner.textContent,selectedHost).then(html=>{if(owner.isConnected)owner.innerHTML=html}).catch(()=>{});
    if(popup.isOpen())popup.update();
   }).catch(()=>{const node=popup.isOpen()?popup.getElement()?.querySelector('.licensed-parcel-extra'):null;if(node)node.textContent='Property details could not be loaded.'});
  });
 }
 const parcelRenderer=L.canvas({pane:'licensed-parcels'});
 const licensedParcels=L.geoJSON(parcels,{pane:'licensed-parcels',renderer:parcelRenderer,
  style:{color:'#08713b',weight:1.4,opacity:.85,fillColor:'#28a856',fillOpacity:.3},
  onEachFeature:(feature,layer)=>{
   const records=licensesByParcel.get(normalizeParcelPin(feature.properties.pin))||[];
   const addresses=[...new Set(records.map(row=>row.normalized_address))];
   appendLicensedDetails(layer,feature.properties.pin,records,'<h3>'+esc(addresses.join(' / ')||'Licensed parcel')+'</h3>');
  }}).addTo(map);
 overlays['Licensed parcels (green fill)']=licensedParcels;
 const licensedParcelLayers=[];licensedParcels.eachLayer(layer=>licensedParcelLayers.push(layer));
 function refreshLicensedLabels(){
  const show=map.getZoom()>=18&&map.hasLayer(licensedParcels),bounds=map.getBounds();
  for(const layer of licensedParcelLayers){
   const visible=show&&licensedParcels.hasLayer(layer)&&bounds.intersects(layer.getBounds());
   if(!visible){if(layer.getTooltip())layer.unbindTooltip();continue}
   if(!layer.getTooltip()){
    const address=(licensesByParcel.get(normalizeParcelPin(layer.feature.properties.pin))||[]).map(r=>r.normalized_address).find(Boolean);
    const number=parcelHouseNumber(address);if(number)layer.bindTooltip(esc(number),{permanent:true,direction:'center',className:'parcel-address-label',interactive:false});
   }
  }
 }
 map.on('moveend zoomend overlayadd overlayremove',refreshLicensedLabels);refreshLicensedLabels();
 // Load only tiles visible at street-level zoom; the digest fields remain intact.
 const nearbyLayer=L.layerGroup().addTo(map), nearbyRenderer=parcelRenderer;
 map.on('click',event=>{
  const point=map.latLngToLayerPoint(event.latlng);let hit=null;
  if(map.hasLayer(nearbyLayer))nearbyLayer.eachLayer(group=>group.eachLayer(layer=>{
   if(layer._containsPoint?.(point))hit=layer;
  }));
  if(!hit&&map.hasLayer(licensedParcels))licensedParcels.eachLayer(layer=>{
   if(layer._containsPoint?.(point))hit=layer;
  });
  if(hit)hit.fire('click',{latlng:event.latlng,layerPoint:point,originalEvent:event.originalEvent});
 });
 overlays['Parcels within 550 m of a saved Airbnb center']=nearbyLayer;
 const loadedTiles=new Map();
 let manifest=null;
 const parcelPopup=feature=>'<h3>'+esc(feature.properties?.PropAddress_Full||'Parcel details')+'</h3><p>Proximity alone does not identify a listing.</p>';
 let nearbyGeneration=0;
 async function refreshNearby(){
  const generation=++nearbyGeneration;
  if(!map.hasLayer(nearbyLayer)||(map.getZoom()<15&&searchParcelRows===null)){nearbyLayer.clearLayers();return}
  if(!manifest){const response=await fetch('nearby_parcels/manifest.json');if(!response.ok)throw Error('Nearby parcel manifest unavailable');manifest=await response.json()}
  const b=map.getBounds(),wanted=[];
  if(searchParcelRows!==null){for(const row of searchParcelRows){const [west,south,east,north]=row.bounds;if(east>=b.getWest()&&west<=b.getEast()&&north>=b.getSouth()&&south<=b.getNorth()&&row.tile)wanted.push(row.tile)}}
  else for(let x=Math.floor(b.getWest()*50);x<=Math.floor(b.getEast()*50);x++)for(let y=Math.floor(b.getSouth()*50);y<=Math.floor(b.getNorth()*50);y++){
   const name=manifest.tiles[`${x},${y}`];if(name)wanted.push(name);
  }
  const uniqueWanted=[...new Set(wanted)];
  for(let offset=0;offset<uniqueWanted.length;offset+=6){
   if(generation!==nearbyGeneration)return;
   await Promise.all(uniqueWanted.slice(offset,offset+6).map(async name=>{
    if(!loadedTiles.has(name))loadedTiles.set(name,fetch('nearby_parcels/'+name).then(r=>{if(!r.ok)throw Error('Nearby parcel tile unavailable');return r.json()}).catch(error=>{loadedTiles.delete(name);throw error}));
    await loadedTiles.get(name);
   }));
  }
  if(generation!==nearbyGeneration||!map.hasLayer(nearbyLayer)||(map.getZoom()<15&&searchParcelRows===null))return;
  nearbyLayer.clearLayers();
  const seen=new Set(),visible=[],view=map.getBounds().pad(.1);
  const inView=geometry=>{
   let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity;
   const visit=coords=>{if(typeof coords[0]==='number'){west=Math.min(west,coords[0]);east=Math.max(east,coords[0]);south=Math.min(south,coords[1]);north=Math.max(north,coords[1])}else for(const part of coords)visit(part)};
   if(!geometry?.coordinates)return false;visit(geometry.coordinates);
   return east>=view.getWest()&&west<=view.getEast()&&north>=view.getSouth()&&south<=view.getNorth();
  };
  for(const name of uniqueWanted){const tile=await loadedTiles.get(name);for(const feature of tile.features){
   const id=feature.properties?.OBJECTID??JSON.stringify(feature.geometry);
   if(seen.has(id))continue;seen.add(id);const parcelPin=String(feature.properties?.PIN||'').replace(/[^a-z0-9]/gi,'').toUpperCase();if((searchParcelPins===null||searchParcelPins.has(parcelPin))&&inView(feature.geometry))visible.push(feature);
  }}
  L.geoJSON({type:'FeatureCollection',features:visible},{pane:'licensed-parcels',renderer:nearbyRenderer,style:{color:'#6c5592',weight:1,opacity:.8,fillColor:'#bbaad6',fillOpacity:.15},onEachFeature:(f,l)=>{
   const associated=licensesByParcel.get(normalizeParcelPin(f.properties?.PIN));
   appendLicensedDetails(l,f.properties.PIN,associated||[],parcelPopup(f),f.properties);
   const number=parcelHouseNumber(f.properties?.PropAddress_Full);
   if(map.getZoom()>=18&&number&&(!associated?.length||!map.hasLayer(licensedParcels)))l.bindTooltip(esc(number),{permanent:true,direction:'center',className:'parcel-address-label',interactive:false});
   l.on('popupopen',event=>{
    if(!selectedHost||!window.CandidateFinder)return;
    for(const node of event.popup.getElement().querySelectorAll('[data-parcel-owner]')){
     const original=node.textContent;window.CandidateFinder.highlightOwnerName(original,selectedHost).then(html=>{if(event.popup.isOpen()&&node.isConnected)node.innerHTML=html}).catch(()=>{});
    }
   });
  }}).addTo(nearbyLayer);
 }
 let nearbyTimer;
 const scheduleNearby=()=>{clearTimeout(nearbyTimer);nearbyTimer=setTimeout(()=>refreshNearby().catch(e=>console.error(e)),150)};
 map.on('moveend zoomend overlayadd overlayremove',scheduleNearby);scheduleNearby();
 L.control.layers(null,overlays,{collapsed:true}).addTo(map);
 const legend=L.control({position:'bottomleft'});
 legend.onAdd=()=>{
  const box=L.DomUtil.create('div','map-legend');
  box.innerHTML='<div><span style="background:#a3dbb1;border-color:#08713b;border-radius:2px"></span> Licensed parcel</div>'+
   '<div><span style="background:#f6e7a2;border-color:#bd9212;border-radius:2px"></span> Savannah outside STVR overlay</div>'+
   '<div><span style="background:#c81724;border-color:#8d111b"></span> Guests over listed capacity</div>'+
   '<div><span class="reported-legend"></span> Complaint reported</div>'+
   '<div>☠️ Removed from Airbnb</div>'+
   '<div><span style="border-color:'+green+'"></span> Listed as licensed</div>'+
   '<div><span style="background:'+yellow+'"></span> License absent from saved Airbnb text</div>'+
   '<div><span class="mid-term-legend"></span> '+esc(midTermLabel)+'</div>'+
   '<div><span style="background:#fff;border-color:'+centerColor+'"></span> Airbnb map center · blue circle and dashed property link where available</div>'+
   '<div><span style="background:#e1c9ff"></span> Chatham County likely-unlicensed list</div>'+
   '<details><summary>Jurisdiction colors</summary>'+Object.entries(palette).map(([name,color])=>
    '<div><span style="border-color:'+color+';background:color-mix(in srgb,'+color+' '+jurisdictionFillOpacity*100+'%,transparent);border-radius:2px"></span> '+esc(name)+'</div>').join('')+'</details>';
  L.DomEvent.disableClickPropagation(box);
  return box;
 };
 legend.addTo(map);
 const issueBox=document.getElementById('issue-filters');
 if(issueBox){
  const auditById=new Map(listings.map(row=>[String(row.airbnb),row])),tags=new Map();
  const add=(id,tag)=>{id=String(id);if(!tags.has(id))tags.set(id,new Set());tags.get(id).add(tag)};
  for(const [id,record] of Object.entries(scrapes)){
   const row=auditById.get(String(id));
   if(row?.category==='review'||(!row&&!(record.pooler_permits||[]).length&&permitMatches[id]?.status!=='linked'))add(id,'unresolved');
   if(row?.category==='unlicensed')add(id,'unlicensed');
   if(privacyLicenseCoverage?.assessed.has(id)&&!privacyLicenseCoverage.covered.has(id)&&!row?.matched_permits&&!row?.licensed_exact_unit&&!row?.licensed_parcel_association&&permitMatches[id]?.status!=='linked'&&!(record.pooler_permits||[]).length)add(id,'unlicensed');
   if(row?.license_display==='not_shown_in_saved_text'||record.display_status==='not_shown_in_saved_text')add(id,'no_number');
   if(row&&listingJurisdictions[id]?.matched&&!row.conflicting_property_matches&&row.category!=='outside_scope'&&!row.matched_permits&&!row.licensed_exact_unit&&!row.licensed_parcel_association){
    const addressLicenses=registry.records.filter(r=>r.normalized_address===row.normalized_address&&r.jurisdiction===row.jurisdiction&&licensed(r));
    const parcelLicenses=registry.records.filter(r=>row.assessor_pin&&(r.sagis_pin||r.parcel_pin)&&String(r.sagis_pin||r.parcel_pin).replace(/[^a-z0-9]/gi,'').toUpperCase()===String(row.assessor_pin).replace(/[^a-z0-9]/gi,'').toUpperCase()&&r.jurisdiction===row.jurisdiction&&licensed(r));
    if(!addressLicenses.length&&!parcelLicenses.length)add(id,'matched_no_license');
   }
  }
  for(const row of sources.county_likely_unlicensed){
   const audited=auditById.get(String(row.airbnb));
   if(!audited?.matched_permits&&!audited?.licensed_exact_unit&&!audited?.licensed_parcel_association)add(row.airbnb,'unlicensed');
  }
  const checks=[...issueBox.querySelectorAll('.issue-options input[type=checkbox]')],jurisdictionChecks=[...issueBox.querySelectorAll('.jurisdiction-options input[type=checkbox]')],unmatched=document.getElementById('only-unmatched'),zeroRadius=document.getElementById('only-zero-radius'),excludeUnclaimed=document.getElementById('exclude-unclaimed-license'),zeroFar=document.getElementById('zero-far-licensed'),button=document.getElementById('issue-toggle'),message=document.getElementById('issue-filter-count');
  if(!zeroRadiusUnclaimed){excludeUnclaimed.disabled=true;document.getElementById('exclude-unclaimed-status').textContent='Filter data unavailable';}
  else document.getElementById('exclude-unclaimed-status').textContent='('+Object.keys(zeroRadiusUnclaimed).length.toLocaleString()+')';
  if(!zeroRadiusNear10){zeroFar.disabled=true;document.getElementById('zero-far-status').textContent='Filter data unavailable';}
  for(const checkbox of checks){const n=[...tags.values()].filter(t=>t.has(checkbox.value)).length;document.getElementById('issue-count-'+checkbox.value).textContent=n.toLocaleString()}
  const saved=window.mapFilterMemory?.read(),issueValues=new Set(checks.map(x=>x.value)),jurisdictionValues=new Set(jurisdictionChecks.map(x=>x.value));
  const allListingIds=new Set([...Object.keys(scrapes),...sources.county_likely_unlicensed.map(row=>String(row.airbnb)),...sources.manual_locations.map(row=>String(row.airbnb)),...listings.map(row=>String(row.airbnb))]);
  const listingType=id=>String(auditById.get(String(id))?.rental_type||scrapes[String(id)]?.rental_type||roomDetails[String(id)]?.rental_type||'Not recorded').trim()||'Not recorded';
  const typeCounts=new Map();for(const id of allListingIds){const type=listingType(id);typeCounts.set(type,(typeCounts.get(type)||0)+1)}
  const typeBox=document.getElementById('rental-type-options');
  for(const [type,count] of [...typeCounts].sort((a,b)=>a[0]==='Not recorded'?1:b[0]==='Not recorded'?-1:a[0].localeCompare(b[0]))){
   const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=type;input.checked=true;label.append(input,document.createTextNode(' '+type+' ('+count.toLocaleString()+')'));typeBox.append(label);
  }
  const rentalTypeChecks=[...typeBox.querySelectorAll('input[type=checkbox]')];
  let searchIds=null,searchNearbyWasVisible=null,searchNote='';
  if(saved&&Array.isArray(saved.issues)&&Array.isArray(saved.jurisdictions)){
   for(const checkbox of checks)checkbox.checked=saved.issues.includes(checkbox.value);
   for(const checkbox of jurisdictionChecks)checkbox.checked=saved.jurisdictions.includes(checkbox.value);
   unmatched.checked=saved.unmatched===true;
   zeroRadius.checked=saved.zeroRadius===true;
   excludeUnclaimed.checked=Boolean(zeroRadiusUnclaimed)&&saved.excludeUnclaimed===true;
   zeroFar.checked=Boolean(zeroRadiusNear10)&&saved.zeroFar===true;
   if(Array.isArray(saved.rentalTypes)&&!saved.rentalTypesAll)for(const checkbox of rentalTypeChecks)checkbox.checked=saved.rentalTypes.includes(checkbox.value);
  }
  let active=saved?.active===true,priorLayers=new Map();
  const saveFilters=()=>window.mapFilterMemory?.write({active,issues:checks.filter(x=>x.checked&&issueValues.has(x.value)).map(x=>x.value),jurisdictions:jurisdictionChecks.filter(x=>x.checked&&jurisdictionValues.has(x.value)).map(x=>x.value),rentalTypes:rentalTypeChecks.filter(x=>x.checked).map(x=>x.value),rentalTypesAll:rentalTypeChecks.every(x=>x.checked),unmatched:unmatched.checked,zeroRadius:zeroRadius.checked,excludeUnclaimed:excludeUnclaimed.checked,zeroFar:zeroFar.checked});
  window.addEventListener('map-memory-consent-changed',saveFilters);
  function applyIssues(){
   const selected=new Set(checks.filter(x=>x.checked).map(x=>x.value));
   const areas=new Set(jurisdictionChecks.filter(x=>x.checked).map(x=>x.value));
   const types=new Set(rentalTypeChecks.filter(x=>x.checked).map(x=>x.value));
   const restricted=active||unmatched.checked||zeroRadius.checked||excludeUnclaimed.checked||zeroFar.checked||searchIds!==null||jurisdictionChecks.some(x=>!x.checked)||rentalTypeChecks.some(x=>!x.checked);
   const matches=id=>{id=String(id);const place=listingJurisdictions[id]||{jurisdiction:'UNKNOWN',matched:false};return (!active||[...(tags.get(id)||[])].some(t=>selected.has(t)))&&areas.has(place.jurisdiction)&&types.has(listingType(id))&&(!unmatched.checked||!place.matched)&&(!zeroRadius.checked||scrapes[id]?.radius_meters===0)&&(!excludeUnclaimed.checked||!zeroRadiusUnclaimed?.[id])&&(!zeroFar.checked||(scrapes[id]?.radius_meters===0&&!zeroRadiusNear10?.[id]))&&(searchIds===null||searchIds.has(id))};
   if(searchIds!==null){if(searchNearbyWasVisible===null)searchNearbyWasVisible=map.hasLayer(nearbyLayer);if(!map.hasLayer(nearbyLayer))map.addLayer(nearbyLayer)}
   else if(searchNearbyWasVisible!==null){if(!searchNearbyWasVisible&&map.hasLayer(nearbyLayer))map.removeLayer(nearbyLayer);searchNearbyWasVisible=null}
   for(const layer of licensedParcelLayers){const pid=String(layer.feature?.properties?.pin||'').replace(/[^a-z0-9]/gi,'').toUpperCase(),show=searchParcelPins===null||searchParcelPins.has(pid);if(show&&!licensedParcels.hasLayer(layer))licensedParcels.addLayer(layer);else if(!show&&licensedParcels.hasLayer(layer))licensedParcels.removeLayer(layer)}
   scheduleNearby();
   if(restricted){
    for(const entry of issueLayers)if(entry.ids.some(matches)&&!priorLayers.has(entry.owner)){
     priorLayers.set(entry.owner,map.hasLayer(entry.owner));if(!map.hasLayer(entry.owner))map.addLayer(entry.owner);
    }
   }
   for(const entry of issueLayers){const show=!restricted||entry.ids.some(matches);if(show&&!entry.owner.hasLayer(entry.item))entry.owner.addLayer(entry.item);else if(!show&&entry.owner.hasLayer(entry.item))entry.owner.removeLayer(entry.item)}
   if(!restricted){for(const [owner,wasVisible] of priorLayers)if(!wasVisible&&map.hasLayer(owner))map.removeLayer(owner);priorLayers=new Map()}
   const total=[...allListingIds].filter(matches).length;
   const parcelCount=searchParcelPins===null?'':` · ${searchParcelPins.size.toLocaleString()} matching ${searchParcelPins.size===1?'parcel':'parcels'}`;
   message.textContent=restricted?`${total.toLocaleString()} ${total===1?'listing matches':'listings match'} the current filters${parcelCount}. Listings can match more than one issue.`:'Showing all map layers. Select issues and use the button to filter.';
   const topStatus=document.getElementById('map-search-status');if(topStatus)topStatus.textContent=searchIds===null?'':`${total.toLocaleString()} ${total===1?'listing':'listings'}${parcelCount}${searchNote?' · '+searchNote:''}`;
   window.applyMapIssueTableFilter=()=>document.querySelectorAll('#rows tr[data-airbnb]').forEach(tr=>{tr.hidden=restricted&&!matches(tr.dataset.airbnb)});
   window.applyMapIssueTableFilter();
   button.textContent=active?'Clear issue filter':'Show only selected issues';button.setAttribute('aria-pressed',String(active));
   saveFilters();
   map.closePopup();
  }
  button.onclick=()=>{active=!active;applyIssues()};checks.forEach(checkbox=>checkbox.onchange=()=>{if(active)applyIssues();else saveFilters()});
  [...jurisdictionChecks,...rentalTypeChecks,unmatched,zeroRadius,excludeUnclaimed,zeroFar].forEach(checkbox=>checkbox.onchange=applyIssues);
  document.getElementById('rental-types-all').onclick=()=>{rentalTypeChecks.forEach(x=>{x.checked=true});applyIssues()};
  document.getElementById('rental-types-none').onclick=()=>{rentalTypeChecks.forEach(x=>{x.checked=false});applyIssues()};
  if(active||unmatched.checked||zeroRadius.checked||excludeUnclaimed.checked||zeroFar.checked||jurisdictionChecks.some(x=>!x.checked)||rentalTypeChecks.some(x=>!x.checked))applyIssues();
  const mapSearch=document.getElementById('map-search'),suggestions=document.getElementById('map-search-suggestions'),searchStatus=document.getElementById('map-search-status'),tableSearch=document.getElementById('search');
  const searchable=[],pinToIds=new Map(),idToPins=new Map();
  const normalizePin=value=>String(value||'').replace(/[^a-z0-9]/gi,'').toUpperCase();
  const associate=(id,value)=>{const p=normalizePin(value);id=String(id);if(!p||!id)return;if(!pinToIds.has(p))pinToIds.set(p,new Set());pinToIds.get(p).add(id);if(!idToPins.has(id))idToPins.set(id,new Set());idToPins.get(id).add(p)};
  for(const row of listings)if(!row.conflicting_property_matches)for(const p of String(row.assessor_pin||'').split('|'))associate(row.airbnb,p);
  for(const [id,result] of Object.entries(permitMatches))if(result.status==='linked')associate(id,result.parcel_pin);
  for(const row of sources.manual_locations||[])if(listingJurisdictions[String(row.airbnb)]?.matched)associate(row.airbnb,row.parcel_pin);
  for(const [id,record] of Object.entries(scrapes))if(listingJurisdictions[id]?.matched)for(const sourceId of record.pooler_permits||[]){const r=registryById.get(sourceId);if(r)associate(id,r.sagis_pin||r.parcel_pin)}
  for(const id of allListingIds){
   const row=auditById.get(id)||{},record=scrapes[id]||{},flag=flags.get(id)||{},detail=roomDetails[id]||{};
   const permits=(record.pooler_permits||[]).map(x=>registryById.get(x)).filter(Boolean);
   const entry={id,title:record.title||row.listing_title||'',host:detail.host||record.host_name||row.host_name||'',address:row.address||permitMatches[id]?.address||flag.address||permits.map(x=>x.normalized_address).join(' / '),center:record.center};
   entry.text=normalizeSearch([id,entry.title,entry.host,entry.address,row.normalized_address,row.jurisdiction,row.assessor_pin,flag.street,record.occupancy,record.bedrooms,record.bathrooms,permits.map(x=>x.permit).join(' '),(permitMatches[id]?.displayed||[]).map(x=>x.displayed+' '+x.normalized).join(' ')].join(' '));searchable.push(entry);
  }
  let parcelIndex=null,parcelByPin=null,parcelPromise=null,searchTimer=null,searchVersion=0;
  function ensureParcelIndex(){
   if(parcelIndex)return Promise.resolve(parcelIndex);
   if(!parcelPromise){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);parcelPromise=fetch('candidate_data/parcel_search_index.json?v=2',{signal:controller.signal}).then(r=>{if(!r.ok)throw Error('Address index unavailable');return r.json()}).then(rows=>{parcelIndex=rows.map(r=>({address:r[0],city:r[1],pin:r[2],bounds:r.slice(3,7),owner:[...new Set([r[7],r[8],r[9]].filter(Boolean))].join(' / '),tile:r[10],text:normalizeSearch([r[0],r[1],r[2],r[7],r[8],r[9]].join(' '))}));parcelByPin=new Map(parcelIndex.map(row=>[normalizePin(row.pin),row]));return parcelIndex}).catch(error=>{parcelPromise=null;throw error}).finally(()=>clearTimeout(timeout))}
   return parcelPromise;
  }
  function closeSuggestions(){suggestions.hidden=true;mapSearch.setAttribute('aria-expanded','false')}
  function showSuggestions(items,all=false){
   suggestions.replaceChildren();if(!items.length){closeSuggestions();return}
   const shown=all?items:items.slice(0,80);
   for(const item of shown){const el=document.createElement('button');el.type='button';el.className='map-search-suggestion';el.setAttribute('role','option');el.textContent=item.label;
    el.onclick=async()=>{clearTimeout(searchTimer);mapSearch.value=item.value;closeSuggestions();await updateSearch(true);if(item.center){map.setView(item.center,17,{animate:false});if(item.id){const marker=propertyMarkers.get(item.id)||issueLayers.find(x=>x.ids.includes(item.id)&&x.item instanceof L.Marker)?.item;if(marker&&map.hasLayer(marker))marker.fire('click')}}};
    suggestions.append(el)}
   if(!all&&items.length>shown.length){const more=document.createElement('button');more.type='button';more.className='map-search-more';more.textContent=`Show all ${items.length.toLocaleString()} suggestions`;more.onclick=()=>showSuggestions(items,true);suggestions.append(more)}
   suggestions.hidden=false;mapSearch.setAttribute('aria-expanded','true');
  }
  async function updateSearch(closeAfter=false){
   const version=++searchVersion,raw=mapSearch.value,query=searchQuery(raw),isUrl=/(?:https?:\/\/)?(?:www\.)?airbnb\.[^/\s]+\/rooms\//i.test(raw);
   if(tableSearch&&tableSearch.value!==raw){tableSearch.value=raw;tableSearch.dispatchEvent(new Event('input'))}
   if(!query){searchIds=null;searchParcelPins=null;searchParcelRows=null;searchNote='';closeSuggestions();applyIssues();return}
   const found=searchable.filter(x=>x.text.includes(query)),ids=new Set(found.map(x=>x.id)),items=[];
   for(const item of found){const description=[item.title,item.host?'Host: '+item.host:'',item.address].filter(Boolean).join(' · ');items.push({label:'Airbnb '+item.id+(description?' · '+description:''),value:item.id,id:item.id,center:item.center})}
   let parcels=[];let indexError=false;
   if(query.length>=2){
    if(!parcelIndex){searchIds=ids;searchParcelPins=new Set();searchParcelRows=[];searchNote='Loading parcel search…';if(!closeAfter)showSuggestions(items);applyIssues()}
    try{const index=await ensureParcelIndex();if(version!==searchVersion)return;if(!isUrl)parcels=index.filter(x=>x.text.includes(query));}catch{indexError=true}
   }
   if(version!==searchVersion)return;
   const seen=new Set(),pins=new Set();
   for(const parcel of parcels){
    const [west,south,east,north]=parcel.bounds,label=[parcel.address,parcel.city].filter(Boolean).join(', '),normal=normalizeSearch(label),pid=normalizePin(parcel.pin);pins.add(pid);
    for(const id of pinToIds.get(pid)||[])ids.add(id);
    if(!seen.has(normal)){seen.add(normal);items.push({label:label+' · parcel'+(parcel.owner?' · Owner: '+parcel.owner:''),value:label,center:[(south+north)/2,(west+east)/2]})}
   }
   for(const id of ids)for(const pid of idToPins.get(id)||[])pins.add(pid);
   searchIds=ids;searchParcelPins=pins;searchParcelRows=parcelByPin?[...pins].map(pid=>parcelByPin.get(pid)).filter(Boolean):[];
   searchNote=indexError?'Parcel search unavailable; listing ID, name, and saved address search still works.':'';
   if(closeAfter)closeSuggestions();else showSuggestions(items);applyIssues();
  }
  function scheduleSearch(){clearTimeout(searchTimer);searchTimer=setTimeout(()=>updateSearch(),180)}
  mapSearch.addEventListener('input',scheduleSearch);
  mapSearch.addEventListener('keydown',event=>{if(event.key==='Escape')closeSuggestions();else if(event.key==='ArrowDown'&&!suggestions.hidden){event.preventDefault();suggestions.querySelector('button')?.focus()}});
  if(tableSearch)tableSearch.addEventListener('input',()=>{if(mapSearch.value!==tableSearch.value){mapSearch.value=tableSearch.value;scheduleSearch()}});
 }
 const requestedParcel=normalizeParcelPin(urlParams.get('parcel'));
 if(requestedParcel){
  let target=licensedParcelLayers.find(layer=>normalizeParcelPin(layer.feature?.properties?.pin)===requestedParcel);
  if(target){if(!map.hasLayer(licensedParcels))licensedParcels.addTo(map);if(!licensedParcels.hasLayer(target))licensedParcels.addLayer(target);map.setView(target.getBounds().getCenter(),Math.max(17,map.getZoom()),{animate:false});target.openPopup()}
  else{
   try{
    const response=await fetch('candidate_data/parcel_search_index.json?v=2');if(!response.ok)throw Error('Parcel index unavailable');
    const index=await response.json(),entry=index.find(row=>normalizeParcelPin(row[2])===requestedParcel);
    if(entry?.[10]){
     const tileResponse=await fetch('nearby_parcels/'+entry[10]);if(!tileResponse.ok)throw Error('Parcel data unavailable');
     const tile=await tileResponse.json(),feature=tile.features.find(f=>normalizeParcelPin(f.properties?.PIN)===requestedParcel);
     if(feature){const layer=L.geoJSON(feature,{pane:'licensed-parcels',renderer:parcelRenderer,style:{color:'#6c5592',weight:2,fillOpacity:.15}}).addTo(map);target=layer.getLayers()[0];appendLicensedDetails(target,requestedParcel,licensesByParcel.get(requestedParcel)||[],parcelPopup(feature),feature.properties);map.setView(target.getBounds().getCenter(),Math.max(17,map.getZoom()),{animate:false});target.openPopup()}
    }
   }catch(error){console.error('Shared parcel unavailable',error)}
  }
 }else if(requestedPin){
  const entry=issueLayers.find(item=>item.item===requestedPin);if(entry&&!map.hasLayer(entry.owner))entry.owner.addTo(map);if(entry&&!entry.owner.hasLayer(requestedPin))entry.owner.addLayer(requestedPin);
  if(map.hasLayer(requestedPin)){map.setView(requestedPin.getLatLng(),urlParams.has('zoom')&&linkZoom>=0&&linkZoom<=19?linkZoom:17,{animate:false});requestedPin.fire('click')}
 }
 return rejected;
}

main().catch(e=>document.getElementById('summary').textContent=e.message);

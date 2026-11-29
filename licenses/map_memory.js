// The consent choice and optional map view are stored in first-party cookies.
window.setupMapMemory=map=>{
 const prefix='stvr_map_',path=location.pathname.replace(/[^/]*$/,''),age=365*24*60*60;
 const read=name=>{const entry=document.cookie.split('; ').find(x=>x.startsWith(prefix+name+'='));if(!entry)return null;try{return decodeURIComponent(entry.slice((prefix+name+'=').length))}catch{return null}};
 const write=(name,value,seconds=age)=>{document.cookie=prefix+name+'='+encodeURIComponent(value)+'; Max-Age='+seconds+'; Path='+path+'; SameSite=Lax'};
 window.mapFilterMemory={read:()=>{if(read('consent')!=='yes')return null;try{return JSON.parse(read('filters'))}catch{return null}},write:value=>{if(read('consent')==='yes')write('filters',JSON.stringify(value))}};
 const dialog=document.getElementById('map-memory-consent'),settings=document.getElementById('map-memory-settings');
 function ask(){dialog.hidden=false;settings.hidden=true}
 function saved(){if(read('consent')!=='yes')return null;try{const v=JSON.parse(read('view'));if(Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)&&Math.abs(v[0])<=90&&Math.abs(v[1])<=180&&v[2]>=0&&v[2]<=19)return v}catch{}return null}
 function save(){if(read('consent')!=='yes')return;const center=map.getCenter();write('view',JSON.stringify([+center.lat.toFixed(6),+center.lng.toFixed(6),map.getZoom()]))}
 const prior=saved();if(prior)map.setView([prior[0],prior[1]],prior[2],{animate:false});
 document.getElementById('map-memory-accept').onclick=()=>{write('consent','yes');save();window.dispatchEvent(new Event('map-memory-consent-changed'));dialog.hidden=true;settings.hidden=false};
 document.getElementById('map-memory-decline').onclick=()=>{write('consent','no');write('view','',0);write('filters','',0);window.dispatchEvent(new Event('map-memory-consent-changed'));dialog.hidden=true;settings.hidden=false};
 settings.onclick=ask;
 if(!read('consent'))ask();else settings.hidden=false;
 map.on('moveend',save);
 return Boolean(prior);
};

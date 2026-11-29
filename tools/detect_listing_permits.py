"""Match saved Airbnb permit text to registry records without guessing unit identity."""
import csv
import json
import math
import re
from collections import Counter,defaultdict
from datetime import datetime,timezone
from pathlib import Path

from pyproj import Transformer
from shapely import transform
from shapely.geometry import Point,shape

ROOT=Path(__file__).resolve().parents[1]
LICENSES=ROOT/'licenses'
LISTINGS=Path(r'S:\scrapped_data\Savannah')
if not LISTINGS.is_dir():raise SystemExit(f'Listing details directory is unavailable: {LISTINGS}')
def read(path):return json.loads((LICENSES/path).read_text(encoding='utf8'))
def pin(value):return re.sub('[^A-Z0-9]','',str(value or '').upper())
registry=read('registry/licensed_locations.json')['records']
sources=read('map_sources.json')['airbnb_scrapes']['listings']
locations=read('candidate_data/listing_jurisdictions.json')
known=read('license_audit.json')['records']+read('manual_license_audit.json')
known_by_id=defaultdict(list)
for row in known:
    if row.get('assessor_pin') and not row.get('conflicting_property_matches'):known_by_id[str(row['airbnb'])].append(row)
active=[r for r in registry if r.get('license_state') in ('licensed','source_listed') and r.get('map_status')=='mapped']
by_code=defaultdict(list)
for row in active:
    if row.get('permit'):by_code[re.sub(r'\s+','',row['permit'].upper())].append(row)
project=Transformer.from_crs(4326,32617,always_xy=True).transform
parcel_by_pin={}
for feature in read('licensed_parcels.geojson')['features']:
    p=pin(feature['properties'].get('pin'))
    if p and feature.get('geometry'):parcel_by_pin[p]=transform(shape(feature['geometry']),project,interleaved=False)

# STR-...-YYYY identifies a Chatham County record; unqualified STR numbers are
# checked only against Pooler's PERM namespace when the saved area is Pooler.
PATTERN=re.compile(r'(?<![A-Z0-9])(STVR|SVR|STR|PERM)\s*[-:#]?\s*(\d{1,6})(?:\s*[-/]\s*(\d{1,6}))?(?!\d)',re.I)
SEPARATE=re.compile(r'\b(?:separate(?:ly)?\s+(?:rental|rented|listed|available|book(?:ed|ing)|unit|studio|listing)|studio|another\s+(?:listing|rental|unit)|other\s+(?:listing|rental|unit)|not\s+included)\b',re.I)
data={};audit=[];stats=Counter()
for folder in LISTINGS.iterdir():
    m=re.match(r'^(\d+)',folder.name);path=folder/'details.txt'
    if not m or m.group(1) not in sources or not path.is_file():continue
    aid=m.group(1);text=path.read_text(encoding='utf-8-sig',errors='replace');stats['details_scanned']+=1
    # The description and explicit license fields are the relevant listing text.
    section=text.split('=== FULL DESCRIPTION ===',1)[1].split('=== AMENITIES ===',1)[0] if '=== FULL DESCRIPTION ===' in text else text
    explicit='\n'.join(line for line in text.splitlines() if re.search(r'\b(?:license|licence|permit)\b',line,re.I))
    text=section+'\n'+explicit
    found=[];previous_end=0
    for hit in PATTERN.finditer(text):
        prefix,num,suffix=hit.group(1).upper(),hit.group(2),hit.group(3)
        if prefix in ('STVR','SVR') and not suffix and len(num)==4 and num.startswith('20'):continue
        if prefix=='STVR' and len(num)==4 and num.startswith('20') and suffix:canonical=num+'-'+suffix.zfill(4)
        elif prefix in ('STVR','SVR') and not suffix and not (len(num)==4 and num.startswith('20')):canonical='SVR-'+num.zfill(5)
        elif prefix=='PERM' and not suffix:canonical='PERM-'+str(int(num))
        elif prefix=='STR' and suffix and len(suffix)==4 and suffix.startswith('20'):canonical='STR-'+num.zfill(6)+'-'+suffix
        elif prefix=='STR' and not suffix and locations.get(aid,{}).get('jurisdiction')=='POOLER':canonical='PERM-'+str(int(num))
        elif prefix=='STR' and not suffix:canonical='STR-'+num.zfill(6)
        else:canonical=''
        # A preceding description of a separate studio or other rental applies
        # to this mention, not automatically to the main listing.
        preceding=text[max(previous_end,hit.start()-100):hit.start()]
        scope='separate' if SEPARATE.search(preceding) else 'listing_or_unspecified'
        candidates=by_code.get(canonical,[]) if canonical else []
        if prefix in ('STVR','SVR'):candidates=[r for r in candidates if r.get('jurisdiction')==('TYBEE ISLAND' if suffix and len(num)==4 and num.startswith('20') else 'SAVANNAH')]
        if prefix=='STR' and suffix:candidates=[r for r in candidates if r.get('jurisdiction')=='UNINCORPORATED']
        if prefix=='STR' and not suffix:candidates=[r for r in candidates if r.get('jurisdiction')==('POOLER' if canonical.startswith('PERM-') else 'UNINCORPORATED')]
        uniq={(x['source_id'],x.get('sagis_pin') or x.get('parcel_pin')):x for x in candidates}
        item={'displayed':hit.group(0).strip(),'normalized':canonical,'scope':scope,
              'source_ids':[r['source_id'] for r in uniq.values()]}
        if item not in found:found.append(item)
        previous_end=hit.end()
    if not found:continue
    primary=[r for item in found if item['scope']!='separate' for r in (by_code.get(item['normalized'],[]) if item['normalized'] else []) if r in active]
    # The same permit number in different agencies is never interchangeable.
    primary=[r for r in primary if any(r['source_id'] in item['source_ids'] and item['scope']!='separate' for item in found)]
    pids={pin(r.get('sagis_pin') or r.get('parcel_pin')) for r in primary if pin(r.get('sagis_pin') or r.get('parcel_pin'))}
    existing={pin(x.get('assessor_pin')) for x in known_by_id[aid] if pin(x.get('assessor_pin'))}
    result={'displayed':found,'status':'review','reason':'No unique mapped primary permit parcel'}
    if len(pids)==1:
        pid=next(iter(pids));matches=[r for r in primary if pin(r.get('sagis_pin') or r.get('parcel_pin'))==pid]
        if existing and pid not in existing:result['reason']='Permit parcel conflicts with an existing confirmed property association'
        else:
            chosen=matches[0];center=sources[aid].get('center');radius=sources[aid].get('radius_meters');distance=None
            if center and len(center)==2:
                point=Point(*project(center[1],center[0]));geom=parcel_by_pin.get(pid)
                if geom is not None:distance=round(float(geom.distance(point)),1)
                else:
                    x,y=project(float(chosen['longitude']),float(chosen['latitude']));distance=round(point.distance(Point(x,y)),1)
            discrepancy=distance is not None and isinstance(radius,(int,float)) and distance>radius+50
            result.update({'status':'linked','reason':'Permit number matches a unique saved registry parcel',
                           'parcel_pin':pid,'latitude':chosen['latitude'],'longitude':chosen['longitude'],
                           'address':chosen['normalized_address'],'jurisdiction':chosen['jurisdiction'],
                           'primary_source_ids':[r['source_id'] for r in matches],
                           'distance_to_parcel_m':distance,'outside_saved_radius':discrepancy})
    if aid in data:
        # Differing historical folders deserve review rather than silently picking one.
        previous=data[aid]
        if previous!=result:result={'displayed':previous['displayed']+found,'status':'review','reason':'Multiple saved folders have differing permit evidence'}
    data[aid]=result;stats[result['status']]+=1
    for item in found:audit.append({'airbnb_id':aid,'displayed':item['displayed'],'normalized':item['normalized'],'scope':item['scope'],'matched_source_ids':' | '.join(item['source_ids']),'status':result['status'],'reason':result['reason'],'parcel_pin':result.get('parcel_pin',''),'distance_to_parcel_m':result.get('distance_to_parcel_m',''),'outside_saved_radius':result.get('outside_saved_radius','')})
output={'generated_utc':datetime.now(timezone.utc).isoformat(),'source':'Saved Airbnb details and saved license registry','stats':dict(stats),'listings':data}
(LICENSES/'permit_matches.json').write_text(json.dumps(output,ensure_ascii=False,separators=(',',':')),encoding='utf8')
with (LICENSES/'permit_match_audit.csv').open('w',encoding='utf-8-sig',newline='') as f:
    fields=['airbnb_id','displayed','normalized','scope','matched_source_ids','status','reason','parcel_pin','distance_to_parcel_m','outside_saved_radius'];w=csv.DictWriter(f,fieldnames=fields,lineterminator='\n');w.writeheader();w.writerows(audit)
print('Saved listing details scanned:',stats['details_scanned'])
print('Listings with permit text:',len(data),'linked:',sum(x['status']=='linked' for x in data.values()),'review:',sum(x['status']=='review' for x in data.values()))
example=data.get('2250524',{})
print('Example 2250524:',example.get('address'),[(x['displayed'],x['scope']) for x in example.get('displayed',[])])

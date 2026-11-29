"""Find exact-marker listings near licensed parcels without another confirmed claimant."""
import collections
import json
import re
from pathlib import Path
from pyproj import Transformer
from shapely.geometry import Point,shape
from shapely.ops import transform
from shapely.strtree import STRtree

root=Path(__file__).resolve().parents[1]/'licenses'
def read(name):return json.loads((root/name).read_text(encoding='utf8'))
def pin(value):return re.sub('[^A-Z0-9]','',str(value or '').upper())
sources=read('map_sources.json');scrapes=sources['airbnb_scrapes']['listings'];jurisdictions=read('candidate_data/listing_jurisdictions.json')
records=read('license_audit.json')['records']+read('manual_license_audit.json')
registry=read('registry/licensed_locations.json')['records'];registry_by_id={x['source_id']:x for x in registry}
claims=collections.defaultdict(set)
for row in records:
    aid=str(row['airbnb']);place=jurisdictions.get(aid,{})
    if not place.get('matched') or row.get('conflicting_property_matches'):continue
    for p in str(row.get('assessor_pin') or '').split('|'):
        if pin(p):claims[pin(p)].add(aid)
for row in sources.get('manual_locations',[]):
    aid=str(row.get('airbnb',''));p=pin(row.get('parcel_pin'))
    if p and jurisdictions.get(aid,{}).get('matched'):claims[p].add(aid)
for aid,row in scrapes.items():
    if not jurisdictions.get(aid,{}).get('matched'):continue
    for source_id in row.get('pooler_permits',[]):
        reg=registry_by_id.get(source_id,{});p=pin(reg.get('sagis_pin') or reg.get('parcel_pin'))
        if p:claims[p].add(aid)
project=Transformer.from_crs(4326,32617,always_xy=True).transform
geoms=[];metadata=[]
for f in read('licensed_parcels.geojson')['features']:
    props=f['properties'];related=[registry_by_id[x] for x in props.get('license_source_ids',[]) if x in registry_by_id]
    active=[x for x in related if x.get('license_state') in ('licensed','source_listed')]
    if not active or not f.get('geometry'):continue
    geoms.append(transform(project,shape(f['geometry'])));metadata.append((pin(props.get('pin')),active))
tree=STRtree(geoms);result={}
for aid,row in scrapes.items():
    center=row.get('center')
    if row.get('radius_meters')!=0 or not center or len(center)!=2:continue
    point=Point(*project(center[1],center[0]));hits=[]
    for index in tree.query(point,predicate='dwithin',distance=5):
        parcel,active=metadata[index]
        if claims[parcel]-{aid}:continue
        hits.append({'pin':parcel,'distance_m':round(float(geoms[index].distance(point)),2),
                     'permits':sorted(set(r['permit'] for r in active if r.get('permit')))})
    if hits:result[aid]=sorted(hits,key=lambda h:(h['distance_m'],h['pin']))
path=root/'candidate_data/zero_radius_unclaimed_license.json';path.write_text(json.dumps(result,separators=(',',':')),encoding='utf8')
print('0 m listings near licensed parcels with no other confirmed claimant:',len(result))
print('250 Dublin listing:',result.get('1743017048995752349'))

"""Index 0 m listing centers within 10 m of mapped licensed parcels or points."""
import json
import re
from pathlib import Path
from pyproj import Transformer
from shapely.geometry import Point,shape
from shapely.ops import transform
from shapely.strtree import STRtree

root=Path(__file__).resolve().parents[1]/'licenses'
def read(path):return json.loads((root/path).read_text(encoding='utf8'))
def pin(x):return re.sub('[^A-Z0-9]','',str(x or '').upper())
registry=read('registry/licensed_locations.json')['records'];by_id={r['source_id']:r for r in registry}
project=Transformer.from_crs(4326,32617,always_xy=True).transform
geometries=[];metadata=[];polygon_pins=set()
for feature in read('licensed_parcels.geojson')['features']:
    p=feature['properties']; records=[by_id[x] for x in p.get('license_source_ids',[]) if x in by_id]
    if not feature.get('geometry') or not any(r.get('license_state') in ('licensed','source_listed') for r in records):continue
    geometries.append(transform(project,shape(feature['geometry'])));metadata.append({'pin':pin(p.get('pin')),'basis':'parcel'});polygon_pins.add(pin(p.get('pin')))
for r in registry:
    if r.get('license_state') not in ('licensed','source_listed') or r.get('map_status')!='mapped':continue
    p=pin(r.get('sagis_pin') or r.get('parcel_pin'))
    if p and p in polygon_pins:continue
    try:lat,lon=float(r['latitude']),float(r['longitude'])
    except (KeyError,ValueError,TypeError):continue
    geometries.append(Point(*project(lon,lat)));metadata.append({'pin':p,'basis':'license point'})
tree=STRtree(geometries);result={}
for aid,row in read('map_sources.json')['airbnb_scrapes']['listings'].items():
    c=row.get('center')
    if row.get('radius_meters')!=0 or not c or len(c)!=2:continue
    point=Point(*project(c[1],c[0]));hits=tree.query(point,predicate='dwithin',distance=10)
    if len(hits):
        index=min(hits,key=lambda i:geometries[i].distance(point))
        result[aid]={**metadata[index],'distance_m':round(float(geometries[index].distance(point)),2)}
output={'radius_m':10,'method':'distance to mapped licensed parcel or license point','listings':result}
(root/'candidate_data/zero_radius_near_licensed_10m.json').write_text(json.dumps(output,separators=(',',':')),encoding='utf8')
print('0 m listings within 10 m of a mapped licensed parcel or point:',len(result))

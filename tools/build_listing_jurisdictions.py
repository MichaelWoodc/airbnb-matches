"""Determine listing jurisdictions using property points when known, otherwise map centers."""
import json
import math
from pathlib import Path
from shapely.geometry import Point,shape
from shapely.prepared import prep

root=Path(__file__).resolve().parents[1]/'licenses'
sources=json.loads((root/'map_sources.json').read_text(encoding='utf8'))
scrapes=sources['airbnb_scrapes']['listings']
audit=json.loads((root/'license_audit.json').read_text(encoding='utf8'))['records']
manual=root/'manual_license_audit.json'
if manual.exists():
    audit.extend(json.loads(manual.read_text(encoding='utf8')))
registry=json.loads((root/'registry/licensed_locations.json').read_text(encoding='utf8'))['records']
permits={r['source_id']:r for r in registry}
boundaries=[(f['properties']['NAME'],prep(shape(f['geometry']))) for f in json.loads((root/'municipalities.geojson').read_text(encoding='utf8'))['features']]
def valid(value):
    try:return value is not None and value!='' and math.isfinite(float(value))
    except (ValueError,TypeError):return False
def location(lat,lon):
    if not valid(lat) or not valid(lon):return None
    return (float(lat),float(lon))
def meters(a,b):
    y1,x1=map(math.radians,a);y2,x2=map(math.radians,b)
    return 6371000*2*math.asin(min(1,math.sqrt(math.sin((y2-y1)/2)**2+math.cos(y1)*math.cos(y2)*math.sin((x2-x1)/2)**2)))
confirmed={}
for row in audit:
    center=scrapes.get(str(row['airbnb']),{});p=location(row.get('latitude'),row.get('longitude'))
    source=center.get('center');radius=center.get('radius_meters')
    if p and not row.get('conflicting_property_matches') and (row.get('override_out_of_range') or not source or not isinstance(radius,(int,float)) or meters(source,p)<=radius+50):confirmed[str(row['airbnb'])]=p
for row in sources.get('manual_locations',[]):
    p=location(row.get('latitude'),row.get('longitude'));saved=scrapes.get(str(row['airbnb']),{});center=saved.get('center');radius=saved.get('radius_meters')
    if p and (not center or not isinstance(radius,(int,float)) or meters(center,p)<=radius+50):confirmed.setdefault(str(row['airbnb']),p)
for aid,row in scrapes.items():
    refs=[permits[x] for x in row.get('pooler_permits',[]) if x in permits]
    if len(refs)!=1:continue
    p=location(refs[0].get('latitude'),refs[0].get('longitude'));center=row.get('center');radius=row.get('radius_meters')
    if p and center and (not isinstance(radius,(int,float)) or meters(center,p)<=radius+50):confirmed.setdefault(aid,p)
output={}
for aid,row in scrapes.items():
    p=confirmed.get(aid);basis='property' if p else 'approximate'
    if not p:
        center=row.get('center');p=location(*center) if center and len(center)==2 else None
    if not p:continue
    point=Point(p[1],p[0]);names=[name for name,geom in boundaries if geom.covers(point)]
    output[aid]={'jurisdiction':names[0] if len(names)==1 else 'UNKNOWN','basis':basis,'matched':aid in confirmed}
path=root/'candidate_data/listing_jurisdictions.json';path.write_text(json.dumps(output,separators=(',',':')),encoding='utf8')
print('Listings:',len(output),'matched property locations:',sum(x['matched'] for x in output.values()),'unknown jurisdictions:',sum(x['jurisdiction']=='UNKNOWN' for x in output.values()))

"""Audit registry addresses against the full digest using usaddress-scourgify.

Only unique, jurisdiction-consistent address matches fill unresolved records.
Existing mapped records and ambiguous or conflicting candidates are preserved.
"""
import collections
import csv
import io
import gzip
import json
import re
from pathlib import Path

import ijson
from scourgify import normalize_address_record
from shapely.geometry import Point, shape
from shapely.prepared import prep

ROOT = Path(__file__).resolve().parents[1]
LICENSES = ROOT / 'licenses'
parts = ROOT / 'assets/parcel_digest_parts'
manifest = json.loads((parts / 'manifest.json').read_text(encoding='utf8'))
class Parts(io.RawIOBase):
    def __init__(self): self.files=iter(manifest['parts']);self.current=None
    def readable(self): return True
    def readinto(self, buf):
        while True:
            if self.current is None:
                try:
                    path=parts / next(self.files)['name']
                    self.current=gzip.open(path,'rb') if path.suffix=='.gz' else path.open('rb')
                except StopIteration: return 0
            n=self.current.readinto(buf)
            if n:return n
            self.current.close();self.current=None
    def close(self):
        if self.current:self.current.close()
        super().close()

def norm(value):
    if not value:return ''
    try:
        return normalize_address_record(str(value))['address_line_1'] or ''
    except Exception:
        return ''
def relaxed(value):
    return re.sub(r'\b(?:N|S|E|W|NE|NW|SE|SW)\b\s*', '', value).strip()
def pin(value):return re.sub('[^A-Z0-9]', '', str(value or '').upper())

path=LICENSES/'registry/licensed_locations.json'
data=json.loads(path.read_text(encoding='utf8'))
records=data['records']
addresses={r['source_id']:norm(r.get('normalized_address')) for r in records}
keys=set(addresses.values())-{''}
relaxed_keys={relaxed(k) for k in keys}
numbers={re.match(r'^\d+',k).group() for k in keys if re.match(r'^\d+',k)}
by_exact=collections.defaultdict(dict);by_relaxed=collections.defaultdict(dict)
with io.BufferedReader(Parts()) as stream:
    for i,f in enumerate(ijson.items(stream,'features.item',use_float=True),1):
        p=f.get('properties') or {};raw=p.get('PropAddress_Full') or ''
        number=re.match(r'^\s*(\d+)',raw)
        if not number or number.group(1) not in numbers or not f.get('geometry'):continue
        address=norm(raw)
        if not address or (address not in keys and relaxed(address) not in relaxed_keys):continue
        pid=pin(p.get('PIN'))
        if not pid:continue
        g=shape(f['geometry']);center=g.representative_point()
        item={'pin':p['PIN'],'address':p.get('PropAddress_Full'),'center':(center.y,center.x),'geometry':f['geometry']}
        by_exact[address][pid]=item;by_relaxed[relaxed(address)][pid]=item
        if i%25000==0:print('Read',i,'parcels',flush=True)

boundaries=[(f['properties']['NAME'],prep(shape(f['geometry']))) for f in json.loads((LICENSES/'municipalities.geojson').read_text(encoding='utf8'))['features']]
def jurisdiction(item):
    lat,lon=item['center'];p=Point(lon,lat)
    return [name for name,g in boundaries if g.covers(p)]

updated={};report=[]
for row in records:
    address=addresses[row['source_id']];exact=by_exact.get(address,{})
    candidates=exact or by_relaxed.get(relaxed(address),{})
    # Never drop one direction in favor of the opposite direction.
    def compatible(candidate):
        a=address.split();b=norm(candidate['address']).split()
        ad=next((x for x in a if x in {'N','S','E','W','NE','NW','SE','SW'}),'')
        bd=next((x for x in b if x in {'N','S','E','W','NE','NW','SE','SW'}),'')
        return not(ad and bd and ad!=bd)
    candidates={k:v for k,v in candidates.items() if compatible(v)}
    candidates={k:v for k,v in candidates.items() if jurisdiction(v)==[row['jurisdiction']]}
    given=pin(row.get('sagis_pin') or row.get('parcel_pin'))
    if len(candidates)>1 and given in candidates:candidates={given:candidates[given]}
    needs_parcel=row.get('map_status')!='mapped' or not pin(row.get('sagis_pin'))
    action='existing mapping preserved' if not needs_parcel else 'parcel unresolved'
    if needs_parcel and len(candidates)==1:
        item=next(iter(candidates.values()));lat,lon=item['center']
        row.update({'parcel_pin':item['pin'],'sagis_pin':item['pin'],'sagis_address':item['address'],
                    'latitude':lat,'longitude':lon,'map_status':'mapped',
                    'match_method':'scourgify_exact' if exact else 'scourgify_unique_direction_optional',
                    'match_note':'Unique normalized address in licensing jurisdiction; point lies within parcel.'})
        updated[row['source_id']]=(row,item);action='new match'
    report.append({'source_id':row['source_id'],'address':row.get('normalized_address'),'normalized':address,
                   'jurisdiction':row['jurisdiction'],'candidate_pins':' | '.join(candidates),'action':action})
for jurisdiction_name in data['counts']:
    current=[r for r in records if r['jurisdiction']==jurisdiction_name]
    data['counts'][jurisdiction_name]['mapped']=sum(r.get('map_status')=='mapped' for r in current)
    data['counts'][jurisdiction_name]['unresolved']=sum(r.get('map_status')!='mapped' for r in current)
path.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
for path in (LICENSES/'registry').glob('*.csv'):
    with path.open(newline='',encoding='utf8') as f:reader=csv.DictReader(f);fields=reader.fieldnames;rows=list(reader)
    if not fields or 'source_id' not in fields:continue
    out=[]
    for row in rows:
        if row['source_id'] in updated:
            if path.name=='unresolved_licenses.csv':continue
            for key,value in updated[row['source_id']][0].items():
                if key in fields:row[key]=value
        out.append(row)
    if len(out)!=len(rows) or any(r['source_id'] in updated for r in rows):
        with path.open('w',newline='',encoding='utf8') as f:
            writer=csv.DictWriter(f,fieldnames=fields,extrasaction='ignore');writer.writeheader();writer.writerows(out)
path=LICENSES/'licensed_parcels.geojson';geo=json.loads(path.read_text(encoding='utf8'))
by_pin={pin(f['properties']['pin']):f for f in geo['features']}
for sid,(row,item) in updated.items():
    if row.get('license_state') not in ('licensed','source_listed'):continue
    p=pin(item['pin']);feature=by_pin.get(p)
    if not feature:
        feature={'type':'Feature','geometry':item['geometry'],'properties':{'pin':p,'license_source_ids':[],'unit_specific':False}}
        geo['features'].append(feature);by_pin[p]=feature
    if sid not in feature['properties']['license_source_ids']:feature['properties']['license_source_ids'].append(sid)
    if row.get('unit'):feature['properties']['unit_specific']=True
path.write_text(json.dumps(geo,ensure_ascii=False,separators=(',',':')),encoding='utf8')
with (LICENSES/'registry/address_match_audit.csv').open('w',newline='',encoding='utf8') as f:
    writer=csv.DictWriter(f,fieldnames=report[0].keys());writer.writeheader();writer.writerows(report)
print('Registry records audited:',len(records),'new unique matches:',len(updated),'remaining unresolved:',sum(r['map_status']!='mapped' for r in records),flush=True)

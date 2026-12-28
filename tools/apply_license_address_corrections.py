"""Overlay reviewed address corrections onto the saved license registry.

Original source address and unit fields are never overwritten. The correction
file is the auditable input; parcel locations remain provisional and do not
change map_status or assert that a particular rental unit is licensed.
"""
from pathlib import Path
import csv,json
ROOT=Path(__file__).resolve().parents[1]/'licenses'/'registry'
with (ROOT/'address_corrections_2026-12-28.csv').open(encoding='utf-8-sig',newline='') as f:
 corrections=list(csv.DictReader(f))
by_id={x['source_id']:x for x in corrections}
if len(by_id)!=len(corrections):raise ValueError('Duplicate source IDs in corrections')
fields=['corrected_address','corrected_parcel_pin','address_unit_note','address_correction_method','address_correction_status']
def apply(row):
 x=by_id.get(row.get('source_id'))
 if not x:return False
 row.update(corrected_address=x['corrected_address'],corrected_parcel_pin=x['parcel_pin'],address_unit_note=x['source_unit_note'],address_correction_method=x['method'],address_correction_status=x['status'])
 return True
path=ROOT/'licensed_locations.json';obj=json.loads(path.read_text(encoding='utf8'))
found={r['source_id'] for r in obj['records'] if apply(r)}
if found!=set(by_id):raise ValueError('Registry missing correction IDs: '+str(sorted(set(by_id)-found)))
path.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':')),encoding='utf8')
for name in ['all_licenses.csv','chatham_county.csv','tybee_island.csv','pooler.csv','unresolved_licenses.csv']:
 path=ROOT/name
 with path.open(encoding='utf-8-sig',newline='') as f:
  reader=csv.DictReader(f);columns=reader.fieldnames;rows=list(reader)
 if not columns or 'source_id' not in columns:raise ValueError('Missing source_id: '+str(path))
 for field in fields:
  if field not in columns:columns.append(field)
 n=sum(apply(r) for r in rows)
 with path.open('w',encoding='utf8',newline='') as f:
  writer=csv.DictWriter(f,fieldnames=columns,extrasaction='ignore');writer.writeheader();writer.writerows(rows)
 print(name,'corrected rows:',n)
print('Registry JSON corrected rows:',len(found))

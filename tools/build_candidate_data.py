"""Build static candidate inputs from saved listing details and the local backend."""
import csv
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'licenses/candidate_data'
OUT.mkdir(exist_ok=True)
DETAILS = Path(r'S:\scrapped_data\Savannah')
if not DETAILS.is_dir():
    sys.exit('Listing details folder is unavailable')
scrapes = json.loads((ROOT / 'licenses/map_sources.json').read_text(encoding='utf-8'))['airbnb_scrapes']['listings']
details_path=OUT/'listing_details.json'
details = json.loads(details_path.read_text(encoding='utf-8')) if details_path.exists() else {}
for folder in DETAILS.iterdir():
    match = re.match(r'^(\d+)', folder.name)
    path = folder / 'details.txt'
    if not match or match.group(1) not in scrapes or not path.is_file():
        continue
    text = path.read_text(encoding='utf-8-sig', errors='replace')
    summary = text.split('=== END HOST AND LISTING SUMMARY ===')[0]
    host = re.search(r'^Host name:\s*(.+)$', summary, re.M)
    beds = re.search(r'^Bedrooms:\s*(\d+(?:\.\d+)?)\s*$', summary, re.M)
    # The compact Airbnb amenities line, rather than narrative text, states the listing total.
    bath = re.search(r'^\s*\d+\s+guests?\s*[·•].*?\b(\d+(?:\.\d+)?)\s+(?:shared\s+|private\s+)?baths?\b', text, re.M | re.I)
    explicit_bath = re.search(r'^Bathrooms?:\s*(\d+(?:\.\d+)?)\s*$', summary, re.M | re.I)
    bath = explicit_bath or bath
    row=details.setdefault(match.group(1), {'host':None,'bedrooms':None,'bathrooms':None})
    for key,value in {'host':host.group(1).strip() if host else None,
                      'bedrooms':float(beds.group(1)) if beds else None,
                      'bathrooms':float(bath.group(1)) if bath else None}.items():
        if value is not None:row[key]=value
(OUT / 'listing_details.json').write_text(json.dumps(details, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f'Listing details: {len(details)}; host {sum(bool(x["host"]) for x in details.values())}; bedrooms {sum(x["bedrooms"] is not None for x in details.values())}; bathrooms {sum(x["bathrooms"] is not None for x in details.values())}', flush=True)

sql = """SELECT jsonb_build_object('kind','assessor','pin',pin,'owner',payload->'owner_name','bed',payload->'verified_bedrooms','full',payload->'verified_full_baths','half',payload->'verified_half_baths','year',tax_year)::text FROM county_chatham.assessor_records ORDER BY tax_year;
SELECT jsonb_build_object('kind','realtor','pin',pin,'url',property_url,'address',payload->'address','bed',payload->'bedrooms','bath',payload->'bathrooms','full',payload->'full_baths','half',payload->'half_baths')::text FROM county_chatham.realtor_property_records WHERE pin IS NOT NULL;"""
proc = subprocess.Popen(['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=12', 'registvr-backend', 'sudo -n -u postgres psql -X -q -d registvr -At'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8')
stdout, stderr = proc.communicate(sql)
if proc.returncode:
    sys.exit('Backend query failed: ' + stderr)
by_pin = {}
for line in stdout.splitlines():
    row = json.loads(line)
    pin = re.sub('[^A-Z0-9]', '', str(row.pop('pin') or '').upper())
    if not pin:
        continue
    kind = row.pop('kind')
    item = by_pin.setdefault(pin, {})
    if kind == 'assessor':
        item['assessor'] = row
    else:
        item.setdefault('realtor', []).append(row)
chunks = [{} for _ in range(64)]
for pin, row in by_pin.items():
    chunks[sum(map(ord, pin)) % 64][pin] = row
for index, chunk in enumerate(chunks):
    (OUT / f'properties-{index:02d}.json').write_text(json.dumps(chunk, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f'Backend property records: {len(by_pin)} PINs', flush=True)

source = Path(__import__('os').environ['TEMP']) / 'nicknames_names.csv'
if not source.exists():
    from urllib.request import urlretrieve
    urlretrieve('https://raw.githubusercontent.com/carltonnorthern/nicknames/master/names.csv', source)
names = {}
with source.open(encoding='utf-8-sig', newline='') as f:
    for row in csv.DictReader(f):
        if row['relationship'] != 'has_nickname':
            continue
        a, b = row['name1'].strip().lower(), row['name2'].strip().lower()
        names.setdefault(a, set()).add(b)
        names.setdefault(b, set()).add(a)
(OUT / 'nicknames.json').write_text(json.dumps({k: sorted(v) for k,v in names.items()}, separators=(',', ':')), encoding='utf-8')
print(f'Nickname names: {len(names)}', flush=True)

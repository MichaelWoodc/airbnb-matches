"""Report missing fields for listings used by the published site."""
import csv
import json
import re
import os
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LICENSES = ROOT / 'licenses'
SOURCE = Path(r'S:\scrapped_data\Savannah')
def read(path):
    return json.loads(path.read_text(encoding='utf8'))
scrapes = read(LICENSES / 'map_sources.json')['airbnb_scrapes']['listings']
details = read(LICENSES / 'candidate_data/listing_details.json')
audit = read(LICENSES / 'license_audit.json')['records'] + read(LICENSES / 'manual_license_audit.json')
gallery = read(ROOT / 'matches.json')['matches'] + read(ROOT / 'manual_matches.json') + read(ROOT / 'photo_catalog.json')
excluded = set(read(LICENSES / 'excluded_listing_ids.json')['ids'])
ids = (set(scrapes) | {str(row['airbnb']) for row in audit + gallery if row.get('airbnb')}) - excluded
by_id = defaultdict(list)
for row in audit:
    by_id[str(row['airbnb'])].append(row)
folders = defaultdict(list)
if SOURCE.is_dir():
    with os.scandir(SOURCE) as entries:
        for entry in entries:
            match = re.match(r'^(\d+)(?:$|[^0-9])', entry.name)
            if match and entry.is_dir():
                folders[match.group(1)].append(Path(entry.path))
def known(value):
    return value is not None and str(value).strip().lower() not in ('', 'unknown', 'unavailable', 'not recorded', 'not provided', 'none', 'null', 'n/a')
def value(aid, detail_field, scrape_field, audit_field):
    possibilities = [details.get(aid, {}).get(detail_field), scrapes.get(aid, {}).get(scrape_field)] + [r.get(audit_field) for r in by_id[aid]]
    return next((v for v in possibilities if known(v)), None)
rows = []
counts = Counter()
for aid in sorted(ids):
    vals = {name: value(aid, detail, scrape, audit_field) for name, detail, scrape, audit_field in [
        ('host', 'host', 'host_name', 'host_name'), ('bedrooms', 'bedrooms', 'bedrooms', 'bedrooms'),
        ('bathrooms', 'bathrooms', 'bathrooms', 'bathrooms'), ('maximum guests', 'occupancy', 'occupancy', 'advertised_capacity'),
        ('listing type', 'rental_type', 'rental_type', 'rental_type')]}
    missing = [name for name, val in vals.items() if not known(val)]
    if not missing:
        continue
    counts.update(missing)
    title = ' '.join(str(value(aid, 'title', 'title', 'listing_title') or '').split())
    type_name = ' '.join(str(vals['listing type'] or '').split())
    studio_hint = bool(re.search(r'\bstudio\b', str(title)+' '+str(type_name), re.I))
    rows.append({'airbnb_id': aid, 'airbnb_url': 'https://www.airbnb.com/rooms/'+aid,
                 'listing_title': title, 'listing_type': type_name, 'bedrooms': vals['bedrooms'] if vals['bedrooms'] is not None else '',
                 'bathrooms': vals['bathrooms'] if vals['bathrooms'] is not None else '', 'host': vals['host'] or '',
                 'maximum_guests': vals['maximum guests'] if vals['maximum guests'] is not None else '',
                 'missing_fields': ' | '.join(missing), 'studio_mentioned_in_title_or_type': 'Yes' if studio_hint else '',
                 'saved_details_file': 'Yes' if any((folder / 'details.txt').is_file() for folder in folders[aid]) else 'No'})
out = ROOT / 'reports/missing_listing_details.csv'
out.parent.mkdir(exist_ok=True)
with out.open('w', encoding='utf-8-sig', newline='') as file:
    writer = csv.DictWriter(file, fieldnames=['airbnb_id', 'airbnb_url', 'listing_title', 'listing_type', 'bedrooms', 'bathrooms', 'host', 'maximum_guests', 'missing_fields', 'studio_mentioned_in_title_or_type', 'saved_details_file'], lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
print(f'Listings missing at least one field: {len(rows)}; counts: {dict(counts)}')
print('Studio mentioned in title/type among listings with missing bedrooms:', sum('bedrooms' in row['missing_fields'].split(' | ') and bool(row['studio_mentioned_in_title_or_type']) for row in rows))
print('Wrote', out)

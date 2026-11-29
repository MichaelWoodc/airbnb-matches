"""Merge the supplied renewal lists by permit and conservatively map new records."""
import collections
import csv
import hashlib
import json
import re
from datetime import datetime
from pathlib import Path

import openpyxl
from scourgify import normalize_address_record
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[1] / 'licenses'
COUNTY = 'STR Renewal List.ChathamCounty.2026.csv'
SAVANNAH = 'Licensed Short-Term Rental Properties (1).xlsx'
def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))
def pin(value):
    return re.sub('[^A-Z0-9]', '', str(value or '').upper())
def text(value):
    return '' if value is None else value.isoformat() if isinstance(value, datetime) else str(value).strip()
def normalized(address):
    try:
        return (normalize_address_record(address)['address_line_1'] or '').upper()
    except Exception:
        return ''

registry = read('registry/licensed_locations.json')
records = registry['records']
by_permit = collections.defaultdict(list)
for row in records:
    if row.get('permit'):
        by_permit[(row.get('jurisdiction'), row['permit'].strip().upper())].append(row)
index = read('candidate_data/parcel_search_index.json')
by_pin = {pin(row[2]): row for row in index}
by_address = collections.defaultdict(list)
for row in index:
    by_address[normalized(row[0])].append(row)
boundaries = [(f['properties']['NAME'], shape(f['geometry'])) for f in read('municipalities.geojson')['features']]
tiles = {}
def parcel_details(entry, jurisdiction):
    if not entry or not entry[10]:
        return None
    if entry[10] not in tiles:
        tiles[entry[10]] = read('nearby_parcels/' + entry[10])
    feature = next((f for f in tiles[entry[10]]['features'] if pin(f['properties'].get('PIN')) == pin(entry[2])), None)
    if not feature:
        return None
    point = shape(feature['geometry']).representative_point()
    names = [name for name, geom in boundaries if geom.covers(point)]
    return (feature, point) if names == [jurisdiction] else None

geo = read('licensed_parcels.geojson')
geo_by_pin = {pin(f['properties']['pin']): f for f in geo['features']}
summary = collections.Counter()
def add(jurisdiction, permit, supplied, source, number, address, unit='', parcel_pin=''):
    if not permit:
        summary['missing_permit'] += 1
        return
    key = (jurisdiction, permit.upper())
    matches = by_permit.get(key, [])
    if len(matches) > 1:
        summary['ambiguous_permits'] += 1
        return
    row = matches[0] if matches else None
    if row is None:
        row = {'jurisdiction': jurisdiction, 'address': address, 'unit': unit, 'permit': permit,
               'parcel_pin': pin(parcel_pin), 'expiration': '', 'approved_capacity': '',
               'status': '', 'source_file': source, 'source_row': number,
               'normalized_address': normalized(address), 'map_status': 'unresolved',
               'license_state': 'review', 'source_id': hashlib.sha256((jurisdiction+'|'+permit).encode()).hexdigest()[:20]}
        records.append(row)
        by_permit[key].append(row)
        summary['new_records'] += 1
    else:
        summary['existing_records'] += 1
    row['renewal_source'] = source
    row['renewal_source_row'] = number
    row['renewal_fields'] = supplied
    if jurisdiction == 'SAVANNAH':
        row['expiration'] = supplied.get('Expiration date', '')
        row['approved_capacity'] = supplied.get('Max. occupancy', '')
        row['license_state'] = 'source_listed'
    else:
        row['expiration'] = supplied.get('Business License Expiration Date', '')
        state = supplied.get('Business Status', '').strip().lower()
        status = supplied.get('Business License Status', '').strip().lower()
        row['license_state'] = 'licensed' if state == 'active' and status in ('renewed', 'issued') else 'review'
    existing_pin = pin(row.get('sagis_pin') or row.get('parcel_pin'))
    if parcel_pin and existing_pin and pin(parcel_pin) != existing_pin:
        row['renewal_match_note'] = 'Renewal list APN differs from the existing mapped parcel; review before associating.'
        summary['conflicting_pins'] += 1
        return
    entry = by_pin.get(pin(parcel_pin or existing_pin))
    if not entry and jurisdiction == 'UNINCORPORATED':
        clean = re.sub(r'\s*\([^)]*\).*', '', address)
        clean = re.sub(r'\s+-\s+.*', '', clean)
        candidates = by_address.get(normalized(clean), [])
        if len(candidates) == 1:
            entry = candidates[0]
    detail = parcel_details(entry, jurisdiction)
    if detail:
        feature, point = detail
        pid = pin(entry[2])
        if row.get('map_status') != 'mapped':
            row.update({'parcel_pin': pid, 'sagis_pin': pid, 'sagis_address': entry[0],
                        'normalized_address': entry[0], 'latitude': point.y, 'longitude': point.x,
                        'actual_jurisdiction': jurisdiction, 'map_status': 'mapped',
                        'match_method': 'exact_pin' if parcel_pin else 'unique_normalized_address',
                        'match_note': 'Representative point inside matching SAGIS parcel',
                        'sagis_source': registry.get('parcel_source', '')})
        if row['license_state'] in ('licensed', 'source_listed'):
            target = geo_by_pin.get(pid)
            if not target:
                target = {'type': 'Feature', 'geometry': feature['geometry'],
                          'properties': {'pin': pid, 'license_source_ids': [], 'unit_specific': False}}
                geo['features'].append(target)
                geo_by_pin[pid] = target
            if row['source_id'] not in target['properties']['license_source_ids']:
                target['properties']['license_source_ids'].append(row['source_id'])
            if unit:
                target['properties']['unit_specific'] = True
    summary['mapped' if row.get('map_status') == 'mapped' else 'unresolved'] += 1

with (ROOT / COUNTY).open(encoding='utf-8-sig', newline='') as file:
    for number, item in enumerate(csv.DictReader(file), 2):
        fields = {k: text(v) for k, v in item.items()}
        add('UNINCORPORATED', fields.get('Business License Number', ''), fields, COUNTY, number, fields.get('DBA', ''))
sheet = openpyxl.load_workbook(ROOT / SAVANNAH, read_only=True, data_only=True).active
values = iter(sheet.values)
header = next(values)
for number, values in enumerate(values, 2):
    fields = {str(k): text(v) for k, v in zip(header, values) if k is not None}
    add('SAVANNAH', fields.get('Permit Number', ''), fields, SAVANNAH, number,
        fields.get('Address', ''), fields.get('Unit Number', ''), fields.get('APN', ''))
active_ids = {r['source_id'] for r in records if r.get('license_state') in ('licensed', 'source_listed')}
for feature in geo['features']:
    feature['properties']['license_source_ids'] = [x for x in feature['properties'].get('license_source_ids', []) if x in active_ids]
geo['features'] = [f for f in geo['features'] if f['properties']['license_source_ids']]
for jurisdiction in registry['counts']:
    rows = [r for r in records if r.get('jurisdiction') == jurisdiction]
    registry['counts'][jurisdiction] = {'source_rows': len(rows), 'mapped': sum(r.get('map_status') == 'mapped' for r in rows), 'unresolved': sum(r.get('map_status') != 'mapped' for r in rows)}
registry['note'] = 'Saved licensing records include the supplied renewal-list fields. Source-listed status and expiration are not a live license verification; units and applications require review.'
(ROOT / 'registry/licensed_locations.json').write_text(json.dumps(registry, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
(ROOT / 'licensed_parcels.geojson').write_text(json.dumps(geo, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
csv_fields = ['jurisdiction', 'address', 'normalized_address', 'unit', 'permit', 'parcel_pin', 'expiration', 'approved_capacity', 'status', 'license_state', 'source_file', 'source_row', 'map_status', 'match_method', 'match_note', 'latitude', 'longitude', 'sagis_pin', 'sagis_address', 'actual_jurisdiction', 'sagis_source', 'source_id', 'candidate_parcel_pins', 'issued', 'renewal_source', 'renewal_source_row', 'renewal_match_note']
renewal_fields = sorted({key for row in records for key in row.get('renewal_fields', {})})
headers = csv_fields + ['renewal: '+key for key in renewal_fields]
exports = {'all_licenses.csv': records, 'unresolved_licenses.csv': [r for r in records if r.get('map_status') != 'mapped']}
for jurisdiction, filename in [('SAVANNAH', 'savannah.csv'), ('UNINCORPORATED', 'chatham_county.csv'), ('POOLER', 'pooler.csv'), ('TYBEE ISLAND', 'tybee_island.csv'), ('THUNDERBOLT', 'thunderbolt.csv')]:
    exports[filename] = [r for r in records if r.get('jurisdiction') == jurisdiction]
for filename, rows in exports.items():
    with (ROOT / 'registry' / filename).open('w', encoding='utf-8', newline='') as file:
        writer = csv.DictWriter(file, fieldnames=headers, extrasaction='ignore', lineterminator='\n')
        writer.writeheader()
        for row in rows:
            output = {key: row.get(key, '') for key in csv_fields}
            output.update({'renewal: '+key: value for key, value in row.get('renewal_fields', {}).items()})
            writer.writerow(output)
print(dict(summary))

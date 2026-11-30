"""Fill missing published listing fields from saved Airbnb files, without replacing known values."""
import concurrent.futures
import html
import json
import os
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(r'S:\scrapped_data\Savannah')
LICENSES = ROOT / 'licenses'
DETAILS = LICENSES / 'candidate_data/listing_details.json'
if not SOURCE.is_dir():
    raise SystemExit(f'Listing directory unavailable: {SOURCE}')
def read(path):
    return json.loads(path.read_text(encoding='utf8'))
scrapes = read(LICENSES / 'map_sources.json')['airbnb_scrapes']['listings']
saved = read(DETAILS)
audit = read(LICENSES / 'license_audit.json')['records'] + read(LICENSES / 'manual_license_audit.json')
gallery = read(ROOT / 'matches.json')['matches'] + read(ROOT / 'manual_matches.json') + read(ROOT / 'photo_catalog.json')
excluded = set(read(LICENSES / 'excluded_listing_ids.json')['ids'])
site_ids = (set(scrapes) | {str(row['airbnb']) for row in audit + gallery if row.get('airbnb')}) - excluded
by_id = defaultdict(list)
for row in audit:
    by_id[str(row['airbnb'])].append(row)
folders = defaultdict(list)
with os.scandir(SOURCE) as entries:
    for entry in entries:
        match = re.match(r'^(\d+)(?:$|[^0-9])', entry.name)
        if match and match.group(1) in site_ids and entry.is_dir():
            folders[match.group(1)].append(Path(entry.path))
def known(value):
    return value is not None and str(value).strip().lower() not in ('', 'unknown', 'unavailable', 'not recorded', 'not provided', 'none', 'null', 'n/a')
def existing(aid, field):
    detail = saved.get(aid, {})
    record = scrapes.get(aid, {})
    name = {'host': 'host_name', 'occupancy': 'occupancy', 'title': 'title'}.get(field, field)
    audit_name = {'host': 'host_name', 'occupancy': 'advertised_capacity', 'title': 'listing_title'}.get(field, field)
    return any(known(x) for x in [detail.get(field), record.get(name)] + [r.get(audit_name) for r in by_id[aid]])
fields = ('host', 'bedrooms', 'bathrooms', 'occupancy', 'title', 'rental_type')
targets = {aid: tuple(field for field in fields if not existing(aid, field)) for aid in site_ids}
targets = {aid: missing for aid, missing in targets.items() if missing and aid in folders}
print(f'Site listings: {len(site_ids)}; local folders: {len(folders)}; with missing fields and local folders: {len(targets)}', flush=True)

def parse_file(folder, missing):
    path = folder / 'details.txt'
    text = path.read_text(encoding='utf-8-sig', errors='replace') if path.is_file() else ''
    summary = text.split('=== END HOST AND LISTING SUMMARY ===', 1)[0]
    result = {}
    def line(pattern):
        match = re.search(pattern, summary, re.I | re.M)
        return match.group(1).strip() if match else None
    if 'host' in missing:
        value = line(r'^Host name:[ \t]*([^\r\n]+)')
        if known(value):
            result['host'] = value
    if 'title' in missing:
        value = line(r'^Title:[ \t]*([^\r\n]+)')
        if known(value):
            result['title'] = value
    if 'bedrooms' in missing:
        value = line(r'^Bedrooms:[ \t]*(\d+(?:\.\d+)?)[ \t]*$')
        if value is not None:
            result['bedrooms'] = float(value)
    if 'occupancy' in missing:
        value = line(r'^Occupancy \(maximum guests\):[ \t]*(\d+)[ \t]*$')
        if value is not None:
            result['occupancy'] = int(value)
    if 'bathrooms' in missing:
        value = line(r'^Bathrooms?:[ \t]*(\d+(?:\.\d+)?)[ \t]*$')
        if value is None:
            # Only the compact listing facts line; narrative text may refer to another unit.
            for fact in text.splitlines():
                if re.match(r'^\s*\d+\+?\s+guests?\b', fact, re.I):
                    match = re.search(r'\b(\d+(?:\.\d+)?)\s+(?:shared\s+|private\s+)?(?:baths?|bathrooms?)\b', fact, re.I)
                    if match:
                        value = match.group(1)
                        break
        if value is None:
            saved_page = folder / 'listing.html'
            if saved_page.is_file():
                with saved_page.open('r', encoding='utf-8-sig', errors='replace') as stream:
                    head = stream.read(131072)
                match = re.search(r'<meta\s+property=["\']og:title["\']\s+content=["\']([^"\']*)', head, re.I)
                title = html.unescape(match.group(1)) if match else ''
                match = re.search(r'\b(\d+(?:\.\d+)?)\s+(?:shared\s+|private\s+)?(?:baths?|bathrooms?)\b', title, re.I)
                if match:
                    value = match.group(1)
                elif re.search(r'\b(?:shared\s+|private\s+)?half[- ]bath\b', title, re.I):
                    value = '0.5'
        if value is not None:
            result['bathrooms'] = float(value)
    # Airbnb's sharingConfig is a structured summary for this specific listing.
    needed = set(missing) - set(result)
    saved_json = folder / 'page_data.json'
    if needed.intersection(('rental_type', 'bedrooms', 'bathrooms', 'occupancy')) and saved_json.is_file():
        with saved_json.open('r', encoding='utf-8-sig', errors='replace') as stream:
            head = ''
            while len(head) < 2_000_000:
                chunk = stream.read(65536)
                if not chunk:
                    break
                head += chunk
                if re.search(r'"sharingConfig"\s*:\s*\{[^{}]*"propertyType"\s*:[^{}]*\}', head):
                    break
        for match in re.finditer(r'"sharingConfig"\s*:\s*\{', head):
            try:
                config = json.JSONDecoder().raw_decode(head, match.end()-1)[0]
            except (ValueError, TypeError):
                continue
            if not isinstance(config, dict) or config.get('__typename') != 'PdpSharingConfig':
                continue
            property_type = config.get('propertyType')
            if 'rental_type' in needed and isinstance(property_type, str) and known(property_type):
                result['rental_type'] = property_type.strip()
            capacity = config.get('personCapacity')
            if 'occupancy' in needed and isinstance(capacity, (int, float)) and not isinstance(capacity, bool) and capacity > 0:
                result['occupancy'] = int(capacity)
            title = config.get('title') if isinstance(config.get('title'), str) else ''
            if 'bedrooms' in needed:
                bedrooms = re.search(r'\b(\d+(?:\.\d+)?)\s+bedrooms?\b', title, re.I)
                if bedrooms:
                    result['bedrooms'] = float(bedrooms.group(1))
                elif re.search(r'(?:^studio\s+in\b|[·•�]\s*studio\s*(?:[·•�]|$))', title, re.I):
                    result['bedrooms'] = 0
            if 'bathrooms' in needed:
                baths = re.search(r'\b(\d+(?:\.\d+)?)\s+(?:shared\s+|private\s+)?(?:baths?|bathrooms?)\b', title, re.I)
                if baths:
                    result['bathrooms'] = float(baths.group(1))
                elif re.search(r'\b(?:shared\s+|private\s+)?half[- ]bath\b', title, re.I):
                    result['bathrooms'] = .5
            break
    return result

def inspect(item):
    aid, missing = item
    values = defaultdict(set)
    for folder in folders[aid]:
        for field, value in parse_file(folder, missing).items():
            values[field].add(value)
    return aid, {field: next(iter(items)) for field, items in values.items() if len(items) == 1}, {field: sorted(items, key=str) for field, items in values.items() if len(items) > 1}

changes = {}
conflicts = {}
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
    for done, (aid, values, differing) in enumerate(pool.map(inspect, sorted(targets.items())), 1):
        if values:
            changes[aid] = values
        if differing:
            conflicts[aid] = differing
        if done % 250 == 0:
            print(f'Checked {done}/{len(targets)}; listings with additions: {len(changes)}', flush=True)
for aid, values in changes.items():
    saved.setdefault(aid, {}).update(values)
DETAILS.write_text(json.dumps(saved, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
archive = ROOT / 'recovery_matches'
archive.mkdir(exist_ok=True)
report = {'checked_utc': datetime.now(timezone.utc).isoformat(), 'site_listings': len(site_ids), 'folders_available': len(folders), 'targets_checked': len(targets), 'changes': changes, 'conflicts': conflicts}
(archive / 'truenas_listing_detail_refresh.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf8')
counts = Counter(field for values in changes.values() for field in values)
print('Listings updated:', len(changes), 'fields:', dict(counts), 'conflicting fields:', len(conflicts), flush=True)

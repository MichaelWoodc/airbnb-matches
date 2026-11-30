"""Build conservative parcel ownership indicators from the prepared digest CSV."""
import argparse
import csv
import json
import re
import time
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

import usaddress

ROOT = Path(__file__).resolve().parents[1]
SITE_OUTPUT = ROOT / 'licenses/candidate_data/ownership_indicators.json'
ORG_PATTERN = re.compile(
    r'\b(?:LLC|LLP|LLLP|PLLC|INC|INCORPORATED|CORP|CORPORATION|CORPORAT|'
    r'COMPANY|LTD|LIMITED|LP|PARTNERSHIP|TRUST|TRUSTEE|TRUSTEES|TRUSTE|TRST|'
    r'ESTATE|FOUNDATION|ASSOCIATION|ASSOC|CHURCH|MINISTRIES|MINISTRY|'
    r'PROPERTIES|PROPERTY MANAGEMENT|INVESTMENTS?|HOLDINGS?|REALTY|'
    r'BANK|CREDIT UNION|AUTHORITY|SCHOOL DISTRICT|COUNTY OF|CITY OF)\b', re.I)

def pin(value):
    return re.sub(r'[^A-Z0-9]', '', str(value or '').upper())

def owner_key(owner, owner2):
    value = ' '.join(str(x or '').strip() for x in (owner, owner2)).upper()
    value = re.sub(r'[^A-Z0-9]+', ' ', value).strip()
    if len(value) < 5 or value in ('UNKNOWN', 'NOT AVAILABLE', 'NO OWNER', 'OWNER UNKNOWN'):
        return ''
    return value

def business_indicator(owner, owner2):
    if not str(owner or '').strip() and not str(owner2 or '').strip():
        return None, ''
    text = ' '.join(str(x or '') for x in (owner, owner2)).upper()
    text = re.sub(r'\bL\s*\.\s*L\s*\.\s*C\.?\b', ' LLC ', text)
    text = re.sub(r'\bI\s*\.\s*N\s*\.\s*C\.?\b', ' INC ', text)
    match = ORG_PATTERN.search(text)
    return bool(match), match.group(0) if match else ''

def address_parts(address):
    """Return street identity and optional unit; reject entries without a house number."""
    parts = usaddress.parse(str(address or ''))
    street, unit, number = [], [], ''
    for value, tag in parts:
        word = re.sub(r'[^A-Z0-9]', '', value.upper())
        if not word:
            continue
        if tag == 'AddressNumber':
            number += word
            street.append(word)
        elif tag in ('OccupancyIdentifier', 'SubaddressIdentifier'):
            unit.append(word)
        elif tag not in ('OccupancyType', 'SubaddressType', 'Recipient', 'BuildingName', 'USPSBoxType', 'USPSBoxID'):
            street.append(word)
    return (tuple(street), tuple(unit)) if number and len(street) >= 2 else (None, None)

def mailing_indicator(row):
    """Different/same/unknown, with PO boxes clearly distinguished."""
    if row.get('property_address_status') != 'parsed':
        return 'unknown', 'Property address could not be reliably parsed'
    site, site_unit = address_parts(row.get('property_address_normalized'))
    if site is None:
        return 'unknown', 'Property address lacks a usable street number'
    status = row.get('mailing_address_status')
    if status == 'po box':
        return 'different_po_box', 'Mailing address is a PO box; residence cannot be determined'
    if status != 'parsed':
        return 'unknown', 'Mailing address missing or requires review'
    mail, mail_unit = address_parts(row.get('mailing_address_normalized'))
    if mail is None:
        return 'unknown', 'Mailing address lacks a usable street number'
    if site != mail:
        return 'different_street', 'Normalized street addresses differ'
    if site_unit != mail_unit:
        if site_unit and mail_unit:
            return 'different_unit', 'Street matches but the recorded units differ'
        return 'unknown', 'Street matches but a unit is missing from one address'
    scity, mcity = row.get('property_city', '').strip().upper(), row.get('mailing_city', '').strip().upper()
    sstate, mstate = row.get('property_state', '').strip().upper(), row.get('mailing_state', '').strip().upper()
    if sstate and mstate and sstate != mstate:
        return 'different_state', 'Street matches but states differ'
    if not scity or not mcity or not sstate or not mstate or scity != mcity:
        return 'unknown', 'Street matches but city or state needs review'
    szip = re.sub(r'\D', '', row.get('property_zip', ''))[:5]
    mzip = re.sub(r'\D', '', row.get('mailing_zip', ''))[:5]
    if szip and mzip and szip != mzip:
        return 'unknown', 'Street and city match but ZIP codes differ'
    return 'same', 'Normalized street, unit, city and state match; ZIPs agree if supplied'

def build(source, output_dir, site_output=None):
    source = Path(source)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=False)
    started = time.monotonic()
    with source.open(encoding='utf-8-sig', newline='') as file:
        rows = list(csv.DictReader(file))
    if not rows:
        raise ValueError('Prepared ownership file has no parcel rows')
    owner_pins = defaultdict(set)
    for row in rows:
        key, parcel = owner_key(row.get('owner'), row.get('owner2')), pin(row.get('pin'))
        if key and parcel:
            owner_pins[key].add(parcel)
    output = output_dir / 'parcel_ownership_indicators.csv'
    index, counts, duplicate_pins, conflicting_pins = {}, Counter(), set(), set()
    columns = ['pin', 'owner', 'owner2', 'property_address_normalized', 'property_city', 'property_state', 'property_zip',
               'mailing_address_normalized', 'mailing_city', 'mailing_state', 'mailing_zip', 'business_or_trust',
               'business_or_trust_clue', 'mailing_comparison', 'mailing_explanation', 'same_recorded_owner_parcels']
    with output.open('w', encoding='utf-8-sig', newline='') as file:
        writer = csv.DictWriter(file, fieldnames=columns, extrasaction='ignore', lineterminator='\n')
        writer.writeheader()
        for i, row in enumerate(rows, 1):
            parcel = pin(row.get('pin'))
            business, reason = business_indicator(row.get('owner'), row.get('owner2'))
            mailing, explanation = mailing_indicator(row)
            key = owner_key(row.get('owner'), row.get('owner2'))
            owner_count = len(owner_pins[key]) if key else 0
            result = dict(row, business_or_trust='' if business is None else str(business).lower(),
                          business_or_trust_clue=reason, mailing_comparison=mailing,
                          mailing_explanation=explanation, same_recorded_owner_parcels=owner_count or '')
            writer.writerow(result)
            counts['rows'] += 1
            counts['business_or_trust'] += business is True
            counts['business_unknown'] += business is None
            counts['mailing_'+mailing] += 1
            counts['same_owner_multiple_parcels'] += owner_count > 1
            if parcel:
                if parcel in index:
                    duplicate_pins.add(parcel)
                    candidate = [None if business is None else int(business), mailing, owner_count or None]
                    if parcel in conflicting_pins or index[parcel] != candidate:
                        conflicting_pins.add(parcel)
                        index[parcel] = [None, 'unknown', None]
                else:
                    index[parcel] = [None if business is None else int(business), mailing, owner_count or None]
            else:
                counts['missing_pin'] += 1
            if i % 10000 == 0:
                print(f'Processed {i:,}/{len(rows):,} parcels', flush=True)
    counts['duplicate_pins'] = len(duplicate_pins)
    counts['conflicting_duplicate_pins'] = len(conflicting_pins)
    summary = {'status': 'complete', 'source': str(source), 'created_local': datetime.now().isoformat(timespec='seconds'),
               'source_tax_year': 2025, 'counts': dict(counts), 'elapsed_seconds': round(time.monotonic()-started, 1),
               'method': 'Business/trust names are keyword clues. Mailing differences are conservative comparisons of saved addresses. Owner counts use exact recorded name combinations; no identity resolution.',
               'csv': str(output)}
    (output_dir / 'summary.json').write_text(json.dumps(summary, indent=2), encoding='utf8')
    if site_output is not None:
        site_output = Path(site_output)
        payload = {'source': '2025 parcel digest', 'method': summary['method'], 'fields': ['business_or_trust', 'mailing_comparison', 'same_recorded_owner_parcels'], 'parcels': index}
        temporary = site_output.with_suffix('.json.tmp')
        temporary.write_text(json.dumps(payload, separators=(',', ':')), encoding='utf8')
        temporary.replace(site_output)
        print('Site indicators:', site_output, flush=True)
    print('Completed:', dict(counts), 'output:', output, flush=True)
    return summary

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('--publish-site', action='store_true')
    args = parser.parse_args()
    folder = ROOT / 'ownership_records/indicators' / datetime.now().strftime('%Y%m%d_%H%M%S_%f')
    build(args.source, folder, SITE_OUTPUT if args.publish_site else None)

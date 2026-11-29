"""Extract full digest properties for every mapped licensed parcel, independent of Airbnb locations."""
import gzip
import io
import json
import re
from pathlib import Path

import ijson

ROOT = Path(__file__).resolve().parents[1]
LICENSES = ROOT / 'licenses'
def pin(value):
    return re.sub('[^A-Z0-9]', '', str(value or '').upper())

class SplitReader(io.RawIOBase):
    def __init__(self, paths):
        self.paths = iter(paths)
        self.current = None
    def readable(self):
        return True
    def readinto(self, buffer):
        while True:
            if self.current is None:
                try:
                    self.current = gzip.open(next(self.paths), 'rb')
                except StopIteration:
                    return 0
            count = self.current.readinto(buffer)
            if count:
                return count
            self.current.close()
            self.current = None
    def close(self):
        if self.current:
            self.current.close()
        super().close()

features = json.loads((LICENSES / 'licensed_parcels.geojson').read_text(encoding='utf8'))['features']
wanted = {pin(feature['properties'].get('pin')) for feature in features} - {''}
original = ROOT / 'assets/Parcel_Digest_2025.geojson'
if original.exists():
    stream = original.open('rb')
else:
    parts = ROOT / 'assets/parcel_digest_parts'
    manifest = json.loads((parts / 'manifest.json').read_text(encoding='utf8'))
    stream = io.BufferedReader(SplitReader([parts / part['name'] for part in manifest['parts']]))
records = {}
with stream:
    for feature in ijson.items(stream, 'features.item', use_float=True):
        properties = feature.get('properties') or {}
        key = pin(properties.get('PIN'))
        if key in wanted:
            records[key] = properties
output = LICENSES / 'candidate_data/licensed_parcel_details.json'
output.write_text(json.dumps(records, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
print(f'Extracted {len(records)} of {len(wanted)} licensed parcel digest records')

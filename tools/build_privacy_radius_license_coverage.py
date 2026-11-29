"""Find saved Airbnb privacy circles that intersect mapped licensed parcels or points."""
import json
import math
import re
from pathlib import Path
from pyproj import Transformer
from shapely.geometry import Point, shape
from shapely.ops import transform
from shapely.strtree import STRtree

root = Path(__file__).resolve().parents[1] / 'licenses'
def read(path):
    return json.loads((root / path).read_text(encoding='utf8'))
def pin(value):
    return re.sub('[^A-Z0-9]', '', str(value or '').upper())

registry = read('registry/licensed_locations.json')['records']
by_id = {r['source_id']: r for r in registry}
project = Transformer.from_crs(4326, 32617, always_xy=True).transform
geometries, polygon_pins = [], set()
for feature in read('licensed_parcels.geojson')['features']:
    props = feature['properties']
    records = [by_id[x] for x in props.get('license_source_ids', []) if x in by_id]
    if feature.get('geometry') and any(r.get('license_state') in ('licensed', 'source_listed') for r in records):
        geometries.append(transform(project, shape(feature['geometry'])))
        polygon_pins.add(pin(props.get('pin')))
for row in registry:
    if row.get('license_state') not in ('licensed', 'source_listed') or row.get('map_status') != 'mapped':
        continue
    if pin(row.get('sagis_pin') or row.get('parcel_pin')) in polygon_pins:
        continue
    try:
        geometries.append(Point(*project(float(row['longitude']), float(row['latitude']))))
    except (KeyError, ValueError, TypeError):
        continue
tree = STRtree(geometries)
covered, assessed = [], []
for aid, row in read('map_sources.json')['airbnb_scrapes']['listings'].items():
    center, radius = row.get('center'), row.get('radius_meters')
    if not center or len(center) != 2 or not isinstance(radius, (int, float)) or not math.isfinite(radius) or radius < 0:
        continue
    point = Point(*project(center[1], center[0]))
    assessed.append(aid)
    if len(tree.query(point, predicate='dwithin', distance=radius)):
        covered.append(aid)
output = {'method': 'privacy radius intersects mapped licensed parcel or license point', 'assessed': assessed, 'covered': covered}
(root / 'candidate_data/privacy_radius_license_coverage.json').write_text(json.dumps(output, separators=(',', ':')), encoding='utf8')
print(f'Assessed {len(assessed)} listings; {len(covered)} intersect mapped licensed parcels or points.')

"""Build small map tiles containing complete digest records within 550 m of a saved center."""
import json
import math
import io
import hashlib
import gzip
from pathlib import Path

import ijson
from pyproj import Transformer
from shapely.geometry import Point, shape
from shapely.ops import transform
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[1]
class SplitReader(io.RawIOBase):
    """Present ordered binary pieces as one stream without reconstructing a large file."""
    def __init__(self, paths):
        self.paths = iter(paths)
        self.current = None
    def readable(self):
        return True
    def readinto(self, buffer):
        while True:
            if self.current is None:
                try:
                    path = next(self.paths)
                    self.current = gzip.open(path, 'rb') if path.suffix == '.gz' else path.open('rb')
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

def digest_stream():
    original = ROOT / 'assets/Parcel_Digest_2025.geojson'
    if original.exists():
        return original.open('rb')
    directory = ROOT / 'assets/parcel_digest_parts'
    manifest = json.loads((directory / 'manifest.json').read_text(encoding='utf-8'))
    paths = []
    for part in manifest['parts']:
        path = directory / part['name']
        h = hashlib.sha256()
        with path.open('rb') as f:
            for block in iter(lambda: f.read(1024 * 1024), b''):
                h.update(block)
        if path.stat().st_size != part['size'] or h.hexdigest() != part['sha256']:
            raise ValueError(f'Parcel digest part failed verification: {path}')
        paths.append(path)
    return io.BufferedReader(SplitReader(paths))

OUT = ROOT / 'licenses' / 'nearby_parcels'
OUT.mkdir(exist_ok=True)
sources = json.loads((ROOT / 'licenses/map_sources.json').read_text(encoding='utf-8'))
records = sources['airbnb_scrapes']['listings']
project = Transformer.from_crs(4326, 32617, always_xy=True).transform
centers = [Point(*project(c[1], c[0])) for r in records.values()
           if (c := r.get('center')) and len(c) == 2 and all(isinstance(x, (int, float)) for x in c)]
tree = STRtree(centers)
tiles = {}
matched = 0
with digest_stream() as stream:
    for i, feature in enumerate(ijson.items(stream, 'features.item', use_float=True), 1):
        if not feature.get('geometry'):
            continue
        try:
            geom = shape(feature['geometry'])
            projected = transform(project, geom)
            if not len(tree.query(projected, predicate='dwithin', distance=550)):
                continue
            minx, miny, maxx, maxy = geom.bounds
            # Index every intersected grid square; each tile contains the full feature.
            for x in range(math.floor(minx * 50), math.floor(maxx * 50) + 1):
                for y in range(math.floor(miny * 50), math.floor(maxy * 50) + 1):
                    tiles.setdefault((x, y), []).append(feature)
            matched += 1
        except (ValueError, TypeError) as error:
            print('Skipped invalid geometry', i, str(error), flush=True)
        if i % 10000 == 0:
            print(f'{i:,} checked; {matched:,} retained', flush=True)
manifest = {}
for (x, y), features in tiles.items():
    name = f'{x}_{y}.geojson'
    (OUT / name).write_text(json.dumps({'type': 'FeatureCollection', 'features': features}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    manifest[f'{x},{y}'] = name
(OUT / 'manifest.json').write_text(json.dumps({'grid_degrees': .02, 'radius_m': 550, 'centers': len(centers), 'parcels': matched, 'tiles': manifest}, separators=(',', ':')), encoding='utf-8')
print(f'{len(centers):,} centers; {matched:,} parcels; {len(tiles):,} tiles', flush=True)

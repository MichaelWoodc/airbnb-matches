"""Split the parcel digest into verified GitHub-sized parts, then remove the original."""
import hashlib
import gzip
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
source = ROOT / 'assets/Parcel_Digest_2025.geojson'
directory = ROOT / 'assets/parcel_digest_parts'
directory.mkdir(exist_ok=True)
part_size = 40 * 1024 * 1024
whole = hashlib.sha256()
parts = []
with source.open('rb') as f:
    while block := f.read(part_size):
        name = f'parcel_digest_2025.part{len(parts)+1:03d}.gz'
        compressed = gzip.compress(block, compresslevel=9, mtime=0)
        (directory / name).write_bytes(compressed)
        whole.update(block)
        parts.append({'name': name, 'size': len(compressed), 'sha256': hashlib.sha256(compressed).hexdigest(),
                      'uncompressed_size': len(block), 'uncompressed_sha256': hashlib.sha256(block).hexdigest()})
manifest = {'original': source.name, 'size': source.stat().st_size, 'sha256': whole.hexdigest(), 'parts': parts}
check = hashlib.sha256()
total = 0
for part in parts:
    data = (directory / part['name']).read_bytes()
    if len(data) != part['size'] or hashlib.sha256(data).hexdigest() != part['sha256']:
        raise ValueError('Part verification failed: ' + part['name'])
    raw = gzip.decompress(data)
    if len(raw) != part['uncompressed_size'] or hashlib.sha256(raw).hexdigest() != part['uncompressed_sha256']:
        raise ValueError('Decompressed part verification failed: ' + part['name'])
    check.update(raw)
    total += len(raw)
if total != manifest['size'] or check.hexdigest() != manifest['sha256']:
    raise ValueError('Reassembled digest verification failed')
(directory / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
source.unlink()
print(f"Verified {len(parts)} parts and removed {source.name}; SHA-256 {manifest['sha256']}")

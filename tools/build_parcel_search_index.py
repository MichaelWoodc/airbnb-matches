"""Create a compact address autocomplete index from the nearby parcel tiles."""
import json
from pathlib import Path

root=Path(__file__).resolve().parents[1]/'licenses'
out={}
for path in (root/'nearby_parcels').glob('*.geojson'):
    for feature in json.loads(path.read_text(encoding='utf8'))['features']:
        p=feature.get('properties') or {};address=p.get('PropAddress_Full');parcel=p.get('PIN');g=feature.get('geometry')
        if not address or not parcel or not g or parcel in out:continue
        coords=[]
        def visit(node):
            if node and isinstance(node[0],(int,float)):coords.append(node[:2])
            else:
                for part in node:visit(part)
        visit(g.get('coordinates') or [])
        if not coords:continue
        xs=[v[0] for v in coords];ys=[v[1] for v in coords]
        out[parcel]=[str(address).strip(),str(p.get('PropAddress_City') or '').strip(),str(parcel),
                     round(min(xs),6),round(min(ys),6),round(max(xs),6),round(max(ys),6)]
path=root/'candidate_data/parcel_search_index.json'
path.write_text(json.dumps(list(out.values()),ensure_ascii=False,separators=(',',':')),encoding='utf8')
print('Indexed',len(out),'addressed parcels;',path.stat().st_size,'bytes')

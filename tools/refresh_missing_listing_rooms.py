"""Fill missing saved room counts using Airbnb's public structured listing title."""
import concurrent.futures
import html
import json
import re
import threading
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT=Path(__file__).resolve().parents[1]
path=ROOT/'licenses/candidate_data/listing_details.json'
details=json.loads(path.read_text(encoding='utf8'))
scrapes=json.loads((ROOT/'licenses/map_sources.json').read_text(encoding='utf8'))['airbnb_scrapes']['listings']
targets=[aid for aid in scrapes if details.get(aid,{}).get('bedrooms') is None or details.get(aid,{}).get('bathrooms') is None]
local=threading.local()
def fetch(aid):
    if not hasattr(local,'session'):
        local.session=requests.Session();local.session.headers['User-Agent']='Mozilla/5.0'
    try:
        response=local.session.get('https://www.airbnb.com/rooms/'+aid,timeout=12)
        if response.status_code!=200:return aid,{},response.status_code
        m=re.search(r'<meta\s+property="og:title"\s+content="([^"]*)"',response.text,re.I)
        if not m:return aid,{},'no structured title'
        title=html.unescape(m.group(1))
        bed=re.search(r'\b(\d+(?:\.\d+)?)\s+bedrooms?\b',title,re.I)
        if not bed and re.search(r'\bstudio\b',title,re.I):bed_value=0
        else:bed_value=float(bed.group(1)) if bed else None
        bath=re.search(r'\b(\d+(?:\.\d+)?)\s+(?:shared\s+|private\s+)?baths?\b',title,re.I)
        result={'bedrooms':bed_value,'bathrooms':float(bath.group(1)) if bath else None}
        return aid,result,'ok'
    except requests.RequestException as error:return aid,{},type(error).__name__

counts={};changed=0
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
    for done,(aid,fields,status) in enumerate(executor.map(fetch,targets),1):
        counts[status]=counts.get(status,0)+1
        if fields:
            row=details.setdefault(aid,{'host':None,'bedrooms':None,'bathrooms':None})
            added=False
            for key,value in fields.items():
                if row.get(key) is None and value is not None:row[key]=value;added=True
            if added:row['room_counts_source']='Airbnb public listing';row['room_counts_checked_utc']=datetime.now(timezone.utc).isoformat();changed+=1
        if done%50==0:print(f'Checked {done}/{len(targets)}; enriched {changed}; results {counts}',flush=True)
        if done%50==0:path.write_text(json.dumps(details,ensure_ascii=False,separators=(',',':')),encoding='utf8')
path.write_text(json.dumps(details,ensure_ascii=False,separators=(',',':')),encoding='utf8')
print(f'Checked {len(targets)} listings; enriched {changed}; results {counts}',flush=True)

"""Export the combined listing-pair snapshots and manual confirmations as CSV."""
import csv
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
def read(name):return json.loads((ROOT/name).read_text(encoding='utf8'))
rows={}
def add(airbnb,address,url,property_url,property_source,verified,source,evidence='',photo_pairs=None):
    key=(str(airbnb),str(property_url or '').rstrip('/').lower())
    if key not in rows:
        rows[key]={'airbnb_id':str(airbnb),'address':address,'airbnb_url':url,'property_url':property_url,
                   'property_source':property_source,'user_verified':bool(verified),'evidence':evidence,
                   'photo_pairs':photo_pairs if photo_pairs is not None else '', 'sources':source}
    else:
        item=rows[key];item['user_verified'] |= bool(verified)
        if source not in item['sources'].split(' | '):item['sources']+=' | '+source
        if evidence:item['evidence']=' | '.join(filter(None,[item['evidence'],evidence]))
        if photo_pairs is not None:item['photo_pairs']=photo_pairs
for row in read('matches.json')['matches']:
    add(row['airbnb'],row['address'],row['airbnb_url'],row['realtor_url'],'Realtor',row['verified'],'Photo match snapshot')
for row in read('photo_catalog.json'):
    add(row['airbnb'],row['realtor'],row['airbnb_url'],row['realtor_url'],'Realtor',row.get('user_verified'),
        row.get('source_page','Photo comparison snapshot'),row.get('evidence',''),row.get('photo_pairs'))
for row in read('manual_matches.json'):
    add(row['airbnb'],row['address'],row['airbnb_url'],row['realtor_url'],row.get('property_label','Realtor'),
        row['verified'],'User-confirmed',row.get('verification_note',''))
with (ROOT/'matches.csv').open('w',encoding='utf-8-sig',newline='') as f:
    writer=csv.DictWriter(f,fieldnames=['airbnb_id','address','airbnb_url','property_url','property_source','user_verified','evidence','photo_pairs','sources'],lineterminator='\n')
    writer.writeheader();writer.writerows(sorted(rows.values(),key=lambda x:(not x['user_verified'],x['airbnb_id'],x['property_url'])))
print('Wrote',len(rows),'listing-pair matches')

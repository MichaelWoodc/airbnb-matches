"""Save the linked photo catalog and its card previews, retaining source links."""
import json
from html.parser import HTMLParser
from urllib.parse import urljoin
from urllib.request import urlopen
from pathlib import Path

BASE = 'https://michaelwoodc.github.io/stvr_matches/'
ROOT = Path(__file__).resolve().parents[1]

class Cards(HTMLParser):
    def __init__(self):
        super().__init__()
        self.cards = {}
        self.card = None
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'article' and 'card' in attrs.get('class', '').split():
            self.card = {'images': [], 'page': None}
        elif self.card is not None and tag == 'a' and attrs.get('href', '').startswith('matches/'):
            self.card['page'] = attrs['href']
        elif self.card is not None and tag == 'img' and attrs.get('src'):
            self.card['images'].append(urljoin(BASE, attrs['src']))
    def handle_endtag(self, tag):
        if tag == 'article' and self.card is not None:
            self.cards[self.card['page']] = self.card['images']
            self.card = None

with urlopen(BASE + 'catalog.json') as response:
    catalog = json.load(response)
with urlopen(BASE) as response:
    parser = Cards()
    parser.feed(response.read().decode('utf-8'))
for row in catalog:
    row['preview_images'] = parser.cards.get(row['page'], [])[:2]
    row['source_page'] = urljoin(BASE, row['page'])
(ROOT / 'photo_catalog.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding='utf-8')
print(f'Imported {len(catalog)} candidates; {sum(bool(x["preview_images"]) for x in catalog)} have preview images')

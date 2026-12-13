# Usage: build_directory.py <directory-build dir> <output directory.json>
import glob, json, re, sys, unicodedata

base, out = sys.argv[1:3]
sites = json.load(open(f'{base}/crawl/sites.json'))
cards = {c['idx']: c['card'] for f in sorted(glob.glob(f'{base}/crawl/cards/*.json')) for c in json.load(open(f))}
global_platforms = json.load(open(f'{base}/sources/global.json'))

# Rebuild entries that are global platforms; matched by name, because some
# Rebuild entries (MYCY, Nested) use a LinkedIn company page as their URL.
SHOWN_AS_GLOBAL = {'Mastodon', 'Last.fm'}

def slug(x):
    x = unicodedata.normalize('NFKD', x).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', x).strip('-') or 'platform'

used = set()
def unique_id(base_id):
    i, n = base_id, 1
    while i in used:
        n += 1
        i = f'{base_id}-{n}'
    used.add(i)
    return i

platforms = []
for g in global_platforms:
    unique_id(g['id'])
    g = dict(g)
    platforms.append({**g, 'tier': 'global', 'source': 'curated', 'directory_description': g.pop('description'),
                      'card': None, 'enriched': False, 'pages': []})
for s in sites:
    if s['name'] in SHOWN_AS_GLOBAL:
        continue
    card = cards.get(s['idx'])
    platforms.append({
        'id': unique_id(slug(s['name'])), 'name': s['name'],
        'url': s['url'] if s['url'] != 'https://' else None,
        'country': s['country'] if s['country'] != 'Tool' else None,
        'categories': s['categories'] or (['Tool'] if s['country'] == 'Tool' else []),
        'tier': 'european', 'source': 'manual' if s['name'] == 'Aula' else 'rebuild',
        'directory_description': s['directory_description'],
        'card': card, 'enriched': card is not None, 'pages': [p['url'] for p in s['pages']],
    })
json.dump({'generated': '2026-12-13',
           'sources': ['https://www.rebuild.net/directory/', 'Firecrawl crawl of each platform site (up to 10 pages)'],
           'platforms': platforms}, open(out, 'w'), ensure_ascii=False, indent=1)
print(len(platforms), 'platforms')

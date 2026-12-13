# Usage: group_pages.py export.jsonl rebuild.json out_dir
import json, sys, os
from collections import defaultdict
exp, reb, out = sys.argv[1:4]
pages = defaultdict(list)
for line in open(exp):
    r = json.loads(line)
    tag = r.get('tag') or ''
    c = r.get('content') or ''
    try: c = json.loads(c)
    except Exception: c = {'summary': c} if c else {}
    md = c.get('metadata') or {}
    summ = (c.get('summary') or '').strip()
    st = md.get('statusCode')
    if not summ or (st and st >= 400): continue
    pages[tag].append({'url': md.get('url') or r.get('url'), 'title': md.get('title') or r.get('title'),
                       'language': md.get('language'), 'summary': summ[:1500]})
entries = json.load(open(reb))
special = {'https://apps.apple.com/app/thrift-map/id6760224614': 'apps.apple.com/thrift-map',
           'https://apps.apple.com/dk/app/venli/id6747340001': 'apps.apple.com/venli',
           'https://play.google.com/store/apps/details?id=org.oameni.app': 'play.google.com/oameni'}
sites = []
for i, e in enumerate(entries):
    tag = special.get(e['url']) or ('nourl/' + e['name'].lower() if e['url'] == 'https://' else e['host'].split('@')[-1])
    seen, ps = set(), []
    for p in pages.get(tag, []):
        if p['url'] in seen: continue
        seen.add(p['url']); ps.append(p)
    sites.append({'idx': i, 'name': e['name'], 'url': e['url'], 'country': e['country'], 'categories': e['categories'],
                  'directory_description': e['description'], 'pages': ps[:10]})
os.makedirs(out, exist_ok=True)
json.dump(sites, open(f'{out}/sites.json', 'w'), ensure_ascii=False)
print(len(sites), 'sites;', sum(1 for s in sites if not s['pages']), 'with no pages;',
      sum(len(s['pages']) for s in sites), 'pages; unmatched tags:', [t for t in pages if t not in {special.get(e['url']) for e in entries} and t not in {e['host'] for e in entries}][:10])

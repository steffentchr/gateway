# Usage: show_sites.py chunk.json start count  -> prints those sites as readable text
import json, sys
ch = json.load(open(sys.argv[1])); a = int(sys.argv[2]); n = int(sys.argv[3])
for s in ch[a:a+n]:
    print(f"=== idx={s['idx']} | {s['name']} | {s['url']} | {s['country']} | {', '.join(s['categories'])}")
    print(f"Rebuild says: {s['directory_description']}")
    for p in s['pages']:
        print(f"- [{p.get('language')}] {p.get('url')} :: {p.get('title')}\n  {p['summary']}")
    print()

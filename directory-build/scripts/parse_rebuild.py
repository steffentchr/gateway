import json, re, sys
src, out = sys.argv[1], sys.argv[2]
md = json.load(open(src))['markdown']
CATS = ["Bundled","Social marketplace","Creator platform","Location","Resource sharing","Dating","Networking","Forum","Messaging","Groups","Video sharing","Photo sharing","Microblogging","Community","Events","Other","Tool"]
entries = []
for b in re.split(r'\n### ', md)[1:]:
    m = re.match(r'\[(.+?)\]\((.+?)\)', b)
    if not m: continue
    name, url = m.group(1), m.group(2)
    url = re.sub(r'^https://www\.rebuild\.net/directory/', 'https://', url)
    paras = [p.strip() for p in b.split('\n\n')[1:] if p.strip() and not p.strip().startswith('[')]
    country = paras[-1] if paras else None
    catline = paras[-2] if len(paras) >= 2 else ''
    cats, rest = [], catline
    while rest:
        for c in sorted(CATS, key=len, reverse=True):
            if rest.startswith(c):
                cats.append(c); rest = rest[len(c):]; break
        else:
            cats = None; break
    desc = '\n\n'.join(paras[:-1] if cats is None else paras[:-2])
    entries.append(dict(name=name, url=url, description=desc.strip().strip('“”"').strip(), categories=cats or [], country=country))
json.dump(entries, open(out, 'w'), ensure_ascii=False, indent=1)
from collections import Counter
print(len(entries), 'entries;', sum(not e['categories'] for e in entries), 'no categories;', sum(not e['description'] for e in entries), 'no description')
print(Counter(e['country'] for e in entries).most_common(12))
print(len({e['url'] for e in entries}), 'unique urls')

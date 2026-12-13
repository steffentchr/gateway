# Usage: validate_cards.py chunk.json cards.json
import json, sys
ch = json.load(open(sys.argv[1])); cards = json.load(open(sys.argv[2]))
want = {s['idx'] for s in ch}; got = {c['idx'] for c in cards}
SECTIONS = {'identity','posts','feed','groups','events','contacts'}
STATUS = {'active','beta','closed','unclear'}
bad = []
for c in cards:
    k = c.get('card') or {}
    for f in ('summary','audience','features','languages','apps','capsule_sections','status','is_social'):
        if f not in k: bad.append((c['idx'], 'missing '+f))
    if not set(k.get('capsule_sections') or []) <= SECTIONS: bad.append((c['idx'],'bad sections'))
    if k.get('status') not in STATUS: bad.append((c['idx'],'bad status'))
print('missing idx:', sorted(want-got), 'extra:', sorted(got-want), 'problems:', bad[:20])

#!/bin/bash
# probe-host.sh <id> <host>: one TSV line with the host's nodeinfo software, and whether it answers Discourse or Forgejo user search.
id="$1"; host="$2"; ua="Gateway-discovery-survey/0.1 (+https://github.com/steffentchr/gateway)"
ni=$(curl -s -m 8 -A "$ua" -L "https://$host/.well-known/nodeinfo" 2>/dev/null)
sw="-"
href=$(printf '%s' "$ni" | python3 -I -c 'import sys,json
try:
  d=json.load(sys.stdin); l=[x["href"] for x in d.get("links",[]) if "nodeinfo" in x.get("rel","")]; print(l[-1] if l else "")
except Exception: print("")' 2>/dev/null)
if [ -n "$href" ]; then
  sw=$(curl -s -m 8 -A "$ua" -L "$href" 2>/dev/null | python3 -I -c 'import sys,json
try:
  d=json.load(sys.stdin); s=d.get("software",{}); print(str(s.get("name","?"))+"/"+str(s.get("version","?")))
except Exception: print("unparsable")' 2>/dev/null)
fi
disc=$(curl -s -m 8 -A "$ua" -o /dev/null -w "%{http_code}" "https://$host/u/search/users.json?term=anna" 2>/dev/null)
dj=$(curl -s -m 8 -A "$ua" "https://$host/u/search/users.json?term=anna" 2>/dev/null | head -c 20)
case "$dj" in '{"users":'*) disc="discourse:$disc";; *) disc="-";; esac
fj=$(curl -s -m 8 -A "$ua" "https://$host/api/v1/users/search?q=anna&limit=1" 2>/dev/null | head -c 30)
case "$fj" in '{"data":'*|'{"ok":true'*) fj="forgejo";; *) fj="-";; esac
printf '%s\t%s\t%s\t%s\t%s\n' "$id" "$host" "${sw:--}" "$disc" "$fj"

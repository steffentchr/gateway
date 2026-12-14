#!/bin/bash
# sweep.sh <directory.json> <out.tsv>: probes every Directory host, 24 at a time.
set -euo pipefail
here=$(dirname "$0")
python3 -I - "$1" <<'PY' | xargs -P 24 -L 1 "$here/probe-host.sh" | sort > "$2"
import json, sys
from urllib.parse import urlparse
seen = set()
skip = {'apps.apple.com', 'play.google.com', 'www.linkedin.com', 'linkedin.com'}
for p in json.load(open(sys.argv[1]))['platforms']:
    host = urlparse(p['url'] or '').netloc.lower().split('@')[-1]
    if host and host not in seen and host not in skip:
        seen.add(host)
        print(p['id'], host)
PY

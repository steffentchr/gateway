#!/bin/bash
# endpoints.sh: runs each open people-search endpoint without a login and prints the HTTP status
# and the start of the reply.
ua="Gateway-discovery-survey/0.1 (+https://github.com/steffentchr/gateway)"
t() { printf '%-36s ' "$1"; shift; out=$(curl -s -m 12 -A "$ua" -w '\n%{http_code}' "$@"); echo "$(tail -n1 <<<"$out") $(head -n -1 <<<"$out" | tr -d '\n' | head -c 100)"; }
t "bluesky searchActors" "https://public.api.bsky.app/xrpc/app.bsky.actor.searchActors?q=anna&limit=2"
t "bluesky getFollows" "https://public.api.bsky.app/xrpc/app.bsky.graph.getFollows?actor=bsky.app&limit=2"
for h in mastodon.social piaille.fr reseauculture.fr toot.wales newsmast.social skylike.social; do
  t "mastodon search $h" "https://$h/api/v2/search?q=anna&type=accounts&limit=2"
done
t "mastodon lookup" "https://mastodon.social/api/v1/accounts/lookup?acct=Gargron"
t "webfinger friend.camp" "https://friend.camp/.well-known/webfinger?resource=acct:anna@friend.camp"
t "lemmy.world users" "https://lemmy.world/api/v3/search?q=anna&type_=Users&limit=2"
t "peertube.tv channels" "https://peertube.tv/api/v1/search/video-channels?search=anna&count=2"
t "codeberg users" "https://codeberg.org/api/v1/users/search?q=anna&limit=2"
t "matrix user directory" -X POST "https://matrix.org/_matrix/client/v3/user_directory/search" -d '{"search_term":"anna"}'
t "mobilizon searchPersons" -X POST https://mobilizon.fr/api -H 'content-type: application/json' -d '{"query":"{ searchPersons(term:\"anna\", limit:2){ total } }"}'
t "nostr.band profiles" "https://api.nostr.band/v0/search/profiles?q=anna&limit=2"

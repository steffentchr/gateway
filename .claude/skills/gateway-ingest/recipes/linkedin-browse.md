# LinkedIn browse

Platform id: `linkedin`. Follow `_browse.md` for how to browse.

| Read | Where | Section | native_id |
| --- | --- | --- | --- |
| Feed | `https://www.linkedin.com/feed/` | feed | the `urn:li:activity:<digits>` from the post's permalink (copy link) |
| Your groups | `https://www.linkedin.com/groups/` | groups | group id from `/groups/<id>/` |
| Upcoming events | `https://www.linkedin.com/mynetwork/network-manager/events/` | events | event id from `/events/<id>/` |

Author `native_id`: the slug in `/in/<slug>/` for people, `/company/<slug>/` for companies (prefix `company:`). Author headline goes in the author's `extensions.headline`. Reposts: the original post is the item; who reposted it goes in `extensions.reposted_by`.

The feed sorts by relevance by default; switch it to **Recent** when LinkedIn offers that sort, so "newest 100" means newest.

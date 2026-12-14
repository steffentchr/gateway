# Facebook browse

Platform id: `facebook`. Follow `_browse.md` for how to browse.

| Read | Where | Section | native_id |
| --- | --- | --- | --- |
| Feed | `https://www.facebook.com/` (Home) | feed | the post id from the permalink (`/posts/<id>`, `story_fbid=<id>`, `/permalink/<id>`), as digits |
| Group posts in the feed | same | feed, with `group_native_id` | group id from `/groups/<id>/` |
| Your groups | `https://www.facebook.com/groups/joins/` | groups | group id or slug from the group URL |
| Upcoming events | `https://www.facebook.com/events/?discover_tab=CUSTOM&custom_type=GOING` or the Events "Going" list | events | event id from `/events/<id>/`; interested vs going to `extensions.rsvp` |

Author `native_id`: the numeric id or username in the author's profile link. A shared link in a post goes in `links`.

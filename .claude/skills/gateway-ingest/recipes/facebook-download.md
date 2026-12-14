# Facebook download

Source: Facebook's "Download your information", **JSON** format. Platform id: `facebook`.

While any line below says **(unverified)**, follow `_download-verify.md` first.

## Files

| File (unverified) | Section | Notes |
| --- | --- | --- |
| `personal_information/profile_information/profile_information.json` | identity | name, username, profile URL |
| `your_activity_across_facebook/posts/your_posts__check_ins__photos_and_videos_*.json` | posts | `timestamp` is Unix seconds; post text is in `data[].post`. Usually no permalink: use the **fallback link** |
| `connections/friends/your_friends.json` | contacts | name and timestamp only; no profile URL or id, so `native_id` is the hashed name |
| `your_activity_across_facebook/groups/your_group_membership_activity.json` | groups | group names; ids only if present |
| `your_activity_across_facebook/events/your_event_responses.json` | events | events you joined or are interested in; RSVP to `extensions.rsvp` |

Facebook's JSON escapes non-ASCII text as Latin-1 bytes (`Ã¦` for æ). Re-encode each string as Latin-1 and decode it as UTF-8 before pushing.

The download has no feed; the feed comes from `facebook-browse.md`.

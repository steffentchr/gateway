# Instagram download

Source: Instagram's "Download your information", **JSON** format, date range **All time**. Platform id: `instagram`. An HTML export or one limited to the last year has no posts; ask for a new one.

## Files

| File | Section | Notes |
| --- | --- | --- |
| `personal_information/personal_information/personal_information.json` | identity | `profile_user[0].string_map_data`: `Username`, `Name`, `Bio` (often empty) |
| `your_instagram_activity/media/posts_1.json` | posts | One item per post: `title` (caption, falls back to `media[0].title`), `creation_timestamp` (falls back to `media[0].creation_timestamp`), Unix seconds. No permalink: use the **fallback link** `https://www.instagram.com/<username>/`. `native_id` is the numeric id in `media[0].uri` (`media/posts/<id>.jpg`). Media paths are local, so put `media_count` in `extensions` instead of `media` |
| `connections/followers_and_following/following.json` | contacts | `relationships_following[]`: `title` is the username (`native_id`, `display_name`, `username`), `string_list_data[0].timestamp` goes to `extensions.followed_at`. The `href` is a `/_u/` redirect; use `https://www.instagram.com/<username>/` as `profile_url` |

Instagram's JSON escapes non-ASCII text; re-encode as Latin-1 and decode as UTF-8. `media/posts.json` duplicates `posts_1.json` with Danish-labelled fields; skip it. `media/stories.json`, `media/reposts.json` and `events/event_reminders.json` exist but aren't mapped. The Threads files under `your_instagram_activity/threads/` belong to the Threads run. The download has no feed.

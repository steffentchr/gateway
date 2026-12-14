# Threads download

Source: the Threads export from Instagram's "Download your information", **JSON** format, date range **All time**. Platform id: `threads`. The same files also appear under `your_instagram_activity/threads/` in the Instagram export.

## Files

| File | Section | Notes |
| --- | --- | --- |
| `threads/personal_information.json` | identity | `text_post_app_text_post_app_profile[0].string_map_data`: `Username`, `Name`, `Bio` |
| `threads/threads_and_replies.json` | posts | `text_post_app_text_posts[].media[0]`: `title` is the text, `creation_timestamp` is Unix seconds, and `text_app_post.is_reply` / `in_reply_to_username` go to `extensions`. No permalink and no id: use the **fallback link** `https://www.threads.com/@<username>` and a hashed `native_id` |
| `threads/following.json` | contacts | `text_post_app_text_post_app_following[]`: `title` is the display name, `string_list_data[0].value` the username (`native_id`), `timestamp` goes to `extensions.followed_at`. `profile_url` is `https://www.threads.com/@<username>` |

Text is escaped like Instagram's (Latin-1 then UTF-8). The download has no feed.

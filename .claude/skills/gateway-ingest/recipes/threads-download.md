# Threads download

Source: the Threads part of Instagram's "Download your information", **JSON** format. Platform id: `threads`.

While any line below says **(unverified)**, follow `_download-verify.md` first.

## Files

| File (unverified) | Section | Notes |
| --- | --- | --- |
| `your_instagram_activity/threads/threads_and_replies.json` | posts | text and timestamp; permalink if present, else the **fallback link** (the user's `https://www.threads.com/@<username>`) |
| `your_instagram_activity/threads/following.json` | contacts | accounts the user follows; username as `native_id`, `https://www.threads.com/@<username>` as `profile_url` |
| `personal_information/…` | identity | username and name |

The download has no feed.

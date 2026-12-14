# Instagram download

Source: Instagram's "Download your information", **JSON** format. Platform id: `instagram`.

While any line below says **(unverified)**, follow `_download-verify.md` first.

## Files

| File (unverified) | Section | Notes |
| --- | --- | --- |
| `personal_information/personal_information/personal_information.json` | identity | username, name, bio |
| `your_instagram_activity/content/posts_1.json` | posts | caption as text, `creation_timestamp` in Unix seconds; usually no permalink: use the **fallback link** (`https://www.instagram.com/<username>/`) |
| `connections/followers_and_following/following.json` | contacts | `string_list_data[].value` is the username (`native_id`), `href` the `profile_url` |

Instagram's JSON escapes non-ASCII text the same way as Facebook's; re-encode as Latin-1 and decode as UTF-8. The download has no feed.

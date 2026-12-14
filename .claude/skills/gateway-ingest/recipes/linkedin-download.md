# LinkedIn download

Source: LinkedIn's "Download your data" archive (CSV files in a zip). Platform id: `linkedin`.

While any line below says **(unverified)**, follow `_download-verify.md` first.

## Files

| File (unverified) | Section | Notes |
| --- | --- | --- |
| `Profile.csv` | identity | name, headline (to `extensions.headline`), summary to `bio` |
| `Connections.csv` | contacts | first + last name to `display_name`, profile URL to `profile_url` and the id in it to `native_id`; company and position to `extensions` |
| `Shares.csv` | posts | `ShareLink` is the permalink; the `urn:li:activity:…` or `urn:li:share:…` in it is the `native_id` |
| `Events.csv` (if present) | events | name, start time, event URL |
| `Groups.csv` (if present) | groups | group name and URL; the id in the URL is the `native_id` |

LinkedIn's archive has no feed; the feed comes from `linkedin-browse.md`.

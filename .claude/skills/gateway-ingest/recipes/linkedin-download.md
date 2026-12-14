# LinkedIn download

Source: LinkedIn's "Download your data" archive (CSV files in a zip). Platform id: `linkedin`.

## Files

The **Basic** export (`Basic_LinkedInDataExport_*.zip`) has these:

| File | Section | Notes |
| --- | --- | --- |
| `Profile.csv` | identity | `First Name` + `Last Name`, `Headline` and `Industry` to `extensions`, `Summary` to `bio`. There's no profile URL: ask the user for theirs |
| `Rich_Media.csv` | posts | Photo posts only: `Media Description` is the text (`-` when uncaptioned), `Date/Time` reads "You uploaded a feed photo on March 9, 2026 at 10:36 AM (GMT)". No permalink and no id: **fallback link** to the profile URL, hashed `native_id` (duplicate rows collapse) |
| `Connections.csv` | contacts | Skip the `Notes:` preamble up to the blank line. `First Name` + `Last Name` to `display_name`; the slug at the end of `URL` is the `native_id`; `Company`, `Position` and `Connected On` (`30 Nov 2026`) to `extensions`. Rows with no URL get a hashed `native_id`. Leave `Email Address` out |

The Basic export has no `Shares.csv`, so text posts are missing; the **Complete** export should have them (expected: `ShareLink` holds the `urn:li:activity:…` permalink, which is the `native_id`). That's unverified until a Complete export has been opened. No events or groups files were present. The archive has no feed; the feed comes from `linkedin-browse.md`.

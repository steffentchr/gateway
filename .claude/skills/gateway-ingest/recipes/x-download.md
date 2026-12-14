# X download

Source: X's "Download an archive of your data" (`data/*.js` files, each a JavaScript assignment around a JSON array). Platform id: `x`.

While any line below says **(unverified)**, follow `_download-verify.md` first.

## Files

| File (unverified) | Section | Notes |
| --- | --- | --- |
| `data/account.js`, `data/profile.js` | identity | username, display name, bio |
| `data/tweets.js` (and `tweets-part*.js`) | posts | `tweet.id_str` is the `native_id`; permalink is `https://x.com/<username>/status/<id_str>`; `created_at` needs converting to ISO |
| `data/following.js` | contacts | `accountId` and `userLink` only; `native_id` is the account id, `display_name` the id until a name is known |

Strip the `window.YTD.<name>.part0 = ` prefix before parsing. The download has no feed.

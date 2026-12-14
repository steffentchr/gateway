# Browsing a platform

Shared by `facebook-browse.md` and `linkedin-browse.md`.

**Browser.** Use Claude in Chrome (the `chrome-browser` skill): the user's own Chrome, already signed in. When a page asks you to sign in, solve a check or confirm it's the user, stop and ask the user to do it in their browser, then continue.

**Read, then push.** Only read pages. Liking, commenting, following, joining, messaging and dismissing anything on the platform are out of scope for this skill.

**Pace.** Scroll like a person reading: one screen at a time, a few seconds apart.

**Feed cap.** Read the feed from the top and collect the **newest 100** posts per run. Stop sooner at a run of 10 posts whose `native_id` is already in the capsule (step 2 of the skill gives you those). Sponsored or suggested posts are set aside; count them in the report.

**Permalink.** For each feed post, get its permalink from the timestamp link or the post's share/copy-link menu, and take the `native_id` from it. A post with no reachable permalink is set aside.

**Groups and events.** Each run also reads the full list of the user's groups and their upcoming events, and pushes them with merge.

**Report extra:** how many posts were read, kept, already there, sponsored, and set aside for no permalink.

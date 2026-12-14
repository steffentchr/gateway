---
name: gateway-ingest
description: Bring the user's social content into Gateway capsules over the gateway MCP server. Use when importing a platform download (LinkedIn, Facebook, Threads, X, Instagram data export), when browsing Facebook or LinkedIn to collect the current feed, groups and events, or when asked to refresh a capsule.
---

# Gateway ingest

Turn one source (a platform download or a browsing session) into one platform's **capsule** and push it to Gateway with the `gateway` MCP tools. Terms follow the repo's `GLOSSARY.md`.

## Steps

1. **Pick the recipe.** Name the platform and the source, and open the matching file in `recipes/`:
   `linkedin-download.md`, `facebook-download.md`, `threads-download.md`, `x-download.md`, `instagram-download.md`, `facebook-browse.md`, `linkedin-browse.md`.
   Done when you have read the recipe in full.
2. **Load the contract.** Call `get_capsule_schema`, and `get_capsule` for the platform if one exists (a missing capsule is fine). Done when you know the required fields and which `native_id`s are already stored.
3. **Map.** Follow the recipe to build identity, posts, feed, groups, events and contacts, applying every rule under **Mapping rules**. Done when every item has the required fields and a `native_id`, and you can say per section how many items you have and how many you set aside and why.
4. **Push.** Identity first (`push_capsule_section` with `section: "identity"`), then each list section in batches of at most 200 items, `mode: "merge"`. On a validation error, fix the named field across the whole section and push again. Done when every batch is accepted.
5. **Check.** Call `get_capsule` and compare its counts per section with step 3. Done when they match, or every difference is explained.
6. **Report** to the user: per section, pushed / already there / set aside, plus anything the recipe asked you to flag.

## Mapping rules

**Which platform.** A fediverse or AT Protocol account belongs to its server's own Directory platform when there is one (Piaille, Tŵt, Newsmast, ReseauCulture.fr, W Social), otherwise to `mastodon` or `bluesky`.

**Single source per run.** Each run handles one platform and one source; a second source for the same platform is its own run, and merge brings them together.

**native_id.** The platform's own stable id: a post or activity id taken from the permalink or the data (`urn:li:activity:…`, a tweet id, a Facebook post id), a member or account id for people, a group or event id. On open networks, people's ids are the ones Gateway's discovery uses, so a sighting confirmed earlier merges with the contact: the DID on Bluesky and the AT Protocol (`did:plc:…`, never the handle, which can change), the account address in lowercase on the fediverse (`user@server`), `user@instance` on Lemmy, the username on Codeberg. Use the same id whichever source the item came from, so a post seen in a download and again while browsing merges into one item. When the data has no id at all, use `h_` plus the first 16 hex characters of the SHA-256 of `platform|section|created_at|first 200 characters of text`, which stays the same between runs.

**Permalinks.** Every post needs a `url`. Feed posts carry their real permalink; a feed post you can't find a permalink for is set aside. An own post without one gets a **fallback link**: the most specific page available (the photo or media page, else the user's profile URL) and `extensions.url_is_fallback: true`.

**Provenance.** Set `extensions.source` on every item: `download:<YYYY-MM>` with the export's month, or `browse:<YYYY-MM-DD>`.

**Time.** `created_at` and `starts_at` are ISO 8601 with an offset (`2026-12-14T08:30:00+01:00` or `Z`). Convert Unix timestamps and local times; when a source only gives relative times ("3 h"), compute from now and note `extensions.time_is_approximate: true`.

**People.** A post's `author` is a person reference: `native_id`, `display_name`, and `username` and `profile_url` when known. The user's own posts use the user's identity as author.

**History.** Push everything a download holds; Gateway keeps capsules uncapped and only sends recent items to the LLM.

**Extensions.** Platform-specific fields that matter (reactions, comment counts, a LinkedIn headline, an event's RSVP status) go in the item's `extensions`, under snake_case keys. Core fields stay exactly as the schema names them.

**Text.** Keep post text as written, in its own language; trim whitespace only.

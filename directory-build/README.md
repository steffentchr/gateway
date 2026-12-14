# Directory build

How `data/directory.json` was made, with every intermediate file, so it can be rebuilt or re-carded without crawling again. Built on 13 December 2026.

## Files

| Path | What it is |
| --- | --- |
| `sources/rebuild-directory-scrape.json` | Firecrawl scrape of https://www.rebuild.net/directory/ (markdown and links). |
| `sources/global.json` | The twelve global platforms, written by hand. |
| `crawl/rebuild.json` | 698 Rebuild entries parsed from the scrape: name, URL, description, categories, country, host. |
| `crawl/firecrawl-export.jsonl.gz` | Raw Firecrawl job export: one row per crawled page, with metadata and a page summary. |
| `crawl/sites.json` | Pages grouped per Rebuild entry (up to 10, summaries cut to 1,500 characters), plus Aula appended as entry 698. |
| `crawl/cards/chunk_*.json` | Platform cards, `{idx, card}`, keyed by the `idx` in `sites.json`. |

## Pipeline

1. **Parse Rebuild.** `python3 -I scripts/parse_rebuild.py sources/rebuild-directory-scrape.json crawl/rebuild.json`. Rebuild prints categories run together ("NetworkingMicroblogging"); the script splits them against Rebuild's 17 category names. The script that added `host` to each entry was run inline and isn't saved.
2. **Crawl.** One Firecrawl job (`firecrawl_job_create` / `firecrawl_job_run`, async) with one `pipe` op per distinct host: query `site:<host>`, `limit: 10`, `scrapeTop: 10`, `scrapeOptions: {formats: ["summary"]}`, `tag: <host>`. Entries whose URL is an app-store page (Thriftmap, Venlig, Oameni) got a single `scrape` of that page. Aula (`site:aula.dk`) was added by hand.
   About 400 pages timed out waiting for Firecrawl's concurrency limit on the first pass, so the 61 affected hosts were run again in a second job with `concurrency: 8`. Both exports are concatenated in `firecrawl-export.jsonl.gz`. Total cost was about 6,160 credits.
3. **Group.** `python3 -I scripts/group_pages.py <export.jsonl> crawl/rebuild.json crawl/` writes `sites.json`, dropping pages with errors or HTTP status 400 and above. Aula's pages were appended to `sites.json` inline afterwards.
4. **Write cards.** Sites with at least one page were split into 12 chunks and given to 12 Claude subagents. Each read its chunk with `scripts/show_sites.py`, wrote cards per the prompt below, and ran `scripts/validate_cards.py` until it was clean. Afterwards every card was checked to mention its own platform's name; the five that didn't were read by hand and were correct.
5. **Build.** `python3 -I scripts/build_directory.py . ../data/directory.json` merges the global list, the Rebuild entries and the cards. Mastodon and Last.fm appear once, as global. Running it reproduces the committed `data/directory.json` exactly.

## Card prompt

Each subagent was told:

> For every site write one entry: `{"idx": <idx>, "card": {...}}` with these card fields:
> - `summary`: 2-3 plain English sentences: what the platform is and what people do on it. No marketing language, no superlatives.
> - `audience`: one short phrase: who it is for.
> - `features`: 3-8 short noun phrases for the social features it actually has.
> - `languages`: ISO 639-1 codes the service is offered in, as far as the pages show; `[]` if unknown.
> - `apps`: `{"web", "ios", "android"}`, each true, false or null when the pages don't say.
> - `signup_url`: a URL from the pages where you sign up or download, or null.
> - `capsule_sections`: which of identity, posts, feed, groups, events, contacts a user would plausibly have there. Only what the pages support.
> - `status`: active, beta (waitlist, pre-launch, early access), closed (shut down, parked) or unclear.
> - `is_social`: true if people interact with other people on it; false for a tool, shop or service with no social layer.
>
> Use only what the pages and the Rebuild line say. Write the card in English. If the pages are clearly unrelated to the platform (a different company, a parked domain, a 404), say so via status closed or unclear and keep the summary to what is known.

## Known gaps

- 62 entries returned no usable page (dead domains, DNS failures, sites Firecrawl blocks). They have no card.
- Tribal and Desenma have no URL in Rebuild.
- MYCY and Nested list a LinkedIn company page as their URL, so their only crawled page is LinkedIn's About page.
- Rebuild was due to open-source its directory around 15 December 2026. Once that's out, step 1 can start from the official export instead of the scraped page.

## Discovery survey

Which Directory platforms let anyone search people without a login (see issue #12 and `docs/adr/0003-discovery-uses-only-open-search.md`).

| Path | What it is |
| --- | --- |
| `discovery/sweep.sh` | Probes every Directory host for its fediverse software (`/.well-known/nodeinfo`) and for Discourse or Forgejo user search: `discovery/sweep.sh ../data/directory.json out.tsv` |
| `discovery/probe-host.sh` | The per-host probe the sweep runs |
| `discovery/endpoints.sh` | Calls each open people-search endpoint without a login and prints status and the start of the reply |
| `discovery/2026-12-14-hosts.tsv`, `discovery/2026-12-14-endpoints.txt` | Results from the first survey |

Rerun both when the Directory is rebuilt, to see which platforms gained or lost open search. Every request is read-only and identifies itself in its User-Agent; the sweep makes at most four requests per host.

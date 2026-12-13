// Where to search for a person or group by name. Unverified recommendations link here,
// never to a profile, because the LLM can get handles wrong.
const SEARCH: Record<string, string> = {
  facebook: 'https://www.facebook.com/search/top?q=',
  instagram: 'https://www.instagram.com/explore/search/keyword/?q=',
  linkedin: 'https://www.linkedin.com/search/results/all/?keywords=',
  x: 'https://x.com/search?q=',
  threads: 'https://www.threads.com/search?q=',
  tiktok: 'https://www.tiktok.com/search?q=',
  youtube: 'https://www.youtube.com/results?search_query=',
  reddit: 'https://www.reddit.com/search/?q=',
  bluesky: 'https://bsky.app/search?q=',
  mastodon: 'https://mastodon.social/search?q=',
  spotify: 'https://open.spotify.com/search/',
  lastfm: 'https://www.last.fm/search?q=',
};

export function searchUrl(platform: { id: string; name: string; url: string | null }, name: string) {
  const known = SEARCH[platform.id];
  if (known) return known + encodeURIComponent(name);
  let host: string | null = null;
  try {
    host = platform.url ? new URL(platform.url).hostname.replace(/^www\./, '') : null;
  } catch {}
  const query = host ? `site:${host} ${name}` : `${platform.name} ${name}`;
  return `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
}

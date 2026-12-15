/**
 * Next.js adds the catch-all route's own value ("path") to the query string.
 * The API never asked for it, and strict input checks would reject it.
 */
function withoutRouteParams(url) {
  const parsed = new URL(url, 'http://internal');
  for (const name of ['path', 'nxtPpath', '...path']) parsed.searchParams.delete(name);
  return parsed.pathname + parsed.search;
}

module.exports = { withoutRouteParams };

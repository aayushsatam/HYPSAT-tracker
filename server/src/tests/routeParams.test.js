const { withoutRouteParams } = require('../services/routeParams');

it('removes only what the hosting adds to the query string', () => {
  expect(withoutRouteParams('/api/assignments/scores?path=assignments&path=scores')).toBe(
    '/api/assignments/scores',
  );
  expect(withoutRouteParams('/api/assignments/scores?from=2026-01-01&nxtPpath=x')).toBe(
    '/api/assignments/scores?from=2026-01-01',
  );
  expect(withoutRouteParams('/api/health')).toBe('/api/health');
});

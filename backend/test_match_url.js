const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getMatchUrl, getAbsoluteMatchUrl } = require('./utils/matchUrl');

test('builds explicit match views and encodes path segments', () => {
  assert.equal(getMatchUrl(123, 'southampton'), '/southampton/match/123/live');
  assert.equal(getMatchUrl(123, 'southampton', 'report'), '/southampton/match/123/report');
  assert.equal(getAbsoluteMatchUrl('1/2', 'team name'), 'https://thereplay.app/team%20name/match/1%2F2/live');
  assert.throws(() => getMatchUrl(123, 'southampton', 'bare'));
  assert.throws(() => getMatchUrl(123, ''));
});

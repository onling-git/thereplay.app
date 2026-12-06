const assert = require('node:assert/strict');
const { test, afterEach, mock } = require('node:test');
const Comment = require('./models/CreatorComment');
const { loadCreatorEvidence, applyCreatorQuote, MAX_COMMENTS } = require('./services/creatorReportEvidence');

afterEach(() => {
  delete process.env.CREATOR_COMMENTARY_ENABLED;
  mock.restoreAll();
});

test('only loads bounded published evidence for the focused match and team when enabled', async () => {
  const cutoff = new Date('2026-01-01T10:00:00Z');
  const find = mock.method(Comment, 'find', query => {
    assert.deepEqual(query, { match_id: 10, team_id: 20, status: 'published', createdAt: { $lte: cutoff } });
    return {
      sort(order) {
        assert.deepEqual(order, { createdAt: -1, _id: -1 });
        return { limit(n) {
          assert.equal(n, MAX_COMMENTS + 1);
          return { lean: async () => [
            { _id: 'two', author_name: 'B', text: 'Second', minute: 40 },
            { _id: 'one', author_name: 'A', text: 'First', minute: 20 }
          ] };
        } };
      }
    };
  });
  assert.deepEqual(await loadCreatorEvidence(10, 20), []);
  assert.equal(find.mock.callCount(), 0);
  process.env.CREATOR_COMMENTARY_ENABLED = 'true';
  const evidence = await loadCreatorEvidence(10, 20, cutoff);
  assert.deepEqual(evidence.map(item => item.id), ['one', 'two']);
  await assert.rejects(loadCreatorEvidence(10, null), /valid focused team/);
  await assert.rejects(loadCreatorEvidence(10, 20, null), /generation start time/);
});

test('rejects excess creator comments instead of silently excluding earlier observations', async () => {
  process.env.CREATOR_COMMENTARY_ENABLED = 'true';
  mock.method(Comment, 'find', () => ({
    sort: () => ({ limit: () => ({ lean: async () => Array(MAX_COMMENTS + 1).fill({}) }) })
  }));
  await assert.rejects(loadCreatorEvidence(10, 20, new Date()), /report generation stopped instead of omitting comments/);
});

test('quotes must be exact source excerpts and attribution is generated from stored data', () => {
  const evidence = [{ id: '1', author: 'Alex Taylor', text: 'A terrific pass opened the defence.' }];
  const report = { summary_paragraphs: ['Match story', 'Conclusion'], creator_quote: { source_id: '1', quote: 'terrific pass', after_paragraph: 0 } };
  applyCreatorQuote(report, evidence);
  assert.deepEqual(report.summary_paragraphs, ['Match story', 'Alex Taylor said: “terrific pass”', 'Conclusion']);
  assert.equal(report.creator_quote, undefined);
  for (const selection of [
    { source_id: '1', quote: 'a terrific pass', after_paragraph: 0 },
    { source_id: '2', quote: 'terrific pass', after_paragraph: 0 },
    { source_id: '1', quote: '', after_paragraph: 0 },
    { source_id: '1', quote: 'x'.repeat(401), after_paragraph: 0 },
    { source_id: '1', quote: 'terrific pass' },
    { source_id: '1', quote: 'terrific pass', after_paragraph: -1 },
    { source_id: '1', quote: 'terrific pass', after_paragraph: 1 },
    'invalid'
  ]) {
    assert.throws(() => applyCreatorQuote({ summary_paragraphs: ['Story', 'Conclusion'], creator_quote: selection }, evidence), /creator quotation/i);
  }
  assert.throws(() => applyCreatorQuote({
    summary_paragraphs: ['Story', 'Conclusion'], creator_quote: { source_id: '1', quote: 'terrific pass', after_paragraph: 0 }
  }, [{ ...evidence[0], author: 'Super Admin' }]), /named author/i);
  const noQuote = { summary_paragraphs: [], creator_quote: null };
  applyCreatorQuote(noQuote, evidence);
  assert.deepEqual(noQuote.summary_paragraphs, []);
  assert.throws(() => applyCreatorQuote({
    summary_paragraphs: ['Creator said “invented quote”.'], creator_quote: null
  }, evidence), /Unverified quotation/);
  assert.doesNotThrow(() => applyCreatorQuote({
    summary_paragraphs: ["The team's performance improved."], creator_quote: null
  }, evidence));
});

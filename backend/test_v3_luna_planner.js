const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
process.env.OPENAI_API_KEY = 'test-only';
const { client } = require('./utils/openai');

test('V3 planner uses Luna-compatible parameters and rejects truncated output', async () => {
  const saved = { INTERPRETATION_MODEL: process.env.INTERPRETATION_MODEL, V3_EDITOR_MODEL: process.env.V3_EDITOR_MODEL };
  delete process.env.INTERPRETATION_MODEL;
  delete process.env.V3_EDITOR_MODEL;
  const plannerPath = require.resolve('./services/reportEditorialPlannerV3');
  const ledgerPath = require.resolve('./services/reportEditorialPlannerV36');
  const previousPlanner = require.cache[plannerPath];
  const previousLedger = require.cache[ledgerPath];
  require.cache[plannerPath] = { id: plannerPath, filename: plannerPath, loaded: true, exports: {
    buildEditorialPlan: () => ({
      component_plan: { selected_components: [], optional_components: { rejected: [] } },
      evidence_usage: {}, narrative_warnings: [], headline_direction: { suggested_headline_focus: '', avoid_labels: [] }
    })
  } };
  delete require.cache[ledgerPath];
  const create = mock.method(client.chat.completions, 'create', async () => ({
    choices: [{ finish_reason: 'stop', message: { content: '{}' } }]
  }));
  try {
    const { buildClaimLedgerV36 } = require(ledgerPath);
    const params = { interpretation: {}, authoritativeMatchFacts: {}, potm: {} };
    await buildClaimLedgerV36(params);
    const options = create.mock.calls[0].arguments[0];
    assert.equal(options.model, 'gpt-6-luna');
    assert.equal(options.reasoning_effort, 'none');
    assert.equal(options.max_completion_tokens, 2400);
    assert.equal(options.temperature, undefined);
    process.env.V3_EDITOR_MODEL = 'gpt-4o-mini';
    await buildClaimLedgerV36(params);
    assert.equal(create.mock.calls[1].arguments[0].max_tokens, 2400);
    create.mock.mockImplementation(async () => ({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] }));
    await assert.rejects(buildClaimLedgerV36(params), /exceeded the completion token limit/);
  } finally {
    mock.restoreAll();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (previousPlanner) require.cache[plannerPath] = previousPlanner;
    else delete require.cache[plannerPath];
    if (previousLedger) require.cache[ledgerPath] = previousLedger;
    else delete require.cache[ledgerPath];
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const validate = require('../rexlink-service/lib/schema-check');

test('production startup accepts an existing schema using only metadata reads', async () => {
  await validate({ query: async sql => {
    assert.match(sql, /^SELECT /);
    return Object.entries(validate.required).flatMap(([table_name, names]) => names.map(column_name => ({ table_name, column_name })));
  } });
});

test('production startup refuses missing schema instead of altering restored data', async () => {
  const statements = [];
  await assert.rejects(validate({ query: async sql => { statements.push(sql); return []; } }), /reviewed update/);
  assert.equal(statements.length, 1);
  assert.match(statements[0], /^SELECT /);
});

test('disabled claim subsystem cannot sign or modify reward snapshots', () => {
  const claims = require('../rexlink-service/lib/disabled-claims');
  for (const name of ['signClaim', 'generateSnapshot', 'finalizeSnapshot', 'releaseSnapshot']) {
    assert.throws(() => claims[name](), error => error.status === 503);
  }
});

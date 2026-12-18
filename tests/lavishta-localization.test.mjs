import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'jsonc-parser';

function messages(file) {
  const errors = [];
  const data = parse(readFileSync(new URL('../locales/' + file, import.meta.url), 'utf8'), errors);
  assert.deepEqual(errors, [], file);
  const result = {};
  function visit(group, path) {
    for (const [name, value] of Object.entries(group)) {
      const key = path + '.' + name;
      if (typeof value === 'object') visit(value, key);
      else {
        assert.ok(typeof value === 'string' && value.trim(), file + ' ' + key);
        result[key] = [...new Set(Array.from(value.matchAll(/{{\s*([\w.-]+)\s*}}/g), match => match[1]))].sort();
      }
    }
  }
  visit(data.lavishta, 'lavishta');
  return result;
}

test('storefront locales provide Lavishta labels and matching interpolation variables', () => {
  const reference = messages('en.default.json');
  for (const file of readdirSync(new URL('../locales/', import.meta.url))) {
    if (file.endsWith('.json') && !file.includes('.schema.') && file !== 'en.default.json') {
      assert.deepEqual(messages(file), reference, file);
    }
  }
});

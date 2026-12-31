import test from 'node:test';
import assert from 'node:assert/strict';
import { pickAuthor } from '../src/linkPreview.ts';

test('pickAuthor reads common meta author fields', () => {
  assert.equal(pickAuthor({ author: '  Ada   Lovelace ' }), 'Ada Lovelace');
  assert.equal(pickAuthor({ 'article:author': '@alice' }), 'alice');
  assert.equal(pickAuthor({ 'twitter:creator': '@bob' }), 'bob');
  assert.equal(pickAuthor({}), '');
});

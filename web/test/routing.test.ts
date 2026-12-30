import test from 'node:test';
import assert from 'node:assert/strict';
import { docPath, parseDocHref, parseDocRoute } from '../src/routing.ts';

test('parseDocRoute extracts ids and ignores other routes', () => {
  assert.equal(parseDocRoute('/doc/abc-123'), 'abc-123');
  assert.equal(parseDocRoute('/doc/abc-123/'), 'abc-123');
  assert.equal(parseDocRoute('/doc/a%20b'), 'a b');
  assert.equal(parseDocRoute('/'), null);
  assert.equal(parseDocRoute('/doc'), null);
  assert.equal(parseDocRoute('/doc/a/b'), null);
  assert.equal(parseDocRoute('/doc/%E0%A4%A'), null);
});

test('docPath round-trips arbitrary ids', () => {
  const id = 'id with/slash?#';
  const path = docPath(id);
  assert.equal(path.startsWith('/doc/'), true);
  assert.equal(path.includes('?'), false);
  assert.equal(parseDocRoute(path), id);
});

test('parseDocHref handles internal link formats', () => {
  assert.equal(parseDocHref('craftweb://doc/abc'), 'abc');
  assert.equal(parseDocHref('https://craft.local/doc/abc'), 'abc');
  assert.equal(parseDocHref('/doc/abc'), 'abc');
  assert.equal(parseDocHref('/doc/a%20b?x=1#h'), 'a b');
  assert.equal(parseDocHref('https://example.com/doc/abc'), null);
  assert.equal(parseDocHref('/doc/'), null);
  assert.equal(parseDocHref(''), null);
});

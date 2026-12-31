import test from 'node:test';
import assert from 'node:assert/strict';
import { codeLabel, normalizeCodeLanguage, isSupportedCodeLanguage, supportedCodeLanguage } from '../src/editor/codeLanguages.ts';

test('code language aliases normalize to canonical keys', () => {
  assert.equal(normalizeCodeLanguage('JS'), 'javascript');
  assert.equal(normalizeCodeLanguage('sh'), 'bash');
  assert.equal(normalizeCodeLanguage('plaintext'), 'text');
  assert.equal(normalizeCodeLanguage('yml'), 'yaml');
  assert.equal(normalizeCodeLanguage('math_formula'), 'math_formula');
  assert.equal(normalizeCodeLanguage('foo'), 'foo');
});

test('unsupported code languages fall back to plain text for highlighting', () => {
  assert.equal(isSupportedCodeLanguage('js'), true);
  assert.equal(isSupportedCodeLanguage('math_formula'), true);
  assert.equal(isSupportedCodeLanguage('foo'), false);
  assert.equal(supportedCodeLanguage('js'), 'javascript');
  assert.equal(supportedCodeLanguage('tex'), 'math_formula');
  assert.equal(supportedCodeLanguage('foo'), 'text');
});

test('code labels normalize aliases and mark unknown languages', () => {
  assert.equal(codeLabel('js'), 'JavaScript Code');
  assert.equal(codeLabel('yml'), 'YAML Code');
  assert.equal(codeLabel('math_formula'), 'TeX Formula');
  assert.equal(codeLabel('foo'), 'foo（未支持）');
});

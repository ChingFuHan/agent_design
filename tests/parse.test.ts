import { describe, it, expect } from 'vitest';
import { extractJson, extractHtml, extractFencedBlocks } from '../src/agent/parse.js';

describe('parse', () => {
  it('extracts fenced json blocks', () => {
    const text = 'here you go:\n```json\n{"a": 1}\n```\ndone';
    expect(extractJson(text)).toEqual({ a: 1 });
  });

  it('falls back to loose balanced object', () => {
    const text = 'sure! {"reply": "hi", "nested": {"x": "}"}} ok';
    expect(extractJson(text)).toEqual({ reply: 'hi', nested: { x: '}' } });
  });

  it('handles braces inside strings', () => {
    const text = '```json\n{"msg": "use {braces} freely"}\n```';
    expect(extractJson(text)).toEqual({ msg: 'use {braces} freely' });
  });

  it('returns null when nothing parses', () => {
    expect(extractJson('no json here')).toBeNull();
  });

  it('extracts fenced html', () => {
    const text = '```json\n{"description": "x"}\n```\n```html\n<!doctype html><html><body>hi</body></html>\n```';
    expect(extractHtml(text)).toMatch(/^<!doctype html>/i);
  });

  it('falls back to raw html detection', () => {
    const text = 'blah blah <!doctype html>\n<html><body>x</body></html> trailing';
    expect(extractHtml(text)).toContain('<html>');
  });

  it('extracts multiple fenced blocks', () => {
    const text = '```html\n<a/>\n```\nmid\n```html\n<b/>\n```';
    expect(extractFencedBlocks(text, 'html')).toHaveLength(2);
  });
});

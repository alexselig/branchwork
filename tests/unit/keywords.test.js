import { describe, it, expect, beforeEach } from 'vitest';
import { setS } from '../../src/board/state.js';
import { cleanKw, kwLocal } from '../../src/board/keywords.js';

describe('keywords', () => {
  beforeEach(() => setS({ topic: 'Cat scratching post', notes: { a: { kw: ['ropes', 'furniture'] } } }));

  it('lowercases, dedupes and drops topic words', () => {
    expect(cleanKw(['Furniture', 'furniture', 'Cat', 'Posts', 'outdoor!'])).toEqual(['furniture', 'outdoor']);
  });

  it('reuses an existing keyword across singular and plural', () => {
    expect(cleanKw(['rope'])).toEqual(['ropes']);
  });

  it('finds local keywords in a card text, preferring known ones', () => {
    expect(kwLocal('Wall-mounted furniture for small apartments')).toContain('furniture');
    expect(kwLocal('the and of')).toEqual([]);
  });
});

import { describe, it, expect } from 'vitest';
import { decodeContent } from '../../src/services/storage.js';

const board = { app: 'branchwork', version: 1, board: { notes: { root: { id: 'root', text: 'Hi ✓' } } } };

describe('decoding boards from Google Drive', () => {
  it('accepts a parsed board', () => {
    expect(decodeContent(board)).toEqual(board);
  });
  it('accepts plain JSON text inside a payload', () => {
    expect(decodeContent({ content: JSON.stringify(board) })).toEqual(board);
  });
  it('accepts base64 content, including non-ASCII text', () => {
    const b64 = Buffer.from(JSON.stringify(board), 'utf8').toString('base64');
    expect(decodeContent({ file: { base64Content: b64 } })).toEqual(board);
  });
  it('rejects anything that is not a board', () => {
    expect(decodeContent({ content: '{"hello":1}' })).toBeNull();
  });
});

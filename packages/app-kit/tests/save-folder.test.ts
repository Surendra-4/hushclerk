import { describe, expect, it } from 'vitest';
import { canSaveToFolder, pickSaveFolder } from '../src/index';

describe('where there is no folder picker', () => {
  it('saving into a folder is not offered', () => {
    expect(canSaveToFolder()).toBe(false);
  });

  it('asking for a folder anyway is refused', async () => {
    await expect(pickSaveFolder()).rejects.toThrow(TypeError);
  });
});

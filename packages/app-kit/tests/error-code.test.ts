import { expect, it } from 'vitest';
import { errorCode } from '../src/index';

it('reads the code of an error, and nothing from anything else', () => {
  expect(errorCode(Object.assign(new Error('from the engine'), { code: 'wrong-password' }))).toBe('wrong-password');
  expect(errorCode(new Error('plain'))).toBeUndefined();
  expect(errorCode(Object.assign(new Error('odd'), { code: 42 }))).toBeUndefined();
  expect(errorCode({ code: 'damaged' })).toBeUndefined();
  expect(errorCode(null)).toBeUndefined();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeEmailValue,
  hasEmailWhitespace,
  isValidEmailNoSpaces,
  blockEmailSpaceKeyDown,
  blockEmailSpaceBeforeInput,
  createRhfEmailChangeHandler,
} from '../emailInputUtils.js';

test('sanitizeEmailValue removes ASCII, NBSP, tab, newline, and zero-width spaces', () => {
  assert.equal(sanitizeEmailValue('  vendor@example.com  '), 'vendor@example.com');
  assert.equal(sanitizeEmailValue('ven dor\t@\nexample.com'), 'vendor@example.com');
  assert.equal(sanitizeEmailValue('ven\u00A0dor\u200B@\uFEFFexample.com'), 'vendor@example.com');
  assert.equal(sanitizeEmailValue(null), '');
  assert.equal(sanitizeEmailValue(undefined), '');
});

test('hasEmailWhitespace and isValidEmailNoSpaces reject spaces and invalid formats', () => {
  assert.equal(hasEmailWhitespace('a@b.com'), false);
  assert.equal(hasEmailWhitespace('a @b.com'), true);
  assert.equal(hasEmailWhitespace('a\u00A0@b.com'), true);
  assert.equal(hasEmailWhitespace('a\u200B@b.com'), true);

  assert.equal(isValidEmailNoSpaces('accounts@viraly.in'), true);
  assert.equal(isValidEmailNoSpaces(' calibersolution.vm@gmail.com'), false);
  assert.equal(isValidEmailNoSpaces('calibersolution.vm.gmail.com'), false);
  assert.equal(isValidEmailNoSpaces('a b@gmail.com'), false);
  assert.equal(isValidEmailNoSpaces(''), false);
});

test('blockEmailSpaceKeyDown and blockEmailSpaceBeforeInput prevent space insertion but allow paste', () => {
  let prevented = false;
  blockEmailSpaceKeyDown({ key: ' ', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);

  prevented = false;
  blockEmailSpaceKeyDown({ code: 'Space', key: 'Unidentified', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);

  prevented = false;
  blockEmailSpaceKeyDown({ key: 'a', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);

  prevented = false;
  blockEmailSpaceBeforeInput({ data: ' ', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);

  // Pasted email with spaces is allowed into onChange where createRhfEmailChangeHandler strips spaces
  prevented = false;
  blockEmailSpaceBeforeInput({ data: '  sales@vendor.in ', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
});

test('createRhfEmailChangeHandler strips spaces on DOM target and syncs react-hook-form state', () => {
  const calls = [];
  const handler = createRhfEmailChangeHandler('email', (field, val, opts) => {
    calls.push({ field, val, opts });
  });
  const event = { target: { value: '  sales @vendor.in  ' } };
  handler(event);
  assert.equal(event.target.value, 'sales@vendor.in');
  assert.deepEqual(calls, [
    { field: 'email', val: 'sales@vendor.in', opts: { shouldValidate: true, shouldDirty: true } },
  ]);
});

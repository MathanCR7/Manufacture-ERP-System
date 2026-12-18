const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sanitizeEmailValue,
  hasEmailWhitespace,
  isValidEmailNoSpaces,
} = require('./emailSanitize');
const PartiesController = require('../modules/parties/parties.controller');

test('backend emailSanitize strips spaces and rejects whitespace/broken formats', () => {
  assert.equal(sanitizeEmailValue(' test@vendor.com \n'), 'test@vendor.com');
  assert.equal(sanitizeEmailValue('a\u00A0b@c.in'), 'ab@c.in');
  assert.equal(hasEmailWhitespace('test @vendor.com'), true);
  assert.equal(hasEmailWhitespace('test\u200B@vendor.com'), true);
  assert.equal(hasEmailWhitespace('test@vendor.com'), false);
  assert.equal(isValidEmailNoSpaces('test@vendor.com'), true);
  assert.equal(isValidEmailNoSpaces('calibersolution.vm.gmail.com'), false);
  assert.equal(isValidEmailNoSpaces('test @vendor.com'), false);
});

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('PartiesController createSupplier & updateSupplier reject spaces in email with 400', async () => {
  const resCreateSpace = createMockRes();
  await PartiesController.createSupplier(
    { body: { name: 'Acme Vendor', phone: '9876543210', email: 'acme vendor@gmail.com' }, user: { id: 'u1' } },
    resCreateSpace,
    (err) => { throw err; }
  );
  assert.equal(resCreateSpace.statusCode, 400);
  assert.equal(resCreateSpace.body.message, 'Spaces are not allowed in email address');

  const resCreateLeadingSpace = createMockRes();
  await PartiesController.createSupplier(
    { body: { name: 'Acme Vendor', phone: '9876543210', email: ' acme@gmail.com' }, user: { id: 'u1' } },
    resCreateLeadingSpace,
    (err) => { throw err; }
  );
  assert.equal(resCreateLeadingSpace.statusCode, 400);
  assert.equal(resCreateLeadingSpace.body.message, 'Spaces are not allowed in email address');

  const resUpdateZeroWidth = createMockRes();
  await PartiesController.updateSupplier(
    { params: { id: 'sup-1' }, body: { name: 'Acme Vendor', phone: '9876543210', email: 'acme\u200B@gmail.com' }, user: { id: 'u1' } },
    resUpdateZeroWidth,
    (err) => { throw err; }
  );
  assert.equal(resUpdateZeroWidth.statusCode, 400);
  assert.equal(resUpdateZeroWidth.body.message, 'Spaces are not allowed in email address');

  const resUpdateBadDot = createMockRes();
  await PartiesController.updateSupplier(
    { params: { id: 'sup-1' }, body: { name: 'Caliber', phone: '9342079219', email: 'calibersolution.vm.gmail.com' }, user: { id: 'u1' } },
    resUpdateBadDot,
    (err) => { throw err; }
  );
  assert.equal(resUpdateBadDot.statusCode, 400);
  assert.equal(resUpdateBadDot.body.message, 'Invalid email format');
});

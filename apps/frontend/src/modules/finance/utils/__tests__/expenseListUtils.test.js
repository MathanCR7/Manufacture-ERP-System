import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EXPENSE_OPTIONAL_COLUMNS,
  collectExpenseAttachments,
  getExpenseTotalFileCount,
  compareExpensesByField,
} from '../expenseListUtils.js';

test('DEFAULT_EXPENSE_OPTIONAL_COLUMNS keeps Taxable, GST and Charges optional/hidden by default', () => {
  assert.deepEqual(DEFAULT_EXPENSE_OPTIONAL_COLUMNS, {
    taxable: false,
    gst: false,
    charges: false,
  });
});

test('collectExpenseAttachments & getExpenseTotalFileCount combine supporting bills and payment receipts in one list', () => {
  const rows = [
    {
      id: 'exp-1',
      expenseNumber: 'EXP-000167',
      date: '2026-12-08',
      title: 'Paint DP Box',
      category: 'REPAIR AND MAINTENANCE',
      supplierName: 'Venkatesh Hardware',
      totalAmount: 600,
      attachments: [
        { id: 'a1', name: 'bill.pdf', url: '/uploads/expenses/bill.pdf', type: 'application/pdf' },
      ],
      paymentImage: '/uploads/payments/pay-167.jpg',
    },
    {
      id: 'exp-2',
      expenseNumber: 'EXP-000127',
      date: '2026-12-07',
      title: 'Logistics',
      category: 'LOGISTICS EXPENSES',
      totalAmount: 180,
      attachments: [],
      paymentImage: null,
    },
  ];

  assert.equal(getExpenseTotalFileCount(rows[0]), 2);
  assert.equal(getExpenseTotalFileCount(rows[1]), 0);

  const flat = collectExpenseAttachments(rows);
  assert.equal(flat.length, 2);
  assert.equal(flat[0].sourceType, 'ATTACHMENT');
  assert.equal(flat[0].isPdf, true);
  assert.equal(flat[0].expenseNumber, 'EXP-000167');
  assert.equal(flat[1].sourceType, 'PAYMENT_PROOF');
  assert.equal(flat[1].isPdf, false);
});

test('compareExpensesByField uses expenseNumber tie-breaker so same-day entries stay in exact order', () => {
  const d1 = { id: '1', date: '2026-12-02', expenseNumber: 'EXP-000123' };
  const d2 = { id: '2', date: '2026-12-02', expenseNumber: 'EXP-000125' };
  const d3 = { id: '3', date: '2026-12-02', expenseNumber: 'EXP-000124' };

  const sortedDesc = [d1, d2, d3].sort((a, b) =>
    compareExpensesByField(a, b, { sortBy: 'date', sortOrder: 'desc' })
  );
  assert.deepEqual(
    sortedDesc.map(r => r.expenseNumber),
    ['EXP-000125', 'EXP-000124', 'EXP-000123']
  );

  const sortedAsc = [d1, d2, d3].sort((a, b) =>
    compareExpensesByField(a, b, { sortBy: 'date', sortOrder: 'asc' })
  );
  assert.deepEqual(
    sortedAsc.map(r => r.expenseNumber),
    ['EXP-000123', 'EXP-000124', 'EXP-000125']
  );
});

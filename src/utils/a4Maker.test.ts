import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addTableColumn,
  addTableRow,
  computeInvoiceTotals,
  createTemplateDocument,
  documentToPlainText,
  moveBlock,
  parseNumericValue,
  removeTableColumn,
  removeTableRow,
  syncInvoiceTableRows,
  type A4TableBlock,
} from './a4Maker';

test('parseNumericValue handles commas and currency symbols cleanly', () => {
  assert.equal(parseNumericValue('₹1,250.50'), 1250.5);
  assert.equal(parseNumericValue('$ 400'), 400);
  assert.equal(parseNumericValue('invalid'), 0);
  assert.equal(parseNumericValue(''), 0);
});

test('computeInvoiceTotals calculates row totals, subtotal, tax, and grand total', () => {
  const table: A4TableBlock = {
    id: 'inv',
    type: 'table',
    invoiceCalc: true,
    headers: ['Item', 'Qty', 'Rate', 'Total'],
    rows: [
      ['Paper Ream', '3', '250', ''],
      ['Ink Bottle', '2', '499.50', ''],
    ],
  };

  const totals = computeInvoiceTotals(table, 18);
  assert.deepEqual(totals.rowTotals, [750, 999]);
  assert.equal(totals.subtotal, 1749);
  assert.equal(totals.taxAmount, 314.82);
  assert.equal(totals.grandTotal, 2063.82);

  const synced = syncInvoiceTableRows(table, '₹');
  assert.equal(synced.rows[0][3], '₹750.00');
  assert.equal(synced.rows[1][3], '₹999.00');
});

test('table row and column helpers respect invoice minimum columns and preserve data', () => {
  const invoice = createTemplateDocument('invoice');
  const invTable = invoice.blocks.find((b) => b.type === 'table' && b.invoiceCalc) as A4TableBlock;
  assert.ok(invTable);

  const withRow = addTableRow(invTable, '₹');
  assert.equal(withRow.rows.length, invTable.rows.length + 1);
  assert.equal(withRow.rows[withRow.rows.length - 1][3], '₹0.00');

  const withoutRow = removeTableRow(withRow, 0);
  assert.equal(withoutRow.rows.length, invTable.rows.length);

  // Cannot drop core 4 invoice columns
  const locked = removeTableColumn(invTable, 1);
  assert.equal(locked.headers.length, 4);

  // Can add & remove extra custom column
  const withCol = addTableColumn(invTable);
  assert.equal(withCol.headers.length, 5);
  const removedExtra = removeTableColumn(withCol, 4);
  assert.equal(removedExtra.headers.length, 4);
});

test('moveBlock reorders blocks safely within bounds', () => {
  const doc = createTemplateDocument('blank');
  const firstId = doc.blocks[0].id;
  const secondId = doc.blocks[1].id;

  const swapped = moveBlock(doc.blocks, 0, 'down');
  assert.equal(swapped[0].id, secondId);
  assert.equal(swapped[1].id, firstId);

  const unchanged = moveBlock(doc.blocks, 0, 'up');
  assert.equal(unchanged[0].id, firstId);
});

test('all 4 templates export readable plain text with invoice totals', () => {
  for (const id of ['blank', 'letter', 'invoice', 'biodata'] as const) {
    const doc = createTemplateDocument(id);
    const txt = documentToPlainText(doc);
    assert.ok(txt.length > 20, `expected non-empty txt for ${id}`);
    if (id === 'invoice') {
      assert.match(txt, /Subtotal:/);
      assert.match(txt, /Grand Total:/);
    }
  }
});

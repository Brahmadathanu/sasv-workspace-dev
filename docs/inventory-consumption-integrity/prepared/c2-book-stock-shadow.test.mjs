import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessBookStock } from './c2-book-stock-shadow.mjs';

const stock = { item: 42, company: 'SASV 2026-2027', uom: 'Kg', scope: 'company',
  cutoff: '2026-12-08', openingEvidence: 'opening', closingEvidence: 'closing',
  movementEvidence: 'coverage', sameScopeAndCutoff: true, completeCoverage: true,
  unresolvedCount: 0, opening: 0, inward: 500, outward: 300, closing: 200,
  canonicalInward: 500, canonicalOutward: 300, quantityScale: 100 };
const rate = { item: stock.item, uom: stock.uom, cutoff: stock.cutoff, status: 'VALID', monthly: 4 };

test('matching book quantities and qualified rates produce item-specific MOS', () => {
  const result = assessBookStock(stock, rate);
  assert.equal(result.stockStatus, 'VERIFIED_BOOK_STOCK');
  assert.equal(result.mos, 0.5);
});

test('compensating movement differences cannot qualify on closing parity alone', () => {
  const result = assessBookStock({ ...stock, canonicalInward: 600, canonicalOutward: 400 }, rate);
  assert.equal(result.stockStatus, 'LEDGER_MISMATCH');
  assert.equal(result.priority, 50);
});

test('unknown dates, unresolved exceptions and unlike units withhold affected outputs', () => {
  assert.equal(assessBookStock({ ...stock, sameScopeAndCutoff: false }, rate).verifiedBookStock, null);
  assert.equal(assessBookStock({ ...stock, unresolvedCount: 1 }, rate).verifiedBookStock, null);
  assert.equal(assessBookStock(stock, { ...rate, uom: 'L' }).mos, null);
  const zero = assessBookStock(stock, { ...rate, monthly: 0, status: 'VERIFIED_ZERO' });
  assert.equal(zero.rateStatus, 'VERIFIED_ZERO');
  assert.equal(zero.priority, 50);
});

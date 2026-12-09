// Isolated book-stock evidence gate. Inputs must come from a same-scope reconciliation.
export function assessBookStock(evidence, rate) {
  const quantities = [evidence.opening, evidence.inward, evidence.outward,
    evidence.closing, evidence.canonicalInward, evidence.canonicalOutward];
  const identity = ['item', 'company', 'uom', 'scope', 'cutoff'];
  if (!identity.every(key => evidence[key]) || !evidence.sameScopeAndCutoff ||
      !evidence.openingEvidence || !evidence.closingEvidence ||
      !evidence.movementEvidence || !evidence.completeCoverage ||
      evidence.unresolvedCount !== 0 || !quantities.every(Number.isSafeInteger)) {
    return { stockStatus: 'WITHHELD', verifiedBookStock: null, mos: null, priority: 50 };
  }
  // All quantities are scaled to the independently documented source precision.
  const [opening, inward, outward, closing, canonicalIn, canonicalOut] = quantities.map(BigInt);
  if (inward !== canonicalIn || outward !== canonicalOut ||
      opening + inward - outward !== closing || closing < 0n) {
    return { stockStatus: 'LEDGER_MISMATCH', verifiedBookStock: null, mos: null, priority: 50 };
  }
  const scale = evidence.quantityScale;
  if (!Number.isSafeInteger(scale) || scale <= 0) {
    return { stockStatus: 'WITHHELD', verifiedBookStock: null, mos: null, priority: 50 };
  }
  const verifiedBookStock = evidence.closing / scale;
  const sameRate = rate?.item === evidence.item && rate.uom === evidence.uom &&
    rate.cutoff === evidence.cutoff;
  const qualified = sameRate && rate.status === 'VALID' &&
    Number.isFinite(rate.monthly) && rate.monthly > 0;
  const candidateMos = qualified ? verifiedBookStock / rate.monthly : null;
  const mos = Number.isFinite(candidateMos) ? candidateMos : null;
  const rateStatus = sameRate && rate.status === 'VERIFIED_ZERO' && rate.monthly === 0
    ? 'VERIFIED_ZERO' : mos === null ? 'WITHHELD' : 'VALID';
  return { stockStatus: 'VERIFIED_BOOK_STOCK', verifiedBookStock, rateStatus, mos,
    priority: mos === null ? 50 : null };
}

// What the app knows about a booking, in the form that a claim is compared with (Module 9). PURE: the caller loads the booking and its
// photos and gives the state of the work record's check. The
// evaluation makes the same object by hand and runs the same compare.js.
//
// Only additions for the website: payments have `decided` (an admin's decision about a disputed payment, or null), the state
// `not_counted` (decided: not received, or the records do not show it) and `recorded` (the amount that the person wrote down himself).
import { effectivePayment } from '../wage/paymentSummary.js';

const PRICE = ['amount', 'unit', 'quantity', 'total', 'advance'];
const priceOf = (t) => Object.fromEntries(PRICE.map((k) => [k, t?.[k] ?? null]));

function paymentFact(p) {
  const { status, amount } = effectivePayment(p);
  return { id: String(p._id), kind: p.kind, amount, by: p.recordedBy, state: status === 'awaiting_confirmation' ? 'waiting' : status, decided: p.decision?.result ?? null, recorded: p.amount };
}

export function caseFacts(b, { photos = [], checkState }) {
  const history = (b.termsHistory ?? []).filter(Boolean);
  const offered = history.filter((h) => h.action === 'proposed');
  const byOf = (version) => offered.find((h) => h.version === version)?.by ?? null;
  const agreedNow = b.terms?.agreed ?? null;
  const agreedVersions = new Set([...history.filter((h) => h.action === 'agreed').map((h) => h.version), ...(agreedNow ? [agreedNow.version] : [])]);
  const older = history.filter((h) => h.action === 'agreed' && agreedNow && h.version < agreedNow.version).sort((x, y) => x.version - y.version);
  return {
    record: checkState,
    agreed: agreedNow ? { version: agreedNow.version, by: byOf(agreedNow.version), ...priceOf(agreedNow) } : null,
    older: older.map((h) => ({ version: h.version, by: byOf(h.version), ...priceOf(h.snapshot) })),
    offers: offered.filter((h) => !agreedVersions.has(h.version)).map((h) => ({ version: h.version, by: h.by, ...priceOf(h.snapshot) })),
    payments: (b.payments ?? []).filter(Boolean).map(paymentFact),
    done: { customer: Boolean(b.customerConfirmedAt), worker: Boolean(b.workerConfirmedAt) }, // the presses; the clock presses nothing
    completion: b.completionMethod ?? null,
    noShow: { reported: Boolean(b.noShow?.reportedAt), answer: b.noShow?.workerResponse ?? null },
    contestedBy: b.dispute?.type === 'completion_contested' ? b.dispute.openedBy : null,
    cancelledBy: ['customer', 'worker'].includes(b.cancelledBy) ? b.cancelledBy : null, // not the system and not an admin
    photos: photos.filter((p) => p?.status === 'kept').length,
  };
}

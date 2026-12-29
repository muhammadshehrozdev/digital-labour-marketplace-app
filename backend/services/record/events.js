// Which entries the work record of a booking should have, and what is in each (Module 8). PURE.
//
//   offer:<version>        a price offer: price, conditions, the press ("Sending this means you agree")
//   agreement:<version>    the other person's "Agree": people, work, when, place, price, conditions, consent
//   photo_added:<id>, photo_removed:<id>, photo_expired:<id>
//   payment:<id>:confirmed | :disputed      the other person's answer (never the note)
//   work_done:customer | work_done:worker
//   dispute_decided, closed
//
// Offers count from the request on; everything else only for a booking that was accepted. Offers and agreements come from
// termsHistory (with their snapshots), so a second version never hides a missing first one. Never in an entry: a phone
// number, an email, a CNIC, an address line, a budget, a payment note. The website, the check and the evaluation all use this file.
import { isoTime, plain } from './entry.js';

const PRICE_FIELDS = ['amount', 'unit', 'quantity', 'total', 'advance'];
const CONDITION_FIELDS = ['materials', 'paymentTiming', 'paymentMethod', 'visitCharge', 'extraWork', 'note'];
const pick = (from, fields) => Object.fromEntries(fields.map((k) => [k, from?.[k] ?? (k === 'note' ? '' : null)]));
export const priceOf = (terms) => pick(terms, PRICE_FIELDS);
export const conditionsOf = (terms) => pick(terms, CONDITION_FIELDS);
const id = (value) => (value === null || value === undefined ? null : String(value));

const event = (key, kind, eventAt, content, extra = {}) => ({ key, kind, eventAt: eventAt ?? null, content: plain(content), ...extra });

const offerEvent = (h) => event(`offer:${h.version}`, 'offer', h.at, { price: priceOf(h.snapshot), conditions: conditionsOf(h.snapshot), step: { by: h.by ?? null, at: h.at ?? null } }, { version: h.version, ...(h.notInHistory ? { notInHistory: true } : {}) });

// The parts of the agreement of one version. people: { customerName (the short name), workerName, workerIdCode }
export function agreementContent(b, people = {}, { version, terms, offeredBy = null, offeredAt = null, agreedBy = null, agreedAt = null }) {
  return plain({
    people: { customer: { id: id(b.customer), name: people.customerName ?? '' }, worker: { id: id(b.workerUser), workerId: people.workerIdCode ?? null, name: people.workerName ?? '' } },
    work: { skillId: b.skillId ?? null, skillName: b.skillName ?? '', category: b.category ?? null, taskType: b.jobTaskType ?? null, jobCode: b.jobCode ?? null, description: b.description ?? '' },
    when: { day: b.preferredDate ?? null, slot: b.timeSlot ?? null, duration: terms?.duration ?? null },
    place: { city: b.city ?? '', area: b.area ?? '' },
    price: priceOf(terms),
    conditions: conditionsOf(terms),
    consent: { version, offeredBy, offeredAt, agreedBy, agreedAt },
  });
}

function termsEvents(b, people, accepted) {
  const history = (Array.isArray(b.termsHistory) ? b.termsHistory : []).filter(Boolean);
  const offers = history.filter((h) => h.action === 'proposed');
  // the website shows `terms`: a version that the history does not know is a step too (somebody may have written it by hand)
  const { terms: t } = b;
  if (t?.version > 0 && !offers.some((h) => h.version === t.version)) offers.push({ version: t.version, by: t.proposedBy, at: t.proposedAt, snapshot: t, notInHistory: true });
  const list = offers.map(offerEvent);
  if (!accepted) return list;
  const agreement = (version, terms, agreedBy, agreedAt) => {
    const offer = offers.findLast((o) => o.version === version);
    return event(`agreement:${version}`, 'agreement', agreedAt, agreementContent(b, people, { version, terms, offeredBy: offer?.by, offeredAt: offer?.at, agreedBy, agreedAt }), { version });
  };
  const agreed = history.filter((h) => h.action === 'agreed');
  list.push(...agreed.map((h) => agreement(h.version, h.snapshot, h.by, h.at)));
  const live = b.terms?.agreed;
  if (live && !agreed.some((h) => h.version === live.version)) list.push(agreement(live.version ?? null, live, null, live.agreedAt));
  return list;
}

function photoEvents(p) {
  const photo = { id: id(p._id), stage: p.stage ?? null, by: p.by ?? null };
  const list = [event(`photo_added:${photo.id}`, 'photo_added', p.at, { photo: { ...photo, at: p.at ?? null, sha256: p.sha256 ?? null, width: p.width ?? null, height: p.height ?? null, size: p.size ?? null } })];
  if (['removed', 'expired'].includes(p.status)) {
    list.push(event(`photo_${p.status}:${photo.id}`, `photo_${p.status}`, p.removedAt, { photo: { id: photo.id, stage: photo.stage, by: p.removedBy ?? null, reason: p.removeReason ?? null, at: p.removedAt ?? null } }));
  }
  return list;
}

const paymentEvent = (p) => event(`payment:${id(p._id)}:${p.status}`, 'payment', p.respondedAt, {
  payment: { id: id(p._id), kind: p.kind ?? null, amount: p.amount ?? null, method: p.method ?? null, paidOn: p.paidOn ?? null, recordedBy: p.recordedBy ?? null, answer: p.status, answeredAt: p.respondedAt ?? null, reason: p.disputeReason ?? null },
});

export function recordEvents(b, photos = [], people = {}) {
  const accepted = Boolean(b.acceptedAt);
  const list = termsEvents(b, people, accepted);
  if (accepted) {
    for (const p of (photos ?? []).filter(Boolean)) list.push(...photoEvents(p));
    for (const p of (b.payments ?? []).filter(Boolean)) if (['confirmed', 'disputed'].includes(p.status)) list.push(paymentEvent(p));
    for (const [role, at] of [['worker', b.workerConfirmedAt], ['customer', b.customerConfirmedAt]]) if (at) list.push(event(`work_done:${role}`, 'work_done', at, { step: { by: role, at } }));
    if (b.dispute?.status === 'decided') {
      list.push(event('dispute_decided', 'dispute_decided', b.dispute.decidedAt, { result: { type: b.dispute.type ?? null, decision: b.dispute.decision ?? null, status: b.status ?? null, outcome: b.outcome ?? null } }));
    }
    if (b.closedAt || !['requested', 'accepted'].includes(b.status)) list.push(event('closed', 'closed', b.closedAt, { result: { status: b.status ?? null, outcome: b.outcome ?? null, completionMethod: b.completionMethod ?? null, at: b.closedAt ?? null } }));
  }
  // in the order of time; steps of the same moment stay in the order above; a step without a real date comes last
  const time = (e) => Date.parse(isoTime(e.eventAt) ?? '9999-12-31T00:00:00.000Z');
  return list.map((e, i) => ({ e, i })).sort((x, y) => time(x.e) - time(y.e) || x.i - y.i).map(({ e }) => e);
}

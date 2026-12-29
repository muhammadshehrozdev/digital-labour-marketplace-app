// The sheet of a case for the admin page (Module 9). PURE, codes only: the website makes short fixed sentences from them in three languages.
// It puts next to each other what is known. It never proposes a decision, and it holds no number that would look like one.
import { CLAIMS, MONEY_CLAIMS } from '../../config/claims.js';
import { compareClaim, confirmed, forExtra, forWork, ownPayments, sum } from './compare.js';

const otherOf = (role) => (role === 'customer' ? 'worker' : 'customer');
const short = (by, { kind, amount, who }) => ({ by, kind, amount, who });
const counts = (part) => part.corrected ?? part.claims; // an admin may have corrected the list

// the two people who spoke: the opener first
const speakers = (c) => [{ by: c.openedBy, part: c.statement }, ...(c.answer ? [{ by: otherOf(c.openedBy), part: c.answer }] : [])];

function claimTable(c, facts) {
  return speakers(c).flatMap(({ by, part }) => counts(part).map((claim) => ({
    ...short(by, claim), words: claim.words ?? [], source: claim.source, confirmed: part.confirmed !== false, ...compareClaim(claim, by, facts),
  })));
}

// The person who cancelled, from the words of one of the two: "I" and "the other person" mean somebody else for each of them.
const canceller = ({ by, who }) => (who === null ? null : who === 'me' ? by : otherOf(by));
const unlike = (x, y) => x !== null && y !== null && x !== y;
const differ = (a, b) => unlike(a.amount, b.amount) || unlike(canceller(a), canceller(b));

function summaryOf(c) {
  const [mine, theirs] = speakers(c).map(({ by, part }) => counts(part).map((x) => short(by, x)));
  if (!theirs) return mine.map((x) => ({ type: 'one', claims: [x] }));
  const rows = [];
  const used = new Set();
  const pair = (type, a, b) => { rows.push({ type, claims: [a, b] }); used.add(a).add(b); };
  for (const a of mine) for (const b of theirs) {
    if (a.kind === b.kind) pair(differ(a, b) ? 'differ' : 'both', a, b);
    else if (CLAIMS[a.kind].opposite === b.kind) pair('differ', a, b);
  }
  return [...rows, ...[...mine, ...theirs].filter((x) => !used.has(x)).map((x) => ({ type: 'one', claims: [x] }))];
}

function missingOf(c, facts, table) {
  const has = (...kinds) => table.some((x) => kinds.includes(x.kind));
  const list = [];
  if (!c.answer) list.push('no_answer');
  if (facts.record !== 'sealed') list.push('record_not_usable');
  if (!facts.agreed) list.push('nothing_agreed');
  for (const { by } of speakers(c)) if (table.some((x) => x.by === by && MONEY_CLAIMS.includes(x.kind) && x.amount === null)) list.push(`no_amount:${by}`);
  if (has('paid', 'not_paid')) {
    if (facts.payments.length === 0) list.push('no_payment_record');
    else if (table.some((x) => x.kind === 'paid' && facts.payments.every((p) => p.by === x.by && p.state !== 'confirmed'))) list.push('only_own_payment_record');
  }
  if (facts.photos === 0 && (['quality', 'damage'].includes(c.kind) || has('bad_quality', 'damage'))) list.push('no_photos'); // shown in grey: photos are optional
  return list;
}

// Ready questions that fit what is not known yet: { to, code }.
function questionsFor(c, facts, table) {
  const list = [];
  for (const { by, part } of speakers(c)) {
    const own = table.filter((x) => x.by === by);
    const open = (kind) => own.some((x) => x.kind === kind && x.result === 'no_record');
    const ask = (when, code) => { if (when && !list.some((q) => q.to === by && q.code === code)) list.push({ to: by, code }); };
    const silent = !part.text && !part.recording;
    ask(own.some((x) => MONEY_CLAIMS.includes(x.kind) && x.amount === null), 'how_much');
    ask(open('paid'), 'how_paid');
    ask(open('paid') || open('wrong_time') || open('not_came'), 'when');
    ask(silent && open('bad_quality'), 'what_is_wrong');
    ask(silent && open('damage'), 'what_is_damaged');
    ask(silent && (own.length === 0 || own.some((x) => x.kind === 'behaviour')), 'what_happened');
  }
  return list.filter((q) => !c.questions.some((x) => x.to === q.to && x.code === q.code));
}

// The numbers that the words of a reason need ("Both agreed in the app: Rs 2,500"). Facts only, for the admin.
const knownOf = (facts) => {
  const own = (by) => sum(ownPayments(facts, by).filter(forWork));
  return { agreed: facts.agreed, confirmed: sum(confirmed(facts)), extra: sum(confirmed(facts).filter(forExtra)), own: { customer: own('customer'), worker: own('worker') }, cancelledBy: facts.cancelledBy };
};

// c: the case; facts: caseFacts() of its booking
export function caseSheet(c, facts) {
  const claims = claimTable(c, facts);
  const same = (a, b) => a.kind === b.kind;
  return {
    claims,
    takenOut: speakers(c).flatMap(({ by, part }) => (part.confirmed === false ? [] : (part.found ?? []).filter((x) => !part.claims.some((y) => same(x, y))).map((x) => short(by, x)))),
    summary: summaryOf(c),
    missing: missingOf(c, facts, claims),
    suggested: questionsFor(c, facts, claims),
    known: knownOf(facts),
  };
}

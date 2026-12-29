// The five methods of the protocol. Each looks at one state of the database and says 'changed', 'incomplete' or 'none' (nothing found);
// `sealed_receipts` may also say 'receipt': only a receipt found it.
import { checkReceipt, checkRecord, createLogCheck, indexLog } from '../../services/record/check.js';
import { recordInput } from './world.js';

export const METHODS = Object.freeze(['log_today', 'log_compared', 'plain_hash', 'sealed', 'sealed_receipts']);

const logs = new WeakMap(); // one log array -> its index and its chain check (many states share the log of the honest year)
export function logOf(state) {
  const { log } = state.db;
  if (!logs.has(log)) {
    const chain = createLogCheck();
    for (const e of log) chain.next(e);
    logs.set(log, { index: indexLog(log), chain });
  }
  return logs.get(log);
}

const withoutSeals = (entries) => entries.map((e) => ({ ...e, register: null, keyId: null, sig: null }));
const worst = (states) => (states.some((s) => s === 'changed') ? 'changed' : states.some((s) => s === 'incomplete') ? 'incomplete' : 'none');

// Checks bookings of one state, each only when somebody asks. `base` is the check of the honest year: a booking whose data and log
// entries are the very same objects gives the same answer (the check is a pure function), so it is not computed again.
export function checksOf(state, base = null) {
  const { index, chain } = logOf(state);
  const { db } = state;
  const done = { sealed: new Map(), plain: new Map() };
  const sameLog = (code) => {
    const [a, b] = [index.named(code), base.index.named(code)];
    return a.length === b.length && a.every((l, i) => l === b[i]) && (db.entries.get(code) ?? []).every((e) => !e.register || index.at(e.register.seq) === base.index.at(e.register.seq));
  };
  const unchanged = (code) => base && state.now === base.state.now && ['bookings', 'people', 'entries', 'photos'].every((k) => db[k].get(code) === base.state.db[k].get(code))
    && (db.photos.get(code) ?? []).every((p) => db.files.get(p._id) === base.state.db.files.get(p._id)) && sameLog(code);
  const checks = {
    state, index, chain,
    codes: () => new Set([...db.bookings.keys(), ...db.entries.keys(), ...index.codes()]),
    result(code, kind = 'sealed') {
      const map = done[kind];
      if (!map.has(code)) {
        const input = recordInput(state, code, index);
        map.set(code, unchanged(code) ? base.result(code, kind) : checkRecord(kind === 'plain' ? { ...input, entries: withoutSeals(input.entries) } : input));
      }
      return map.get(code);
    },
  };
  return checks;
}

const logged = (state) => {
  const offers = new Map();
  for (const l of state.db.log) if (l.action === 'terms.proposed') offers.set(`${l.details.code}:${l.details.version}`, l.details);
  return offers;
};
// every agreed price against the logged offer of the same version
function pricesFitLog(state) {
  const offers = logged(state);
  for (const b of state.db.bookings.values()) {
    const agreed = [...b.termsHistory.filter((h) => h.action === 'agreed').map((h) => ({ ...h.snapshot, version: h.version })), ...(b.terms.agreed ? [b.terms.agreed] : [])];
    if (agreed.some((a) => { const o = offers.get(`${b.code}:${a.version}`); return !o || o.amount !== a.amount || o.unit !== a.unit || o.total !== a.total; })) return false;
  }
  return true;
}

export function receiptAnswer(checks, text) {
  const { state } = checks;
  const find = (code) => {
    if (!state.db.entries.get(code)?.length) return null;
    return { entries: state.db.entries.get(code), log: checks.index, get result() { return checks.result(code); } };
  };
  return checkReceipt(text, { keys: state.keys, find }).result;
}

export function verdicts(checks, receipts) {
  const { state, chain } = checks;
  const today = chain.result().ok;
  const codes = [...checks.codes()];
  const plain = codes.map((code) => checks.result(code, 'plain').problems.filter((p) => p.code !== 'not_sealed'));
  const seals = [...state.db.entries.values()].flat().map((e) => ({ register: e.register, sealOk: Boolean(e.sig) }));
  const logOk = chain.result(seals).ok;
  const sealed = logOk ? worst(codes.map((code) => checks.result(code).state)) : 'changed';
  return {
    log_today: today ? 'none' : 'changed',
    log_compared: today && pricesFitLog(state) ? 'none' : 'changed',
    plain_hash: today ? worst(plain.map((problems) => (!problems.length ? 'none' : problems.some((p) => p.code !== 'step_not_recorded') ? 'changed' : 'incomplete'))) : 'changed',
    sealed,
    sealed_receipts: sealed === 'none' && receipts.some((r) => receiptAnswer(checks, r.text) === 'problem') ? 'receipt' : sealed,
  };
}

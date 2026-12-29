// Module 8: the format of a record entry, its seal, the receipt and the checkpoint (services/record/entry.js,
// seal.js), and the part of the audit log that moved to services/auditChain.js.
import { describe, test, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import * as audit from '../../services/audit.js';
import { GENESIS_HASH, canonical, computeHash, createChainCheck } from '../../services/auditChain.js';
import { buildEntry, entryHashOf, normalizeCode, partHash, plain, recomputedHash, shortCode, showCode } from '../../services/record/entry.js';
import { checkpointState, keyRing, makeCheckpoint, makeReceipt, parseReceipt, receiptState, sealKeyFromSeed, sealState, signSeal } from '../../services/record/seal.js';

const SEED = Buffer.alloc(32, 7).toString('base64');
const CONTENT = {
  people: { customer: { id: '64b000000000000000000001', name: 'Sara K.' }, worker: { id: '64b000000000000000000002', workerId: 'DLM-2026-0001', name: 'Bilal Ahmed' } },
  work: { skillId: 'elec_wiring', skillName: 'House wiring', category: 'electrical_solar', taskType: null, jobCode: null, description: 'دو کمروں کی وائرنگ' },
  when: { day: '2027-01-10', slot: 'morning', duration: 'one_day' }, place: { city: 'Islamabad', area: 'G-9 Markaz' },
  price: { amount: 3000, unit: 'job', quantity: 1, total: 3000, advance: 500 },
  conditions: { materials: 'customer_buys', paymentTiming: 'after_work', paymentMethod: 'cash', visitCharge: null, extraWork: 'new_price_first', note: '' },
  consent: { version: 1, offeredBy: 'customer', offeredAt: '2027-01-08T09:00:00.000Z', agreedBy: 'worker', agreedAt: '2027-01-08T10:00:00.000Z' },
};
const EXAMPLE = {
  booking: 'BK-2027-000001', n: 1, key: 'agreement:1', kind: 'agreement', eventAt: '2027-01-08T10:00:00.000Z', sealedAt: '2027-01-08T10:00:01.000Z',
  prev: GENESIS_HASH, salt: '00112233445566778899aabbccddeeff', content: CONTENT,
};
const REGISTER = { seq: 42, hash: 'ab'.repeat(32) };
const SIG = '8Xnn9Q4pizPRrsWwmotaGsxOfopnANvN58J9UOCmnQ+Mi9qJvLeAFi6kCNx8/bNlLgUEgFXI092gI+y6GMFwCA==';
const RECEIPT = 'BK-2027-000001.1.6AR38MB1JJG79TZEJ3TB.42.NENTQAXBNENTQAXBNENT.fe812c12.4zKUxUCIuKzEPYbopOZchmE5IhumaZRXnHvSFRB7YPJ6nVxbgSLqvhEVjnJarkskYFsZilutPOB8PHfgENS0Cw';

describe('the audit log is exactly as before', () => {
  // these two hashes were made with the code of 26 Dec 2026, before the pure part moved to auditChain.js
  const first = { seq: 1, actor: '64b000000000000000000001', actorRole: 'admin', action: 'identity.verified', targetType: 'WorkerProfile', targetId: '64b0000000000000000000aa', fromState: 'Pending', toState: 'Verified', reason: 'CNIC seen — اردو 🙂', details: { b: [1, null, { z: 1, a: undefined }], a: 2.5 }, createdAt: new Date('2026-11-08T10:00:00.123Z'), prevHash: GENESIS_HASH };
  test('an old entry gives the same hash', () => {
    expect(computeHash(first)).toBe('bf7c421e55d261f4c82934a9bf9e5f1372fddd79e7b7fc2bab19b8e7d05b59eb');
    expect(computeHash({ seq: 2, action: 'demo', createdAt: new Date('2026-11-08T10:00:01.000Z'), prevHash: computeHash(first) })).toBe('3fcc547513a6dea83e125c86b41699dfa924916b476a8b507473f65cb1008222');
  });
  test('audit.js still gives the same names', () => {
    expect(audit.GENESIS_HASH).toBe('0'.repeat(64));
    expect(audit.computeHash).toBe(computeHash);
    expect(typeof audit.writeAudit).toBe('function');
    expect(typeof audit.verifyAuditChain).toBe('function');
  });
  test('the chain check takes one entry at a time and names the first wrong one', () => {
    const chain = [];
    for (let seq = 1; seq <= 4; seq += 1) {
      const e = { ...first, seq, prevHash: chain.at(-1)?.hash ?? GENESIS_HASH };
      chain.push({ ...e, hash: computeHash(e) });
    }
    const run = (list) => { const c = createChainCheck(); const bad = list.map((e) => c.next(e)).find(Boolean); return { bad: bad ?? null, count: c.count }; };
    expect(run(chain)).toEqual({ bad: null, count: 4 });
    expect(run([chain[0], chain[2], chain[3]]).bad).toMatchObject({ badSeq: 3, problemCode: 'entry_missing' });
    expect(run([chain[0], { ...chain[1], reason: 'x' }]).bad).toMatchObject({ badSeq: 2, problemCode: 'content_changed' });
    expect(run([chain[0], { ...chain[1], prevHash: 'f'.repeat(64) }]).bad).toMatchObject({ badSeq: 2, problemCode: 'link_broken' });
  });
});

describe('the worked example', () => {
  const entry = buildEntry(EXAMPLE);
  const key = sealKeyFromSeed(SEED);
  test('parts and entry hash', () => {
    expect(entry.parts.price).toBe('530f36fe7212d3efafe8c3a523ccc4bca4163eff4d0c15fdd74d3a41836f8aba');
    expect(entry.parts.work).toBe('f86c844b5d7a03688e943521fe61c50697223cad82317bfafcfee2dbb32d663a');
    expect(entry.entryHash).toBe('32b034516194a074ebee90f4bbefed13f00394a29b1fb4e8bd9c8848233af319');
    expect(entryHashOf(entry)).toBe(entry.entryHash);
    expect(recomputedHash(entry)).toBe(entry.entryHash);
  });
  test('key, seal and short code', () => {
    expect(key.publicKeyText).toBe('6kpsY+KcUgq+9VB7Ey7F+ZVHdq6+vnuSQh7qaRRG0iw=');
    expect(key.keyId).toBe('fe812c12');
    expect(signSeal(key, entry.entryHash, REGISTER)).toBe(SIG);
    expect(showCode(shortCode(entry.entryHash))).toBe('6AR3-8MB1-JJG7-9TZE-J3TB');
  });
  test('receipt', () => {
    expect(makeReceipt(key, { booking: entry.booking, n: 1, entryHash: entry.entryHash, register: REGISTER })).toBe(RECEIPT);
  });
});

describe('entry', () => {
  test('plain(): dates and ids become text, undefined becomes null, key order does not matter', () => {
    const id = new mongoose.Types.ObjectId('64b000000000000000000009');
    expect(plain({ b: undefined, a: [new Date('2027-01-01T00:00:00.000Z'), id, 3, true, null] })).toEqual({ a: ['2027-01-01T00:00:00.000Z', '64b000000000000000000009', 3, true, null], b: null });
    expect(canonical(plain({ b: 1, a: 2 }))).toBe(canonical(plain({ a: 2, b: 1 })));
    expect(plain(`a${String.fromCharCode(0xd800)}b`)).toBe(`a${String.fromCharCode(0xfffd)}b`);
    expect(plain(new Date('not a date'))).toBe(null);
  });
  test('an entry hashes the same after MongoDB stored it: Urdu, emoji, null, empty text, half an emoji', () => {
    const { BSON } = mongoose.mongo;
    const content = { work: { description: `دو کمروں کی وائرنگ 🙂👷 e${String.fromCharCode(0x301)} ${String.fromCharCode(0xd83d)}`, empty: '', nothing: null, missing: undefined }, price: { amount: 3000, half: 0.5, zero: 0 } };
    const entry = buildEntry({ ...EXAMPLE, eventAt: new Date('2027-01-08T10:00:00.007Z'), content });
    const back = BSON.deserialize(BSON.serialize({ ...entry, eventAt: new Date(entry.eventAt), sealedAt: new Date(entry.sealedAt) }));
    expect(recomputedHash(back)).toBe(entry.entryHash);
    expect(entryHashOf(back)).toBe(entry.entryHash);
    // what MongoDB gives back for the raw text of a booking is the same as plain() of the text
    expect(BSON.deserialize(BSON.serialize({ t: content.work.description })).t).toBe(plain(content.work.description));
  });
  test('a missing key and a null are not the same', () => {
    expect(partHash('s', 'p', { a: 1 })).not.toBe(partHash('s', 'p', { a: 1, b: null }));
  });
  test('the salt hides the value: the same price gives another hash with another salt', () => {
    expect(partHash('00', 'price', CONTENT.price)).not.toBe(partHash('01', 'price', CONTENT.price));
  });
  test('every field of the entry is in its hash', () => {
    const entry = buildEntry(EXAMPLE);
    const changes = { booking: 'BK-2027-000002', n: 2, key: 'agreement:2', kind: 'offer', eventAt: '2027-01-08T10:00:00.001Z', sealedAt: '2027-01-08T10:00:01.001Z', prev: 'a'.repeat(64), salt: 'ff'.repeat(16), parts: { ...entry.parts, price: 'b'.repeat(64) } };
    for (const [field, value] of Object.entries(changes)) expect(entryHashOf({ ...entry, [field]: value }), field).not.toBe(entry.entryHash);
  });
  test('a broken entry gives a hash that is not right, never an error', () => {
    expect(() => entryHashOf({})).not.toThrow();
    expect(() => entryHashOf({ ...buildEntry(EXAMPLE), eventAt: 'rubbish', parts: null })).not.toThrow();
    expect(() => recomputedHash({ content: null })).not.toThrow();
  });
  test('codes typed by hand: spaces, dashes, small letters, O for 0 and I or L for 1', () => {
    expect(normalizeCode(' 6ar3-8mbl jjg7-9tze-j3tb ')).toBe('6AR38MB1JJG79TZEJ3TB');
    expect(normalizeCode('O'.repeat(20))).toBe('0'.repeat(20));
    expect(normalizeCode('6AR3')).toBe(null);
    expect(normalizeCode('6AR38MB1JJG79TZEJ3T!')).toBe(null);
    expect(normalizeCode(undefined)).toBe(null);
  });
  test('the short code uses 100 bits: the first 25 hex digits', () => {
    const h = 'f'.repeat(24) + '0'.repeat(40);
    expect(shortCode(h)).toHaveLength(20);
    expect(shortCode(h)).not.toBe(shortCode('f'.repeat(25) + '0'.repeat(39)));
    expect(shortCode(`${'f'.repeat(25)}0${'0'.repeat(38)}`)).toBe(shortCode(`${'f'.repeat(25)}a${'0'.repeat(38)}`));
  });
});

describe('seal', () => {
  const key = sealKeyFromSeed(SEED);
  const other = sealKeyFromSeed(randomBytes(32).toString('base64'));
  const { entryHash } = buildEntry(EXAMPLE);
  const seal = { entryHash, register: REGISTER, keyId: key.keyId, sig: SIG };
  test('valid, invalid, unknown key, retired key', () => {
    expect(sealState(keyRing({ current: key }), seal)).toBe('valid');
    expect(sealState(keyRing({ current: other, retired: [key.publicKeyText] }), seal)).toBe('valid');
    expect(sealState(keyRing({ current: other }), seal)).toBe('unknown_key');
    expect(sealState(keyRing({}), seal)).toBe('unknown_key');
    expect(sealState(keyRing({ current: key }), { ...seal, entryHash: 'a'.repeat(64) })).toBe('invalid');
    expect(sealState(keyRing({ current: key }), { ...seal, register: { ...REGISTER, seq: 43 } })).toBe('invalid');
    expect(sealState(keyRing({ current: key }), { ...seal, sig: signSeal(other, entryHash, REGISTER) })).toBe('invalid');
    for (const sig of ['', 'rubbish', null, 5]) expect(sealState(keyRing({ current: key }), { ...seal, sig })).toBe('invalid');
    expect(sealState(keyRing({ current: key }), { ...seal, register: null })).toBe('invalid');
  });
  test('a key must be 32 bytes in base64', () => {
    for (const bad of ['', 'abc', Buffer.alloc(31).toString('base64'), null]) expect(() => sealKeyFromSeed(bad)).toThrow();
  });
});

describe('receipt', () => {
  const key = sealKeyFromSeed(SEED);
  const ring = keyRing({ current: key });
  test('is read back, and its signature covers every part', () => {
    const parsed = parseReceipt(` ${RECEIPT}\n`);
    expect(parsed).toMatchObject({ booking: 'BK-2027-000001', n: 1, entry: '6AR38MB1JJG79TZEJ3TB', seq: 42, log: 'NENTQAXBNENTQAXBNENT', keyId: 'fe812c12' });
    expect(receiptState(ring, parsed)).toBe('valid');
    const parts = RECEIPT.split('.');
    const changed = { 0: 'BK-2027-000002', 1: '2', 2: '6AR38MB1JJG79TZEJ3TC', 3: '43', 4: 'NENTQAXBNENTQAXBNENS' };
    for (const [i, value] of Object.entries(changed)) {
      const copy = [...parts];
      copy[i] = value;
      expect(receiptState(ring, parseReceipt(copy.join('.'))), `part ${i}`).toBe('invalid');
    }
  });
  test('broken text gives null', () => {
    for (const bad of ['', 'x', RECEIPT.slice(0, -4), `${RECEIPT}.1`, RECEIPT.replace('.1.', '.0.'), RECEIPT.replace('fe812c12', 'zz812c12'), 'a'.repeat(5000), null, 7, { $ne: 1 }]) expect(parseReceipt(bad), String(bad).slice(0, 30)).toBe(null);
  });
  test('a receipt of another key is not ours', () => {
    const other = sealKeyFromSeed(randomBytes(32).toString('base64'));
    const theirs = makeReceipt(other, { booking: 'BK-2027-000001', n: 1, entryHash: 'a'.repeat(64), register: REGISTER });
    expect(receiptState(ring, parseReceipt(theirs))).toBe('unknown_key');
    expect(receiptState(ring, null)).toBe('invalid');
  });
});

describe('checkpoint', () => {
  const key = sealKeyFromSeed(SEED);
  test('signed over every field', () => {
    const file = makeCheckpoint(key, { seq: 9, hash: 'c'.repeat(64), entries: 4, at: new Date('2027-01-01T00:00:00.000Z') });
    expect(file).toMatchObject({ format: 'dlm-checkpoint-1', seq: 9, entries: 4, at: '2027-01-01T00:00:00.000Z', keyId: 'fe812c12' });
    const ring = keyRing({ current: key });
    expect(checkpointState(ring, JSON.parse(JSON.stringify(file)))).toBe('valid');
    for (const change of [{ seq: 10 }, { hash: 'd'.repeat(64) }, { entries: 5 }, { at: '2027-01-02T00:00:00.000Z' }, { format: 'x' }]) expect(checkpointState(ring, { ...file, ...change })).toBe('invalid');
    for (const bad of [null, {}, 'text', []]) expect(checkpointState(ring, bad)).toBe('invalid');
    expect(checkpointState(keyRing({}), file)).toBe('unknown_key');
  });
});

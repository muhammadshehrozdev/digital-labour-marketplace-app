// The rules fixed in advance, applied to the ONE test file. It never runs a
// simulation. Run in .\backend:   npm run match:decide
// EVERY NUMBER THIS PRINTS IS A SIMULATION RESULT.
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES } from './config.js';
import { RESULTS_DIR, TEST_PREFIX } from './evaluate.js';
import { TODAY } from './methods.js';
import { mean } from '../reputation/metrics.js';

const ndcg = (world, method) => world.methods[method].ndcg5.perSeed;
const wins = (a, b) => a.filter((x, i) => x > b[i]).length; // strict: a tie is not a win
const difference = (a, b) => mean(a) - mean(b);
const atLeast = (x, limit) => x >= limit - 1e-9; // the stored numbers have six decimals

export function decide(report) {
  const { base } = report.worlds;
  // (a) and (b): both orders without the new-worker place
  const gain = difference(ndcg(base, 'trained'), ndcg(base, 'formula'));
  const won = wins(ndcg(base, 'trained'), ndcg(base, 'formula'));
  const others = Object.entries(report.worlds).filter(([name]) => name !== 'base')
    .map(([world, w]) => ({ world, difference: difference(ndcg(w, 'trained'), ndcg(w, 'formula')), wins: wins(ndcg(w, 'trained'), ndcg(w, 'formula')) }));
  const worst = others.reduce((a, b) => (b.difference < a.difference ? b : a));
  const trainedRule = {
    gainInBase: { difference: gain, wins: won, met: atLeast(gain, RULES.MIN_GAIN) && won >= RULES.MIN_WINS },
    elsewhere: { worlds: others, worst, met: others.every((o) => atLeast(o.difference, -RULES.MAX_LOSS_ELSEWHERE)) },
  };
  const live = trainedRule.gainInBase.met && trainedRule.elsewhere.met ? 'trained' : 'formula';

  // H1: the list customers see (with the place) against the orders of today; without the place: reported
  const against = (method) => Object.keys(TODAY).map((other) => ({ other, wins: wins(ndcg(base, method), ndcg(base, other)), difference: difference(ndcg(base, method), ndcg(base, other)) }));
  const h1 = against(`${live}+place`);
  const market = report.market.methods;
  const firstJob = [`${live}+place`, live].map((m) => market[m].firstJobShare.perSeed);
  const chance = [`${live}+place`, live].map((m) => market[m].meanChance.perSeed);
  const h2 = { wins: wins(...firstJob), withPlace: mean(firstJob[0]), without: mean(firstJob[1]), chanceLoss: -difference(...chance) };
  const loss = difference(ndcg(base, live), ndcg(base, `${live}+place`));
  return {
    live,
    trainedRule,
    H1: { method: `${live}+place`, comparisons: h1, withoutPlace: against(live), met: h1.every((c) => c.wins >= RULES.MIN_WINS) },
    H2: { method: live, ...h2, met: h2.wins >= RULES.MIN_WINS && atLeast(-h2.chanceLoss, -RULES.H2_MAX_CHANCE_LOSS) },
    H3: { method: live, loss, met: atLeast(-loss, -RULES.H3_MAX_NDCG_LOSS) },
  };
}

export function loadTestReport(dir = RESULTS_DIR) {
  const files = readdirSync(dir).filter((f) => f.startsWith(TEST_PREFIX) && f.endsWith('.json'));
  if (files.length !== 1) throw new Error(`expected exactly one test result (${TEST_PREFIX}*.json), found ${files.length}`);
  return { file: files[0], report: JSON.parse(readFileSync(join(dir, files[0]), 'utf8')) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { file, report } = loadTestReport();
  const d = decide(report);
  const n = report.seeds.count;
  const s = (x) => `${x >= 0 ? '+' : ''}${x.toFixed(4)}`;
  const met = (x) => (x ? 'MET' : 'NOT MET');
  console.log(`SIMULATION RESULTS, ${file}: test seeds ${report.seeds.first}..${report.seeds.last}, commit ${report.gitCommit.slice(0, 8)}, trained model ${report.trainedModelId}`);
  console.log(`\n(a) base, trained minus formula, NDCG@5: ${s(d.trainedRule.gainInBase.difference)}, higher in ${d.trainedRule.gainInBase.wins}/${n} seeds -> ${met(d.trainedRule.gainInBase.met)}`);
  for (const o of d.trainedRule.elsewhere.worlds) console.log(`    ${o.world.padEnd(20)} ${s(o.difference)}  higher in ${o.wins}/${n}`);
  console.log(`(b) never more than ${RULES.MAX_LOSS_ELSEWHERE} below formula elsewhere (worst: ${d.trainedRule.elsewhere.worst.world}) -> ${met(d.trainedRule.elsewhere.met)}`);
  console.log(`\nLIVE METHOD BY THE RULE: ${d.live}`);
  console.log(`\nH1 ${d.H1.method} against today's orders: ${d.H1.comparisons.map((c) => `${c.other} ${s(c.difference)} (${c.wins}/${n})`).join(', ')} -> ${met(d.H1.met)}`);
  console.log(`   without the place: ${d.H1.withoutPlace.map((c) => `${c.other} ${s(c.difference)} (${c.wins}/${n})`).join(', ')}`);
  console.log(`H2 share of new workers with a first job ${d.H2.without.toFixed(3)} -> ${d.H2.withPlace.toFixed(3)} (higher in ${d.H2.wins}/${n}), mean true chance falls by ${s(d.H2.chanceLoss)} -> ${met(d.H2.met)}`);
  console.log(`H3 the new-worker place costs ${s(d.H3.loss)} NDCG@5 in base -> ${met(d.H3.met)}`);
}

// Module 6: Fisher-Yates and the grouping of items by situation.
// PURE, no import: used by the split and the folds (cv.js) and by the benchmark tools, which must never import the
// analyzer or the word lists (checkSample.js).

export function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// true when every item has a situation, false when none has; a mix is an error.
export function isGrouped(list) {
  const without = list.filter((x) => !x.situation);
  if (without.length === list.length) return false;
  if (without.length) throw new Error(`Item ${without[0].id} has no situation: fill it on every row or on none`);
  return true;
}

// [{ id, situation }] -> [{ situation, label, ids }] in order of first appearance (rows in id order). Every member of a
// situation must have the same label, else an error that names the situation.
export function situationGroups(list, labelOf, what) {
  const groups = new Map();
  for (const x of [...list].sort(byId)) {
    const label = labelOf(x);
    const g = groups.get(x.situation);
    if (!g) groups.set(x.situation, { situation: x.situation, label, ids: [x.id] });
    else if (g.label !== label) throw new Error(`Situation ${x.situation}: its items have two different ${what} ("${g.label}" and "${label}"); every item of a situation must have the same ${what}`);
    else g.ids.push(x.id);
  }
  return [...groups.values()];
}

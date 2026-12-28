// The shortest route through the list: which record, once an expert approves it, clears most others?
// A record leaves the list when an expert approved the species in its square or one of the eight around it.
import { OFF_SEASON } from './evidence.js';

const [INDEX, SQUARE, KM, FLAGS] = [1, 2, 5, 6];

// Returns groups of records of one species. Approval of the first clears the rest of its group.
export function route(records, squares) {
  const near = (a, b) => {
    const [ax, ay] = squares[a[SQUARE]], [bx, by] = squares[b[SQUARE]];
    return Math.abs(ax - bx) <= 1 && Math.abs(ay - by) <= 1;
  };
  // Approval nearby does not make a date less unusual, so records out of season stay.
  const clears = (lead, other) => lead === other || (other[KM] > 0 && !(other[FLAGS] & OFF_SEASON) && near(lead, other));
  const groups = [];
  for (let left of Map.groupBy(records, (record) => record[INDEX]).values()) {
    while (left.length) {
      let best = [];
      for (const lead of left) {
        const cleared = left.filter((other) => clears(lead, other));
        if (cleared.length > best.length) best = [lead, ...cleared.filter((other) => other !== lead)];
      }
      groups.push(best);
      left = left.filter((record) => !best.includes(record));
    }
  }
  const at = new Map(records.map((record, i) => [record, i]));
  return groups.sort((a, b) => b.length - a.length || at.get(a[0]) - at.get(b[0]));
}

// The same groups in pages where each species shows once. A repeat waits for the next page, unless too few species are left to fill this one.
export function spread(groups, size) {
  const out = [];
  for (let left = groups; left.length;) {
    const names = new Set(), page = [], rest = [];
    for (const group of left) {
      const name = group[0][INDEX];
      if (page.length < size && !names.has(name)) { names.add(name); page.push(group); } else rest.push(group);
    }
    out.push(...page, ...rest.splice(0, size - page.length));
    left = rest;
  }
  return out;
}

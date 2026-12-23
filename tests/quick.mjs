import assert from 'node:assert/strict';

/** A shared computer can stall for seconds, so slow work gets up to three tries. Slow code fails all three.
 * @param {number} limit in ms @param {() => any} work @param {string} [name] */
export async function quick(limit, work, name = 'This') {
  const took = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const t = performance.now();
    await work();
    took.push(Math.round(performance.now() - t));
    if (took[attempt] < limit) return;
  }
  assert.fail(`${name} took ${took.join(', ')} ms. The limit is ${limit} ms`);
}

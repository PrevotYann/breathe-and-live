// Reproducible coverage of every table of 3–5, plus the GM guide's reinforcement.
import assert from "node:assert/strict";
import { PREGENS, simulateOneShot, warnings } from "./oneshot-simulator.mjs";

const runs = Number(process.argv[2] ?? 10);
assert.ok(Number.isSafeInteger(runs) && runs > 0);
const results = [];
for (let mask = 1; mask <= 1 << PREGENS.length; mask++) {
  const reinforcement = mask === 1 << PREGENS.length;
  const party = PREGENS.filter((_, i) => reinforcement || (mask & (1 << i)));
  if (party.length < 3) continue;
  const summary = { party: "", bridgeWins: 0, finaleWins: 0, timeouts: 0, rounds: 0, warnings: 0 };
  for (let run = 1; run <= runs; run++) {
    warnings.length = 0;
    const seed = run * 7919;
    const result = await simulateOneShot(seed, { party, act3: { reinforcement } });
    summary.party ||= result.act2Pcs.map(pc => pc.name.split(" ")[0]).join(", ") + (reinforcement ? " + renfort" : "");
    for (const stats of [result.act2Stats, result.act3Stats]) {
      assert.deepEqual(stats.errors ?? [], [], JSON.stringify({ seed, party, reinforcement, errors: stats.errors }));
    }
    summary.bridgeWins += result.act2 === "victory";
    summary.finaleWins += result.act3 === "victory";
    summary.timeouts += result.act3 === "timeout";
    summary.rounds += result.act3Stats.rounds;
    summary.warnings += warnings.length;
  }
  summary.rounds = +(summary.rounds / runs).toFixed(2);
  results.push(summary);
}
console.log(`${runs} seeds per group, ${results.length * runs} adventures. Rounds are the mean for Act III.`);
console.table(results);

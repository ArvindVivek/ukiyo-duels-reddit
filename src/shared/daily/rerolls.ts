// Days whose fallback rival fell outside FAIR_BAND for a typical player in the balance sim, and the
// reroll index that brought them back inside (seed `ukiyo-daily:<date>:r<k>`). Written from the
// output of `npm run sim` (tests/sim/daily.sim.ts); see docs/BALANCE.md. Frozen once a day is live.
export const DAY_REROLLS: Readonly<Record<string, number>> = {};

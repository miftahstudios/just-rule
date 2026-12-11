import { pathToFileURL } from 'node:url';
// Balance check: every house played by the computer in two styles, in both modes.
// Run: node tools/balance.mjs   (add --quiet for the pass/fail lines only)
import * as S from '../src/state.js';
import { runAIPhase } from '../src/ai.js';
import { HOUSE_BY_ID, HOUSE_LIST } from '../data/houses.js';

const STYLES = { careful: 'safa', bold: 'barq', steward: 'sahil' };
const quiet = process.argv.includes('--quiet');

export function play(houseId, mode, styleHouse, maxSeasons = 200) {
  const st = S.createState(houseId, mode);
  st.autoplay = true;
  const profile = HOUSE_BY_ID[styleHouse].temperament;
  let g = 0;
  while (st.phase === 'playing' && g < maxSeasons) {
    const r = S.makeReport(st);
    runAIPhase(st, r, profile);
    let e = S.checkEnd(st);
    if (!e) { S.resolveSeason(st, r); e = S.checkEnd(st, { seasonOver: true }); }
    st.seasonIndex += 1; st.stats.seasons += 1; g += 1;
    if (e) break;
  }
  return { st, seasons: g, sum: S.summary(st) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
const problems = [];
const wins = {};
for (const mode of ['arcade', 'long']) {
  if (!quiet) console.log(`\n== ${mode}`);
  for (const h of HOUSE_LIST) {
    const row = [];
    let anyWin = false;
    for (const [style, sh] of Object.entries(STYLES)) {
      const { st, seasons, sum } = play(h.id, mode, sh);
      if (st.phase === 'won') { anyWin = true; wins[h.id] = (wins[h.id] || 0) + 1; }
      if (style === 'careful' && st.phase === 'lost' && seasons < 12 && !st.timeUp) problems.push(`${h.id} ${mode}: careful play lost in ${seasons} seasons`);
      row.push(`${style}: ${st.phase}${st.timeUp ? ` (place ${sum.place ?? '-'})` : ''} ${seasons}s ${sum.provinces}p score ${sum.score.total}${sum.joined ? ` joined ${sum.joined}` : ''}`);
    }
    if (!anyWin) problems.push(`${h.id} ${mode}: no style wins`);
    if (!quiet) console.log(h.id.padEnd(6), row.join(' | '));
  }
}
for (const h of HOUSE_LIST) {
  const w = wins[h.id] || 0;
  const label = w >= 5 ? 'Easy' : w >= 3 ? 'Medium' : 'Hard';
  if (label !== h.difficulty) problems.push(`${h.id}: labelled ${h.difficulty}, measured ${label} (${w} of 6)`);
}
console.log(problems.length ? `\nProblems:\n- ${problems.join('\n- ')}` : '\nAll houses can win, none falls in the first 3 years with careful play, and difficulty labels match.');
if (problems.length) process.exitCode = 1;
}

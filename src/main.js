// Just Rule — app controller.
import {
  createState, serialize, deserialize, provinceOf, seasonOf, yearOf, makeReport, checkEnd,
  resolveSeason, launchMarch, computeBattle, totals, staticProvince, setAllied, keepGoverning,
  orderIrrigate, orderRecruit, orderSetTax, orderGift, orderAlliance, maxAttackTroops,
  checkMarch, checkIrrigate, checkRecruit, recruitCost, PROVINCES, PROVINCE_BY_ID, HOUSE_BY_ID, GAME, ECONOMY,
} from './state.js';
import { runAIPhase } from './ai.js';
import {
  mountRender, render, drawScene, showSeasonBanner, toast, updateForecastNumbers, view, addEffect, GOALS,
} from './render.js';
import { bindInput } from './input.js';
import { sfx, isMuted, setMuted, initAudio } from './audio.js';

const app = {
  screen: 'title',
  state: null,
  pick: 'sahil',
  mode: 'arcade',
  goals: {},
  hoverAt: null,
  hasSave: false,
  selected: null,
  hover: null,
  march: null,
  targets: [],
  report: null,
  tutorialVisible: false,
  modal: null,
  forecast: null,
  end: null,
  pendingEnd: null,
  proposalResolver: null,
  menuOpen: false,
  busy: false,
  sheetOpen: false,
  muted: isMuted(),
};

app.render = () => render(app);
app.handle = (act, data) => handle(act, data || {});

// ------------------------------------------------------------------ storage
function hasSave() {
  try { return !!localStorage.getItem(GAME.saveKey); } catch { return false; }
}
function readSave() {
  try {
    const raw = localStorage.getItem(GAME.saveKey);
    return raw ? deserialize(raw) : null;
  } catch { return null; }
}
function save(st) {
  try { localStorage.setItem(GAME.saveKey, serialize(st)); app.hasSave = true; } catch { /* ignore */ }
}
function tutorialSeen() {
  try { return localStorage.getItem(GAME.tutorialKey) === '1'; } catch { return false; }
}
function noRemind() {
  try { return localStorage.getItem(GAME.remindKey) === '1'; } catch { return false; }
}
function markTutorialSeen() {
  try { localStorage.setItem(GAME.tutorialKey, '1'); } catch { /* ignore */ }
}

// ------------------------------------------------------------------ campaign lifecycle
function startNew(houseId, mode = app.mode) {
  const st = createState(houseId, mode);
  app.goals = {};
  app.mode = st.mode;
  app.state = st;
  app.screen = 'game';
  app.pick = houseId;
  app.selected = HOUSE_BY_ID[houseId].home;
  app.hover = null;
  app.march = null;
  app.targets = [];
  app.report = null;
  app.modal = null;
  app.forecast = null;
  app.end = null;
  app.pendingEnd = null;
  app.busy = false;
  app.menuOpen = false;
  app.sheetOpen = false;
  app.tutorialVisible = !tutorialSeen();
  save(st);
  sfx.start();
  showSeasonBanner(st);
  render(app);
}

function loadGameState(st) {
  app.state = st;
  app.goals = (st.tutorial && st.tutorial.goals) || {};
  app.mode = st.mode;
  app.screen = 'game';
  app.pick = st.playerHouse;
  const mine = st.provinces.find((p) => p.owner === st.playerHouse);
  app.selected = mine ? mine.id : null;
  app.hover = null;
  app.march = null;
  app.targets = [];
  app.report = null;
  app.modal = null;
  app.forecast = null;
  app.pendingEnd = null;
  app.busy = false;
  app.menuOpen = false;
  app.sheetOpen = false;
  app.tutorialVisible = !tutorialSeen() && !(st.tutorial && st.tutorial.done);
  app.end = st.phase === 'won' ? 'won' : st.phase === 'lost' ? 'lost' : null;
  render(app);
}

// ------------------------------------------------------------------ selection / orders
app.onProvinceClick = (id) => {
  if (!app.state || app.busy || app.modal) return;
  if (app.march) {
    if (id === app.march.fromId) { app.handle('cancelMarch'); return; }
    if (!app.targets.includes(id)) { toast('That province does not border your army.', true); sfx.error(); return; }
    openForecast(app.march.fromId, id);
    return;
  }
  selectProvince(id);
};

function selectProvince(id) {
  app.selected = id;
  if (window.innerWidth < 980) app.sheetOpen = true;
  sfx.select();
  render(app);
}

app.clearSelection = () => {
  if (app.busy) return;
  app.selected = null;
  render(app);
};

// Keyboard: step to the nearest province in that direction (or between march targets).
function moveSelection(dir) {
  if (!app.state || app.busy || app.modal || app.end) return;
  const pool = app.march ? app.targets : PROVINCES.map((p) => p.id);
  const fromId = (app.march && app.keyTarget) || (app.march ? app.march.fromId : app.selected) || HOUSE_BY_ID[app.state.playerHouse].home;
  const [fx, fy] = PROVINCE_BY_ID[fromId].capital;
  let best = null;
  for (const id of pool) {
    if (id === fromId) continue;
    const [x, y] = PROVINCE_BY_ID[id].capital;
    const dx = x - fx; const dy = y - fy;
    const along = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
    const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 8) continue;
    const cost = along + across * 2;
    if (!best || cost < best.cost) best = { id, cost };
  }
  if (!best) return;
  if (app.march) { app.keyTarget = best.id; app.hover = best.id; app.hoverAt = null; }
  else selectProvince(best.id);
  render(app);
}

function beginMarch() {
  const st = app.state;
  if (!st || !app.selected) return;
  const check = checkMarch(st, app.selected);
  if (!check.ok) { toast(check.reason, true); sfx.error(); return; }
  app.march = { fromId: app.selected };
  app.keyTarget = null;
  app.targets = staticProvince(app.selected).neighbours.slice();
  app.sheetOpen = false;
  toast(`Choose a neighbour of ${staticProvince(app.selected).name}.`);
  render(app);
}

function openForecast(fromId, toId) {
  const st = app.state;
  const to = provinceOf(st, toId);
  const max = maxAttackTroops(st, fromId);
  if (max < 1) { toast('You must keep 10 soldiers at home.', true); sfx.error(); return; }
  const friendly = to.owner === st.playerHouse;
  if (!friendly && seasonOf(st) === 'Winter') { toast('No one may attack in Winter. Wait for Spring.', true); sfx.error(); return; }
  app.forecast = { fromId, toId, troops: max, kind: friendly ? 'move' : 'attack' };
  app.modal = { type: 'forecast' };
  app.sheetOpen = false;
  goalDone('forecast');
  render(app);
}

function confirmAttack() {
  const f = app.forecast;
  if (!f || !app.state) return;
  const res = launchMarch(app.state, f.fromId, f.toId, f.troops);
  if (!res.ok) { toast(res.reason, true); sfx.error(); return; }
  app.forecast = null;
  app.modal = res.battle ? { type: 'battle', battle: res.battle } : null;
  app.march = null;
  app.targets = [];
  app.selected = f.toId;
  const colour = HOUSE_BY_ID[app.state.playerHouse].color;
  addEffect({ kind: 'march', from: f.fromId, to: f.toId, color: colour });
  if (res.battle) {
    if (res.battle.attackerWins) addEffect({ kind: 'flash', id: f.toId, color: colour, dur: 1400 });
    sfx.battle();
    if (res.brokeAlliance) toast('You broke your promise to an ally.', true);
    const ended = checkEnd(app.state);
    if (ended) app.pendingEnd = ended;
  } else {
    sfx.order();
    toast(res.message);
  }
  render(app);
}

function finishTutorial() {
  app.tutorialVisible = false;
  if (app.state) app.state.tutorial.done = true;
  markTutorialSeen();
  render(app);
}
// Ticks one goal of the first-year guide; the guide closes itself once all are done.
function goalDone(key) {
  if (!app.state || app.goals[key]) return;
  app.goals[key] = true;
  if (app.state.tutorial) app.state.tutorial.goals = app.goals;
  if (app.tutorialVisible && GOALS.every((g) => app.goals[g.key])) {
    toast('Well done! You know how to rule. Good luck!');
    finishTutorial();
  }
}

// What the player could still do this season. Shown once before a season ends.
function unusedOrders(st) {
  const items = [];
  const mine = st.provinces.filter((p) => p.owner === st.playerHouse);
  const dig = mine.filter((p) => checkIrrigate(st, p.id).ok);
  if (dig.length) {
    const names = dig.slice(0, 3).map((p) => PROVINCE_BY_ID[p.id].name).join(', ');
    items.push(`Irrigate ${names}${dig.length > 3 ? ' and more' : ''} (${ECONOMY.irrigationCost} gold each, once a year).`);
  }
  if (seasonOf(st) === 'Spring' && mine.some((p) => checkRecruit(st, p.id).ok)) {
    items.push(`Recruit soldiers while they cost less (${recruitCost(st)} gold for ${ECONOMY.recruitTroops} in Spring).`);
  }
  return items;
}

function askEndSeason() {
  const st = app.state;
  if (!st || app.busy || app.screen !== 'game' || app.modal || app.end) return;
  if (st.phase !== 'playing' && st.phase !== 'endless') return;
  const items = st.autoplay || noRemind() ? [] : unusedOrders(st);
  if (items.length) {
    app.modal = { type: 'endCheck', items };
    render(app);
    return;
  }
  endSeason();
}

// ------------------------------------------------------------------ season loop
function playProposal(prop) {
  return new Promise((resolve) => {
    app.proposalResolver = resolve;
    app.modal = { type: 'proposal', proposals: [prop] };
    render(app);
  });
}
function answerProposal(ok) {
  const resolve = app.proposalResolver;
  app.proposalResolver = null;
  app.modal = null;
  render(app);
  if (resolve) resolve(ok);
}

async function endSeason() {
  const st = app.state;
  if (!st || app.busy || app.screen !== 'game') return;
  if (st.phase !== 'playing' && st.phase !== 'endless') return;
  app.busy = true;
  app.menuOpen = false;
  app.sheetOpen = false;
  app.report = null;
  app.march = null;
  app.targets = [];
  app.modal = null;
  render(app);

  const before = Object.fromEntries(st.provinces.map((p) => [p.id, p.owner]));
  const report = makeReport(st);
  report.playerLine = st.playerActions.slice();
  st.playerActions = [];
  runAIPhase(st, report);
  let ended = checkEnd(st);

  for (const prop of report.proposals) {
    if (!st.houses[prop.houseId] || !st.houses[prop.houseId].alive) continue;
    const accepted = await playProposal(prop);
    if (accepted) {
      setAllied(st, st.playerHouse, prop.houseId, true);
      sfx.alliance();
    }
  }

  if (!ended) {
    resolveSeason(st, report);
    ended = checkEnd(st, { seasonOver: true });
  }
  goalDone('endSeason');
  if (report.season === 'Autumn') goalDone('harvest');
  for (const p of st.provinces) {
    if (p.owner !== before[p.id]) addEffect({ kind: 'flash', id: p.id, color: p.owner ? HOUSE_BY_ID[p.owner].color : '#b9a888', dur: 1600 });
  }
  if (report.season === 'Autumn') {
    const eco = report.economy.find((x) => x.houseId === st.playerHouse);
    const home = st.provinces.find((p) => p.owner === st.playerHouse);
    if (eco && home) addEffect({ kind: 'flash', id: home.id, color: '#d0a33a', dur: 1800, text: `+${eco.harvest} food` });
  }
  if (report.joins.length) toast(`${report.joins.map((j) => PROVINCE_BY_ID[j.provinceId].name).join(' and ')} joined you in peace!`);

  st.seasonIndex += 1;
  st.stats.seasons += 1;
  st.lastReport = report;
  app.busy = false;
  app.modal = null;
  if (app.selected && !provinceOf(st, app.selected)) app.selected = null;

  if (ended === 'won' || ended === 'lost') {
    app.end = ended;
    app.report = null;
    if (ended === 'won') sfx.win(); else sfx.lose();
  } else {
    app.report = report;
    sfx.season();
    showSeasonBanner(st);
  }
  save(st);
  render(app);
}

// ------------------------------------------------------------------ actions
function handle(act, data) {
  const st = app.state;
  switch (act) {
    case 'pickHouse':
      app.pick = data.house;
      sfx.click();
      render(app);
      break;
    case 'pickMode':
      app.mode = data.mode;
      sfx.click();
      render(app);
      break;
    case 'openHelp':
      app.menuOpen = false;
      app.modal = { type: 'help' };
      render(app);
      break;
    case 'closeHelp':
      app.modal = null;
      render(app);
      break;
    case 'endSeasonNow': {
      const box = document.getElementById('no-remind');
      if (box && box.checked) { try { localStorage.setItem(GAME.remindKey, '1'); } catch { /* ignore */ } }
      app.modal = null;
      endSeason();
      break;
    }
    case 'moveSelection':
      moveSelection(data.dir);
      break;
    case 'pickTarget':
      if (app.march && app.keyTarget) openForecast(app.march.fromId, app.keyTarget);
      break;
    case 'beginCampaign':
      if (hasSave()) { app.modal = { type: 'confirmNew' }; render(app); }
      else startNew(app.pick);
      break;
    case 'continueCampaign': {
      const st2 = readSave();
      if (!st2) { toast('No saved game found.', true); app.hasSave = false; render(app); return; }
      sfx.start();
      loadGameState(st2);
      break;
    }
    case 'confirmNewCampaign':
      try { localStorage.removeItem(GAME.saveKey); } catch { /* ignore */ }
      app.hasSave = false;
      startNew(app.pick);
      break;
    case 'setTax': {
      if (!st) return;
      const r = orderSetTax(st, data.tax);
      if (!r.ok) { toast(r.reason, true); sfx.error(); return; }
      sfx.order();
      toast(r.message);
      render(app);
      break;
    }
    case 'irrigate': {
      const r = orderIrrigate(st, app.selected);
      if (!r.ok) { toast(r.reason, true); sfx.error(); return; }
      sfx.order();
      toast(r.message);
      goalDone('irrigate');
      render(app);
      break;
    }
    case 'recruit': {
      const r = orderRecruit(st, app.selected);
      if (!r.ok) { toast(r.reason, true); sfx.error(); return; }
      sfx.order();
      toast(r.message);
      goalDone('recruit');
      render(app);
      break;
    }
    case 'march':
      beginMarch();
      break;
    case 'cancelMarch':
      app.march = null;
      app.targets = [];
      render(app);
      break;
    case 'confirmAttack':
      confirmAttack();
      break;
    case 'cancelModal':
      if (app.busy) return;
      app.modal = null;
      app.forecast = null;
      app.march = null;
      app.targets = [];
      render(app);
      break;
    case 'dismissBattle':
      app.modal = null;
      app.forecast = null;
      if (app.pendingEnd) {
        app.end = app.pendingEnd;
        app.pendingEnd = null;
        app.report = null;
        if (app.end === 'won') sfx.win(); else if (app.end === 'lost') sfx.lose();
        if (st) save(st);
      }
      render(app);
      break;
    case 'gift': {
      if (!st) return;
      const r = orderGift(st, data.house);
      if (!r.ok) { toast(r.reason, true); sfx.error(); return; }
      sfx.coin();
      toast(r.message);
      render(app);
      break;
    }
    case 'alliance': {
      if (!st) return;
      const r = orderAlliance(st, data.house);
      if (!r.ok) { toast(r.reason, true); sfx.error(); return; }
      sfx.alliance();
      toast(r.message);
      render(app);
      break;
    }
    case 'acceptProposal':
      answerProposal(true);
      break;
    case 'declineProposal':
      answerProposal(false);
      break;
    case 'dismissReport':
      app.report = null;
      render(app);
      break;
    case 'tutorialClose':
      finishTutorial();
      break;
    case 'endSeason':
      askEndSeason();
      break;
    case 'openDiplomacy': {
      app.menuOpen = false;
      app.sheetOpen = true;
      render(app);
      const el = document.getElementById('diplomacy-panel');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      break;
    }
    case 'toggleSheet':
      app.sheetOpen = !app.sheetOpen;
      render(app);
      break;
    case 'closeSheet':
      app.sheetOpen = false;
      render(app);
      break;
    case 'toggleMenu':
      app.menuOpen = !app.menuOpen;
      render(app);
      break;
    case 'toggleSound':
      setMuted(!isMuted());
      app.muted = isMuted();
      app.menuOpen = false;
      toast(app.muted ? 'Sound off.' : 'Sound on.');
      render(app);
      break;
    case 'toggleAutoplay':
      if (!st) return;
      st.autoplay = !st.autoplay;
      app.menuOpen = false;
      toast(st.autoplay ? 'Auto-play on: the computer rules your house each season. You can still give orders.' : 'Auto-play off.');
      render(app);
      break;
    case 'keepGoverning':
      if (!st) return;
      keepGoverning(st);
      app.end = null;
      app.report = null;
      save(st);
      toast('Keep ruling as long as you like.');
      sfx.order();
      render(app);
      break;
    case 'ruleAgain':
      startNew(app.state ? app.state.playerHouse : app.pick, app.state ? app.state.mode : app.mode);
      break;
    case 'toTitle':
      app.screen = 'title';
      app.state = null;
      app.selected = null;
      app.report = null;
      app.modal = null;
      app.end = null;
      app.menuOpen = false;
      app.march = null;
      app.targets = [];
      app.hasSave = hasSave();
      render(app);
      break;
    case 'escape':
      if (app.modal && !app.busy) {
        app.modal = null;
        app.forecast = null;
        app.march = null;
        app.targets = [];
        render(app);
      } else if (app.report && !app.busy) {
        app.report = null;
        render(app);
      }
      break;
    default:
      break;
  }
}

// ------------------------------------------------------------------ debug / test API
function simulate(houseId, maxSeasons = 200, profileHouse = 'safa', mode = 'arcade') {
  const st = createState(houseId, mode);
  st.autoplay = true;
  const profile = profileHouse ? HOUSE_BY_ID[profileHouse].temperament : null;
  let guard = 0;
  while (st.phase === 'playing' && guard < maxSeasons) {
    const report = makeReport(st);
    runAIPhase(st, report, profile);
    let ended = checkEnd(st);
    if (!ended) { resolveSeason(st, report); ended = checkEnd(st, { seasonOver: true }); }
    st.seasonIndex += 1;
    st.stats.seasons += 1;
    guard += 1;
    if (ended) break;
  }
  return st;
}

function provincePoint(id) {
  const rect = view.canvas.getBoundingClientRect();
  const cap = PROVINCE_BY_ID[id].capital;
  return { x: rect.left + view.ox + cap[0] * view.scale, y: rect.top + view.oy + cap[1] * view.scale };
}

window.JustRule = {
  get app() { return app; },
  get state() { return app.state; },
  createState, makeReport, runAIPhase, resolveSeason, checkEnd, launchMarch, computeBattle,
  totals, provinceOf, staticProvince, serialize, deserialize, maxAttackTroops,
  seasonOf, yearOf, PROVINCES, HOUSE_BY_ID, view, provincePoint, simulate,
  newGame(houseId) { startNew(houseId); return app.state; },
  loadState(st) { loadGameState(st); return app.state; },
  endSeason: () => endSeason(), askEndSeason, unusedOrders, goalDone,
  select: (id) => selectProvince(id),
  beginMarch,
};

// ------------------------------------------------------------------ boot
mountRender();
bindInput(app);
app.hasSave = hasSave();
app.muted = isMuted();
render(app);

function frame(ts) {
  drawScene(app, ts);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

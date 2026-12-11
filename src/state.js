// Just Rule — game state and rules. Pure, deterministic logic: no dice, no clocks.
import { PROVINCES, PROVINCE_BY_ID } from '../data/provinces.js';
import {
  SEASONS,
  START,
  TERRAIN,
  LOYALTY,
  ECONOMY,
  BATTLE,
  DIPLOMACY,
  GAME,
  GRADES,
  GOODWILL,
  MODES,
  SCORE,
} from '../data/balance.js';
import { HOUSE_BY_ID, HOUSE_LIST } from '../data/houses.js';

const INDEX = Object.fromEntries(PROVINCES.map((p, i) => [p.id, i]));
const SEASON_COUNT = SEASONS.length;

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const floorLoss = (x) => Math.floor(x + 1e-9);
const money = (n) => Math.round(n * 10) / 10;

// ------------------------------------------------------------------ lookups
export function seasonOf(state) { return SEASONS[state.seasonIndex % SEASON_COUNT]; }
export function yearOf(state) { return Math.floor(state.seasonIndex / SEASON_COUNT) + 1; }
export function seasonLabel(state) { return `${seasonOf(state)} · Year ${yearOf(state)}`; }
export function provinceOf(state, id) { return state.provinces[INDEX[id]] || null; }
export function staticProvince(id) { return PROVINCE_BY_ID[id]; }
export function houseInfo(id) { return HOUSE_BY_ID[id] || null; }
export function houseState(state, id) { return state.houses[id] || null; }
export function playerHouse(state) { return state.playerHouse; }
export function aliveHouses(state) { return HOUSE_LIST.filter((h) => state.houses[h.id] && state.houses[h.id].alive); }

export function provincesOf(state, houseId) {
  return state.provinces.filter((p) => p.owner === houseId);
}
export function countsOf(state, houseId) {
  const own = provincesOf(state, houseId);
  return {
    provinces: own.length,
    population: own.reduce((s, p) => s + p.population, 0),
    troops: own.reduce((s, p) => s + p.troops, 0),
    irrigation: own.reduce((s, p) => s + p.irrigation, 0),
  };
}
export function totals(state, houseId) {
  const h = state.houses[houseId];
  const c = countsOf(state, houseId);
  const own = provincesOf(state, houseId);
  return {
    ...c,
    gold: h ? Math.round(h.gold) : 0,
    food: h ? Math.round(h.food) : 0,
    loyaltyAvg: own.length ? Math.round(own.reduce((s, p) => s + p.loyalty, 0) / own.length) : 0,
  };
}

// ------------------------------------------------------------------ relations
export function pairKey(a, b) { return a < b ? `${a}|${b}` : `${b}|${a}`; }
export function getRelation(state, a, b) {
  if (!a || !b || a === b) return 0;
  return state.relations[pairKey(a, b)] ?? 0;
}
export function setRelation(state, a, b, value) {
  if (!a || !b || a === b) return;
  state.relations[pairKey(a, b)] = clamp(value, DIPLOMACY.min, DIPLOMACY.max);
}
export function addRelation(state, a, b, delta) { setRelation(state, a, b, getRelation(state, a, b) + delta); }
export function isAllied(state, a, b) {
  if (!a || !b || a === b) return false;
  return !!state.alliances[pairKey(a, b)];
}
export function setAllied(state, a, b, on) {
  if (!a || !b || a === b) return;
  if (on) state.alliances[pairKey(a, b)] = true;
  else delete state.alliances[pairKey(a, b)];
}

// ------------------------------------------------------------------ create
export function createState(playerHouseId, mode = 'arcade') {
  const homes = Object.fromEntries(HOUSE_LIST.map((h) => [h.home, h.id]));
  const provinces = PROVINCES.map((p) => {
    const owner = homes[p.id] || null;
    const bonus = owner === playerHouseId ? (HOUSE_BY_ID[owner].start || {}) : {};
    return {
      id: p.id,
      owner,
      population: owner ? START.homePopulation : START.neutralPopulation,
      troops: owner ? START.homeTroops + (bonus.troops || 0) : START.neutralTroops,
      irrigation: owner ? START.homeIrrigation : START.neutralIrrigation,
      loyalty: owner ? START.homeLoyalty : START.neutralLoyalty,
      conqueredSeason: null,
      lastIrrigatedYear: 0,
      goodwill: 0,
    };
  });
  const houses = {};
  for (const h of HOUSE_LIST) {
    houses[h.id] = {
      id: h.id,
      gold: START.gold + ((h.id === playerHouseId && h.start && h.start.gold) || 0),
      food: START.food + ((h.id === playerHouseId && h.start && h.start.food) || 0),
      tax: h.id === playerHouseId ? START.tax : h.temperament.tax,
      alive: true,
    };
  }
  const relations = {};
  for (let i = 0; i < HOUSE_LIST.length; i++) {
    for (let j = i + 1; j < HOUSE_LIST.length; j++) {
      relations[pairKey(HOUSE_LIST[i].id, HOUSE_LIST[j].id)] = START.relation;
    }
  }
  return {
    version: GAME.saveVersion,
    phase: 'playing',
    mode: MODES[mode] ? mode : 'arcade',
    playerHouse: playerHouseId,
    seasonIndex: 0,
    battleCount: 0,
    provinces,
    houses,
    relations,
    alliances: {},
    proposalSeason: {},
    stats: freshStats(),
    autoplay: false,
    tutorial: { step: 0, done: false },
    playerActions: [],
    lastReport: null,
  };
}

export function freshStats() {
  return {
    battles: 0, wins: 0, seasons: 0, conquests: 0, lostProvinces: 0, defections: 0,
    attacks: 0, joined: 0, winters: 0, hungryWinters: 0, loyaltySum: 0, loyaltySamples: 0,
  };
}

// ------------------------------------------------------------------ loyalty
export function conquestPenalty(state, p) {
  if (p.conqueredSeason == null) return 0;
  return state.seasonIndex - p.conqueredSeason <= LOYALTY.conquestSeasons ? LOYALTY.conquestPenalty : 0;
}
export function foodSecurityMod(food, population) {
  if (population <= 0) return 0;
  const ratio = food / population;
  if (ratio >= LOYALTY.foodSecurityStrongRatio) return LOYALTY.foodSecurityStrong;
  if (ratio >= LOYALTY.foodSecurityMidRatio) return LOYALTY.foodSecurityMid;
  return LOYALTY.foodSecurityNone;
}
export function loyaltyFactors(state, pid) {
  const p = provinceOf(state, pid);
  if (!p || !p.owner) return [];
  const h = state.houses[p.owner];
  const counts = countsOf(state, p.owner);
  const factors = [
    { key: 'tax', label: `Tax rate — ${ECONOMY.tax[h.tax].label}`, value: ECONOMY.tax[h.tax].loyalty },
    {
      key: 'food',
      label: `Food security — ${Math.round(h.food)} food for ${counts.population} people`,
      value: foodSecurityMod(h.food, counts.population),
    },
    { key: 'irrigation', label: `Irrigation — level ${p.irrigation}`, value: p.irrigation * LOYALTY.irrigationBonusPerLevel },
  ];
  if (conquestPenalty(state, p) !== 0) {
    const left = Math.max(0, LOYALTY.conquestSeasons - (state.seasonIndex - p.conqueredSeason));
    const leftText = left > 0 ? `${left} season${left === 1 ? '' : 's'} left` : 'applied this Autumn';
    factors.push({ key: 'conquest', label: `Recent conquest — ${leftText}`, value: LOYALTY.conquestPenalty });
  }
  return factors;
}
export function loyaltyDelta(state, pid) {
  return loyaltyFactors(state, pid).reduce((s, f) => s + f.value, 0);
}
export function loyaltyPreview(state, pid) {
  const p = provinceOf(state, pid);
  if (!p || !p.owner) return null;
  return clamp(Math.round(p.loyalty + loyaltyDelta(state, pid)), 0, LOYALTY.max);
}

// ------------------------------------------------------------------ battle maths
export function defenderBonus(terrain) { return TERRAIN[terrain].defence; }
export function attackerSeasonModifier(season) {
  return season === 'Autumn' ? BATTLE.attackerAutumnModifier : BATTLE.attackerDefaultModifier;
}
export function computeBattle({ attackerTroops, defenderTroops, terrain, season }) {
  const attackModifier = attackerSeasonModifier(season);
  const defence = defenderBonus(terrain);
  const attackerStrength = attackerTroops * attackModifier;
  const defenderStrength = defenderTroops * (1 + defence);
  const attackerWins = attackerStrength > defenderStrength;
  const winnerIsAttacker = attackerWins;
  const winnerTroops = winnerIsAttacker ? attackerTroops : defenderTroops;
  const loserTroops = winnerIsAttacker ? defenderTroops : attackerTroops;
  const winnerStrength = winnerIsAttacker ? attackerStrength : defenderStrength;
  const loserStrength = winnerIsAttacker ? defenderStrength : attackerStrength;
  const winnerLosses = winnerStrength > 0 ? floorLoss(winnerTroops * BATTLE.winnerLossRate * (loserStrength / winnerStrength)) : 0;
  const loserLosses = floorLoss(loserTroops * BATTLE.loserLossRate);
  return {
    attackerTroops,
    defenderTroops,
    terrain,
    season,
    attackModifier,
    defence,
    attackerStrength,
    defenderStrength,
    attackerWins,
    defenderHeld: !attackerWins,
    winnerIsAttacker,
    winnerTroops,
    loserTroops,
    winnerStrength,
    loserStrength,
    winnerLosses,
    loserLosses,
    equal: Math.abs(attackerStrength - defenderStrength) < 1e-9,
  };
}

export function marchFoodCost(troops, season) {
  return troops * ECONOMY.marchFoodPerTroop * (ECONOMY.marchFoodBySeason[season] ?? 1);
}

// ------------------------------------------------------------------ validation
export function checkIrrigate(state, pid) {
  const p = provinceOf(state, pid);
  if (!p) return { ok: false, reason: 'No such province.' };
  if (p.owner !== state.playerHouse) return { ok: false, reason: 'You do not hold this province.' };
  if (p.irrigation >= ECONOMY.irrigationMax) return { ok: false, reason: 'The water channels here are complete.' };
  if (p.lastIrrigatedYear === yearOf(state)) return { ok: false, reason: 'This province was irrigated already this year.' };
  const h = state.houses[state.playerHouse];
  if (h.gold < ECONOMY.irrigationCost) return { ok: false, reason: `Needs ${ECONOMY.irrigationCost} gold.` };
  return { ok: true };
}
export function recruitCost(state) {
  const base = ECONOMY.recruitCost;
  return seasonOf(state) === 'Spring' ? Math.round(base * ECONOMY.recruitSpringMultiplier) : base;
}
export function checkRecruit(state, pid) {
  const p = provinceOf(state, pid);
  if (!p) return { ok: false, reason: 'No such province.' };
  if (p.owner !== state.playerHouse) return { ok: false, reason: 'You do not hold this province.' };
  const h = state.houses[state.playerHouse];
  if (h.gold < recruitCost(state)) return { ok: false, reason: `Needs ${recruitCost(state)} gold.` };
  if (h.food < ECONOMY.recruitFoodMin) return { ok: false, reason: `Needs ${ECONOMY.recruitFoodMin} food in store.` };
  if (p.troops + ECONOMY.recruitTroops > p.population) return { ok: false, reason: 'This province has no more people to recruit.' };
  return { ok: true };
}
export function checkMarch(state, pid) {
  const p = provinceOf(state, pid);
  if (!p) return { ok: false, reason: 'No such province.' };
  if (p.owner !== state.playerHouse) return { ok: false, reason: 'You do not hold this province.' };
  if (p.troops <= ECONOMY.leaveBehind) return { ok: false, reason: `You must keep ${ECONOMY.leaveBehind} troops behind.` };
  return { ok: true };
}
export function maxAttackTroops(state, pid) {
  const p = provinceOf(state, pid);
  return p ? Math.max(0, p.troops - ECONOMY.leaveBehind) : 0;
}

// ------------------------------------------------------------------ player orders
export function orderIrrigate(state, pid) {
  const check = checkIrrigate(state, pid);
  if (!check.ok) return check;
  const p = provinceOf(state, pid);
  const h = state.houses[state.playerHouse];
  h.gold -= ECONOMY.irrigationCost;
  p.irrigation += 1;
  p.lastIrrigatedYear = yearOf(state);
  state.playerActions.push(`irrigated ${staticProvince(pid).name}`);
  return { ok: true, message: `Irrigated ${staticProvince(pid).name} to level ${p.irrigation}.` };
}

export function orderRecruit(state, pid) {
  const check = checkRecruit(state, pid);
  if (!check.ok) return check;
  const p = provinceOf(state, pid);
  const h = state.houses[state.playerHouse];
  h.gold -= recruitCost(state);
  p.troops += ECONOMY.recruitTroops;
  state.playerActions.push(`recruited ${ECONOMY.recruitTroops} troops in ${staticProvince(pid).name}`);
  return { ok: true, message: `Recruited ${ECONOMY.recruitTroops} troops in ${staticProvince(pid).name}.` };
}

export function orderSetTax(state, rateKey) {
  if (!ECONOMY.tax[rateKey]) return { ok: false, reason: 'Unknown tax rate.' };
  state.houses[state.playerHouse].tax = rateKey;
  state.playerActions.push(`set tax to ${ECONOMY.tax[rateKey].label}`);
  return { ok: true, message: `Tax set to ${ECONOMY.tax[rateKey].label}.` };
}

export function orderGift(state, targetId) {
  const h = state.houses[state.playerHouse];
  if (!state.houses[targetId] || !state.houses[targetId].alive) return { ok: false, reason: 'That house is gone.' };
  if (targetId === state.playerHouse) return { ok: false, reason: 'You cannot gift yourself.' };
  if (h.gold < DIPLOMACY.giftCost) return { ok: false, reason: `Needs ${DIPLOMACY.giftCost} gold.` };
  if (getRelation(state, state.playerHouse, targetId) >= DIPLOMACY.max) return { ok: false, reason: 'They already like you as much as they can.' };
  h.gold -= DIPLOMACY.giftCost;
  addRelation(state, state.playerHouse, targetId, DIPLOMACY.giftRelation);
  state.playerActions.push(`sent a gift to ${HOUSE_BY_ID[targetId].name}`);
  return { ok: true, message: `Gift sent to ${HOUSE_BY_ID[targetId].name}. Relation +${DIPLOMACY.giftRelation}.` };
}

export function orderAlliance(state, targetId) {
  if (!state.houses[targetId] || !state.houses[targetId].alive) return { ok: false, reason: 'That house is gone.' };
  if (targetId === state.playerHouse) return { ok: false, reason: 'You cannot ally with yourself.' };
  if (isAllied(state, state.playerHouse, targetId)) return { ok: true, message: 'You are already allied.' };
  const rel = getRelation(state, state.playerHouse, targetId);
  if (rel < DIPLOMACY.allianceThreshold) {
    return { ok: false, reason: `They will not agree below +${DIPLOMACY.allianceThreshold} relation (now ${rel >= 0 ? '+' : ''}${rel}).` };
  }
  setAllied(state, state.playerHouse, targetId, true);
  state.playerActions.push(`became allies with ${HOUSE_BY_ID[targetId].name}`);
  return { ok: true, message: `You are now allies with ${HOUSE_BY_ID[targetId].name}.` };
}

// March or attack. House-agnostic: the AI uses this too.
export function launchMarch(state, fromId, toId, troops) {
  const from = provinceOf(state, fromId);
  const to = provinceOf(state, toId);
  if (!from || !to) return { ok: false, reason: 'No such province.' };
  if (!from.owner) return { ok: false, reason: 'No house holds that province.' };
  const actor = from.owner;
  const season = seasonOf(state);
  if (!staticProvince(fromId).neighbours.includes(toId)) return { ok: false, reason: 'That province does not border this one.' };
  troops = Math.floor(troops);
  if (!Number.isFinite(troops) || troops < 1) return { ok: false, reason: 'Choose at least one troop.' };
  if (troops > from.troops - ECONOMY.leaveBehind) {
    return { ok: false, reason: `You must leave at least ${ECONOMY.leaveBehind} troops behind.` };
  }
  const attacking = to.owner !== actor;
  if (attacking && season === 'Winter') return { ok: false, reason: 'No one may attack in Winter.' };
  const foodCost = marchFoodCost(troops, season);
  const note = (text) => { if (actor === state.playerHouse && !state.autoplay) state.playerActions.push(text); };
  const hs = state.houses[actor];
  if (foodCost > hs.food + 1e-9) return { ok: false, reason: `Not enough food: ${money(foodCost)} needed.` };

  let brokeAlliance = false;
  if (attacking && to.owner) {
    if (isAllied(state, actor, to.owner)) {
      setAllied(state, actor, to.owner, false);
      setRelation(state, actor, to.owner, DIPLOMACY.allianceBreakRelation);
      brokeAlliance = true;
    }
  }
  hs.food = Math.max(0, hs.food - foodCost);
  from.troops -= troops;
  if (attacking && actor === state.playerHouse) {
    state.stats.attacks += 1;
    to.goodwill = 0;
  }

  if (!attacking) {
    to.troops += troops;
    note(`marched ${troops} troops to ${staticProvince(toId).name}`);
    return {
      ok: true,
      moved: true,
      fromId,
      toId,
      troops,
      actor,
      foodCost,
      message: `${troops} troops marched to ${staticProvince(toId).name}.`,
    };
  }

  const battle = computeBattle({
    attackerTroops: troops,
    defenderTroops: to.troops,
    terrain: staticProvince(toId).terrain,
    season,
  });
  const defenderOwner = to.owner;
  const record = {
    kind: 'battle',
    id: `${state.seasonIndex}-${++state.battleCount}`,
    fromId,
    season,
    year: yearOf(state),
    provinceId: toId,
    provinceName: staticProvince(toId).name,
    attackerId: actor,
    defenderId: defenderOwner,
    attackerName: HOUSE_BY_ID[actor].name,
    defenderName: defenderOwner ? HOUSE_BY_ID[defenderOwner].name : 'the free province',
    ...battle,
    brokeAlliance,
    lossesApplied: true,
  };

  if (battle.attackerWins) {
    to.owner = actor;
    to.goodwill = 0;
    to.troops = troops - battle.winnerLosses;
    to.loyalty = LOYALTY.conquestLoyalty;
    to.conqueredSeason = state.seasonIndex;
    record.outcome = 'captured';
    record.survivors = to.troops;
    record.defenderLosses = battle.loserLosses;
    if (actor === state.playerHouse) state.stats.conquests += 1;
    note(`took ${staticProvince(toId).name}${defenderOwner ? ` from ${HOUSE_BY_ID[defenderOwner].name}` : ''}`);
  } else {
    to.troops = Math.max(0, to.troops - battle.winnerLosses);
    const survivors = troops - battle.loserLosses;
    from.troops += survivors;
    record.outcome = 'held';
    record.survivors = survivors;
    record.defenderLosses = battle.winnerLosses;
    note(`attacked ${staticProvince(toId).name} but was pushed back`);
  }

  if (defenderOwner) {
    addRelation(state, actor, defenderOwner, DIPLOMACY.attackRelationPenalty);
  }
  if (actor === state.playerHouse || defenderOwner === state.playerHouse) {
    state.stats.battles += 1;
    const playerWon = actor === state.playerHouse ? battle.attackerWins : !battle.attackerWins;
    if (playerWon) state.stats.wins += 1;
  }
  if (battle.attackerWins && defenderOwner) {
    const left = state.provinces.filter((p) => p.owner === defenderOwner).length;
    if (left === 0) state.houses[defenderOwner].alive = false;
  }
  return { ok: true, battle: record, fromId, toId, actor, foodCost, brokeAlliance };
}

// ------------------------------------------------------------------ report
export function makeReport(state) {
  return {
    season: seasonOf(state),
    year: yearOf(state),
    seasonIndex: state.seasonIndex,
    ai: [],
    battles: [],
    economy: [],
    loyalty: [],
    defections: [],
    shortage: [],
    proposals: [],
    notes: [],
    winter: [],
    joins: [],
    playerLine: [],
  };
}

// ------------------------------------------------------------------ season resolution

function resolveAutumn(state, report) {
  for (const h of HOUSE_LIST) {
    const hs = state.houses[h.id];
    if (!hs.alive) continue;
    const own = state.provinces.filter((p) => p.owner === h.id);
    if (!own.length) { hs.alive = false; continue; }
    const totalPop = own.reduce((s, p) => s + p.population, 0);
    let harvest = 0;
    let tax = 0;
    let trade = 0;
    for (const p of own) {
      const terrain = TERRAIN[staticProvince(p.id).terrain];
      harvest += Math.floor(p.population * terrain.harvest * (1 + ECONOMY.harvestIrrigationBonus * p.irrigation));
      tax += Math.floor(p.population * ECONOMY.tax[hs.tax].rate);
      if (staticProvince(p.id).terrain === 'coast') trade += ECONOMY.coastTradeGoldPerProvince;
    }
    hs.food += harvest;
    hs.gold += tax + trade;
    report.economy.push({
      houseId: h.id,
      harvest,
      tax,
      trade,
      population: totalPop,
      provinceCount: own.length,
      foodAfter: hs.food,
      goldAfter: hs.gold,
    });
    // loyalty moves once a year, on the autumn check
    for (const p of own) {
      const factors = loyaltyFactors(state, p.id);
      const delta = factors.reduce((s, f) => s + f.value, 0);
      const before = p.loyalty;
      p.loyalty = clamp(p.loyalty + delta, 0, LOYALTY.max);
      report.loyalty.push({ provinceId: p.id, houseId: h.id, before, after: p.loyalty, delta });
    }
  }

  // autumn check: a province below the threshold defects
  for (const p of state.provinces) {
    if (!p.owner) continue;
    if (p.loyalty >= LOYALTY.defectBelow) continue;
    const fromOwner = p.owner;
    const candidates = staticProvince(p.id).neighbours
      .map((id) => provinceOf(state, id))
      .filter((n) => n.owner && n.owner !== fromOwner);
    candidates.sort((a, b) => (b.troops - a.troops) || (INDEX[a.id] - INDEX[b.id]));
    const target = candidates[0] || null;
    const toOwner = target ? target.owner : null;
    p.owner = toOwner;
    p.loyalty = LOYALTY.defectLoyalty;
    p.conqueredSeason = null;
    report.defections.push({ provinceId: p.id, fromOwner, toOwner, troops: p.troops });
    if (fromOwner === state.playerHouse) state.stats.defections += 1;
    if (!state.provinces.some((q) => q.owner === fromOwner)) state.houses[fromOwner].alive = false;
    if (toOwner) state.houses[toOwner].alive = true;
  }
  resolveGoodwill(state, report);
}

// Free provinces beside the player's land grow goodwill when that land is loyal.
export function goodwillGain(state, pid) {
  const p = provinceOf(state, pid);
  if (!p || p.owner) return 0;
  const me = state.playerHouse;
  if (!state.houses[me] || !state.houses[me].alive) return 0;
  const mine = staticProvince(pid).neighbours.map((id) => provinceOf(state, id)).filter((n) => n.owner === me);
  if (!mine.length) return 0;
  const avg = mine.reduce((s, n) => s + n.loyalty, 0) / mine.length;
  let gain = avg >= GOODWILL.highLoyalty ? GOODWILL.highGain : avg >= GOODWILL.midLoyalty ? GOODWILL.midGain : 0;
  if (gain > 0) {
    const tax = state.houses[me].tax;
    if (tax === 'light') gain += GOODWILL.lightTax;
    if (tax === 'heavy') gain += GOODWILL.heavyTax;
  }
  return Math.max(0, gain);
}

function resolveGoodwill(state, report) {
  for (const p of state.provinces) {
    if (p.owner) { p.goodwill = 0; continue; }
    const gain = goodwillGain(state, p.id);
    if (!gain) continue;
    p.goodwill = clamp((p.goodwill || 0) + gain, 0, GOODWILL.joinAt);
    if (p.goodwill >= GOODWILL.joinAt) {
      p.owner = state.playerHouse;
      p.loyalty = GOODWILL.joinLoyalty;
      p.conqueredSeason = null;
      p.goodwill = 0;
      state.stats.joined += 1;
      report.joins.push({ provinceId: p.id, houseId: state.playerHouse });
    }
  }
}

function resolveWinter(state, report) {
  for (const h of HOUSE_LIST) {
    const hs = state.houses[h.id];
    if (!hs.alive) continue;
    const own = state.provinces.filter((p) => p.owner === h.id);
    if (!own.length) { hs.alive = false; continue; }
    const population = own.reduce((s, p) => s + p.population, 0);
    const troops = own.reduce((s, p) => s + p.troops, 0);
    const need = population * ECONOMY.winterFoodPerPop + troops * ECONOMY.winterFoodPerTroop;
    const before = hs.food;
    let short = false;
    if (hs.food + 1e-9 >= need) {
      hs.food -= need;
    } else {
      short = true;
      hs.food = 0;
      const ordered = [...own].sort((a, b) => (a.loyalty - b.loyalty) || (INDEX[a.id] - INDEX[b.id]));
      const p = ordered[0];
      const lost = Math.max(1, Math.floor(p.population * ECONOMY.shortagePopulationShare));
      p.population = Math.max(1, p.population - lost);
      p.loyalty = clamp(p.loyalty + ECONOMY.shortageLoyalty, 0, LOYALTY.max);
      if (p.troops > p.population) p.troops = p.population;
      report.shortage.push({ houseId: h.id, provinceId: p.id, populationLost: lost, foodBefore: before, need });
    }
    if (h.id === state.playerHouse) {
      state.stats.winters += 1;
      if (short) state.stats.hungryWinters += 1;
    }
    report.winter.push({ houseId: h.id, population, troops, need, before, after: hs.food, short });
  }
}

export function resolveSeason(state, report) {
  const season = seasonOf(state);
  if (season === 'Autumn') resolveAutumn(state, report);
  if (season === 'Winter') resolveWinter(state, report);
  const own = state.provinces.filter((p) => p.owner === state.playerHouse);
  if (own.length) {
    state.stats.loyaltySum += own.reduce((s, p) => s + p.loyalty, 0) / own.length;
    state.stats.loyaltySamples += 1;
  }
  return report;
}

// ------------------------------------------------------------------ end conditions
export function modeOf(state) { return MODES[state.mode] || MODES.long; }
export function seasonsLeft(state) {
  const m = modeOf(state);
  if (!Number.isFinite(m.years)) return Infinity;
  return Math.max(0, m.years * SEASON_COUNT - state.seasonIndex);
}

// Houses ranked by provinces held (ties: more troops, then house order). Player wins ties for first.
export function standings(state) {
  const order = Object.fromEntries(HOUSE_LIST.map((h, i) => [h.id, i]));
  return HOUSE_LIST.map((h) => ({ houseId: h.id, ...countsOf(state, h.id) }))
    .filter((r) => r.provinces > 0)
    .sort((a, b) => (b.provinces - a.provinces) || (order[a.houseId] - order[b.houseId]));
}
export function playerPlace(state) {
  const mine = state.provinces.filter((p) => p.owner === state.playerHouse).length;
  if (!mine) return null;
  const better = new Set(state.provinces.filter((p) => p.owner && p.owner !== state.playerHouse).map((p) => p.owner));
  let place = 1;
  for (const id of better) if (state.provinces.filter((p) => p.owner === id).length > mine) place += 1;
  return place;
}

// seasonOver: true once the season's Autumn/Winter work is done, just before the season index moves on.
export function checkEnd(state, { seasonOver = false } = {}) {
  const mine = state.provinces.filter((p) => p.owner === state.playerHouse).length;
  if (state.phase === 'playing') {
    if (mine === PROVINCES.length) { state.phase = 'won'; state.finishedSeason = state.seasonIndex; return 'won'; }
    if (mine === 0) { state.phase = 'lost'; state.finishedSeason = state.seasonIndex; return 'lost'; }
    const m = modeOf(state);
    if (seasonOver && Number.isFinite(m.years) && state.seasonIndex + 1 >= m.years * SEASON_COUNT) {
      const won = playerPlace(state) === 1;
      state.phase = won ? 'won' : 'lost';
      state.timeUp = true;
      state.finishedSeason = state.seasonIndex;
      return state.phase;
    }
    return null;
  }
  if (state.phase === 'endless') {
    if (mine === 0) { state.phase = 'lost'; state.finishedSeason = state.seasonIndex; return 'lost'; }
  }
  return null;
}

export function scoreParts(state) {
  const finalSeason = Number.isFinite(state.finishedSeason) ? state.finishedSeason : state.seasonIndex;
  const years = Math.floor(finalSeason / SEASON_COUNT) + 1;
  const st = state.stats;
  const mine = state.provinces.filter((p) => p.owner === state.playerHouse).length;
  const m = modeOf(state);
  let landShare;
  let landNote;
  if (Number.isFinite(m.years) && mine < PROVINCES.length) {
    landShare = mine / PROVINCES.length;
    landNote = `${mine} of ${PROVINCES.length} provinces held`;
  } else if (mine === PROVINCES.length) {
    landShare = clamp((SCORE.landYearsWorst - years) / (SCORE.landYearsWorst - SCORE.landYearsBest), 0, 1);
    landShare = 0.5 + 0.5 * landShare;
    landNote = `all ${PROVINCES.length} united in ${years} year${years === 1 ? '' : 's'}`;
  } else {
    landShare = mine / PROVINCES.length / 2;
    landNote = `${mine} of ${PROVINCES.length} provinces held`;
  }
  const avgLoyalty = st.loyaltySamples ? st.loyaltySum / st.loyaltySamples : 0;
  const loyaltyShare = clamp((avgLoyalty - SCORE.loyaltyLow) / (SCORE.loyaltyHigh - SCORE.loyaltyLow), 0, 1);
  const winters = st.winters || 0;
  const fedShare = winters ? (winters - (st.hungryWinters || 0)) / winters : 1;
  const kept = Math.max(0, SCORE.kept - SCORE.keptPerDefection * (st.defections || 0));
  const parts = [
    { key: 'land', label: 'Land', note: landNote, points: Math.round(SCORE.land * landShare), max: SCORE.land },
    { key: 'loyalty', label: 'Loyalty', note: `average ${Math.round(avgLoyalty)} across your land`, points: Math.round(SCORE.loyalty * loyaltyShare), max: SCORE.loyalty },
    { key: 'fed', label: 'Fed', note: `${winters - (st.hungryWinters || 0)} of ${winters} winters with no hunger`, points: Math.round(SCORE.fed * fedShare), max: SCORE.fed },
    { key: 'kept', label: 'Kept', note: st.defections ? `${st.defections} province${st.defections === 1 ? '' : 's'} left you` : 'no province ever left you', points: kept, max: SCORE.kept },
  ];
  const total = parts.reduce((s, p) => s + p.points, 0);
  return { parts, total, avgLoyalty, years };
}

export function rulerTitles(state, avgLoyalty) {
  const st = state.stats;
  const titles = [];
  if (!st.defections && !st.hungryWinters && avgLoyalty >= 70) titles.push({ name: 'Just ruler', note: 'No hunger, no province lost, loyalty 70 or more.' });
  if (st.joined >= 2) titles.push({ name: 'Peacemaker', note: `${st.joined} provinces joined you without a battle.` });
  return titles;
}

export function summary(state) {
  const score = scoreParts(state);
  const years = score.years;
  const grade = GRADES.find((g) => score.total >= g.min) || GRADES[GRADES.length - 1];
  const t = totals(state, state.playerHouse);
  return {
    score,
    titles: rulerTitles(state, score.avgLoyalty),
    place: playerPlace(state),
    mode: state.mode,
    timeUp: !!state.timeUp,
    joined: state.stats.joined || 0,
    years,
    seasons: state.seasonIndex + 1,
    battles: state.stats.battles,
    wins: state.stats.wins,
    conquests: state.stats.conquests,
    defections: state.stats.defections,
    treasury: t.gold,
    food: t.food,
    provinces: t.provinces,
    population: t.population,
    grade: grade.grade,
    gradeNote: grade.note,
    phase: state.phase,
  };
}

export function keepGoverning(state) {
  state.phase = 'endless';
}

// ------------------------------------------------------------------ save
export function serialize(state) { return JSON.stringify(state); }

export function deserialize(raw) {
  try {
    const s = JSON.parse(raw);
    if (!s || (s.version !== GAME.saveVersion && s.version !== 1)) return null;
    if (!Array.isArray(s.provinces) || s.provinces.length !== PROVINCES.length) return null;
    if (!s.houses || !HOUSE_BY_ID[s.playerHouse]) return null;
    if (!Number.isFinite(s.seasonIndex)) return null;
    if (!['playing', 'won', 'lost', 'endless'].includes(s.phase)) return null;
    if (s.version === 1) {
      // Saves from before the modes: an open-ended campaign with no score history.
      s.mode = 'long';
      s.version = GAME.saveVersion;
    }
    s.mode = MODES[s.mode] ? s.mode : 'long';
    s.stats = { ...freshStats(), ...(s.stats || {}) };
    for (const p of s.provinces) p.goodwill = p.goodwill || 0;
    if (!s.stats.loyaltySamples) {
      const own = s.provinces.filter((p) => p.owner === s.playerHouse);
      if (own.length) { s.stats.loyaltySum = own.reduce((t, p) => t + p.loyalty, 0) / own.length; s.stats.loyaltySamples = 1; }
    }
    s.battleCount = s.battleCount || 0;
    s.playerActions = Array.isArray(s.playerActions) ? s.playerActions : [];
    s.autoplay = false;
    return s;
  } catch {
    return null;
  }
}

export { PROVINCES, PROVINCE_BY_ID, SEASONS, TERRAIN, HOUSE_LIST, HOUSE_BY_ID, ECONOMY, LOYALTY, DIPLOMACY, GAME, money };

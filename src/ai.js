// Deterministic house AI. Fixed priorities, fixed weights, no dice.
// Priority order from the design: food guard, irrigate, recruit, diplomacy, attack.
import { HOUSE_LIST, HOUSE_BY_ID } from '../data/houses.js';
import { PROVINCES, PROVINCE_BY_ID } from '../data/provinces.js';
import { ECONOMY, DIPLOMACY, AI } from '../data/balance.js';
import {
  provinceOf, provincesOf, countsOf, seasonOf, yearOf, getRelation, addRelation,
  isAllied, computeBattle, marchFoodCost, launchMarch, recruitCost,
} from './state.js';

const IDX = Object.fromEntries(PROVINCES.map((p, i) => [p.id, i]));
const HIDX = Object.fromEntries(HOUSE_LIST.map((h, i) => [h.id, i]));

function nameOf(pid) { return PROVINCE_BY_ID[pid].name; }

function joinPhrases(list) {
  if (!list.length) return 'had a quiet season';
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

function neighbourHouses(state, houseId) {
  const set = new Set();
  for (const p of provincesOf(state, houseId)) {
    for (const nid of PROVINCE_BY_ID[p.id].neighbours) {
      const n = provinceOf(state, nid);
      if (n.owner && n.owner !== houseId) set.add(n.owner);
    }
  }
  return [...set].sort((a, b) => HIDX[a] - HIDX[b]);
}

function aiGift(state, houseId, targetId, actions) {
  const hs = state.houses[houseId];
  if (!hs || !state.houses[targetId] || !state.houses[targetId].alive) return false;
  if (hs.gold < DIPLOMACY.giftCost) return false;
  hs.gold -= DIPLOMACY.giftCost;
  addRelation(state, houseId, targetId, DIPLOMACY.giftRelation);
  actions.push(`sent a gift to ${HOUSE_BY_ID[targetId].name}`);
  return true;
}

function stepIrrigate(state, houseId, profile, actions) {
  const hs = state.houses[houseId];
  const year = yearOf(state);
  const gate = profile.irrigateAlways || hs.gold > AI.irrigateGoldGate;
  if (!gate || hs.gold < ECONOMY.irrigationCost) return;
  const pool = provincesOf(state, houseId)
    .filter((p) => p.irrigation < ECONOMY.irrigationMax && p.lastIrrigatedYear !== year)
    .sort((a, b) => a.loyalty - b.loyalty || IDX[a.id] - IDX[b.id]);
  if (!pool.length) return;
  const p = pool[0];
  hs.gold -= ECONOMY.irrigationCost;
  p.irrigation += 1;
  p.lastIrrigatedYear = year;
  actions.push(`irrigated ${nameOf(p.id)}`);
}

function stepRecruit(state, houseId, profile, actions) {
  const hs = state.houses[houseId];
  const home = HOUSE_BY_ID[houseId].home;
  const cost = recruitCost(state);
  let total = 0;
  const places = new Set();
  for (let i = 0; i < AI.maxRecruitsPerHouse; i++) {
    const pool = provincesOf(state, houseId).filter((p) => (profile.homeRecruitOnly ? p.id === home : true));
    const target = (p) => Math.floor(p.population * profile.recruitShare);
    const next = pool
      .filter((p) => p.troops < target(p) && p.troops + ECONOMY.recruitTroops <= p.population)
      .sort((a, b) => (a.troops - target(a)) - (b.troops - target(b)) || IDX[a.id] - IDX[b.id])[0];
    if (!next) break;
    if (hs.gold < cost) break;
    if (hs.food < ECONOMY.recruitFoodMin) break;
    hs.gold -= cost;
    next.troops += ECONOMY.recruitTroops;
    total += ECONOMY.recruitTroops;
    places.add(nameOf(next.id));
  }
  if (total > 0) {
    const where = [...places].sort((a, b) => a.localeCompare(b));
    actions.push(`recruited ${total} troops${where.length === 1 ? ` in ${where[0]}` : ''}`);
  }
}

function stepDiplomacy(state, houseId, profile, actions) {
  const hs = state.houses[houseId];
  const neighbours = neighbourHouses(state, houseId);
  const myTroops = countsOf(state, houseId).troops;
  const afraid = neighbours
    .filter((id) => state.houses[id] && state.houses[id].alive
      && countsOf(state, id).troops > myTroops
      && getRelation(state, houseId, id) <= DIPLOMACY.aiFearRelation)
    .sort((a, b) => getRelation(state, houseId, a) - getRelation(state, houseId, b) || HIDX[a] - HIDX[b])[0];
  if (afraid && aiGift(state, houseId, afraid, actions)) return;

  if (!profile.giftWhenRich || hs.gold <= DIPLOMACY.aiGiftRichGold) return;
  const living = HOUSE_LIST.filter((h) => h.id !== houseId && state.houses[h.id].alive);
  if (!living.length) return;
  const target = living
    .map((h) => h.id)
    .sort((a, b) => getRelation(state, houseId, a) - getRelation(state, houseId, b) || HIDX[a] - HIDX[b])[0];
  aiGift(state, houseId, target, actions);
}

// The attack step. A house may gather troops from the provinces beside the staging
// province before it marches. This is the same march mechanic the player uses;
// without it, houses with full garrisons freeze in a stand-off.
function bestAttackPlan(state, houseId, profile) {
  const hs = state.houses[houseId];
  const season = seasonOf(state);
  if (season === 'Winter') return null;
  let best = null;
  const own = provincesOf(state, houseId).slice().sort((a, b) => IDX[a.id] - IDX[b.id]);
  for (const staging of own) {
    const contrib = [];
    if (AI.gatherForAttacks) {
      for (const nid of PROVINCE_BY_ID[staging.id].neighbours) {
        const p = provinceOf(state, nid);
        if (!p || p.owner !== houseId) continue;
        const move = Math.max(0, p.troops - ECONOMY.leaveBehind);
        if (move > 0) contrib.push({ p, move });
      }
      contrib.sort((a, b) => IDX[a.p.id] - IDX[b.p.id]);
    }
    const gather = contrib.reduce((s, x) => s + x.move, 0);
    const attackTroops = staging.troops + gather - ECONOMY.leaveBehind;
    if (attackTroops < 1) continue;
    const gatherFood = contrib.reduce((s, x) => s + marchFoodCost(x.move, season), 0);
    const food = gatherFood + marchFoodCost(attackTroops, season);
    if (hs.food + 1e-9 < food) continue;
    if (profile.giftWhenRich && hs.gold < DIPLOMACY.giftCost) continue;
    for (const nid of PROVINCE_BY_ID[staging.id].neighbours) {
      const to = provinceOf(state, nid);
      if (!to || to.owner === houseId) continue;
      if (to.owner && isAllied(state, houseId, to.owner)) continue;
      const battle = computeBattle({
        attackerTroops: attackTroops,
        defenderTroops: to.troops,
        terrain: PROVINCE_BY_ID[nid].terrain,
        season,
      });
      const ratio = battle.attackerStrength / Math.max(1e-9, battle.defenderStrength);
      if (ratio < profile.attackRatio) continue;
      const candidate = { stagingId: staging.id, toId: nid, attackTroops, contrib, ratio, food };
      if (!best) best = candidate;
      else if (candidate.ratio > best.ratio + 1e-9) best = candidate;
      else if (Math.abs(candidate.ratio - best.ratio) <= 1e-9) {
        if (IDX[candidate.toId] < IDX[best.toId]) best = candidate;
        else if (IDX[candidate.toId] === IDX[best.toId] && IDX[candidate.stagingId] < IDX[best.stagingId]) best = candidate;
      }
    }
  }
  return best;
}

function stepAttack(state, houseId, profile, report, actions) {
  if (profile.neverAttack) return;
  const limit = profile.maxAttacks ?? AI.maxAttacksDefault;
  for (let i = 0; i < limit; i++) {
    const pick = bestAttackPlan(state, houseId, profile);
    if (!pick) break;
    let gathered = 0;
    for (const c of pick.contrib) {
      const moved = launchMarch(state, c.p.id, pick.stagingId, c.move);
      if (!moved.ok) { break; }
      gathered += c.move;
    }
    if (gathered > 0) actions.push(`gathered troops in ${nameOf(pick.stagingId)}`);
    const res = launchMarch(state, pick.stagingId, pick.toId, pick.attackTroops);
    if (!res.ok || !res.battle) break;
    report.battles.push(res.battle);
    const b = res.battle;
    if (b.attackerWins) {
      const fromName = b.defenderId ? HOUSE_BY_ID[b.defenderId].name : 'the free province';
      actions.push(`took ${b.provinceName} from ${fromName}`);
      if (b.brokeAlliance) actions.push('broke a promise to an ally');
    } else {
      actions.push(`attacked ${b.provinceName} but was pushed back`);
    }
  }
}

export function runHouseTurn(state, houseId, profile, report, isPlayer = false) {
  const hs = state.houses[houseId];
  if (!hs || !hs.alive) return;
  const own = provincesOf(state, houseId);
  if (!own.length) { hs.alive = false; return; }
  const actions = [];

  stepIrrigate(state, houseId, profile, actions);
  stepRecruit(state, houseId, profile, actions);
  stepDiplomacy(state, houseId, profile, actions);
  stepAttack(state, houseId, profile, report, actions);

  if (!isPlayer && state.houses[state.playerHouse].alive) {
    const rel = getRelation(state, houseId, state.playerHouse);
    const last = state.proposalSeason[houseId];
    const cooled = last == null || state.seasonIndex - last >= DIPLOMACY.proposalCooldownSeasons;
    if (rel >= DIPLOMACY.allianceThreshold && !isAllied(state, houseId, state.playerHouse) && cooled) {
      if (!report.proposals.some((p) => p.houseId === houseId) && report.proposals.length === 0) {
        report.proposals.push({ houseId, relation: rel });
        state.proposalSeason[houseId] = state.seasonIndex;
      }
    }
  }

  report.ai.push({
    houseId,
    isPlayer,
    actions,
    text: `${HOUSE_BY_ID[houseId].name}: ${joinPhrases(actions)}.`,
  });
}

export function runAIPhase(state, report, playerProfile = null) {
  if (state.autoplay) {
    const patient = playerProfile || HOUSE_BY_ID.safa.temperament;
    runHouseTurn(state, state.playerHouse, patient, report, true);
  }
  for (const h of HOUSE_LIST) {
    if (h.id === state.playerHouse) continue;
    if (!state.houses[h.id] || !state.houses[h.id].alive) continue;
    runHouseTurn(state, h.id, h.temperament, report, false);
  }
  if (state.autoplay) {
    for (const proposal of report.proposals) {
      if (state.houses[proposal.houseId] && state.houses[proposal.houseId].alive) {
        state.alliances[[state.playerHouse, proposal.houseId].sort().join('|')] = true;
      }
    }
    report.proposals = [];
  }
  return report;
}

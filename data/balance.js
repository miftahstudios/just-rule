// Every tunable number in Just Rule lives here. All values are DRAFT.
// Logic modules import from this file only; tuning must not need code changes.

export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];

export const SEASON_BLURB = {
  Spring: 'Planting time. Soldiers cost less now.',
  Summer: 'Marching costs the least food now.',
  Autumn: 'Harvest, taxes and loyalty changes happen at the end of this season.',
  Winter: 'No one may attack. Everyone eats from the food store.',
};

// ---------------------------------------------------------------- start state
export const START = {
  gold: 200,
  food: 300,
  homePopulation: 400,
  homeTroops: 100,
  homeIrrigation: 1,
  homeLoyalty: 80,
  neutralPopulation: 250,
  neutralTroops: 40,
  neutralIrrigation: 0,
  neutralLoyalty: 50,
  relation: 0,
  tax: 'standard',
};

// ---------------------------------------------------------------- terrain
// harvest: food per person before irrigation (Autumn yield).
// defence: defender strength bonus.
export const TERRAIN = {
  plains: { label: 'Plains', harvest: 1.2, defence: 0.1, note: 'Best harvests' },
  river: { label: 'River', harvest: 1.0, defence: 0.25, note: 'Good harvests, strong defence' },
  hills: { label: 'Hills', harvest: 0.7, defence: 0.25, note: 'Poor harvests, strong defence' },
  coast: { label: 'Coast', harvest: 0.85, defence: 0.1, note: 'Trade income, fair harvests' },
  desert: { label: 'Desert edge', harvest: 0.4, defence: 0.1, note: 'Worst harvests' },
};

// ---------------------------------------------------------------- loyalty
export const LOYALTY = {
  max: 100,
  defectBelow: 30,
  conquestLoyalty: 55,
  conquestPenalty: -20,
  conquestSeasons: 4,
  defectLoyalty: 50,
  irrigationBonusPerLevel: 1,
  foodSecurityStrongRatio: 0.5,
  foodSecurityMidRatio: 0.2,
  foodSecurityStrong: 3,
  foodSecurityMid: 1,
  foodSecurityNone: -6,
};

// ---------------------------------------------------------------- economy
export const ECONOMY = {
  irrigationCost: 60,
  irrigationMax: 3,
  harvestIrrigationBonus: 0.25,
  coastTradeGoldPerProvince: 40,
  // The garrison cap applies to recruitment only: a province cannot train more
  // soldiers than its population. Troops may march into a province above that cap
  // (a field army). A hard cap would freeze the endgame: full garrisons at the
  // same population can never beat a 10% defender bonus, and no house could unify.
  recruitCost: 40,
  recruitSpringMultiplier: 0.8,
  recruitTroops: 50,
  recruitFoodMin: 100,
  leaveBehind: 10,
  marchFoodPerTroop: 0.2,
  marchFoodBySeason: { Spring: 1.5, Summer: 1.0, Autumn: 1.5, Winter: 1.5 },
  winterFoodPerPop: 1,
  winterFoodPerTroop: 0.5,
  shortageLoyalty: -8,
  shortagePopulationShare: 0.1,
  tax: {
    light: { label: 'Light', rate: 0.5, loyalty: 4, hint: 'Kind to the people, but less gold for you.' },
    standard: { label: 'Standard', rate: 1.0, loyalty: 0, hint: 'The usual tax.' },
    heavy: { label: 'Heavy', rate: 1.6, loyalty: -6, hint: 'More gold, but the people trust you less.' },
  },
};

// ---------------------------------------------------------------- battle
export const BATTLE = {
  loserLossRate: 0.4,
  winnerLossRate: 0.2,
  attackerAutumnModifier: 0.9,
  attackerDefaultModifier: 1.0,
};

// ---------------------------------------------------------------- diplomacy
export const DIPLOMACY = {
  min: -100,
  max: 100,
  giftCost: 50,
  giftRelation: 15,
  allianceThreshold: 40,
  allianceBreakRelation: -100,
  attackRelationPenalty: -25,
  proposalCooldownSeasons: 4,
  aiGiftRichGold: 300,
  aiFearRelation: -50,
};

// ---------------------------------------------------------------- AI
export const AI = {
  irrigateGoldGate: 150,
  maxRecruitsPerHouse: 2,
  maxAttacksDefault: 1,
  // A house may march troops from provinces beside a staging province before it
  // attacks, so a full-garrison stand-off can still be broken. The report names it.
  gatherForAttacks: true,
};

// ---------------------------------------------------------------- game
// ---------------------------------------------------------------- peaceful joining
// Free provinces next to your land watch how you rule. Each Autumn their goodwill
// toward you grows when your bordering provinces are loyal. At 100 they join you.
export const GOODWILL = {
  joinAt: 100,
  highLoyalty: 70,
  highGain: 50,
  midLoyalty: 55,
  midGain: 30,
  lightTax: 10,
  heavyTax: -10,
  joinLoyalty: 60,
};

// ---------------------------------------------------------------- game modes
export const MODES = {
  arcade: { id: 'arcade', label: 'Arcade valley', years: 8, blurb: '8 years. Hold the most provinces when Winter of Year 8 ends, or unite all 14 sooner.' },
  long: { id: 'long', label: 'Long reign', years: Infinity, blurb: 'No time limit. Unite all 14 provinces.' },
};

export const GAME = {
  saveKey: 'just-rule-save-v1',
  tutorialKey: 'just-rule-tutorial-v1',
  muteKey: 'just-rule-muted-v1',
  remindKey: 'just-rule-remind-v1',
  saveVersion: 2,
};

// ---------------------------------------------------------------- grade
// The grade is a score out of 100 made of four parts. Each part is shown on the end card.
export const SCORE = {
  land: 40, // Long reign: by years taken. Arcade valley: by provinces held.
  loyalty: 25, // average loyalty of your land, season by season
  fed: 20, // winters with no hunger
  kept: 15, // provinces that never left you (5 off for each that did)
  landYearsBest: 8,
  landYearsWorst: 20,
  loyaltyLow: 30,
  loyaltyHigh: 80,
  keptPerDefection: 5,
};

export const GRADES = [
  { min: 85, grade: 'S', note: 'A swift and just hand.' },
  { min: 70, grade: 'A', note: 'Steady rule, well kept.' },
  { min: 55, grade: 'B', note: 'The land was slow to trust.' },
  { min: 0, grade: 'C', note: 'A hard road. Try lighter taxes and fuller stores.' },
];


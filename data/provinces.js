// The valley map. All coordinates are in a 900 x 980 world space.
// Polygons are watertight: neighbours share exact edges.
export const MAP_W = 900;
export const MAP_H = 980;

// Ridgeline of the northern mountains, west to east.
export const RIDGE = [[150,176],[305,142],[470,178],[642,140],[820,172]];

// Western coastline, north to south.
export const COASTLINE = [[150,176],[118,362],[98,548],[110,748],[132,906]];

// The great river, springs in the north-east to the sea in the west.
export const RIVER = [
  [826, 150], [806, 236], [762, 306], [700, 356], [662, 404],
  [640, 468], [604, 512], [540, 528], [470, 536], [404, 574],
  [336, 606], [266, 628], [196, 640], [120, 660], [62, 676],
];

export const PROVINCES = [
  { id: 'qamar', name: 'Qamar', terrain: 'plains',
    capital: [302.9, 254.4],
    points: [[150, 176], [305, 142], [470, 178], [468, 364], [288, 330], [118, 362]],
    neighbours: ['sirat', 'sahl', 'barada'] },
  { id: 'sirat', name: 'Sirat', terrain: 'plains',
    capital: [560.5, 255.4],
    points: [[470, 178], [642, 140], [658, 334], [468, 364]],
    neighbours: ['qamar', 'tamar', 'nahla'] },
  { id: 'tamar', name: 'Tamar', terrain: 'plains',
    capital: [740.8, 250.5],
    points: [[642, 140], [820, 172], [848, 352], [658, 334]],
    neighbours: ['sirat', 'wadi'] },
  { id: 'sahl', name: 'Sahl', terrain: 'coast',
    capital: [200.3, 454.7],
    points: [[118, 362], [288, 330], [282, 572], [98, 548]],
    neighbours: ['qamar', 'barada', 'zubayd'] },
  { id: 'barada', name: 'Barada', terrain: 'plains',
    capital: [373.3, 454.3],
    points: [[288, 330], [468, 364], [472, 548], [282, 572]],
    neighbours: ['qamar', 'sahl', 'nahla', 'marjan'] },
  { id: 'nahla', name: 'Nahla', terrain: 'river',
    capital: [566.8, 455.1],
    points: [[468, 364], [658, 334], [652, 578], [472, 548]],
    neighbours: ['sirat', 'barada', 'wadi', 'sadr'] },
  { id: 'wadi', name: 'Wadi', terrain: 'river',
    capital: [752.6, 457.2],
    points: [[658, 334], [848, 352], [864, 556], [652, 578]],
    neighbours: ['tamar', 'nahla', 'rukn'] },
  { id: 'zubayd', name: 'Zubayd', terrain: 'coast',
    capital: [192.3, 648.4],
    points: [[98, 548], [282, 572], [296, 724], [110, 748]],
    neighbours: ['sahl', 'marjan', 'raml'] },
  { id: 'marjan', name: 'Marjan', terrain: 'plains',
    capital: [383.2, 648.2],
    points: [[282, 572], [472, 548], [464, 756], [296, 724]],
    neighbours: ['barada', 'zubayd', 'sadr', 'hilal'] },
  { id: 'sadr', name: 'Sadr', terrain: 'river',
    capital: [558.6, 654.7],
    points: [[472, 548], [652, 578], [666, 730], [464, 756]],
    neighbours: ['nahla', 'marjan', 'rukn', 'hilal'] },
  { id: 'rukn', name: 'Rukn', terrain: 'hills',
    capital: [762.2, 651.9],
    points: [[652, 578], [864, 556], [850, 752], [666, 730]],
    neighbours: ['wadi', 'sadr', 'qasr'] },
  { id: 'raml', name: 'Raml', terrain: 'desert',
    capital: [216.8, 825.7],
    points: [[110, 748], [296, 724], [314, 928], [132, 906]],
    neighbours: ['zubayd', 'hilal'] },
  { id: 'hilal', name: 'Hilal', terrain: 'hills',
    capital: [481.7, 826.1],
    points: [[296, 724], [464, 756], [666, 730], [654, 926], [482, 898], [314, 928]],
    neighbours: ['marjan', 'sadr', 'raml', 'qasr'] },
  { id: 'qasr', name: 'Qasr', terrain: 'hills',
    capital: [746.8, 827.2],
    points: [[666, 730], [850, 752], [832, 904], [654, 926]],
    neighbours: ['rukn', 'hilal'] },
];

export const PROVINCE_BY_ID = Object.fromEntries(PROVINCES.map((p) => [p.id, p]));

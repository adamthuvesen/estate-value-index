import type { DistrictMap } from "./types";
import type { Point } from "../vasastan";

// Residential catchments only. Leave the airfield, industrial estates and
// portions of the nature reserves unassigned rather than extrapolating.
// The shared Bällstaån edge runs in reverse order through Sundbyberg in region.ts.
const sund: Point = [-1310, -369],
  ballsta: Point = [-1362, -229];
const island: Point = [-2520, 325],
  angby: Point = [-2650, 120];
const kyrka: Point = [-2241, -60],
  beck: Point = [-2270, 37],
  berg: Point = [-2535, 38];
const marie: Point = [-1600, -220],
  nar: Point = [-2555, -83];
const west: Point = [-1955, 406],
  knyp: Point = [-1792, 703],
  span: Point = [-1760, 461];
const plan: Point = [-1590, 613],
  central: Point = [-1632, 701],
  clothes: Point = [-1470, 625],
  stop: Point = [-1471, 681];
const castle: Point = [-1780, 862],
  hov: Point = [-1960, 850],
  bay: Point = [-1995, 1128];
const northSide: Point = [-1245, 499],
  market: Point = [-1268, 701],
  woods: Point = [-1278, 1010],
  east: Point = [-1018, 772];
const seat: Point = [-1484, 872],
  school: Point = [-1515, 1014],
  lane: Point = [-1648, 1060],
  path: Point = [-1545, 1375];
const mill: Point = [-1022, 546],
  lake: Point = [-970, 519],
  eastBay: Point = [-772, 519];
const hill: Point = [-709, 640],
  quay: Point = [-536, 704],
  dock: Point = [-554, 864],
  station: Point = [-920, 818];
const alvik: Point = [-943, 968],
  shore: Point = [-768, 1054],
  beach: Point = [-1176, 1155],
  strait: Point = [-783, 1130];
const bromma: DistrictMap = {
  id: "bromma",
  name: "Bromma",
  aliases: ["Bromma Kyrka", "Södra Ängby", "Bällsta"],
  zones: [
    {
      id: "bromma-annedal",
      name: "Annedal",
      label: [-1460, -357],
      ring: [marie, [-1579, -432], [-1490, -500], [-1390, -477], sund, ballsta],
      note: "The new riverside blocks around Annedalsvägen and Tappvägen, north of Bällstavägen.",
    },
    {
      id: "bromma-mariehall",
      name: "Mariehäll",
      label: [-1252, -206],
      ring: [
        ballsta,
        sund,
        [-1250, -307],
        [-1204, -245],
        [-1173, -188],
        [-1144, -142],
        [-1098, -31],
        [-1146, 17],
        [-1410, -96],
        marie,
      ],
      note: "The blocks around Mariehällsvägen and the river towards Karlsbodavägen, excluding the Annedal development.",
    },
    {
      id: "bromma-beckomberga",
      name: "Beckomberga",
      label: [-2390, -161],
      aliases: ["Söderberga", "Söderberga Allé", "Söderberga Park"],
      ring: [nar, [-2460, -404], [-2307, -383], [-2220, -190], kyrka, beck, berg],
      note: "The former hospital grounds and the Söderberga park blocks north of Bällstavägen.",
    },
    {
      id: "bromma-angby",
      name: "Norra Ängby",
      label: [-2407, 167],
      aliases: ["Norra Ängby Björketorp"],
      ring: [angby, [-2683, -58], nar, berg, beck, [-2090, 267], [-2196, 392], island],
      note: "The residential streets north of Bergslagsvägen, including the Björketorp blocks towards Beckomberga.",
    },
    {
      id: "bromma-blackeberg",
      name: "Blackeberg",
      label: [-2765, 324],
      ring: [[-3066, 249], [-2893, 87], angby, island, [-2568, 574], [-2888, 608], [-3017, 404]],
      note: "The hillside around Blackebergs centrum and the streets down towards Mälaren.",
    },
    {
      id: "bromma-johannesfred",
      name: "Johannesfred",
      label: [-1003, 365],
      ring: [northSide, [-1223, 335], [-1020, 220], [-833, 238], [-804, 392], lake, mill],
      note: "The older waterfront blocks around Johannesfredsvägen and Björkbacksvägen. Some listings use the broader name Ulvsunda.",
    },
    {
      id: "bromma-ulvsunda",
      name: "Ulvsunda",
      label: [-1136, 635],
      ring: [northSide, mill, lake, east, market],
      note: "The castle and the residential area along Ulvsundavägen, north of Drottningholmsvägen.",
    },
    {
      id: "bromma-riksby",
      name: "Riksby",
      label: [-1494, 515],
      ring: [span, [-1655, 358], [-1409, 347], northSide, market, clothes, plan],
      note: "The streets north of Drottningholmsvägen, from Spångavägen towards Lillsjön.",
    },
    {
      id: "bromma-akeshov",
      name: "Åkeshov",
      label: [-1792, 575],
      ring: [west, span, plan, central, knyp, [-1983, 739], [-2122, 594]],
      note: "From the castle grounds to the blocks around Knypplerskevägen west of Brommaplan.",
    },
    {
      id: "bromma-plan",
      name: "Brommaplan",
      label: [-1555, 652],
      ring: [plan, clothes, stop, central],
      note: "The station and square, including the apartment blocks around Klädesvägen.",
    },
    {
      id: "bromma-akeslund",
      name: "Åkeslund",
      label: [-1616, 775],
      ring: [knyp, central, stop, seat, castle],
      note: "The Stopvägen and Tunnlandsvägen streets between Brommaplan and Gustav III:s väg.",
    },
    {
      id: "bromma-abrahamsberg",
      name: "Abrahamsberg",
      label: [-1376, 848],
      ring: [clothes, market, woods, school, seat, stop],
      note: "The brick apartment blocks running south from the station along Abrahamsbergsvägen.",
    },
    {
      id: "bromma-stora-mossen",
      name: "Stora Mossen",
      label: [-1166, 863],
      ring: [market, east, station, alvik, woods],
      note: "The blocks around the metro and the sports grounds, between Abrahamsberg and Alvik.",
    },
    {
      id: "bromma-traneberg",
      name: "Traneberg",
      label: [-803, 715],
      ring: [lake, eastBay, hill, quay, dock, station, east],
      note: "Along Tranebergsvägen and the streets above the bridge. The northern waterfront belongs to Minneberg.",
    },
    {
      id: "bromma-minneberg",
      name: "Minneberg",
      label: [-612, 607],
      ring: [eastBay, [-608, 495], [-506, 552], quay, hill],
      note: "The residential peninsula around Svartviksslingan facing Ulvsundasjön.",
    },
    {
      id: "bromma-alvik",
      name: "Alvik",
      label: [-772, 928],
      ring: [station, dock, [-645, 968], shore, alvik],
      note: "The station, Gustavslundsvägen and the waterfront towards Äppelviken.",
    },
    {
      id: "bromma-appelviken",
      name: "Äppelviken",
      label: [-1010, 1045],
      ring: [woods, alvik, shore, strait, beach],
      note: "The garden suburb south of Stora Mossen, down to the shore south of Alvik.",
    },
    {
      id: "bromma-smedslatten",
      name: "Smedslätten",
      label: [-977, 1276],
      ring: [beach, strait, [-863, 1394], [-1068, 1469], [-1187, 1428]],
      note: "The streets around Smedslätten and the southern stretch of Alviksvägen.",
    },
    {
      id: "bromma-alsten",
      name: "Ålsten",
      label: [-1370, 1210],
      ring: [lane, school, woods, beach, [-1187, 1428], path],
      note: "The residential streets around Ålstensgatan towards Ålstens gård and the water.",
    },
    {
      id: "bromma-nockeby",
      name: "Nockeby",
      label: [-1820, 1051],
      ring: [hov, castle, seat, school, lane, path, [-1819, 1277], bay],
      note: "The blocks around Nockeby torg and the garden suburb extending east towards Höglandstorget.",
    },
    {
      id: "bromma-nockebyhov",
      name: "Nockebyhov",
      label: [-2161, 943],
      ring: [[-2404, 776], [-2155, 763], hov, bay, [-2186, 1106], [-2357, 962]],
      note: "The Gubbkärrsvägen and Tyska bottens väg blocks towards Judarskogen.",
    },
  ],
  roads: [
    ["Bällstavägen", [berg, beck, kyrka, [-1795, -150], marie, ballsta, [-1182, -186]]],
    [
      "Annedalsvägen",
      [
        [-1520, -432],
        [-1370, -384],
      ],
    ],
    [
      "Mariehällsvägen",
      [
        [-1280, -331],
        [-1254, -224],
        [-1228, -150],
      ],
    ],
    ["Ulvsundavägen", [marie, [-1376, 88], [-1212, 402], [-1072, 693], east]],
    ["Bergslagsvägen", [[-2910, 122], angby, island, [-2209, 398], west, [-1797, 520], plan]],
    ["Drottningholmsvägen", [[-2167, 1072], hov, knyp, plan, clothes, market, east, station, dock]],
    [
      "Tranebergsvägen",
      [
        [-952, 734],
        [-815, 772],
        [-704, 831],
        [-590, 819],
      ],
    ],
    ["Alviksvägen", [station, [-895, 950], [-936, 1274], [-1024, 1410]]],
    ["Spångavägen", [[-2215, -227], [-2074, 153], span, plan]],
    ["Kvarnbacksvägen", [plan, [-1456, 531], northSide]],
    ["Gustav III:s väg", [castle, seat, [-1368, 812]]],
    [
      "Ålstensgatan",
      [
        [-1260, 1170],
        [-1298, 1371],
      ],
    ],
    [
      "Nockebyvägen",
      [
        [-1923, 1090],
        [-1768, 1178],
        [-1650, 1241],
      ],
    ],
    [
      "Gubbkärrsvägen",
      [
        [-2247, 871],
        [-2142, 914],
        [-2042, 951],
      ],
    ],
    [
      "Björkbacksvägen",
      [
        [-1160, 370],
        [-1110, 481],
      ],
    ],
    [
      "Beckomberga allé",
      [
        [-2310, -78],
        [-2296, -185],
      ],
    ],
    [
      "Holbergsgatan",
      [
        [-2745, 423],
        [-2734, 368],
        [-2622, 313],
      ],
    ],
    ["Blackebergsvägen", [[-2644, 95], island, [-2466, 406]]],
  ],
  parks: [
    [
      [-2320, 467],
      [-2067, 563],
      [-2001, 674],
      [-2165, 737],
      [-2375, 707],
    ],
    [
      [-1724, 186],
      [-1578, 241],
      [-1380, 385],
      [-1474, 440],
      [-1670, 325],
    ],
    [
      [-1288, 487],
      [-1115, 540],
      [-1152, 618],
      [-1310, 587],
    ],
  ],
  water: [
    [
      [-1200, -294],
      [-1118, -212],
      [-1080, -60],
      [-1033, 170],
      [-805, 197],
      [-775, 392],
      [-936, 481],
      [-769, 507],
      [-608, 482],
      [-493, 542],
      [-511, 714],
      [-545, 858],
      [-639, 988],
      [-769, 1065],
      [-782, 1119],
      [-693, 1245],
      [-369, 960],
      [-380, 210],
      [-805, 86],
      [-965, 57],
      [-1089, -240],
    ],
    [
      [-2368, 1020],
      [-2190, 1123],
      [-1995, 1141],
      [-1819, 1291],
      [-1545, 1390],
      [-1187, 1448],
      [-1068, 1485],
      [-874, 1413],
      [-960, 1701],
      [-1973, 1662],
      [-2399, 1147],
    ],
    [
      [-1245, 550],
      [-1151, 547],
      [-1135, 586],
      [-1214, 591],
    ],
  ],
  stations: [
    ["Alvik", -828, 901],
    ["Stora mossen", -1160, 737],
    ["Abrahamsberg", -1334, 710],
    ["Brommaplan", -1626, 643],
  ],
};
const djurgarden: DistrictMap = {
  id: "norra-djurgarden",
  name: "Norra Djurgården",
  zones: [
    {
      id: "norra-djurgarden-ekhagen",
      name: "Ekhagen",
      label: [711, -665],
      ring: [
        [615, -743],
        [681, -780],
        [758, -737],
        [829, -642],
        [797, -564],
        [721, -569],
        [610, -626],
      ],
      note: "The Ekhagsvägen and Docentbacken blocks north of the university. Other parts of Norra Djurgården remain outside this outline.",
    },
  ],
  roads: [
    [
      "Roslagsvägen",
      [
        [582, -805],
        [601, -679],
        [608, -483],
      ],
    ],
    [
      "Ekhagsvägen",
      [
        [664, -646],
        [700, -644],
        [709, -684],
        [701, -715],
      ],
    ],
    [
      "Torphagsvägen",
      [
        [659, -611],
        [671, -679],
        [682, -749],
      ],
    ],
    [
      "Docentbacken",
      [
        [737, -682],
        [744, -648],
        [766, -633],
        [778, -597],
      ],
    ],
  ],
  parks: [
    [
      [616, -611],
      [711, -562],
      [786, -559],
      [851, -456],
      [620, -465],
    ],
    [
      [512, -795],
      [562, -786],
      [597, -489],
      [480, -460],
    ],
  ],
  water: [
    [
      [643, -804],
      [783, -818],
      [876, -702],
      [847, -558],
      [798, -540],
      [843, -651],
      [771, -748],
    ],
  ],
};
export const north: DistrictMap[] = [bromma, djurgarden];

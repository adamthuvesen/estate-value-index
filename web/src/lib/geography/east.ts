import type { Point } from "../vasastan";
import type { DistrictMap } from "./types";

// Informal buyer areas. Keep the edges facing Vasastan coincident with its
// Tegnérgatan and Birger Jarlsgatan lines, including the junction at Tegnérgatan.
const tegner: Point = [928, 547];
const svea: Point = [775, 624.5];
const kungsgatan: Point = [855, 765];
const bridge: Point = [620, 900];
const sture: Point = [990, 715];
const nybro: Point = [1130, 878];
const birger: Point = [975, 682];
const square: Point = [1056, 770];
const jarlsRoad: Point[] = [tegner, birger, sture, square, nybro];
const norrmalm: DistrictMap = {
  id: "norrmalm",
  name: "Norrmalm",
  zones: [
    {
      id: "norrmalm-tegner",
      name: "Tegnérkvarteren",
      label: [687, 743],
      ring: [[516, 709], [607, 715], [622, 702], svea, kungsgatan, bridge],
      note: "The blocks between Tegnérgatan and Kungsgatan on the west side of Sveavägen.",
    },
    {
      id: "norrmalm-johannes",
      name: "Johannes",
      label: [889, 668],
      ring: [svea, tegner, birger, sture, kungsgatan],
      note: "The rise around Johannes kyrka, east of Sveavägen and north of Kungsgatan.",
    },
    {
      id: "norrmalm-klara",
      name: "Klara",
      label: [758, 924],
      ring: [bridge, kungsgatan, [880, 1030], [682, 1030]],
      note: "The station side of the centre, from Kungsbron towards the waterfront at Stadshusbron.",
    },
    {
      id: "norrmalm-city",
      name: "City",
      label: [969, 867],
      ring: [kungsgatan, sture, square, nybro, [1105, 1000], [990, 1030], [880, 1030]],
      note: "From the east side of Hötorget through the shopping streets to Kungsträdgården.",
    },
  ],
  roads: [
    ["Tegnérgatan", [[622, 702], tegner]],
    ["Sveavägen", [svea, kungsgatan, [865, 891]]],
    ["Kungsgatan", [bridge, kungsgatan, sture]],
    [
      "Drottninggatan",
      [
        [730, 633],
        [793, 745],
        [923, 1020],
      ],
    ],
    [
      "Vasagatan",
      [
        [659, 760],
        [753, 1036],
      ],
    ],
    [
      "Regeringsgatan",
      [
        [937, 610],
        [967, 725],
        [954, 914],
      ],
    ],
    [
      "Hamngatan",
      [
        [863, 892],
        [1144, 835],
      ],
    ],
    [
      "Klarabergsgatan",
      [
        [627, 985],
        [863, 892],
      ],
    ],
    ["Birger Jarlsgatan", jarlsRoad],
  ],
  parks: [
    [
      [881, 632],
      [909, 619],
      [944, 663],
      [910, 683],
    ],
    [
      [986, 884],
      [1033, 872],
      [1067, 977],
      [1012, 998],
    ],
  ],
  water: [
    [
      [530, 1041],
      [995, 1030],
      [1114, 999],
      [1190, 1015],
      [1190, 1055],
      [530, 1082],
    ],
    [
      [496, 719],
      [515, 717],
      [612, 903],
      [678, 1042],
      [656, 1042],
      [593, 917],
    ],
  ],
  stations: [
    ["Hötorget", 848, 796],
    ["T-Centralen", 788, 949],
    ["Kungsträdgården", 1038, 937],
  ],
};

// Valhallavägen and the eastern edge of the Stadion blocks separate these two
// buyer districts. The street is a working divider where listing labels overlap.
const stadion: Point = [1293, 456];
const artilleri: Point = [1380, 550];
const valhalla: Point = [1517, 610];
const oxen: Point = [1660, 675];
const tekniska: Point = [1015, 357];
const engelbrekt: Point = [1037, 518];
const karl: Point = [1135, 566];
const linne: Point = [1308, 740];
const narva: Point = [1442, 797];
const skepp: Point = [1258, 838];
const ostermalm: DistrictMap = {
  id: "ostermalm",
  name: "Östermalm",
  zones: [
    {
      id: "ostermalm-ruddammen",
      name: "Ruddammen",
      label: [865, 184],
      ring: [[722, 119], [824, 83], [944, 92], [960, 235], tekniska, [813, 244], [754, 164]],
      note: "The hillside above Valhallavägen by Körsbärsvägen and Ruddammsvägen, towards KTH.",
    },
    {
      id: "ostermalm-lark",
      name: "Lärkstaden",
      label: [940, 397],
      ring: [[813, 244], tekniska, [1075, 398], engelbrekt, [904, 470], [876, 348]],
      note: "The blocks facing Lill-Jans plan between Valhallavägen and Karlavägen, west of Engelbrektsgatan.",
    },
    {
      id: "ostermalm-villa",
      name: "Villastaden",
      label: [1102, 469],
      ring: [[1075, 398], [1186, 449], karl, engelbrekt],
      note: "The blocks around Villagatan and Floragatan. This draft uses Engelbrektsgatan and Sturegatan as the two sides.",
    },
    {
      id: "ostermalm-stadion",
      name: "Stadion",
      label: [1224, 416],
      aliases: ["Sveakvarteren"],
      ring: [
        tekniska,
        [1073, 271],
        [1275, 287],
        [1336, 340],
        stadion,
        artilleri,
        [1370, 636],
        karl,
        [1186, 449],
        [1075, 398],
      ],
      note: "The blocks around Stadion and Sveakvarteren, spanning Valhallavägen towards Karlavägen.",
    },
    {
      id: "ostermalm-torg",
      name: "Östermalmstorg",
      label: [1147, 692],
      ring: [
        [904, 470],
        engelbrekt,
        karl,
        [1370, 636],
        linne,
        skepp,
        square,
        sture,
        birger,
        tegner,
      ],
      note: "From the edge of Humlegården to the market hall and the blocks towards Artillerigatan.",
    },
    {
      id: "ostermalm-karlaplan",
      name: "Karlaplan",
      label: [1490, 718],
      ring: [[1370, 636], artilleri, valhalla, oxen, [1628, 837], narva, linne],
      note: "The streets around Karlaplan and Fältöversten, down to Linnégatan and east towards Oxenstiernsgatan.",
    },
    {
      id: "ostermalm-strand",
      name: "Strandvägen",
      label: [1361, 865],
      ring: [
        square,
        skepp,
        linne,
        narva,
        [1628, 837],
        [1578, 881],
        [1450, 943],
        [1280, 942],
        [1174, 915],
        nybro,
      ],
      note: "The waterfront and the blocks just behind Strandvägen, from Nybroplan towards Diplomatstaden.",
    },
  ],
  roads: [
    ["Valhallavägen", [[813, 244], tekniska, [1075, 398], [1186, 449], artilleri, valhalla, oxen]],
    ["Karlavägen", [[881, 407], engelbrekt, karl, [1370, 636], [1596, 766]]],
    ["Linnégatan", [[1112, 655], linne, narva, [1628, 837]]],
    ["Strandvägen", [nybro, [1265, 907], [1422, 910], [1570, 855]]],
    ["Birger Jarlsgatan", [[754, 164], [813, 244], [876, 348], [904, 470], ...jarlsRoad]],
    ["Engelbrektsgatan", [[1075, 398], engelbrekt, [982, 611]]],
    [
      "Sturegatan",
      [
        [1186, 449],
        [1098, 671],
        [1060, 762],
      ],
    ],
    [
      "Nybrogatan",
      [
        [1280, 490],
        [1182, 692],
        [1144, 873],
      ],
    ],
    ["Skeppargatan", [[1387, 518], linne, skepp, [1235, 913]]],
    ["Narvavägen", [[1418, 666], narva, [1480, 901]]],
    [
      "Banérgatan",
      [
        [1530, 600],
        [1440, 842],
      ],
    ],
    [
      "Östermalmsgatan",
      [
        [947, 406],
        [1083, 486],
        [1395, 636],
      ],
    ],
    [
      "Storgatan",
      [
        [1140, 742],
        [1360, 825],
        [1505, 880],
      ],
    ],
    [
      "Ruddammsvägen",
      [
        [889, 235],
        [864, 146],
        [893, 112],
      ],
    ],
  ],
  parks: [
    [
      [1035, 537],
      [1132, 586],
      [1085, 697],
      [1013, 665],
      [991, 623],
    ],
    [
      [1057, 171],
      [1320, 170],
      [1264, 296],
      [1150, 335],
      [1094, 304],
    ],
  ],
  water: [
    [
      nybro,
      [1174, 915],
      [1280, 942],
      [1450, 943],
      [1578, 881],
      [1660, 913],
      [1520, 969],
      [1232, 1016],
      [1105, 1000],
    ],
  ],
  stations: [
    ["Östermalmstorg", 1084, 772],
    ["Karlaplan", 1418, 666],
    ["Stadion", 1260, 482],
    ["Tekniska högskolan", 1030, 357],
  ],
};
const rind: Point = [1510, 350];
const varta: Point = [1545, 531];
const sand: Point = [1715, 245];
const field: Point = [1660, 514];
const gardet: DistrictMap = {
  id: "gardet",
  name: "Gärdet",
  aliases: ["Ladugårdsgärdet"],
  zones: [
    {
      id: "gardet-nedre",
      name: "Nedre Gärdet",
      label: [1420, 462],
      ring: [stadion, [1336, 340], [1448, 306], rind, varta, valhalla, artilleri],
      note: "The lower blocks around Erik Dahlbergsgatan and Sandelsgatan towards Valhallavägen.",
    },
    {
      id: "gardet-ovre",
      name: "Övre Gärdet",
      label: [1575, 339],
      ring: [rind, [1448, 306], [1470, 242], [1560, 185], [1665, 221], sand, field, varta],
      note: "The higher streets around Rindögatan and Furusundsgatan, including the blocks near the metro.",
    },
    {
      id: "gardet-kampement",
      name: "Kampementet",
      label: [1775, 492],
      ring: [
        varta,
        field,
        sand,
        [1794, 278],
        [1887, 344],
        [1900, 595],
        [1833, 675],
        oxen,
        valhalla,
      ],
      note: "The eastern blocks by Kampementsgatan and Sandhamnsgatan on the edge of the open field.",
    },
  ],
  roads: [
    ["Valhallavägen", [[1243, 469], artilleri, valhalla, oxen]],
    ["Värtavägen", [[1430, 660], varta, [1625, 355], [1686, 252]]],
    [
      "Erik Dahlbergsgatan",
      [
        [1408, 554],
        [1445, 364],
        [1484, 263],
      ],
    ],
    [
      "Rindögatan",
      [
        [1469, 282],
        [1540, 338],
        [1615, 384],
      ],
    ],
    [
      "Sandhamnsgatan",
      [
        [1732, 300],
        [1784, 425],
        [1858, 582],
      ],
    ],
    [
      "Strindbergsgatan",
      [
        [1358, 483],
        [1580, 576],
      ],
    ],
    [
      "Kampementsgatan",
      [
        [1603, 403],
        [1690, 350],
        [1728, 311],
      ],
    ],
    [
      "Furusundsgatan",
      [
        [1498, 263],
        [1625, 344],
      ],
    ],
  ],
  parks: [
    [
      [1538, 541],
      [1653, 421],
      [1728, 352],
      [1790, 437],
      [1844, 615],
      [1805, 697],
      [1651, 664],
    ],
  ],
  water: [
    [
      [1870, 120],
      [1960, 150],
      [1988, 643],
      [1908, 659],
      [1920, 355],
      [1845, 298],
    ],
  ],
  stations: [["Gärdet", 1530, 388]],
};
const gas: Point = [1390, -34],
  squareNorth: Point = [1282, -28],
  slope: Point = [1420, -16],
  depot: Point = [1618, -137],
  west: Point = [1415, 99];
const royalPort: DistrictMap = {
  id: "norra-djurgardsstaden",
  name: "Norra Djurgårdsstaden",
  zones: [
    {
      id: "norra-djurgardsstaden-husar",
      name: "Husarviken",
      label: [1415, -150],
      ring: [squareNorth, [1274, -84], [1348, -174], [1485, -249], [1555, -252], depot, gas],
      note: "The newer blocks along Husarviken, from the western end of Jaktgatan to the northern waterfront.",
    },
    {
      id: "norra-djurgardsstaden-storang",
      name: "Storängstorget",
      label: [1352, 35],
      ring: [squareNorth, gas, slope, west, [1320, 115], [1274, 68]],
      note: "The south-western blocks near Storängstorget and the lower part of Bobergsgatan.",
    },
    {
      id: "norra-djurgardsstaden-hjorthagen",
      name: "Hjorthagen",
      label: [1551, 6],
      ring: [gas, depot, [1688, -73], [1698, 58], [1567, 132], west, slope],
      note: "The older hilltop blocks around Artemisgatan and the Abessinien streets. This draft groups them with the adjacent waterfront district.",
    },
  ],
  roads: [
    ["Bobergsgatan", [[1330, 90], [1338, 2], gas, [1483, -142], [1522, -173]]],
    [
      "Jaktgatan",
      [
        [1326, -46],
        [1346, -101],
        [1374, -145],
      ],
    ],
    [
      "Husarviksgatan",
      [
        [1300, -76],
        [1360, -145],
        [1525, -234],
      ],
    ],
    [
      "Artemisgatan",
      [
        [1510, -64],
        [1590, -30],
        [1652, 43],
      ],
    ],
    [
      "Dianavägen",
      [
        [1540, -65],
        [1595, -81],
        [1651, -7],
      ],
    ],
    [
      "Älvkarleövägen",
      [
        [1436, 20],
        [1486, 41],
        [1535, 46],
      ],
    ],
    [
      "Motalavägen",
      [
        [1440, 62],
        [1529, 80],
      ],
    ],
    [
      "Storängsgatan",
      [
        [1340, 74],
        [1350, -2],
      ],
    ],
  ],
  water: [
    [
      [1200, -130],
      [1290, -173],
      [1450, -280],
      [1551, -276],
      [1492, -255],
      [1359, -180],
      [1264, -105],
    ],
    [
      [1639, -247],
      [1772, -229],
      [1712, 70],
      [1694, -79],
      [1626, -122],
    ],
  ],
  parks: [
    [
      [1184, -116],
      [1255, -104],
      [1269, 69],
      [1355, 158],
      [1275, 192],
      [1178, 66],
    ],
  ],
  stations: [["Ropsten", 1636, -90]],
};
export const east: DistrictMap[] = [norrmalm, ostermalm, gardet, royalPort];

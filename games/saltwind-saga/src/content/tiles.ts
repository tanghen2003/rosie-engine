// Background art of Saltwind Saga, drawn as text. Every tile is original.
// Pixel characters: '.' or '0' = colour 0 of the palette, '1'..'9','a'..'f' = colours 1..15.
// Colour 0 is opaque for metatiles. Light comes from the top-left.

type Rgb = readonly [number, number, number];

const BG_PALETTES = {
  // grass greens 0-4, earth and wood 5-7, sand 8-9, sea a-c, rock d-e, red petals f
  meadow: [
    [16, 40, 32],
    [32, 88, 48],
    [56, 128, 56],
    [96, 168, 64],
    [152, 200, 88],
    [88, 64, 40],
    [144, 104, 64],
    [192, 152, 96],
    [232, 208, 144],
    [248, 240, 200],
    [24, 64, 136],
    [40, 104, 184],
    [88, 160, 224],
    [104, 104, 112],
    [168, 168, 160],
    [232, 80, 72],
  ],
  // outline 0, timber and wood 1-4, stone 5-7, plaster 8-9, roof tiles a-c, lamp glow d, leaf e, cloth blue f
  village: [
    [32, 24, 24],
    [72, 48, 40],
    [120, 80, 48],
    [168, 120, 72],
    [216, 176, 112],
    [104, 96, 96],
    [152, 144, 136],
    [200, 192, 176],
    [240, 232, 208],
    [200, 184, 160],
    [112, 32, 32],
    [176, 56, 40],
    [224, 104, 64],
    [248, 216, 104],
    [56, 112, 56],
    [64, 104, 168],
  ],
  // stone 0-5 (dark to light), glowing water 6-9, bronze a-d, verdigris e-f
  cave: [
    [8, 16, 24],
    [24, 32, 48],
    [40, 56, 72],
    [64, 80, 96],
    [96, 112, 128],
    [144, 160, 168],
    [16, 72, 88],
    [32, 136, 144],
    [96, 208, 200],
    [200, 248, 232],
    [64, 40, 24],
    [128, 80, 40],
    [184, 128, 56],
    [240, 200, 104],
    [48, 96, 80],
    [104, 168, 128],
  ],
} as const satisfies Record<string, readonly Rgb[]>;

type BgPaletteName = keyof typeof BG_PALETTES;
type Metatile = { palette: BgPaletteName; rows: readonly string[]; solid: boolean };

// 16x16 metatiles. The sea (waterA/waterB, shoreN) is solid; bridgeH, dock, door, caveMouth,
// altarStep and stairs are walkable.
const METATILES = {
  grass: {
    palette: 'meadow',
    solid: false,
    rows: [
      '3222212223242222',
      '2222222221312322',
      '2324222222122222',
      '2131222222222222',
      '3211222221222324',
      '2222231222122131',
      '2222232221222212',
      '2222232422222222',
      '2222213123222222',
      '2322221222223242',
      '2222222222221312',
      '3222222222222122',
      '3232422222222222',
      '1213122223142222',
      '1221222231312222',
      '2223223222112223',
    ],
  },
  grassFlowers: {
    palette: 'meadow',
    solid: false,
    rows: [
      '3222212223242222',
      '2222222221312322',
      '232f222222122222',
      '21f9f22222222222',
      '321f122221222324',
      '2221231222192131',
      '2222232221979212',
      '2222232422191222',
      '2222213123212222',
      '2322221222223242',
      '2222292222221312',
      '3222979222222122',
      '323219122222f222',
      '12131122231f9f22',
      '122122223131f122',
      '2223223222111223',
    ],
  },
  tallGrass: {
    palette: 'meadow',
    solid: false,
    rows: [
      '1000311110001101',
      '1313241132411311',
      '3242221022213241',
      '2220001100012221',
      '0031110111130003',
      '4324111311324132',
      '2222113240222122',
      '0000112221000100',
      '0111310001103111',
      '1313241113132411',
      '3242221132422201',
      '2220001122200011',
      '0000113100011131',
      '1130032411311324',
      '1324122213240222',
      '1222100012221000',
    ],
  },
  path: {
    palette: 'meadow',
    solid: false,
    rows: [
      '6667666666665666',
      '6666766657666566',
      '6666766666677566',
      '6666666666555766',
      '6667776665676666',
      '6665556666666676',
      '6566666666666776',
      '7666666666667656',
      '6667666766666666',
      '6656666766666666',
      '6665666677667666',
      '6676665655665566',
      '6677666666766676',
      '6655656656666776',
      '6665665665566556',
      '7666666665666666',
    ],
  },
  sand: {
    palette: 'meadow',
    solid: false,
    rows: [
      '8888887888888888',
      '8888878888889998',
      '8888888788877778',
      '8888888888888888',
      '8899998888888888',
      '8777778988888878',
      '7988888898888889',
      '8888988888888887',
      '8888788899999988',
      '8888888889777788',
      '8888888888888888',
      '8887988888988887',
      '8889788888888888',
      '8798899989878788',
      '9888877789888888',
      '8888888888888878',
    ],
  },
  waterA: {
    palette: 'meadow',
    solid: true,
    rows: [
      'bbbbbbabbbbbbbbb',
      'bb9cbbbbbabbbbba',
      'bcccccbbbbbbbbbb',
      'aaaaabbbbbbbbbbb',
      'bbbbbbbbbbb9cbbb',
      'bbbbbbbbbbccccbb',
      'bbbbbbbbbaaaabbb',
      'bbbbbbbbbbbbbbbb',
      'bbbbb9cbbbbbbbab',
      'bbbbccccbbbbbbbb',
      'bbbaaaabbbbbbbbb',
      'bbbbbbbbbbbbb9cb',
      'cbabbbbbbbbbcccc',
      'bbbbbbb9cbbaaaaa',
      'bbbbbbcccbbbbbbb',
      'bbbbbaaabbbbbbbb',
    ],
  },
  waterB: {
    palette: 'meadow',
    solid: true,
    rows: [
      'bbbbbbabaaabbbbb',
      'bbbbbbbbbabbbbba',
      'bbabbccbbbbbbbbb',
      'bbbbcccccbbbbbbb',
      'bbbaaaaabbbbbbbb',
      'bbbbbbbbbbbbbbcc',
      'cbbbbbbbbbbbbccc',
      'bbbbbbbbbbbbaaaa',
      'bbbbbbbbbbbbbbab',
      'bbbbbbbbccbbbbbb',
      'bbbbbbbccccbbbbb',
      'bbbbbbaaaabbbbbb',
      'ccabbbbbbbbbbbbb',
      'ccccbbbbabbbbbac',
      'aaabbbbbbbccbbaa',
      'bbbbbabbbcccbbbb',
    ],
  },
  shoreN: {
    palette: 'meadow',
    solid: true,
    rows: [
      'bbbbbbabbbbbbbbb',
      'bb9cbbbbbabbbbba',
      'bcccccbbbbbbbbbb',
      'aaaaabbbbbbbbbbb',
      'bbbbbbbbbbb9cbbb',
      'bbbbbbbbbcccccbb',
      'bcbbbcbc99acabcb',
      '99ccb9997799cb99',
      '7799977787779977',
      '8777778788777787',
      '8877888888888888',
      '8887988888988887',
      '8889999888888888',
      '8797777789878788',
      '9888888989888888',
      '8888888888888878',
    ],
  },
  tree: {
    palette: 'meadow',
    solid: true,
    rows: [
      '3222212223242222',
      '2222220000012322',
      '2320004332200222',
      '2103333322213022',
      '3203333222112204',
      '2033332221112201',
      '2034442211123302',
      '2203343112223102',
      '2033433322211002',
      '2033333222111010',
      '2032332200011002',
      '3202320111011102',
      '3230000000000022',
      '1211110760111112',
      '1221110760111112',
      '2223111001111123',
    ],
  },
  rock: {
    palette: 'meadow',
    solid: true,
    rows: [
      '3222212223242222',
      '2222222221312322',
      '2324222222122222',
      '2131220000222222',
      '3211009eee002324',
      '222099ee0eed0131',
      '22099eee0eddd012',
      '2209eeeee0ddd022',
      '209eeeedd0dddd02',
      '20eeeedddd0d0002',
      '220ee00dddd00012',
      '320edd0ddd000022',
      '3230ddddd0000111',
      '121100dd00001111',
      '1221110000111111',
      '2223211111111123',
    ],
  },
  bush: {
    palette: 'meadow',
    solid: true,
    rows: [
      '3222212223242222',
      '2222222221312322',
      '2324222222122222',
      '2131222000222222',
      '3211200433022324',
      '2222044333202131',
      '2220443332920212',
      '2204493443f11022',
      '22033f4433202202',
      '2033340332222202',
      '220344332221f102',
      '32024332f2111022',
      '3230032220100112',
      '1211100211011111',
      '1221111000111112',
      '2223211111111223',
    ],
  },
  bridgeH: {
    palette: 'meadow',
    solid: false,
    rows: [
      'bbbbbbabbbbbbbbb',
      '0000000000000000',
      '9777777797777777',
      '7666666676666666',
      '0555555505555555',
      '5766576657665766',
      '5756575657565756',
      '5766576657665766',
      '5766576657665766',
      '5766576657665766',
      '5766576657665766',
      '5756575657565756',
      '0555055505550555',
      '9777777797777777',
      '0555555505555555',
      '0000000000000000',
    ],
  },
  fence: {
    palette: 'meadow',
    solid: true,
    rows: [
      '3222212223242222',
      '2220022221300322',
      '2309702222097022',
      '2107602222076022',
      '3207602221076024',
      '7707607777076077',
      '5507605555076055',
      '1107601111076011',
      '2207503123075022',
      '2307601222076042',
      '7707607777076077',
      '5507605555076055',
      '1107601111076011',
      '1207602223076022',
      '1210011231100112',
      '2223223222112223',
    ],
  },
  signpost: {
    palette: 'meadow',
    solid: true,
    rows: [
      '3222212223242222',
      '2222222221312322',
      '2000000000000002',
      '2099999999999902',
      '3097777777777604',
      '2097755755777601',
      '2097777777777602',
      '2097555575557602',
      '2066666666666502',
      '2000000000000002',
      '2222220760221312',
      '3222220760222122',
      '3232420760222222',
      '1213120760142222',
      '1221210550112222',
      '2223223222112223',
    ],
  },
  plaza: {
    palette: 'village',
    solid: false,
    rows: [
      '5777757777757777',
      '5766657666557765',
      '5756557555557665',
      '5555555555555555',
      '7775777757777577',
      '7665766657665576',
      '6655755557555576',
      '5555555555555555',
      '7577777577775777',
      '6577675576655766',
      '5575556575555755',
      '5555555555555555',
      '7777577777577757',
      '6665576666576657',
      '5555575555576657',
      '5555555555555555',
    ],
  },
  woodFloor: {
    palette: 'village',
    solid: false,
    rows: [
      '4444144444441444',
      '3333143333331433',
      '3233143323331433',
      '1111011111110111',
      '1444444441444444',
      '1423233331433332',
      '1423333231422323',
      '0111111110111111',
      '4444441444444414',
      '3333331433333314',
      '3333331433332314',
      '1111110111111101',
      '4414444444414444',
      '3314333222314333',
      '2314332223214233',
      '1101111111101111',
    ],
  },
  wall: {
    palette: 'village',
    solid: true,
    rows: [
      '1333333333333333',
      '1222211222222222',
      '1211111111111111',
      '1299999999999999',
      '1298888978888888',
      '1298888888888888',
      '1198888888989888',
      '1298888888888878',
      '1298888898887898',
      '1298898888888888',
      '1198889988888888',
      '1298888888889888',
      '1298888888888888',
      '1333333333333333',
      '1222222222211222',
      '1211111111111111',
    ],
  },
  wallWindow: {
    palette: 'village',
    solid: true,
    rows: [
      '1333333333333333',
      '1222211222222222',
      '1211111111111111',
      '1290000000000999',
      '1290222222220888',
      '129028d228d10888',
      '11902dd22dd10888',
      '1290222222210878',
      '129028d22cc10898',
      '12902dd22cc10888',
      '1190211111110888',
      '1290000000000888',
      '1214444444444188',
      '1331111111111333',
      '1222222222211222',
      '1211111111111111',
    ],
  },
  roof: {
    palette: 'village',
    solid: true,
    rows: [
      'acccacccacccaccc',
      'acbbacbbacbbacbb',
      'acbaacbaacbaacca',
      'aaaaaaaaaaaaaaaa',
      'ccacccacccacccac',
      'bbacbbacbbacbbac',
      'baacbaacbaacbaac',
      'aaaaaaaaaaaaaaaa',
      'acccacccacccaccc',
      'acbbacbbacbbacbb',
      'acbaaccaacbaacca',
      'aaaaaaaaaaaaaaaa',
      'ccacccacccacccac',
      'bbacbbacbbacbbac',
      'caacbaacbaacbaac',
      'aaaaaaaaaaaaaaaa',
    ],
  },
  roofEdge: {
    palette: 'village',
    solid: true,
    rows: [
      'acccacccacccaccc',
      'acbbacbbacbbacbb',
      'acbaacbaacbaacca',
      'aaaaaaaaaaaaaaaa',
      'ccacccacccacccac',
      'bbacbbacbbacbbac',
      'baacbaacbaacbaac',
      'aaaaaaaaaaaaaaaa',
      'acccacccacccaccc',
      'acbbacbbacbbacbb',
      'acbaaccaacbaacca',
      '0aaa0aaa0aaa0aaa',
      '3444344434443444',
      '2333233323332333',
      '1111111111111111',
      '0000000000000000',
    ],
  },
  door: {
    palette: 'village',
    solid: false,
    rows: [
      '1333333333333333',
      '1222211222222222',
      '1211111111111111',
      '1299900000099999',
      '1278013213208688',
      '1270111111110688',
      '1150113213210588',
      '1270113213210678',
      '1270111111110698',
      '1250113213210588',
      '117011321d210688',
      '1270113211210688',
      '1250111111110588',
      '1370113213210633',
      '1270000000000622',
      '1215777777775111',
    ],
  },
  well: {
    palette: 'village',
    solid: true,
    rows: [
      '5000000000000007',
      '0444444444444440',
      '5111111111111115',
      '5030555585550205',
      '7030777787770207',
      '7030763333360206',
      '6030002222100206',
      '5030771222050205',
      '7030000000000207',
      '6030ffffffff0206',
      '5055ff77ffff5505',
      '5077fffff7ff5505',
      '7055555ff5555507',
      '6606665655555057',
      '5550005555000657',
      '5555550000555555',
    ],
  },
  counter: {
    palette: 'village',
    solid: true,
    rows: [
      '0000000000000000',
      '4444444444444444',
      '3433343333334343',
      '3333224433333334',
      '3333333334342344',
      '3333333334433433',
      '2222222222222222',
      '0000000000000000',
      '1222222212222222',
      '1111111211111112',
      '1122223211222232',
      '1122223211222232',
      '1333333213333332',
      '1222222212222222',
      '1111111111111111',
      '0000000000000000',
    ],
  },
  barrel: {
    palette: 'village',
    solid: true,
    rows: [
      '5777757777757777',
      '5766657666557765',
      '5756000000007665',
      '5550424333330555',
      '7770444332330577',
      '7601111111111076',
      '6604221221221076',
      '5506655555555055',
      '7506666666661077',
      '6504221221221066',
      '5504221221221055',
      '5504221221221055',
      '7770655555550757',
      '6660666666660557',
      '5555000000005555',
      '5555555555555555',
    ],
  },
  bed: {
    palette: 'village',
    solid: true,
    rows: [
      '4000000000000004',
      '3033333333333303',
      '3022222222222203',
      '1088888888888801',
      '1088888888889804',
      '1088888888889802',
      '1089999999999803',
      '0088888888888801',
      '4077777777777704',
      '3088fff8fff8f004',
      '308fff8fff8ff004',
      '108ff8fff8fff001',
      '408f8fff8fff8004',
      '3088fff8fff8f003',
      '2022222222222203',
      '1011111111111101',
    ],
  },
  flowerbed: {
    palette: 'village',
    solid: true,
    rows: [
      '7777777777777777',
      '5666566656665665',
      '7610101118011165',
      '7611c111ddd11165',
      '761ccb01eee10165',
      '761eee110e01f165',
      '7600e001111fff65',
      '76111811101eee65',
      '7600ddd00c10e165',
      '7611eee1ccb01165',
      '760f1e11eee11165',
      '76fff11c1e081165',
      '76eee1ccb1888165',
      '760e00eee1eee165',
      '5666566e566e5665',
      '7555555555555555',
    ],
  },
  net: {
    palette: 'village',
    solid: true,
    rows: [
      '5777757777757777',
      '0000000000000000',
      '4444444444444444',
      '2222222222222222',
      '7031766676667317',
      '7038695859580316',
      '6031657556750316',
      '5039585958590315',
      '7031766576667317',
      '6038595869580316',
      '5031557565750315',
      '5039585958590315',
      '7031c66c76c67317',
      '6031cb6cb6cb0317',
      '5031575555570317',
      '5555555555555555',
    ],
  },
  dock: {
    palette: 'village',
    solid: false,
    rows: [
      '4444444444444444',
      '9391933933331993',
      '3322332233293232',
      '0000000000000000',
      '4444444144444444',
      '3331333139391933',
      '2333223122293332',
      '0000000000000000',
      '4444444444444444',
      '3331339339391393',
      '3293232232233223',
      '0000000000000000',
      '4444444444444441',
      '9391333399991331',
      '2222333323322391',
      '0000000000000000',
    ],
  },
  caveFloor: {
    palette: 'cave',
    solid: false,
    rows: [
      '1133111113223111',
      '3363211333233214',
      '3333321363222113',
      '3223321223321431',
      '1222571123214363',
      '2121133112143332',
      '3214333221433333',
      '2113332231113323',
      '3133322221411233',
      '1116363214335712',
      '4311223213333311',
      '3331111113333314',
      '3322146357333613',
      '3332133321133213',
      '3332133332112133',
      '2211133311121133',
    ],
  },
  caveWall: {
    palette: 'cave',
    solid: true,
    rows: [
      '5444333020004400',
      '4432322005444330',
      '4333222054443330',
      '3332220044333220',
      '0222005002332220',
      '0000544400322210',
      '0005444330021000',
      '0004433322000554',
      '0050333222055444',
      '0044022220054443',
      '0443302005004333',
      '0333220544403332',
      '0332200444330220',
      '0322204433320020',
      '0000004333222010',
      '0544430332220000',
    ],
  },
  caveMouth: {
    palette: 'cave',
    solid: false,
    rows: [
      '5444333020004400',
      '4432322005444330',
      '4333244444443330',
      '3332410000143220',
      '0224100000014220',
      '0004100000014210',
      '0041000000001400',
      '0041000000001454',
      '0041000000001444',
      '0041000000001443',
      '0441000000001433',
      '0341000000001432',
      '0341000200001420',
      '0341211111111420',
      '0041111111211410',
      '0512112112112100',
    ],
  },
  pool: {
    palette: 'cave',
    solid: true,
    rows: [
      '1133111113223111',
      '3363211111233214',
      '3333114444112113',
      '3211446666441131',
      '1214666666663163',
      '2146667777666312',
      '3146778879776313',
      '1467799778777631',
      '1468877777788631',
      '1477778777777731',
      '4177877788977711',
      '3147888888887314',
      '3317888888887113',
      '3311378888731113',
      '3332113333112133',
      '2211131111121133',
    ],
  },
  pillar: {
    palette: 'cave',
    solid: true,
    rows: [
      '1103333333333011',
      '3305555555555014',
      '3300333333330013',
      '3200000000000031',
      '1222054423204363',
      '2121054423203332',
      '3214054423203333',
      '21130fefefe03323',
      '31330efefef01233',
      '1116054423205712',
      '4311054423203311',
      '3331054423203314',
      '3322054423203613',
      '3330555555550213',
      '3330333333330000',
      '2210000000000000',
    ],
  },
  altarStep: {
    palette: 'cave',
    solid: false,
    rows: [
      '5555555555555555',
      '3444414344444443',
      '2222201222221122',
      '1111111111111111',
      '5555555555555555',
      '4444443444441434',
      '2212222212220212',
      '1111111111111111',
      '5555555555555555',
      '4431444344444344',
      '2220222222222222',
      '1111111111111111',
      '5555555555555555',
      '4344434443144444',
      '2221222222022122',
      '1111111111111111',
    ],
  },
  bellAltar: {
    palette: 'cave',
    solid: true,
    rows: [
      '1133110000223111',
      '336320dcba033214',
      '3333000000002113',
      '3220d9cbbbba0431',
      '1220dcbbb0ba0363',
      '2120dcbb0bba0332',
      '3210dcbbb0ba0333',
      '2110dcfb0bfa0323',
      '310dcbbbb0eba033',
      '110ddcccc0cbb012',
      '40dcbbbb0bbfaa01',
      '00aaaaaaaaaaaa00',
      '0555555555555550',
      '0e3f3e3f3e3f3e30',
      '0222222222222220',
      '0000000000000000',
    ],
  },
  chestClosed: {
    palette: 'cave',
    solid: true,
    rows: [
      '1133111113223111',
      '3363211333233214',
      '3333321363222113',
      '3223321223321431',
      '1200000000000063',
      '210dddddddddd032',
      '320caccccccac033',
      '210caccccccac023',
      '310babbddbbab033',
      '1100000dd0000012',
      '430babb0abbab011',
      '330babbccbbab014',
      '330babbbbbbab013',
      '330aaaaaaaaaa013',
      '3300000000000033',
      '2200000000000003',
    ],
  },
  chestOpen: {
    palette: 'cave',
    solid: true,
    rows: [
      '1133111113223111',
      '3300000000000014',
      '330babbbbbbab013',
      '320aaaaaaaaaa031',
      '120aaaaaaaaaa063',
      '210cccccccccc032',
      '320a00100100a033',
      '210a000aa000a023',
      '310a00000000a033',
      '110dddddddddd012',
      '430babb0abbab011',
      '330babbddbbab014',
      '330babbbbbbab013',
      '330aaaaaaaaaa013',
      '3300000000000033',
      '2200000000000003',
    ],
  },
  stairs: {
    palette: 'cave',
    solid: false,
    rows: [
      '4355555555555521',
      '4333333333333321',
      '4311111111111121',
      '4311111111111121',
      '4322222222222221',
      '4311111111111121',
      '4311111111111121',
      '4311111111111121',
      '4300000000000021',
      '4300000000000021',
      '4311111111111121',
      '4300000000000021',
      '4300000000000021',
      '4300000000000021',
      '4300000000000021',
      '4300000000000021',
    ],
  },
} as const satisfies Record<string, Metatile>;

// ---------------------------------------------------------------------------
// Battle backdrops: 256x144 indexed images, generated with integer maths only.

const BACKDROP_W = 256;
const BACKDROP_H = 144;

const COAST_PALETTE: readonly Rgb[] = [
  [24, 32, 64],
  [64, 112, 200],
  [96, 152, 224],
  [144, 192, 240],
  [200, 224, 248],
  [248, 248, 248],
  [176, 192, 224],
  [32, 88, 160],
  [48, 128, 192],
  [136, 208, 232],
  [232, 216, 160],
  [200, 168, 112],
  [152, 120, 80],
  [72, 136, 64],
  [128, 184, 80],
  [40, 80, 48],
];

const SHRINE_PALETTE: readonly Rgb[] = [
  [0, 0, 8],
  [16, 16, 32],
  [24, 32, 48],
  [40, 48, 72],
  [64, 72, 96],
  [96, 104, 128],
  [136, 144, 160],
  [8, 48, 64],
  [16, 96, 112],
  [40, 160, 168],
  [120, 224, 216],
  [216, 248, 240],
  [24, 64, 72],
  [40, 104, 104],
  [56, 40, 56],
  [88, 64, 80],
];

// 4x4 ordered-dither thresholds (0..15); the pattern repeats inside every 8x8 tile.
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function noise(x: number, y: number, seed: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) & 255;
}

// Blend from colour a (t = 0) to colour b (t = 16) with an ordered dither.
function dither(x: number, y: number, a: number, b: number, t: number): number {
  return (BAYER4[(y & 3) * 4 + (x & 3)] ?? 0) < t ? b : a;
}

// Gradient across a run of rows, stepping once per 4 rows so tiles repeat sideways.
function bandGradient(x: number, y: number, y0: number, y1: number, a: number, b: number): number {
  const step = (y - y0) >> 2;
  const steps = Math.max(1, (y1 - y0) >> 2);
  return dither(x, y, a, b, Math.min(16, ((step * 16) / steps) | 0));
}

function absi(v: number): number {
  return v < 0 ? -v : v;
}

// Triangle wave with the given period and amplitude.
function tri(v: number, period: number, amp: number): number {
  const p = ((v % period) + period) % period;
  const half = period >> 1;
  return (((p < half ? p : period - p) * amp * 2) / period) | 0;
}

type Blob = readonly [number, number, number, number]; // cx, cy, rx, ry

function inBlobs(blobs: readonly Blob[], x: number, y: number): boolean {
  for (const [cx, cy, rx, ry] of blobs) {
    const dx = x - cx;
    const dy = y - cy;
    if (dx * dx * ry * ry + dy * dy * rx * rx <= rx * rx * ry * ry) return true;
  }
  return false;
}

function coastPixel(x: number, y: number): number {
  const horizon = 72;
  // headland on the right, a dark green ridge rising over the horizon
  const ridgeTop =
    horizon - 2 - (x > 196 ? Math.min(14, ((x - 196) * 14) / 40) | 0 : -99) + (tri(x, 12, 2) | 0);
  if (x > 196 && y >= ridgeTop && y < horizon + 2) {
    if (y === ridgeTop) return 14;
    return y < ridgeTop + 3 && (x & 1) === 0 ? 13 : 15;
  }
  if (y < horizon) {
    // clouds
    const clouds: readonly Blob[] = [
      [40, 26, 22, 7],
      [58, 22, 14, 8],
      [24, 30, 14, 5],
      [70, 29, 16, 5],
      [150, 46, 18, 5],
      [166, 42, 12, 6],
      [178, 48, 14, 4],
      [226, 14, 18, 6],
      [242, 11, 12, 6],
      [210, 18, 10, 4],
      [110, 60, 12, 3],
      [122, 58, 8, 3],
    ];
    if (inBlobs(clouds, x, y)) {
      const base = inBlobs(clouds, x, y + 3) ? (inBlobs(clouds, x - 2, y - 2) ? 5 : 5) : 6;
      if (!inBlobs(clouds, x, y + 1)) return 6;
      if (base === 6) return dither(x, y, 5, 6, 8);
      return inBlobs(clouds, x - 1, y - 2) ? 5 : 4;
    }
    if (y < 24) return bandGradient(x, y, 0, 24, 1, 2);
    if (y < 48) return bandGradient(x, y, 24, 48, 2, 3);
    if (y < 68) return bandGradient(x, y, 48, 68, 3, 4);
    return 4;
  }
  // shore line, wavy foam
  const shoreY = 100 + tri(x, 64, 4) - tri(x + 13, 24, 2);
  if (y < shoreY - 1) {
    if (y === horizon) return 7;
    let c = bandGradient(x, y, horizon, 100, 7, 8);
    const g = noise(x >> 3, y, 7);
    if (g < 26 && ((x + y * 3) & 7) < 4) c = 9;
    else if (g > 236 && ((x + y) & 7) < 3) c = 4;
    if (y >= shoreY - 4 && ((x >> 2) + y) % 5 === 0) c = 9;
    return c;
  }
  if (y < shoreY + 1) return 5; // foam
  if (y < shoreY + 3) return dither(x, y, 11, 10, 6);
  // sand, a touch darker toward the front
  let c = y < 124 ? 10 : bandGradient(x, y, 124, 144, 10, 11);
  const n = noise(x & 15, y & 15, 3);
  if (n < 10) c = 11;
  else if (n > 250) c = 5;
  // ripples
  if ((y - shoreY) % 9 === 5 && tri(x + y * 2, 40, 10) > 6) c = 11;
  // grass tufts
  const cellX = x >> 4;
  const cellY = (y - 104) >> 3;
  if (y >= 104 && noise(cellX, cellY, 11) < 70) {
    const tx = (cellX << 4) + 4 + (noise(cellX, cellY, 12) & 7);
    const ty = 104 + (cellY << 3) + 6;
    const dx = x - tx;
    const dy = ty - y;
    if (dy >= 0 && dy <= 5) {
      if (dx === 0 || ((dx === -2 || dx === 2) && dy <= 3) || ((dx === -4 || dx === 4) && dy <= 1))
        return dy >= 4 ? 14 : 13;
      if (dy === 0 && dx >= -5 && dx <= 5) return 15;
    }
  }
  // grassy dune edges at both sides
  const edge = x < 128 ? 30 - ((y - 104) >> 1) - x : x - 226 + ((y - 104) >> 1);
  if (y >= 108 && edge > 0)
    return edge > 6 ? (noise(x & 15, y & 15, 5) < 60 ? 15 : 13) : dither(x, y, c, 13, edge * 2);
  return c;
}

function shrinePixel(x: number, y: number): number {
  const waterTop = 84;
  const floorTop = 104;
  // stalactites hanging from the ceiling
  const spikes: readonly (readonly [number, number, number])[] = [
    [14, 9, 42],
    [40, 6, 26],
    [62, 8, 36],
    [92, 5, 20],
    [118, 7, 30],
    [146, 5, 18],
    [170, 9, 40],
    [198, 6, 24],
    [222, 8, 34],
    [248, 6, 28],
    [80, 4, 14],
    [134, 4, 12],
    [210, 4, 14],
  ];
  for (const [sx, sw, sh] of spikes) {
    const dx = absi(x - sx);
    if (dx > sw) continue;
    const len = (sh - (dx * sh) / sw) | 0;
    if (y < len) {
      if (y >= len - 2 && dx <= 1) return 13; // wet glowing tip
      if (x - sx <= -sw + 2) return 2;
      if (x < sx) return y > len - 6 ? 5 : 4;
      if (x === sx) return 4;
      return x - sx > sw >> 1 ? 2 : 3;
    }
  }
  if (y < waterTop) {
    // rock shelves at the water's edge, rim-lit by the glow
    const shelf = waterTop - 4 - tri(x + 8, 64, 16) - tri(x, 16, 4);
    if (y >= shelf) {
      if (y === shelf) return 13;
      if (y === shelf + 1) return dither(x, y, 12, 13, 8);
      const d = y - shelf;
      const seam = (x + (d >> 1) * 3) % 16 === 0;
      if (seam) return 1;
      return d < 6 ? dither(x, y, 3, 12, 6) : bandGradient(x, y, shelf, waterTop, 3, 12);
    }
    // back wall: dark at the top, faint teal toward the water, with rock strata
    let c =
      y < 32
        ? dither(x, y, 0, 1, (y >> 2) * 2)
        : y < 60
          ? bandGradient(x, y, 32, 60, 1, 2)
          : bandGradient(x, y, 60, waterTop, 2, 12);
    const strata = (y + tri(x, 64, 6) + tri(x + 4, 16, 2)) % 11;
    if (y > 24 && strata === 0) c = y < 56 ? 3 : 13;
    else if (y > 24 && strata === 1) c = y < 56 ? 0 : 1;
    return c;
  }
  if (y < floorTop) {
    // glowing water with shimmer lines
    let c = bandGradient(x, y, waterTop, floorTop, 8, 9);
    if (y === waterTop) c = 10;
    const w = (x + tri(y * 7, 40, 12) + y * 3) & 31;
    if (w < 6 && (y & 1) === 0) c = 10;
    else if (w > 26 && (y & 3) === 1) c = 7;
    if (noise((x >> 2) & 15, y, 9) < 8) c = 11;
    return c;
  }
  // stone floor with perspective flagstones
  const depth = y - floorTop;
  if (depth === 0) return 6;
  if (depth === 1) return 13;
  let c = depth < 8 ? dither(x, y, 4, 3, depth * 2) : 3;
  const n = noise(x & 15, y & 15, 4);
  if (n < 14) c = 4;
  else if (n > 240) c = 2;
  const rows = [8, 18, 30];
  for (const r of rows) if (depth === r) c = 2;
  // seams converge toward a vanishing point above the middle
  const vx = 128;
  const vdepth = depth + 40;
  for (let k = -6; k <= 6; k++) {
    const sx = vx + (((k * 26 * vdepth) / 40) | 0) + k * 4;
    if (x === sx) c = 2;
    if (x === sx + 1 && depth > 2) c = c === 2 ? 2 : 4;
  }
  // puddles reflecting the glow
  const p1 = (((x - 56) * (x - 56)) >> 4) + (y - 122) * (y - 122) * 4;
  const p2 = (((x - 200) * (x - 200)) >> 4) + (y - 134) * (y - 134) * 4;
  const p = p1 < p2 ? p1 : p2;
  if (p < 64) return p < 16 && (y & 1) === 0 ? 9 : 8;
  if (p < 100) return dither(x, y, c, 7, 8);
  return c;
}

function battleBackdrop(kind: 'coast' | 'shrine'): { palette: readonly Rgb[]; pixels: Uint8Array } {
  const pixels = new Uint8Array(BACKDROP_W * BACKDROP_H);
  const pixel = kind === 'coast' ? coastPixel : shrinePixel;
  for (let y = 0; y < BACKDROP_H; y++) {
    for (let x = 0; x < BACKDROP_W; x++) pixels[y * BACKDROP_W + x] = pixel(x, y) & 15;
  }
  return { palette: kind === 'coast' ? COAST_PALETTE : SHRINE_PALETTE, pixels };
}

export { Rgb, BgPaletteName, Metatile, BG_PALETTES, METATILES, battleBackdrop };

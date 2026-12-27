/** 5x7 LED font for ASCII 32-126: five column bytes per glyph, lowest bit at the top (bit 7 is the descender row). */
const COLUMNS =
  '0000000000 00005f0000 0007000700 147f147f14 242a7f2a12 2313086462 3649562050 0005030000 001c224100 0041221c00 2a1c7f1c2a 08083e0808 0050300000 0808080808 0060600000 2010080402 ' +
  '3e5149453e 00427f4000 4261514946 2141454b31 1814127f10 2745454539 3c4a494930 0171090503 3649494936 064949291e 0036360000 0056360000 0814224100 1414141414 0041221408 0201510906 ' +
  '324979413e 7e1111117e 7f49494936 3e41414122 7f4141221c 7f49494941 7f09090901 3e4149497a 7f0808087f 00417f4100 2040413f01 7f08142241 7f40404040 7f020c027f 7f0408107f 3e4141413e ' +
  '7f09090906 3e4151215e 7f09192946 4649494931 01017f0101 3f4040403f 1f2040201f 3f4038403f 6314081463 0708700807 6151494543 007f414100 0204081020 0041417f00 0402010204 4040404040 ' +
  '0001020400 2054545478 7f48444438 3844444420 384444487f 3854545418 087e090102 18a4a4a47c 7f08040478 00447d4000 4080847d00 7f10284400 00417f4000 7c04180478 7c08040478 3844444438 ' +
  'fc24242418 18242418fc 7c08040408 4854545420 043f444020 3c4040207c 1c2040201c 3c4030403c 4428102844 1ca0a0a07c 4464544c44 0008364100 00007f0000 0041360800 0804081008';

const LARGE = COLUMNS.split(' ').map((glyph) => glyph.match(/../g).map((byte) => parseInt(byte, 16)));

/** 3x5 font for labels: five rows of three. */
const SMALL = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111',
  9: '111101111001110', '/': '001001010100100', '.': '000000000000010',
};

/** Reduces text to what the font can show: "Cañadon" becomes "Canadon". */
export function toAscii(text) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '?');
}

/** Calls plot(x, y) for each lit pixel. */
export function drawLarge(text, x, y, scale, plot) {
  for (const char of toAscii(text)) {
    LARGE[char.charCodeAt(0) - 32].forEach((bits, column) => {
      for (let row = 0; row < 8; row++) if (bits & (1 << row)) block(x + column * scale, y + row * scale, scale, plot);
    });
    x += 6 * scale;
  }
}

export function drawSmall(text, x, y, scale, plot) {
  for (const char of text.toUpperCase()) {
    [...(SMALL[char] ?? '')].forEach((bit, i) => {
      if (bit === '1') block(x + (i % 3) * scale, y + Math.floor(i / 3) * scale, scale, plot);
    });
    x += 4 * scale;
  }
}

export const largeWidth = (text, scale = 1) => (text.length * 6 - 1) * scale;

function block(x, y, scale, plot) {
  for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) plot(x + dx, y + dy);
}

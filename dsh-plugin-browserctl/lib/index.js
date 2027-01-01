import { createRequire as __dshCreateRequire } from 'node:module';
const require = __dshCreateRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/qrcode/lib/can-promise.js
var require_can_promise = __commonJS({
  "node_modules/qrcode/lib/can-promise.js"(exports, module) {
    module.exports = function() {
      return typeof Promise === "function" && Promise.prototype && Promise.prototype.then;
    };
  }
});

// node_modules/qrcode/lib/core/utils.js
var require_utils = __commonJS({
  "node_modules/qrcode/lib/core/utils.js"(exports) {
    var toSJISFunction;
    var CODEWORDS_COUNT = [
      0,
      // Not used
      26,
      44,
      70,
      100,
      134,
      172,
      196,
      242,
      292,
      346,
      404,
      466,
      532,
      581,
      655,
      733,
      815,
      901,
      991,
      1085,
      1156,
      1258,
      1364,
      1474,
      1588,
      1706,
      1828,
      1921,
      2051,
      2185,
      2323,
      2465,
      2611,
      2761,
      2876,
      3034,
      3196,
      3362,
      3532,
      3706
    ];
    exports.getSymbolSize = function getSymbolSize(version) {
      if (!version) throw new Error('"version" cannot be null or undefined');
      if (version < 1 || version > 40) throw new Error('"version" should be in range from 1 to 40');
      return version * 4 + 17;
    };
    exports.getSymbolTotalCodewords = function getSymbolTotalCodewords(version) {
      return CODEWORDS_COUNT[version];
    };
    exports.getBCHDigit = function(data) {
      let digit = 0;
      while (data !== 0) {
        digit++;
        data >>>= 1;
      }
      return digit;
    };
    exports.setToSJISFunction = function setToSJISFunction(f) {
      if (typeof f !== "function") {
        throw new Error('"toSJISFunc" is not a valid function.');
      }
      toSJISFunction = f;
    };
    exports.isKanjiModeEnabled = function() {
      return typeof toSJISFunction !== "undefined";
    };
    exports.toSJIS = function toSJIS(kanji) {
      return toSJISFunction(kanji);
    };
  }
});

// node_modules/qrcode/lib/core/error-correction-level.js
var require_error_correction_level = __commonJS({
  "node_modules/qrcode/lib/core/error-correction-level.js"(exports) {
    exports.L = { bit: 1 };
    exports.M = { bit: 0 };
    exports.Q = { bit: 3 };
    exports.H = { bit: 2 };
    function fromString(string) {
      if (typeof string !== "string") {
        throw new Error("Param is not a string");
      }
      const lcStr = string.toLowerCase();
      switch (lcStr) {
        case "l":
        case "low":
          return exports.L;
        case "m":
        case "medium":
          return exports.M;
        case "q":
        case "quartile":
          return exports.Q;
        case "h":
        case "high":
          return exports.H;
        default:
          throw new Error("Unknown EC Level: " + string);
      }
    }
    exports.isValid = function isValid(level) {
      return level && typeof level.bit !== "undefined" && level.bit >= 0 && level.bit < 4;
    };
    exports.from = function from(value, defaultValue) {
      if (exports.isValid(value)) {
        return value;
      }
      try {
        return fromString(value);
      } catch (e) {
        return defaultValue;
      }
    };
  }
});

// node_modules/qrcode/lib/core/bit-buffer.js
var require_bit_buffer = __commonJS({
  "node_modules/qrcode/lib/core/bit-buffer.js"(exports, module) {
    function BitBuffer() {
      this.buffer = [];
      this.length = 0;
    }
    BitBuffer.prototype = {
      get: function(index) {
        const bufIndex = Math.floor(index / 8);
        return (this.buffer[bufIndex] >>> 7 - index % 8 & 1) === 1;
      },
      put: function(num, length) {
        for (let i = 0; i < length; i++) {
          this.putBit((num >>> length - i - 1 & 1) === 1);
        }
      },
      getLengthInBits: function() {
        return this.length;
      },
      putBit: function(bit) {
        const bufIndex = Math.floor(this.length / 8);
        if (this.buffer.length <= bufIndex) {
          this.buffer.push(0);
        }
        if (bit) {
          this.buffer[bufIndex] |= 128 >>> this.length % 8;
        }
        this.length++;
      }
    };
    module.exports = BitBuffer;
  }
});

// node_modules/qrcode/lib/core/bit-matrix.js
var require_bit_matrix = __commonJS({
  "node_modules/qrcode/lib/core/bit-matrix.js"(exports, module) {
    function BitMatrix(size) {
      if (!size || size < 1) {
        throw new Error("BitMatrix size must be defined and greater than 0");
      }
      this.size = size;
      this.data = new Uint8Array(size * size);
      this.reservedBit = new Uint8Array(size * size);
    }
    BitMatrix.prototype.set = function(row, col, value, reserved) {
      const index = row * this.size + col;
      this.data[index] = value;
      if (reserved) this.reservedBit[index] = true;
    };
    BitMatrix.prototype.get = function(row, col) {
      return this.data[row * this.size + col];
    };
    BitMatrix.prototype.xor = function(row, col, value) {
      this.data[row * this.size + col] ^= value;
    };
    BitMatrix.prototype.isReserved = function(row, col) {
      return this.reservedBit[row * this.size + col];
    };
    module.exports = BitMatrix;
  }
});

// node_modules/qrcode/lib/core/alignment-pattern.js
var require_alignment_pattern = __commonJS({
  "node_modules/qrcode/lib/core/alignment-pattern.js"(exports) {
    var getSymbolSize = require_utils().getSymbolSize;
    exports.getRowColCoords = function getRowColCoords(version) {
      if (version === 1) return [];
      const posCount = Math.floor(version / 7) + 2;
      const size = getSymbolSize(version);
      const intervals = size === 145 ? 26 : Math.ceil((size - 13) / (2 * posCount - 2)) * 2;
      const positions = [size - 7];
      for (let i = 1; i < posCount - 1; i++) {
        positions[i] = positions[i - 1] - intervals;
      }
      positions.push(6);
      return positions.reverse();
    };
    exports.getPositions = function getPositions(version) {
      const coords = [];
      const pos = exports.getRowColCoords(version);
      const posLength = pos.length;
      for (let i = 0; i < posLength; i++) {
        for (let j = 0; j < posLength; j++) {
          if (i === 0 && j === 0 || // top-left
          i === 0 && j === posLength - 1 || // bottom-left
          i === posLength - 1 && j === 0) {
            continue;
          }
          coords.push([pos[i], pos[j]]);
        }
      }
      return coords;
    };
  }
});

// node_modules/qrcode/lib/core/finder-pattern.js
var require_finder_pattern = __commonJS({
  "node_modules/qrcode/lib/core/finder-pattern.js"(exports) {
    var getSymbolSize = require_utils().getSymbolSize;
    var FINDER_PATTERN_SIZE = 7;
    exports.getPositions = function getPositions(version) {
      const size = getSymbolSize(version);
      return [
        // top-left
        [0, 0],
        // top-right
        [size - FINDER_PATTERN_SIZE, 0],
        // bottom-left
        [0, size - FINDER_PATTERN_SIZE]
      ];
    };
  }
});

// node_modules/qrcode/lib/core/mask-pattern.js
var require_mask_pattern = __commonJS({
  "node_modules/qrcode/lib/core/mask-pattern.js"(exports) {
    exports.Patterns = {
      PATTERN000: 0,
      PATTERN001: 1,
      PATTERN010: 2,
      PATTERN011: 3,
      PATTERN100: 4,
      PATTERN101: 5,
      PATTERN110: 6,
      PATTERN111: 7
    };
    var PenaltyScores = {
      N1: 3,
      N2: 3,
      N3: 40,
      N4: 10
    };
    exports.isValid = function isValid(mask) {
      return mask != null && mask !== "" && !isNaN(mask) && mask >= 0 && mask <= 7;
    };
    exports.from = function from(value) {
      return exports.isValid(value) ? parseInt(value, 10) : void 0;
    };
    exports.getPenaltyN1 = function getPenaltyN1(data) {
      const size = data.size;
      let points = 0;
      let sameCountCol = 0;
      let sameCountRow = 0;
      let lastCol = null;
      let lastRow = null;
      for (let row = 0; row < size; row++) {
        sameCountCol = sameCountRow = 0;
        lastCol = lastRow = null;
        for (let col = 0; col < size; col++) {
          let module2 = data.get(row, col);
          if (module2 === lastCol) {
            sameCountCol++;
          } else {
            if (sameCountCol >= 5) points += PenaltyScores.N1 + (sameCountCol - 5);
            lastCol = module2;
            sameCountCol = 1;
          }
          module2 = data.get(col, row);
          if (module2 === lastRow) {
            sameCountRow++;
          } else {
            if (sameCountRow >= 5) points += PenaltyScores.N1 + (sameCountRow - 5);
            lastRow = module2;
            sameCountRow = 1;
          }
        }
        if (sameCountCol >= 5) points += PenaltyScores.N1 + (sameCountCol - 5);
        if (sameCountRow >= 5) points += PenaltyScores.N1 + (sameCountRow - 5);
      }
      return points;
    };
    exports.getPenaltyN2 = function getPenaltyN2(data) {
      const size = data.size;
      let points = 0;
      for (let row = 0; row < size - 1; row++) {
        for (let col = 0; col < size - 1; col++) {
          const last = data.get(row, col) + data.get(row, col + 1) + data.get(row + 1, col) + data.get(row + 1, col + 1);
          if (last === 4 || last === 0) points++;
        }
      }
      return points * PenaltyScores.N2;
    };
    exports.getPenaltyN3 = function getPenaltyN3(data) {
      const size = data.size;
      let points = 0;
      let bitsCol = 0;
      let bitsRow = 0;
      for (let row = 0; row < size; row++) {
        bitsCol = bitsRow = 0;
        for (let col = 0; col < size; col++) {
          bitsCol = bitsCol << 1 & 2047 | data.get(row, col);
          if (col >= 10 && (bitsCol === 1488 || bitsCol === 93)) points++;
          bitsRow = bitsRow << 1 & 2047 | data.get(col, row);
          if (col >= 10 && (bitsRow === 1488 || bitsRow === 93)) points++;
        }
      }
      return points * PenaltyScores.N3;
    };
    exports.getPenaltyN4 = function getPenaltyN4(data) {
      let darkCount = 0;
      const modulesCount = data.data.length;
      for (let i = 0; i < modulesCount; i++) darkCount += data.data[i];
      const k = Math.abs(Math.ceil(darkCount * 100 / modulesCount / 5) - 10);
      return k * PenaltyScores.N4;
    };
    function getMaskAt(maskPattern, i, j) {
      switch (maskPattern) {
        case exports.Patterns.PATTERN000:
          return (i + j) % 2 === 0;
        case exports.Patterns.PATTERN001:
          return i % 2 === 0;
        case exports.Patterns.PATTERN010:
          return j % 3 === 0;
        case exports.Patterns.PATTERN011:
          return (i + j) % 3 === 0;
        case exports.Patterns.PATTERN100:
          return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
        case exports.Patterns.PATTERN101:
          return i * j % 2 + i * j % 3 === 0;
        case exports.Patterns.PATTERN110:
          return (i * j % 2 + i * j % 3) % 2 === 0;
        case exports.Patterns.PATTERN111:
          return (i * j % 3 + (i + j) % 2) % 2 === 0;
        default:
          throw new Error("bad maskPattern:" + maskPattern);
      }
    }
    exports.applyMask = function applyMask(pattern, data) {
      const size = data.size;
      for (let col = 0; col < size; col++) {
        for (let row = 0; row < size; row++) {
          if (data.isReserved(row, col)) continue;
          data.xor(row, col, getMaskAt(pattern, row, col));
        }
      }
    };
    exports.getBestMask = function getBestMask(data, setupFormatFunc) {
      const numPatterns = Object.keys(exports.Patterns).length;
      let bestPattern = 0;
      let lowerPenalty = Infinity;
      for (let p = 0; p < numPatterns; p++) {
        setupFormatFunc(p);
        exports.applyMask(p, data);
        const penalty = exports.getPenaltyN1(data) + exports.getPenaltyN2(data) + exports.getPenaltyN3(data) + exports.getPenaltyN4(data);
        exports.applyMask(p, data);
        if (penalty < lowerPenalty) {
          lowerPenalty = penalty;
          bestPattern = p;
        }
      }
      return bestPattern;
    };
  }
});

// node_modules/qrcode/lib/core/error-correction-code.js
var require_error_correction_code = __commonJS({
  "node_modules/qrcode/lib/core/error-correction-code.js"(exports) {
    var ECLevel = require_error_correction_level();
    var EC_BLOCKS_TABLE = [
      // L  M  Q  H
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      2,
      2,
      1,
      2,
      2,
      4,
      1,
      2,
      4,
      4,
      2,
      4,
      4,
      4,
      2,
      4,
      6,
      5,
      2,
      4,
      6,
      6,
      2,
      5,
      8,
      8,
      4,
      5,
      8,
      8,
      4,
      5,
      8,
      11,
      4,
      8,
      10,
      11,
      4,
      9,
      12,
      16,
      4,
      9,
      16,
      16,
      6,
      10,
      12,
      18,
      6,
      10,
      17,
      16,
      6,
      11,
      16,
      19,
      6,
      13,
      18,
      21,
      7,
      14,
      21,
      25,
      8,
      16,
      20,
      25,
      8,
      17,
      23,
      25,
      9,
      17,
      23,
      34,
      9,
      18,
      25,
      30,
      10,
      20,
      27,
      32,
      12,
      21,
      29,
      35,
      12,
      23,
      34,
      37,
      12,
      25,
      34,
      40,
      13,
      26,
      35,
      42,
      14,
      28,
      38,
      45,
      15,
      29,
      40,
      48,
      16,
      31,
      43,
      51,
      17,
      33,
      45,
      54,
      18,
      35,
      48,
      57,
      19,
      37,
      51,
      60,
      19,
      38,
      53,
      63,
      20,
      40,
      56,
      66,
      21,
      43,
      59,
      70,
      22,
      45,
      62,
      74,
      24,
      47,
      65,
      77,
      25,
      49,
      68,
      81
    ];
    var EC_CODEWORDS_TABLE = [
      // L  M  Q  H
      7,
      10,
      13,
      17,
      10,
      16,
      22,
      28,
      15,
      26,
      36,
      44,
      20,
      36,
      52,
      64,
      26,
      48,
      72,
      88,
      36,
      64,
      96,
      112,
      40,
      72,
      108,
      130,
      48,
      88,
      132,
      156,
      60,
      110,
      160,
      192,
      72,
      130,
      192,
      224,
      80,
      150,
      224,
      264,
      96,
      176,
      260,
      308,
      104,
      198,
      288,
      352,
      120,
      216,
      320,
      384,
      132,
      240,
      360,
      432,
      144,
      280,
      408,
      480,
      168,
      308,
      448,
      532,
      180,
      338,
      504,
      588,
      196,
      364,
      546,
      650,
      224,
      416,
      600,
      700,
      224,
      442,
      644,
      750,
      252,
      476,
      690,
      816,
      270,
      504,
      750,
      900,
      300,
      560,
      810,
      960,
      312,
      588,
      870,
      1050,
      336,
      644,
      952,
      1110,
      360,
      700,
      1020,
      1200,
      390,
      728,
      1050,
      1260,
      420,
      784,
      1140,
      1350,
      450,
      812,
      1200,
      1440,
      480,
      868,
      1290,
      1530,
      510,
      924,
      1350,
      1620,
      540,
      980,
      1440,
      1710,
      570,
      1036,
      1530,
      1800,
      570,
      1064,
      1590,
      1890,
      600,
      1120,
      1680,
      1980,
      630,
      1204,
      1770,
      2100,
      660,
      1260,
      1860,
      2220,
      720,
      1316,
      1950,
      2310,
      750,
      1372,
      2040,
      2430
    ];
    exports.getBlocksCount = function getBlocksCount(version, errorCorrectionLevel) {
      switch (errorCorrectionLevel) {
        case ECLevel.L:
          return EC_BLOCKS_TABLE[(version - 1) * 4 + 0];
        case ECLevel.M:
          return EC_BLOCKS_TABLE[(version - 1) * 4 + 1];
        case ECLevel.Q:
          return EC_BLOCKS_TABLE[(version - 1) * 4 + 2];
        case ECLevel.H:
          return EC_BLOCKS_TABLE[(version - 1) * 4 + 3];
        default:
          return void 0;
      }
    };
    exports.getTotalCodewordsCount = function getTotalCodewordsCount(version, errorCorrectionLevel) {
      switch (errorCorrectionLevel) {
        case ECLevel.L:
          return EC_CODEWORDS_TABLE[(version - 1) * 4 + 0];
        case ECLevel.M:
          return EC_CODEWORDS_TABLE[(version - 1) * 4 + 1];
        case ECLevel.Q:
          return EC_CODEWORDS_TABLE[(version - 1) * 4 + 2];
        case ECLevel.H:
          return EC_CODEWORDS_TABLE[(version - 1) * 4 + 3];
        default:
          return void 0;
      }
    };
  }
});

// node_modules/qrcode/lib/core/galois-field.js
var require_galois_field = __commonJS({
  "node_modules/qrcode/lib/core/galois-field.js"(exports) {
    var EXP_TABLE = new Uint8Array(512);
    var LOG_TABLE = new Uint8Array(256);
    (function initTables() {
      let x = 1;
      for (let i = 0; i < 255; i++) {
        EXP_TABLE[i] = x;
        LOG_TABLE[x] = i;
        x <<= 1;
        if (x & 256) {
          x ^= 285;
        }
      }
      for (let i = 255; i < 512; i++) {
        EXP_TABLE[i] = EXP_TABLE[i - 255];
      }
    })();
    exports.log = function log(n) {
      if (n < 1) throw new Error("log(" + n + ")");
      return LOG_TABLE[n];
    };
    exports.exp = function exp(n) {
      return EXP_TABLE[n];
    };
    exports.mul = function mul(x, y) {
      if (x === 0 || y === 0) return 0;
      return EXP_TABLE[LOG_TABLE[x] + LOG_TABLE[y]];
    };
  }
});

// node_modules/qrcode/lib/core/polynomial.js
var require_polynomial = __commonJS({
  "node_modules/qrcode/lib/core/polynomial.js"(exports) {
    var GF = require_galois_field();
    exports.mul = function mul(p1, p2) {
      const coeff = new Uint8Array(p1.length + p2.length - 1);
      for (let i = 0; i < p1.length; i++) {
        for (let j = 0; j < p2.length; j++) {
          coeff[i + j] ^= GF.mul(p1[i], p2[j]);
        }
      }
      return coeff;
    };
    exports.mod = function mod(divident, divisor) {
      let result = new Uint8Array(divident);
      while (result.length - divisor.length >= 0) {
        const coeff = result[0];
        for (let i = 0; i < divisor.length; i++) {
          result[i] ^= GF.mul(divisor[i], coeff);
        }
        let offset = 0;
        while (offset < result.length && result[offset] === 0) offset++;
        result = result.slice(offset);
      }
      return result;
    };
    exports.generateECPolynomial = function generateECPolynomial(degree) {
      let poly = new Uint8Array([1]);
      for (let i = 0; i < degree; i++) {
        poly = exports.mul(poly, new Uint8Array([1, GF.exp(i)]));
      }
      return poly;
    };
  }
});

// node_modules/qrcode/lib/core/reed-solomon-encoder.js
var require_reed_solomon_encoder = __commonJS({
  "node_modules/qrcode/lib/core/reed-solomon-encoder.js"(exports, module) {
    var Polynomial = require_polynomial();
    function ReedSolomonEncoder(degree) {
      this.genPoly = void 0;
      this.degree = degree;
      if (this.degree) this.initialize(this.degree);
    }
    ReedSolomonEncoder.prototype.initialize = function initialize(degree) {
      this.degree = degree;
      this.genPoly = Polynomial.generateECPolynomial(this.degree);
    };
    ReedSolomonEncoder.prototype.encode = function encode(data) {
      if (!this.genPoly) {
        throw new Error("Encoder not initialized");
      }
      const paddedData = new Uint8Array(data.length + this.degree);
      paddedData.set(data);
      const remainder = Polynomial.mod(paddedData, this.genPoly);
      const start = this.degree - remainder.length;
      if (start > 0) {
        const buff = new Uint8Array(this.degree);
        buff.set(remainder, start);
        return buff;
      }
      return remainder;
    };
    module.exports = ReedSolomonEncoder;
  }
});

// node_modules/qrcode/lib/core/version-check.js
var require_version_check = __commonJS({
  "node_modules/qrcode/lib/core/version-check.js"(exports) {
    exports.isValid = function isValid(version) {
      return !isNaN(version) && version >= 1 && version <= 40;
    };
  }
});

// node_modules/qrcode/lib/core/regex.js
var require_regex = __commonJS({
  "node_modules/qrcode/lib/core/regex.js"(exports) {
    var numeric = "[0-9]+";
    var alphanumeric = "[A-Z $%*+\\-./:]+";
    var kanji = "(?:[u3000-u303F]|[u3040-u309F]|[u30A0-u30FF]|[uFF00-uFFEF]|[u4E00-u9FAF]|[u2605-u2606]|[u2190-u2195]|u203B|[u2010u2015u2018u2019u2025u2026u201Cu201Du2225u2260]|[u0391-u0451]|[u00A7u00A8u00B1u00B4u00D7u00F7])+";
    kanji = kanji.replace(/u/g, "\\u");
    var byte = "(?:(?![A-Z0-9 $%*+\\-./:]|" + kanji + ")(?:.|[\r\n]))+";
    exports.KANJI = new RegExp(kanji, "g");
    exports.BYTE_KANJI = new RegExp("[^A-Z0-9 $%*+\\-./:]+", "g");
    exports.BYTE = new RegExp(byte, "g");
    exports.NUMERIC = new RegExp(numeric, "g");
    exports.ALPHANUMERIC = new RegExp(alphanumeric, "g");
    var TEST_KANJI = new RegExp("^" + kanji + "$");
    var TEST_NUMERIC = new RegExp("^" + numeric + "$");
    var TEST_ALPHANUMERIC = new RegExp("^[A-Z0-9 $%*+\\-./:]+$");
    exports.testKanji = function testKanji(str) {
      return TEST_KANJI.test(str);
    };
    exports.testNumeric = function testNumeric(str) {
      return TEST_NUMERIC.test(str);
    };
    exports.testAlphanumeric = function testAlphanumeric(str) {
      return TEST_ALPHANUMERIC.test(str);
    };
  }
});

// node_modules/qrcode/lib/core/mode.js
var require_mode = __commonJS({
  "node_modules/qrcode/lib/core/mode.js"(exports) {
    var VersionCheck = require_version_check();
    var Regex = require_regex();
    exports.NUMERIC = {
      id: "Numeric",
      bit: 1 << 0,
      ccBits: [10, 12, 14]
    };
    exports.ALPHANUMERIC = {
      id: "Alphanumeric",
      bit: 1 << 1,
      ccBits: [9, 11, 13]
    };
    exports.BYTE = {
      id: "Byte",
      bit: 1 << 2,
      ccBits: [8, 16, 16]
    };
    exports.KANJI = {
      id: "Kanji",
      bit: 1 << 3,
      ccBits: [8, 10, 12]
    };
    exports.MIXED = {
      bit: -1
    };
    exports.getCharCountIndicator = function getCharCountIndicator(mode, version) {
      if (!mode.ccBits) throw new Error("Invalid mode: " + mode);
      if (!VersionCheck.isValid(version)) {
        throw new Error("Invalid version: " + version);
      }
      if (version >= 1 && version < 10) return mode.ccBits[0];
      else if (version < 27) return mode.ccBits[1];
      return mode.ccBits[2];
    };
    exports.getBestModeForData = function getBestModeForData(dataStr) {
      if (Regex.testNumeric(dataStr)) return exports.NUMERIC;
      else if (Regex.testAlphanumeric(dataStr)) return exports.ALPHANUMERIC;
      else if (Regex.testKanji(dataStr)) return exports.KANJI;
      else return exports.BYTE;
    };
    exports.toString = function toString(mode) {
      if (mode && mode.id) return mode.id;
      throw new Error("Invalid mode");
    };
    exports.isValid = function isValid(mode) {
      return mode && mode.bit && mode.ccBits;
    };
    function fromString(string) {
      if (typeof string !== "string") {
        throw new Error("Param is not a string");
      }
      const lcStr = string.toLowerCase();
      switch (lcStr) {
        case "numeric":
          return exports.NUMERIC;
        case "alphanumeric":
          return exports.ALPHANUMERIC;
        case "kanji":
          return exports.KANJI;
        case "byte":
          return exports.BYTE;
        default:
          throw new Error("Unknown mode: " + string);
      }
    }
    exports.from = function from(value, defaultValue) {
      if (exports.isValid(value)) {
        return value;
      }
      try {
        return fromString(value);
      } catch (e) {
        return defaultValue;
      }
    };
  }
});

// node_modules/qrcode/lib/core/version.js
var require_version = __commonJS({
  "node_modules/qrcode/lib/core/version.js"(exports) {
    var Utils = require_utils();
    var ECCode = require_error_correction_code();
    var ECLevel = require_error_correction_level();
    var Mode = require_mode();
    var VersionCheck = require_version_check();
    var G18 = 1 << 12 | 1 << 11 | 1 << 10 | 1 << 9 | 1 << 8 | 1 << 5 | 1 << 2 | 1 << 0;
    var G18_BCH = Utils.getBCHDigit(G18);
    function getBestVersionForDataLength(mode, length, errorCorrectionLevel) {
      for (let currentVersion = 1; currentVersion <= 40; currentVersion++) {
        if (length <= exports.getCapacity(currentVersion, errorCorrectionLevel, mode)) {
          return currentVersion;
        }
      }
      return void 0;
    }
    function getReservedBitsCount(mode, version) {
      return Mode.getCharCountIndicator(mode, version) + 4;
    }
    function getTotalBitsFromDataArray(segments, version) {
      let totalBits = 0;
      segments.forEach(function(data) {
        const reservedBits = getReservedBitsCount(data.mode, version);
        totalBits += reservedBits + data.getBitsLength();
      });
      return totalBits;
    }
    function getBestVersionForMixedData(segments, errorCorrectionLevel) {
      for (let currentVersion = 1; currentVersion <= 40; currentVersion++) {
        const length = getTotalBitsFromDataArray(segments, currentVersion);
        if (length <= exports.getCapacity(currentVersion, errorCorrectionLevel, Mode.MIXED)) {
          return currentVersion;
        }
      }
      return void 0;
    }
    exports.from = function from(value, defaultValue) {
      if (VersionCheck.isValid(value)) {
        return parseInt(value, 10);
      }
      return defaultValue;
    };
    exports.getCapacity = function getCapacity(version, errorCorrectionLevel, mode) {
      if (!VersionCheck.isValid(version)) {
        throw new Error("Invalid QR Code version");
      }
      if (typeof mode === "undefined") mode = Mode.BYTE;
      const totalCodewords = Utils.getSymbolTotalCodewords(version);
      const ecTotalCodewords = ECCode.getTotalCodewordsCount(version, errorCorrectionLevel);
      const dataTotalCodewordsBits = (totalCodewords - ecTotalCodewords) * 8;
      if (mode === Mode.MIXED) return dataTotalCodewordsBits;
      const usableBits = dataTotalCodewordsBits - getReservedBitsCount(mode, version);
      switch (mode) {
        case Mode.NUMERIC:
          return Math.floor(usableBits / 10 * 3);
        case Mode.ALPHANUMERIC:
          return Math.floor(usableBits / 11 * 2);
        case Mode.KANJI:
          return Math.floor(usableBits / 13);
        case Mode.BYTE:
        default:
          return Math.floor(usableBits / 8);
      }
    };
    exports.getBestVersionForData = function getBestVersionForData(data, errorCorrectionLevel) {
      let seg;
      const ecl = ECLevel.from(errorCorrectionLevel, ECLevel.M);
      if (Array.isArray(data)) {
        if (data.length > 1) {
          return getBestVersionForMixedData(data, ecl);
        }
        if (data.length === 0) {
          return 1;
        }
        seg = data[0];
      } else {
        seg = data;
      }
      return getBestVersionForDataLength(seg.mode, seg.getLength(), ecl);
    };
    exports.getEncodedBits = function getEncodedBits(version) {
      if (!VersionCheck.isValid(version) || version < 7) {
        throw new Error("Invalid QR Code version");
      }
      let d = version << 12;
      while (Utils.getBCHDigit(d) - G18_BCH >= 0) {
        d ^= G18 << Utils.getBCHDigit(d) - G18_BCH;
      }
      return version << 12 | d;
    };
  }
});

// node_modules/qrcode/lib/core/format-info.js
var require_format_info = __commonJS({
  "node_modules/qrcode/lib/core/format-info.js"(exports) {
    var Utils = require_utils();
    var G15 = 1 << 10 | 1 << 8 | 1 << 5 | 1 << 4 | 1 << 2 | 1 << 1 | 1 << 0;
    var G15_MASK = 1 << 14 | 1 << 12 | 1 << 10 | 1 << 4 | 1 << 1;
    var G15_BCH = Utils.getBCHDigit(G15);
    exports.getEncodedBits = function getEncodedBits(errorCorrectionLevel, mask) {
      const data = errorCorrectionLevel.bit << 3 | mask;
      let d = data << 10;
      while (Utils.getBCHDigit(d) - G15_BCH >= 0) {
        d ^= G15 << Utils.getBCHDigit(d) - G15_BCH;
      }
      return (data << 10 | d) ^ G15_MASK;
    };
  }
});

// node_modules/qrcode/lib/core/numeric-data.js
var require_numeric_data = __commonJS({
  "node_modules/qrcode/lib/core/numeric-data.js"(exports, module) {
    var Mode = require_mode();
    function NumericData(data) {
      this.mode = Mode.NUMERIC;
      this.data = data.toString();
    }
    NumericData.getBitsLength = function getBitsLength(length) {
      return 10 * Math.floor(length / 3) + (length % 3 ? length % 3 * 3 + 1 : 0);
    };
    NumericData.prototype.getLength = function getLength() {
      return this.data.length;
    };
    NumericData.prototype.getBitsLength = function getBitsLength() {
      return NumericData.getBitsLength(this.data.length);
    };
    NumericData.prototype.write = function write(bitBuffer) {
      let i, group, value;
      for (i = 0; i + 3 <= this.data.length; i += 3) {
        group = this.data.substr(i, 3);
        value = parseInt(group, 10);
        bitBuffer.put(value, 10);
      }
      const remainingNum = this.data.length - i;
      if (remainingNum > 0) {
        group = this.data.substr(i);
        value = parseInt(group, 10);
        bitBuffer.put(value, remainingNum * 3 + 1);
      }
    };
    module.exports = NumericData;
  }
});

// node_modules/qrcode/lib/core/alphanumeric-data.js
var require_alphanumeric_data = __commonJS({
  "node_modules/qrcode/lib/core/alphanumeric-data.js"(exports, module) {
    var Mode = require_mode();
    var ALPHA_NUM_CHARS = [
      "0",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
      "G",
      "H",
      "I",
      "J",
      "K",
      "L",
      "M",
      "N",
      "O",
      "P",
      "Q",
      "R",
      "S",
      "T",
      "U",
      "V",
      "W",
      "X",
      "Y",
      "Z",
      " ",
      "$",
      "%",
      "*",
      "+",
      "-",
      ".",
      "/",
      ":"
    ];
    function AlphanumericData(data) {
      this.mode = Mode.ALPHANUMERIC;
      this.data = data;
    }
    AlphanumericData.getBitsLength = function getBitsLength(length) {
      return 11 * Math.floor(length / 2) + 6 * (length % 2);
    };
    AlphanumericData.prototype.getLength = function getLength() {
      return this.data.length;
    };
    AlphanumericData.prototype.getBitsLength = function getBitsLength() {
      return AlphanumericData.getBitsLength(this.data.length);
    };
    AlphanumericData.prototype.write = function write(bitBuffer) {
      let i;
      for (i = 0; i + 2 <= this.data.length; i += 2) {
        let value = ALPHA_NUM_CHARS.indexOf(this.data[i]) * 45;
        value += ALPHA_NUM_CHARS.indexOf(this.data[i + 1]);
        bitBuffer.put(value, 11);
      }
      if (this.data.length % 2) {
        bitBuffer.put(ALPHA_NUM_CHARS.indexOf(this.data[i]), 6);
      }
    };
    module.exports = AlphanumericData;
  }
});

// node_modules/qrcode/lib/core/byte-data.js
var require_byte_data = __commonJS({
  "node_modules/qrcode/lib/core/byte-data.js"(exports, module) {
    var Mode = require_mode();
    function ByteData(data) {
      this.mode = Mode.BYTE;
      if (typeof data === "string") {
        this.data = new TextEncoder().encode(data);
      } else {
        this.data = new Uint8Array(data);
      }
    }
    ByteData.getBitsLength = function getBitsLength(length) {
      return length * 8;
    };
    ByteData.prototype.getLength = function getLength() {
      return this.data.length;
    };
    ByteData.prototype.getBitsLength = function getBitsLength() {
      return ByteData.getBitsLength(this.data.length);
    };
    ByteData.prototype.write = function(bitBuffer) {
      for (let i = 0, l = this.data.length; i < l; i++) {
        bitBuffer.put(this.data[i], 8);
      }
    };
    module.exports = ByteData;
  }
});

// node_modules/qrcode/lib/core/kanji-data.js
var require_kanji_data = __commonJS({
  "node_modules/qrcode/lib/core/kanji-data.js"(exports, module) {
    var Mode = require_mode();
    var Utils = require_utils();
    function KanjiData(data) {
      this.mode = Mode.KANJI;
      this.data = data;
    }
    KanjiData.getBitsLength = function getBitsLength(length) {
      return length * 13;
    };
    KanjiData.prototype.getLength = function getLength() {
      return this.data.length;
    };
    KanjiData.prototype.getBitsLength = function getBitsLength() {
      return KanjiData.getBitsLength(this.data.length);
    };
    KanjiData.prototype.write = function(bitBuffer) {
      let i;
      for (i = 0; i < this.data.length; i++) {
        let value = Utils.toSJIS(this.data[i]);
        if (value >= 33088 && value <= 40956) {
          value -= 33088;
        } else if (value >= 57408 && value <= 60351) {
          value -= 49472;
        } else {
          throw new Error(
            "Invalid SJIS character: " + this.data[i] + "\nMake sure your charset is UTF-8"
          );
        }
        value = (value >>> 8 & 255) * 192 + (value & 255);
        bitBuffer.put(value, 13);
      }
    };
    module.exports = KanjiData;
  }
});

// node_modules/dijkstrajs/dijkstra.js
var require_dijkstra = __commonJS({
  "node_modules/dijkstrajs/dijkstra.js"(exports, module) {
    "use strict";
    var dijkstra = {
      single_source_shortest_paths: function(graph, s, d) {
        var predecessors = {};
        var costs = {};
        costs[s] = 0;
        var open = dijkstra.PriorityQueue.make();
        open.push(s, 0);
        var closest, u, v, cost_of_s_to_u, adjacent_nodes, cost_of_e, cost_of_s_to_u_plus_cost_of_e, cost_of_s_to_v, first_visit;
        while (!open.empty()) {
          closest = open.pop();
          u = closest.value;
          cost_of_s_to_u = closest.cost;
          adjacent_nodes = graph[u] || {};
          for (v in adjacent_nodes) {
            if (adjacent_nodes.hasOwnProperty(v)) {
              cost_of_e = adjacent_nodes[v];
              cost_of_s_to_u_plus_cost_of_e = cost_of_s_to_u + cost_of_e;
              cost_of_s_to_v = costs[v];
              first_visit = typeof costs[v] === "undefined";
              if (first_visit || cost_of_s_to_v > cost_of_s_to_u_plus_cost_of_e) {
                costs[v] = cost_of_s_to_u_plus_cost_of_e;
                open.push(v, cost_of_s_to_u_plus_cost_of_e);
                predecessors[v] = u;
              }
            }
          }
        }
        if (typeof d !== "undefined" && typeof costs[d] === "undefined") {
          var msg = ["Could not find a path from ", s, " to ", d, "."].join("");
          throw new Error(msg);
        }
        return predecessors;
      },
      extract_shortest_path_from_predecessor_list: function(predecessors, d) {
        var nodes = [];
        var u = d;
        var predecessor;
        while (u) {
          nodes.push(u);
          predecessor = predecessors[u];
          u = predecessors[u];
        }
        nodes.reverse();
        return nodes;
      },
      find_path: function(graph, s, d) {
        var predecessors = dijkstra.single_source_shortest_paths(graph, s, d);
        return dijkstra.extract_shortest_path_from_predecessor_list(
          predecessors,
          d
        );
      },
      /**
       * A very naive priority queue implementation.
       */
      PriorityQueue: {
        make: function(opts) {
          var T = dijkstra.PriorityQueue, t = {}, key;
          opts = opts || {};
          for (key in T) {
            if (T.hasOwnProperty(key)) {
              t[key] = T[key];
            }
          }
          t.queue = [];
          t.sorter = opts.sorter || T.default_sorter;
          return t;
        },
        default_sorter: function(a, b) {
          return a.cost - b.cost;
        },
        /**
         * Add a new item to the queue and ensure the highest priority element
         * is at the front of the queue.
         */
        push: function(value, cost) {
          var item = { value, cost };
          this.queue.push(item);
          this.queue.sort(this.sorter);
        },
        /**
         * Return the highest priority element in the queue.
         */
        pop: function() {
          return this.queue.shift();
        },
        empty: function() {
          return this.queue.length === 0;
        }
      }
    };
    if (typeof module !== "undefined") {
      module.exports = dijkstra;
    }
  }
});

// node_modules/qrcode/lib/core/segments.js
var require_segments = __commonJS({
  "node_modules/qrcode/lib/core/segments.js"(exports) {
    var Mode = require_mode();
    var NumericData = require_numeric_data();
    var AlphanumericData = require_alphanumeric_data();
    var ByteData = require_byte_data();
    var KanjiData = require_kanji_data();
    var Regex = require_regex();
    var Utils = require_utils();
    var dijkstra = require_dijkstra();
    function getStringByteLength(str) {
      return unescape(encodeURIComponent(str)).length;
    }
    function getSegments(regex, mode, str) {
      const segments = [];
      let result;
      while ((result = regex.exec(str)) !== null) {
        segments.push({
          data: result[0],
          index: result.index,
          mode,
          length: result[0].length
        });
      }
      return segments;
    }
    function getSegmentsFromString(dataStr) {
      const numSegs = getSegments(Regex.NUMERIC, Mode.NUMERIC, dataStr);
      const alphaNumSegs = getSegments(Regex.ALPHANUMERIC, Mode.ALPHANUMERIC, dataStr);
      let byteSegs;
      let kanjiSegs;
      if (Utils.isKanjiModeEnabled()) {
        byteSegs = getSegments(Regex.BYTE, Mode.BYTE, dataStr);
        kanjiSegs = getSegments(Regex.KANJI, Mode.KANJI, dataStr);
      } else {
        byteSegs = getSegments(Regex.BYTE_KANJI, Mode.BYTE, dataStr);
        kanjiSegs = [];
      }
      const segs = numSegs.concat(alphaNumSegs, byteSegs, kanjiSegs);
      return segs.sort(function(s1, s2) {
        return s1.index - s2.index;
      }).map(function(obj) {
        return {
          data: obj.data,
          mode: obj.mode,
          length: obj.length
        };
      });
    }
    function getSegmentBitsLength(length, mode) {
      switch (mode) {
        case Mode.NUMERIC:
          return NumericData.getBitsLength(length);
        case Mode.ALPHANUMERIC:
          return AlphanumericData.getBitsLength(length);
        case Mode.KANJI:
          return KanjiData.getBitsLength(length);
        case Mode.BYTE:
          return ByteData.getBitsLength(length);
      }
    }
    function mergeSegments(segs) {
      return segs.reduce(function(acc, curr) {
        const prevSeg = acc.length - 1 >= 0 ? acc[acc.length - 1] : null;
        if (prevSeg && prevSeg.mode === curr.mode) {
          acc[acc.length - 1].data += curr.data;
          return acc;
        }
        acc.push(curr);
        return acc;
      }, []);
    }
    function buildNodes(segs) {
      const nodes = [];
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        switch (seg.mode) {
          case Mode.NUMERIC:
            nodes.push([
              seg,
              { data: seg.data, mode: Mode.ALPHANUMERIC, length: seg.length },
              { data: seg.data, mode: Mode.BYTE, length: seg.length }
            ]);
            break;
          case Mode.ALPHANUMERIC:
            nodes.push([
              seg,
              { data: seg.data, mode: Mode.BYTE, length: seg.length }
            ]);
            break;
          case Mode.KANJI:
            nodes.push([
              seg,
              { data: seg.data, mode: Mode.BYTE, length: getStringByteLength(seg.data) }
            ]);
            break;
          case Mode.BYTE:
            nodes.push([
              { data: seg.data, mode: Mode.BYTE, length: getStringByteLength(seg.data) }
            ]);
        }
      }
      return nodes;
    }
    function buildGraph(nodes, version) {
      const table = {};
      const graph = { start: {} };
      let prevNodeIds = ["start"];
      for (let i = 0; i < nodes.length; i++) {
        const nodeGroup = nodes[i];
        const currentNodeIds = [];
        for (let j = 0; j < nodeGroup.length; j++) {
          const node = nodeGroup[j];
          const key = "" + i + j;
          currentNodeIds.push(key);
          table[key] = { node, lastCount: 0 };
          graph[key] = {};
          for (let n = 0; n < prevNodeIds.length; n++) {
            const prevNodeId = prevNodeIds[n];
            if (table[prevNodeId] && table[prevNodeId].node.mode === node.mode) {
              graph[prevNodeId][key] = getSegmentBitsLength(table[prevNodeId].lastCount + node.length, node.mode) - getSegmentBitsLength(table[prevNodeId].lastCount, node.mode);
              table[prevNodeId].lastCount += node.length;
            } else {
              if (table[prevNodeId]) table[prevNodeId].lastCount = node.length;
              graph[prevNodeId][key] = getSegmentBitsLength(node.length, node.mode) + 4 + Mode.getCharCountIndicator(node.mode, version);
            }
          }
        }
        prevNodeIds = currentNodeIds;
      }
      for (let n = 0; n < prevNodeIds.length; n++) {
        graph[prevNodeIds[n]].end = 0;
      }
      return { map: graph, table };
    }
    function buildSingleSegment(data, modesHint) {
      let mode;
      const bestMode = Mode.getBestModeForData(data);
      mode = Mode.from(modesHint, bestMode);
      if (mode !== Mode.BYTE && mode.bit < bestMode.bit) {
        throw new Error('"' + data + '" cannot be encoded with mode ' + Mode.toString(mode) + ".\n Suggested mode is: " + Mode.toString(bestMode));
      }
      if (mode === Mode.KANJI && !Utils.isKanjiModeEnabled()) {
        mode = Mode.BYTE;
      }
      switch (mode) {
        case Mode.NUMERIC:
          return new NumericData(data);
        case Mode.ALPHANUMERIC:
          return new AlphanumericData(data);
        case Mode.KANJI:
          return new KanjiData(data);
        case Mode.BYTE:
          return new ByteData(data);
      }
    }
    exports.fromArray = function fromArray(array) {
      return array.reduce(function(acc, seg) {
        if (typeof seg === "string") {
          acc.push(buildSingleSegment(seg, null));
        } else if (seg.data) {
          acc.push(buildSingleSegment(seg.data, seg.mode));
        }
        return acc;
      }, []);
    };
    exports.fromString = function fromString(data, version) {
      const segs = getSegmentsFromString(data, Utils.isKanjiModeEnabled());
      const nodes = buildNodes(segs);
      const graph = buildGraph(nodes, version);
      const path13 = dijkstra.find_path(graph.map, "start", "end");
      const optimizedSegs = [];
      for (let i = 1; i < path13.length - 1; i++) {
        optimizedSegs.push(graph.table[path13[i]].node);
      }
      return exports.fromArray(mergeSegments(optimizedSegs));
    };
    exports.rawSplit = function rawSplit(data) {
      return exports.fromArray(
        getSegmentsFromString(data, Utils.isKanjiModeEnabled())
      );
    };
  }
});

// node_modules/qrcode/lib/core/qrcode.js
var require_qrcode = __commonJS({
  "node_modules/qrcode/lib/core/qrcode.js"(exports) {
    var Utils = require_utils();
    var ECLevel = require_error_correction_level();
    var BitBuffer = require_bit_buffer();
    var BitMatrix = require_bit_matrix();
    var AlignmentPattern = require_alignment_pattern();
    var FinderPattern = require_finder_pattern();
    var MaskPattern = require_mask_pattern();
    var ECCode = require_error_correction_code();
    var ReedSolomonEncoder = require_reed_solomon_encoder();
    var Version = require_version();
    var FormatInfo = require_format_info();
    var Mode = require_mode();
    var Segments = require_segments();
    function setupFinderPattern(matrix, version) {
      const size = matrix.size;
      const pos = FinderPattern.getPositions(version);
      for (let i = 0; i < pos.length; i++) {
        const row = pos[i][0];
        const col = pos[i][1];
        for (let r = -1; r <= 7; r++) {
          if (row + r <= -1 || size <= row + r) continue;
          for (let c = -1; c <= 7; c++) {
            if (col + c <= -1 || size <= col + c) continue;
            if (r >= 0 && r <= 6 && (c === 0 || c === 6) || c >= 0 && c <= 6 && (r === 0 || r === 6) || r >= 2 && r <= 4 && c >= 2 && c <= 4) {
              matrix.set(row + r, col + c, true, true);
            } else {
              matrix.set(row + r, col + c, false, true);
            }
          }
        }
      }
    }
    function setupTimingPattern(matrix) {
      const size = matrix.size;
      for (let r = 8; r < size - 8; r++) {
        const value = r % 2 === 0;
        matrix.set(r, 6, value, true);
        matrix.set(6, r, value, true);
      }
    }
    function setupAlignmentPattern(matrix, version) {
      const pos = AlignmentPattern.getPositions(version);
      for (let i = 0; i < pos.length; i++) {
        const row = pos[i][0];
        const col = pos[i][1];
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            if (r === -2 || r === 2 || c === -2 || c === 2 || r === 0 && c === 0) {
              matrix.set(row + r, col + c, true, true);
            } else {
              matrix.set(row + r, col + c, false, true);
            }
          }
        }
      }
    }
    function setupVersionInfo(matrix, version) {
      const size = matrix.size;
      const bits = Version.getEncodedBits(version);
      let row, col, mod;
      for (let i = 0; i < 18; i++) {
        row = Math.floor(i / 3);
        col = i % 3 + size - 8 - 3;
        mod = (bits >> i & 1) === 1;
        matrix.set(row, col, mod, true);
        matrix.set(col, row, mod, true);
      }
    }
    function setupFormatInfo(matrix, errorCorrectionLevel, maskPattern) {
      const size = matrix.size;
      const bits = FormatInfo.getEncodedBits(errorCorrectionLevel, maskPattern);
      let i, mod;
      for (i = 0; i < 15; i++) {
        mod = (bits >> i & 1) === 1;
        if (i < 6) {
          matrix.set(i, 8, mod, true);
        } else if (i < 8) {
          matrix.set(i + 1, 8, mod, true);
        } else {
          matrix.set(size - 15 + i, 8, mod, true);
        }
        if (i < 8) {
          matrix.set(8, size - i - 1, mod, true);
        } else if (i < 9) {
          matrix.set(8, 15 - i - 1 + 1, mod, true);
        } else {
          matrix.set(8, 15 - i - 1, mod, true);
        }
      }
      matrix.set(size - 8, 8, 1, true);
    }
    function setupData(matrix, data) {
      const size = matrix.size;
      let inc = -1;
      let row = size - 1;
      let bitIndex = 7;
      let byteIndex = 0;
      for (let col = size - 1; col > 0; col -= 2) {
        if (col === 6) col--;
        while (true) {
          for (let c = 0; c < 2; c++) {
            if (!matrix.isReserved(row, col - c)) {
              let dark = false;
              if (byteIndex < data.length) {
                dark = (data[byteIndex] >>> bitIndex & 1) === 1;
              }
              matrix.set(row, col - c, dark);
              bitIndex--;
              if (bitIndex === -1) {
                byteIndex++;
                bitIndex = 7;
              }
            }
          }
          row += inc;
          if (row < 0 || size <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }
    }
    function createData(version, errorCorrectionLevel, segments) {
      const buffer = new BitBuffer();
      segments.forEach(function(data) {
        buffer.put(data.mode.bit, 4);
        buffer.put(data.getLength(), Mode.getCharCountIndicator(data.mode, version));
        data.write(buffer);
      });
      const totalCodewords = Utils.getSymbolTotalCodewords(version);
      const ecTotalCodewords = ECCode.getTotalCodewordsCount(version, errorCorrectionLevel);
      const dataTotalCodewordsBits = (totalCodewords - ecTotalCodewords) * 8;
      if (buffer.getLengthInBits() + 4 <= dataTotalCodewordsBits) {
        buffer.put(0, 4);
      }
      while (buffer.getLengthInBits() % 8 !== 0) {
        buffer.putBit(0);
      }
      const remainingByte = (dataTotalCodewordsBits - buffer.getLengthInBits()) / 8;
      for (let i = 0; i < remainingByte; i++) {
        buffer.put(i % 2 ? 17 : 236, 8);
      }
      return createCodewords(buffer, version, errorCorrectionLevel);
    }
    function createCodewords(bitBuffer, version, errorCorrectionLevel) {
      const totalCodewords = Utils.getSymbolTotalCodewords(version);
      const ecTotalCodewords = ECCode.getTotalCodewordsCount(version, errorCorrectionLevel);
      const dataTotalCodewords = totalCodewords - ecTotalCodewords;
      const ecTotalBlocks = ECCode.getBlocksCount(version, errorCorrectionLevel);
      const blocksInGroup2 = totalCodewords % ecTotalBlocks;
      const blocksInGroup1 = ecTotalBlocks - blocksInGroup2;
      const totalCodewordsInGroup1 = Math.floor(totalCodewords / ecTotalBlocks);
      const dataCodewordsInGroup1 = Math.floor(dataTotalCodewords / ecTotalBlocks);
      const dataCodewordsInGroup2 = dataCodewordsInGroup1 + 1;
      const ecCount = totalCodewordsInGroup1 - dataCodewordsInGroup1;
      const rs = new ReedSolomonEncoder(ecCount);
      let offset = 0;
      const dcData = new Array(ecTotalBlocks);
      const ecData = new Array(ecTotalBlocks);
      let maxDataSize = 0;
      const buffer = new Uint8Array(bitBuffer.buffer);
      for (let b = 0; b < ecTotalBlocks; b++) {
        const dataSize = b < blocksInGroup1 ? dataCodewordsInGroup1 : dataCodewordsInGroup2;
        dcData[b] = buffer.slice(offset, offset + dataSize);
        ecData[b] = rs.encode(dcData[b]);
        offset += dataSize;
        maxDataSize = Math.max(maxDataSize, dataSize);
      }
      const data = new Uint8Array(totalCodewords);
      let index = 0;
      let i, r;
      for (i = 0; i < maxDataSize; i++) {
        for (r = 0; r < ecTotalBlocks; r++) {
          if (i < dcData[r].length) {
            data[index++] = dcData[r][i];
          }
        }
      }
      for (i = 0; i < ecCount; i++) {
        for (r = 0; r < ecTotalBlocks; r++) {
          data[index++] = ecData[r][i];
        }
      }
      return data;
    }
    function createSymbol(data, version, errorCorrectionLevel, maskPattern) {
      let segments;
      if (Array.isArray(data)) {
        segments = Segments.fromArray(data);
      } else if (typeof data === "string") {
        let estimatedVersion = version;
        if (!estimatedVersion) {
          const rawSegments = Segments.rawSplit(data);
          estimatedVersion = Version.getBestVersionForData(rawSegments, errorCorrectionLevel);
        }
        segments = Segments.fromString(data, estimatedVersion || 40);
      } else {
        throw new Error("Invalid data");
      }
      const bestVersion = Version.getBestVersionForData(segments, errorCorrectionLevel);
      if (!bestVersion) {
        throw new Error("The amount of data is too big to be stored in a QR Code");
      }
      if (!version) {
        version = bestVersion;
      } else if (version < bestVersion) {
        throw new Error(
          "\nThe chosen QR Code version cannot contain this amount of data.\nMinimum version required to store current data is: " + bestVersion + ".\n"
        );
      }
      const dataBits = createData(version, errorCorrectionLevel, segments);
      const moduleCount = Utils.getSymbolSize(version);
      const modules = new BitMatrix(moduleCount);
      setupFinderPattern(modules, version);
      setupTimingPattern(modules);
      setupAlignmentPattern(modules, version);
      setupFormatInfo(modules, errorCorrectionLevel, 0);
      if (version >= 7) {
        setupVersionInfo(modules, version);
      }
      setupData(modules, dataBits);
      if (isNaN(maskPattern)) {
        maskPattern = MaskPattern.getBestMask(
          modules,
          setupFormatInfo.bind(null, modules, errorCorrectionLevel)
        );
      }
      MaskPattern.applyMask(maskPattern, modules);
      setupFormatInfo(modules, errorCorrectionLevel, maskPattern);
      return {
        modules,
        version,
        errorCorrectionLevel,
        maskPattern,
        segments
      };
    }
    exports.create = function create(data, options) {
      if (typeof data === "undefined" || data === "") {
        throw new Error("No input text");
      }
      let errorCorrectionLevel = ECLevel.M;
      let version;
      let mask;
      if (typeof options !== "undefined") {
        errorCorrectionLevel = ECLevel.from(options.errorCorrectionLevel, ECLevel.M);
        version = Version.from(options.version);
        mask = MaskPattern.from(options.maskPattern);
        if (options.toSJISFunc) {
          Utils.setToSJISFunction(options.toSJISFunc);
        }
      }
      return createSymbol(data, version, errorCorrectionLevel, mask);
    };
  }
});

// node_modules/pngjs/lib/chunkstream.js
var require_chunkstream = __commonJS({
  "node_modules/pngjs/lib/chunkstream.js"(exports, module) {
    "use strict";
    var util = __require("util");
    var Stream = __require("stream");
    var ChunkStream = module.exports = function() {
      Stream.call(this);
      this._buffers = [];
      this._buffered = 0;
      this._reads = [];
      this._paused = false;
      this._encoding = "utf8";
      this.writable = true;
    };
    util.inherits(ChunkStream, Stream);
    ChunkStream.prototype.read = function(length, callback) {
      this._reads.push({
        length: Math.abs(length),
        // if length < 0 then at most this length
        allowLess: length < 0,
        func: callback
      });
      process.nextTick(
        function() {
          this._process();
          if (this._paused && this._reads && this._reads.length > 0) {
            this._paused = false;
            this.emit("drain");
          }
        }.bind(this)
      );
    };
    ChunkStream.prototype.write = function(data, encoding) {
      if (!this.writable) {
        this.emit("error", new Error("Stream not writable"));
        return false;
      }
      let dataBuffer;
      if (Buffer.isBuffer(data)) {
        dataBuffer = data;
      } else {
        dataBuffer = Buffer.from(data, encoding || this._encoding);
      }
      this._buffers.push(dataBuffer);
      this._buffered += dataBuffer.length;
      this._process();
      if (this._reads && this._reads.length === 0) {
        this._paused = true;
      }
      return this.writable && !this._paused;
    };
    ChunkStream.prototype.end = function(data, encoding) {
      if (data) {
        this.write(data, encoding);
      }
      this.writable = false;
      if (!this._buffers) {
        return;
      }
      if (this._buffers.length === 0) {
        this._end();
      } else {
        this._buffers.push(null);
        this._process();
      }
    };
    ChunkStream.prototype.destroySoon = ChunkStream.prototype.end;
    ChunkStream.prototype._end = function() {
      if (this._reads.length > 0) {
        this.emit("error", new Error("Unexpected end of input"));
      }
      this.destroy();
    };
    ChunkStream.prototype.destroy = function() {
      if (!this._buffers) {
        return;
      }
      this.writable = false;
      this._reads = null;
      this._buffers = null;
      this.emit("close");
    };
    ChunkStream.prototype._processReadAllowingLess = function(read) {
      this._reads.shift();
      let smallerBuf = this._buffers[0];
      if (smallerBuf.length > read.length) {
        this._buffered -= read.length;
        this._buffers[0] = smallerBuf.slice(read.length);
        read.func.call(this, smallerBuf.slice(0, read.length));
      } else {
        this._buffered -= smallerBuf.length;
        this._buffers.shift();
        read.func.call(this, smallerBuf);
      }
    };
    ChunkStream.prototype._processRead = function(read) {
      this._reads.shift();
      let pos = 0;
      let count = 0;
      let data = Buffer.alloc(read.length);
      while (pos < read.length) {
        let buf = this._buffers[count++];
        let len = Math.min(buf.length, read.length - pos);
        buf.copy(data, pos, 0, len);
        pos += len;
        if (len !== buf.length) {
          this._buffers[--count] = buf.slice(len);
        }
      }
      if (count > 0) {
        this._buffers.splice(0, count);
      }
      this._buffered -= read.length;
      read.func.call(this, data);
    };
    ChunkStream.prototype._process = function() {
      try {
        while (this._buffered > 0 && this._reads && this._reads.length > 0) {
          let read = this._reads[0];
          if (read.allowLess) {
            this._processReadAllowingLess(read);
          } else if (this._buffered >= read.length) {
            this._processRead(read);
          } else {
            break;
          }
        }
        if (this._buffers && !this.writable) {
          this._end();
        }
      } catch (ex) {
        this.emit("error", ex);
      }
    };
  }
});

// node_modules/pngjs/lib/interlace.js
var require_interlace = __commonJS({
  "node_modules/pngjs/lib/interlace.js"(exports) {
    "use strict";
    var imagePasses = [
      {
        // pass 1 - 1px
        x: [0],
        y: [0]
      },
      {
        // pass 2 - 1px
        x: [4],
        y: [0]
      },
      {
        // pass 3 - 2px
        x: [0, 4],
        y: [4]
      },
      {
        // pass 4 - 4px
        x: [2, 6],
        y: [0, 4]
      },
      {
        // pass 5 - 8px
        x: [0, 2, 4, 6],
        y: [2, 6]
      },
      {
        // pass 6 - 16px
        x: [1, 3, 5, 7],
        y: [0, 2, 4, 6]
      },
      {
        // pass 7 - 32px
        x: [0, 1, 2, 3, 4, 5, 6, 7],
        y: [1, 3, 5, 7]
      }
    ];
    exports.getImagePasses = function(width, height) {
      let images = [];
      let xLeftOver = width % 8;
      let yLeftOver = height % 8;
      let xRepeats = (width - xLeftOver) / 8;
      let yRepeats = (height - yLeftOver) / 8;
      for (let i = 0; i < imagePasses.length; i++) {
        let pass = imagePasses[i];
        let passWidth = xRepeats * pass.x.length;
        let passHeight = yRepeats * pass.y.length;
        for (let j = 0; j < pass.x.length; j++) {
          if (pass.x[j] < xLeftOver) {
            passWidth++;
          } else {
            break;
          }
        }
        for (let j = 0; j < pass.y.length; j++) {
          if (pass.y[j] < yLeftOver) {
            passHeight++;
          } else {
            break;
          }
        }
        if (passWidth > 0 && passHeight > 0) {
          images.push({ width: passWidth, height: passHeight, index: i });
        }
      }
      return images;
    };
    exports.getInterlaceIterator = function(width) {
      return function(x, y, pass) {
        let outerXLeftOver = x % imagePasses[pass].x.length;
        let outerX = (x - outerXLeftOver) / imagePasses[pass].x.length * 8 + imagePasses[pass].x[outerXLeftOver];
        let outerYLeftOver = y % imagePasses[pass].y.length;
        let outerY = (y - outerYLeftOver) / imagePasses[pass].y.length * 8 + imagePasses[pass].y[outerYLeftOver];
        return outerX * 4 + outerY * width * 4;
      };
    };
  }
});

// node_modules/pngjs/lib/paeth-predictor.js
var require_paeth_predictor = __commonJS({
  "node_modules/pngjs/lib/paeth-predictor.js"(exports, module) {
    "use strict";
    module.exports = function paethPredictor(left, above, upLeft) {
      let paeth = left + above - upLeft;
      let pLeft = Math.abs(paeth - left);
      let pAbove = Math.abs(paeth - above);
      let pUpLeft = Math.abs(paeth - upLeft);
      if (pLeft <= pAbove && pLeft <= pUpLeft) {
        return left;
      }
      if (pAbove <= pUpLeft) {
        return above;
      }
      return upLeft;
    };
  }
});

// node_modules/pngjs/lib/filter-parse.js
var require_filter_parse = __commonJS({
  "node_modules/pngjs/lib/filter-parse.js"(exports, module) {
    "use strict";
    var interlaceUtils = require_interlace();
    var paethPredictor = require_paeth_predictor();
    function getByteWidth(width, bpp, depth) {
      let byteWidth = width * bpp;
      if (depth !== 8) {
        byteWidth = Math.ceil(byteWidth / (8 / depth));
      }
      return byteWidth;
    }
    var Filter = module.exports = function(bitmapInfo, dependencies) {
      let width = bitmapInfo.width;
      let height = bitmapInfo.height;
      let interlace = bitmapInfo.interlace;
      let bpp = bitmapInfo.bpp;
      let depth = bitmapInfo.depth;
      this.read = dependencies.read;
      this.write = dependencies.write;
      this.complete = dependencies.complete;
      this._imageIndex = 0;
      this._images = [];
      if (interlace) {
        let passes = interlaceUtils.getImagePasses(width, height);
        for (let i = 0; i < passes.length; i++) {
          this._images.push({
            byteWidth: getByteWidth(passes[i].width, bpp, depth),
            height: passes[i].height,
            lineIndex: 0
          });
        }
      } else {
        this._images.push({
          byteWidth: getByteWidth(width, bpp, depth),
          height,
          lineIndex: 0
        });
      }
      if (depth === 8) {
        this._xComparison = bpp;
      } else if (depth === 16) {
        this._xComparison = bpp * 2;
      } else {
        this._xComparison = 1;
      }
    };
    Filter.prototype.start = function() {
      this.read(
        this._images[this._imageIndex].byteWidth + 1,
        this._reverseFilterLine.bind(this)
      );
    };
    Filter.prototype._unFilterType1 = function(rawData, unfilteredLine, byteWidth) {
      let xComparison = this._xComparison;
      let xBiggerThan = xComparison - 1;
      for (let x = 0; x < byteWidth; x++) {
        let rawByte = rawData[1 + x];
        let f1Left = x > xBiggerThan ? unfilteredLine[x - xComparison] : 0;
        unfilteredLine[x] = rawByte + f1Left;
      }
    };
    Filter.prototype._unFilterType2 = function(rawData, unfilteredLine, byteWidth) {
      let lastLine = this._lastLine;
      for (let x = 0; x < byteWidth; x++) {
        let rawByte = rawData[1 + x];
        let f2Up = lastLine ? lastLine[x] : 0;
        unfilteredLine[x] = rawByte + f2Up;
      }
    };
    Filter.prototype._unFilterType3 = function(rawData, unfilteredLine, byteWidth) {
      let xComparison = this._xComparison;
      let xBiggerThan = xComparison - 1;
      let lastLine = this._lastLine;
      for (let x = 0; x < byteWidth; x++) {
        let rawByte = rawData[1 + x];
        let f3Up = lastLine ? lastLine[x] : 0;
        let f3Left = x > xBiggerThan ? unfilteredLine[x - xComparison] : 0;
        let f3Add = Math.floor((f3Left + f3Up) / 2);
        unfilteredLine[x] = rawByte + f3Add;
      }
    };
    Filter.prototype._unFilterType4 = function(rawData, unfilteredLine, byteWidth) {
      let xComparison = this._xComparison;
      let xBiggerThan = xComparison - 1;
      let lastLine = this._lastLine;
      for (let x = 0; x < byteWidth; x++) {
        let rawByte = rawData[1 + x];
        let f4Up = lastLine ? lastLine[x] : 0;
        let f4Left = x > xBiggerThan ? unfilteredLine[x - xComparison] : 0;
        let f4UpLeft = x > xBiggerThan && lastLine ? lastLine[x - xComparison] : 0;
        let f4Add = paethPredictor(f4Left, f4Up, f4UpLeft);
        unfilteredLine[x] = rawByte + f4Add;
      }
    };
    Filter.prototype._reverseFilterLine = function(rawData) {
      let filter = rawData[0];
      let unfilteredLine;
      let currentImage = this._images[this._imageIndex];
      let byteWidth = currentImage.byteWidth;
      if (filter === 0) {
        unfilteredLine = rawData.slice(1, byteWidth + 1);
      } else {
        unfilteredLine = Buffer.alloc(byteWidth);
        switch (filter) {
          case 1:
            this._unFilterType1(rawData, unfilteredLine, byteWidth);
            break;
          case 2:
            this._unFilterType2(rawData, unfilteredLine, byteWidth);
            break;
          case 3:
            this._unFilterType3(rawData, unfilteredLine, byteWidth);
            break;
          case 4:
            this._unFilterType4(rawData, unfilteredLine, byteWidth);
            break;
          default:
            throw new Error("Unrecognised filter type - " + filter);
        }
      }
      this.write(unfilteredLine);
      currentImage.lineIndex++;
      if (currentImage.lineIndex >= currentImage.height) {
        this._lastLine = null;
        this._imageIndex++;
        currentImage = this._images[this._imageIndex];
      } else {
        this._lastLine = unfilteredLine;
      }
      if (currentImage) {
        this.read(currentImage.byteWidth + 1, this._reverseFilterLine.bind(this));
      } else {
        this._lastLine = null;
        this.complete();
      }
    };
  }
});

// node_modules/pngjs/lib/filter-parse-async.js
var require_filter_parse_async = __commonJS({
  "node_modules/pngjs/lib/filter-parse-async.js"(exports, module) {
    "use strict";
    var util = __require("util");
    var ChunkStream = require_chunkstream();
    var Filter = require_filter_parse();
    var FilterAsync = module.exports = function(bitmapInfo) {
      ChunkStream.call(this);
      let buffers = [];
      let that = this;
      this._filter = new Filter(bitmapInfo, {
        read: this.read.bind(this),
        write: function(buffer) {
          buffers.push(buffer);
        },
        complete: function() {
          that.emit("complete", Buffer.concat(buffers));
        }
      });
      this._filter.start();
    };
    util.inherits(FilterAsync, ChunkStream);
  }
});

// node_modules/pngjs/lib/constants.js
var require_constants = __commonJS({
  "node_modules/pngjs/lib/constants.js"(exports, module) {
    "use strict";
    module.exports = {
      PNG_SIGNATURE: [137, 80, 78, 71, 13, 10, 26, 10],
      TYPE_IHDR: 1229472850,
      TYPE_IEND: 1229278788,
      TYPE_IDAT: 1229209940,
      TYPE_PLTE: 1347179589,
      TYPE_tRNS: 1951551059,
      // eslint-disable-line camelcase
      TYPE_gAMA: 1732332865,
      // eslint-disable-line camelcase
      // color-type bits
      COLORTYPE_GRAYSCALE: 0,
      COLORTYPE_PALETTE: 1,
      COLORTYPE_COLOR: 2,
      COLORTYPE_ALPHA: 4,
      // e.g. grayscale and alpha
      // color-type combinations
      COLORTYPE_PALETTE_COLOR: 3,
      COLORTYPE_COLOR_ALPHA: 6,
      COLORTYPE_TO_BPP_MAP: {
        0: 1,
        2: 3,
        3: 1,
        4: 2,
        6: 4
      },
      GAMMA_DIVISION: 1e5
    };
  }
});

// node_modules/pngjs/lib/crc.js
var require_crc = __commonJS({
  "node_modules/pngjs/lib/crc.js"(exports, module) {
    "use strict";
    var crcTable = [];
    (function() {
      for (let i = 0; i < 256; i++) {
        let currentCrc = i;
        for (let j = 0; j < 8; j++) {
          if (currentCrc & 1) {
            currentCrc = 3988292384 ^ currentCrc >>> 1;
          } else {
            currentCrc = currentCrc >>> 1;
          }
        }
        crcTable[i] = currentCrc;
      }
    })();
    var CrcCalculator = module.exports = function() {
      this._crc = -1;
    };
    CrcCalculator.prototype.write = function(data) {
      for (let i = 0; i < data.length; i++) {
        this._crc = crcTable[(this._crc ^ data[i]) & 255] ^ this._crc >>> 8;
      }
      return true;
    };
    CrcCalculator.prototype.crc32 = function() {
      return this._crc ^ -1;
    };
    CrcCalculator.crc32 = function(buf) {
      let crc = -1;
      for (let i = 0; i < buf.length; i++) {
        crc = crcTable[(crc ^ buf[i]) & 255] ^ crc >>> 8;
      }
      return crc ^ -1;
    };
  }
});

// node_modules/pngjs/lib/parser.js
var require_parser = __commonJS({
  "node_modules/pngjs/lib/parser.js"(exports, module) {
    "use strict";
    var constants = require_constants();
    var CrcCalculator = require_crc();
    var Parser = module.exports = function(options, dependencies) {
      this._options = options;
      options.checkCRC = options.checkCRC !== false;
      this._hasIHDR = false;
      this._hasIEND = false;
      this._emittedHeadersFinished = false;
      this._palette = [];
      this._colorType = 0;
      this._chunks = {};
      this._chunks[constants.TYPE_IHDR] = this._handleIHDR.bind(this);
      this._chunks[constants.TYPE_IEND] = this._handleIEND.bind(this);
      this._chunks[constants.TYPE_IDAT] = this._handleIDAT.bind(this);
      this._chunks[constants.TYPE_PLTE] = this._handlePLTE.bind(this);
      this._chunks[constants.TYPE_tRNS] = this._handleTRNS.bind(this);
      this._chunks[constants.TYPE_gAMA] = this._handleGAMA.bind(this);
      this.read = dependencies.read;
      this.error = dependencies.error;
      this.metadata = dependencies.metadata;
      this.gamma = dependencies.gamma;
      this.transColor = dependencies.transColor;
      this.palette = dependencies.palette;
      this.parsed = dependencies.parsed;
      this.inflateData = dependencies.inflateData;
      this.finished = dependencies.finished;
      this.simpleTransparency = dependencies.simpleTransparency;
      this.headersFinished = dependencies.headersFinished || function() {
      };
    };
    Parser.prototype.start = function() {
      this.read(constants.PNG_SIGNATURE.length, this._parseSignature.bind(this));
    };
    Parser.prototype._parseSignature = function(data) {
      let signature = constants.PNG_SIGNATURE;
      for (let i = 0; i < signature.length; i++) {
        if (data[i] !== signature[i]) {
          this.error(new Error("Invalid file signature"));
          return;
        }
      }
      this.read(8, this._parseChunkBegin.bind(this));
    };
    Parser.prototype._parseChunkBegin = function(data) {
      let length = data.readUInt32BE(0);
      let type = data.readUInt32BE(4);
      let name2 = "";
      for (let i = 4; i < 8; i++) {
        name2 += String.fromCharCode(data[i]);
      }
      let ancillary = Boolean(data[4] & 32);
      if (!this._hasIHDR && type !== constants.TYPE_IHDR) {
        this.error(new Error("Expected IHDR on beggining"));
        return;
      }
      this._crc = new CrcCalculator();
      this._crc.write(Buffer.from(name2));
      if (this._chunks[type]) {
        return this._chunks[type](length);
      }
      if (!ancillary) {
        this.error(new Error("Unsupported critical chunk type " + name2));
        return;
      }
      this.read(length + 4, this._skipChunk.bind(this));
    };
    Parser.prototype._skipChunk = function() {
      this.read(8, this._parseChunkBegin.bind(this));
    };
    Parser.prototype._handleChunkEnd = function() {
      this.read(4, this._parseChunkEnd.bind(this));
    };
    Parser.prototype._parseChunkEnd = function(data) {
      let fileCrc = data.readInt32BE(0);
      let calcCrc = this._crc.crc32();
      if (this._options.checkCRC && calcCrc !== fileCrc) {
        this.error(new Error("Crc error - " + fileCrc + " - " + calcCrc));
        return;
      }
      if (!this._hasIEND) {
        this.read(8, this._parseChunkBegin.bind(this));
      }
    };
    Parser.prototype._handleIHDR = function(length) {
      this.read(length, this._parseIHDR.bind(this));
    };
    Parser.prototype._parseIHDR = function(data) {
      this._crc.write(data);
      let width = data.readUInt32BE(0);
      let height = data.readUInt32BE(4);
      let depth = data[8];
      let colorType = data[9];
      let compr = data[10];
      let filter = data[11];
      let interlace = data[12];
      if (depth !== 8 && depth !== 4 && depth !== 2 && depth !== 1 && depth !== 16) {
        this.error(new Error("Unsupported bit depth " + depth));
        return;
      }
      if (!(colorType in constants.COLORTYPE_TO_BPP_MAP)) {
        this.error(new Error("Unsupported color type"));
        return;
      }
      if (compr !== 0) {
        this.error(new Error("Unsupported compression method"));
        return;
      }
      if (filter !== 0) {
        this.error(new Error("Unsupported filter method"));
        return;
      }
      if (interlace !== 0 && interlace !== 1) {
        this.error(new Error("Unsupported interlace method"));
        return;
      }
      this._colorType = colorType;
      let bpp = constants.COLORTYPE_TO_BPP_MAP[this._colorType];
      this._hasIHDR = true;
      this.metadata({
        width,
        height,
        depth,
        interlace: Boolean(interlace),
        palette: Boolean(colorType & constants.COLORTYPE_PALETTE),
        color: Boolean(colorType & constants.COLORTYPE_COLOR),
        alpha: Boolean(colorType & constants.COLORTYPE_ALPHA),
        bpp,
        colorType
      });
      this._handleChunkEnd();
    };
    Parser.prototype._handlePLTE = function(length) {
      this.read(length, this._parsePLTE.bind(this));
    };
    Parser.prototype._parsePLTE = function(data) {
      this._crc.write(data);
      let entries = Math.floor(data.length / 3);
      for (let i = 0; i < entries; i++) {
        this._palette.push([data[i * 3], data[i * 3 + 1], data[i * 3 + 2], 255]);
      }
      this.palette(this._palette);
      this._handleChunkEnd();
    };
    Parser.prototype._handleTRNS = function(length) {
      this.simpleTransparency();
      this.read(length, this._parseTRNS.bind(this));
    };
    Parser.prototype._parseTRNS = function(data) {
      this._crc.write(data);
      if (this._colorType === constants.COLORTYPE_PALETTE_COLOR) {
        if (this._palette.length === 0) {
          this.error(new Error("Transparency chunk must be after palette"));
          return;
        }
        if (data.length > this._palette.length) {
          this.error(new Error("More transparent colors than palette size"));
          return;
        }
        for (let i = 0; i < data.length; i++) {
          this._palette[i][3] = data[i];
        }
        this.palette(this._palette);
      }
      if (this._colorType === constants.COLORTYPE_GRAYSCALE) {
        this.transColor([data.readUInt16BE(0)]);
      }
      if (this._colorType === constants.COLORTYPE_COLOR) {
        this.transColor([
          data.readUInt16BE(0),
          data.readUInt16BE(2),
          data.readUInt16BE(4)
        ]);
      }
      this._handleChunkEnd();
    };
    Parser.prototype._handleGAMA = function(length) {
      this.read(length, this._parseGAMA.bind(this));
    };
    Parser.prototype._parseGAMA = function(data) {
      this._crc.write(data);
      this.gamma(data.readUInt32BE(0) / constants.GAMMA_DIVISION);
      this._handleChunkEnd();
    };
    Parser.prototype._handleIDAT = function(length) {
      if (!this._emittedHeadersFinished) {
        this._emittedHeadersFinished = true;
        this.headersFinished();
      }
      this.read(-length, this._parseIDAT.bind(this, length));
    };
    Parser.prototype._parseIDAT = function(length, data) {
      this._crc.write(data);
      if (this._colorType === constants.COLORTYPE_PALETTE_COLOR && this._palette.length === 0) {
        throw new Error("Expected palette not found");
      }
      this.inflateData(data);
      let leftOverLength = length - data.length;
      if (leftOverLength > 0) {
        this._handleIDAT(leftOverLength);
      } else {
        this._handleChunkEnd();
      }
    };
    Parser.prototype._handleIEND = function(length) {
      this.read(length, this._parseIEND.bind(this));
    };
    Parser.prototype._parseIEND = function(data) {
      this._crc.write(data);
      this._hasIEND = true;
      this._handleChunkEnd();
      if (this.finished) {
        this.finished();
      }
    };
  }
});

// node_modules/pngjs/lib/bitmapper.js
var require_bitmapper = __commonJS({
  "node_modules/pngjs/lib/bitmapper.js"(exports) {
    "use strict";
    var interlaceUtils = require_interlace();
    var pixelBppMapper = [
      // 0 - dummy entry
      function() {
      },
      // 1 - L
      // 0: 0, 1: 0, 2: 0, 3: 0xff
      function(pxData, data, pxPos, rawPos) {
        if (rawPos === data.length) {
          throw new Error("Ran out of data");
        }
        let pixel = data[rawPos];
        pxData[pxPos] = pixel;
        pxData[pxPos + 1] = pixel;
        pxData[pxPos + 2] = pixel;
        pxData[pxPos + 3] = 255;
      },
      // 2 - LA
      // 0: 0, 1: 0, 2: 0, 3: 1
      function(pxData, data, pxPos, rawPos) {
        if (rawPos + 1 >= data.length) {
          throw new Error("Ran out of data");
        }
        let pixel = data[rawPos];
        pxData[pxPos] = pixel;
        pxData[pxPos + 1] = pixel;
        pxData[pxPos + 2] = pixel;
        pxData[pxPos + 3] = data[rawPos + 1];
      },
      // 3 - RGB
      // 0: 0, 1: 1, 2: 2, 3: 0xff
      function(pxData, data, pxPos, rawPos) {
        if (rawPos + 2 >= data.length) {
          throw new Error("Ran out of data");
        }
        pxData[pxPos] = data[rawPos];
        pxData[pxPos + 1] = data[rawPos + 1];
        pxData[pxPos + 2] = data[rawPos + 2];
        pxData[pxPos + 3] = 255;
      },
      // 4 - RGBA
      // 0: 0, 1: 1, 2: 2, 3: 3
      function(pxData, data, pxPos, rawPos) {
        if (rawPos + 3 >= data.length) {
          throw new Error("Ran out of data");
        }
        pxData[pxPos] = data[rawPos];
        pxData[pxPos + 1] = data[rawPos + 1];
        pxData[pxPos + 2] = data[rawPos + 2];
        pxData[pxPos + 3] = data[rawPos + 3];
      }
    ];
    var pixelBppCustomMapper = [
      // 0 - dummy entry
      function() {
      },
      // 1 - L
      // 0: 0, 1: 0, 2: 0, 3: 0xff
      function(pxData, pixelData, pxPos, maxBit) {
        let pixel = pixelData[0];
        pxData[pxPos] = pixel;
        pxData[pxPos + 1] = pixel;
        pxData[pxPos + 2] = pixel;
        pxData[pxPos + 3] = maxBit;
      },
      // 2 - LA
      // 0: 0, 1: 0, 2: 0, 3: 1
      function(pxData, pixelData, pxPos) {
        let pixel = pixelData[0];
        pxData[pxPos] = pixel;
        pxData[pxPos + 1] = pixel;
        pxData[pxPos + 2] = pixel;
        pxData[pxPos + 3] = pixelData[1];
      },
      // 3 - RGB
      // 0: 0, 1: 1, 2: 2, 3: 0xff
      function(pxData, pixelData, pxPos, maxBit) {
        pxData[pxPos] = pixelData[0];
        pxData[pxPos + 1] = pixelData[1];
        pxData[pxPos + 2] = pixelData[2];
        pxData[pxPos + 3] = maxBit;
      },
      // 4 - RGBA
      // 0: 0, 1: 1, 2: 2, 3: 3
      function(pxData, pixelData, pxPos) {
        pxData[pxPos] = pixelData[0];
        pxData[pxPos + 1] = pixelData[1];
        pxData[pxPos + 2] = pixelData[2];
        pxData[pxPos + 3] = pixelData[3];
      }
    ];
    function bitRetriever(data, depth) {
      let leftOver = [];
      let i = 0;
      function split() {
        if (i === data.length) {
          throw new Error("Ran out of data");
        }
        let byte = data[i];
        i++;
        let byte8, byte7, byte6, byte5, byte4, byte3, byte2, byte1;
        switch (depth) {
          default:
            throw new Error("unrecognised depth");
          case 16:
            byte2 = data[i];
            i++;
            leftOver.push((byte << 8) + byte2);
            break;
          case 4:
            byte2 = byte & 15;
            byte1 = byte >> 4;
            leftOver.push(byte1, byte2);
            break;
          case 2:
            byte4 = byte & 3;
            byte3 = byte >> 2 & 3;
            byte2 = byte >> 4 & 3;
            byte1 = byte >> 6 & 3;
            leftOver.push(byte1, byte2, byte3, byte4);
            break;
          case 1:
            byte8 = byte & 1;
            byte7 = byte >> 1 & 1;
            byte6 = byte >> 2 & 1;
            byte5 = byte >> 3 & 1;
            byte4 = byte >> 4 & 1;
            byte3 = byte >> 5 & 1;
            byte2 = byte >> 6 & 1;
            byte1 = byte >> 7 & 1;
            leftOver.push(byte1, byte2, byte3, byte4, byte5, byte6, byte7, byte8);
            break;
        }
      }
      return {
        get: function(count) {
          while (leftOver.length < count) {
            split();
          }
          let returner = leftOver.slice(0, count);
          leftOver = leftOver.slice(count);
          return returner;
        },
        resetAfterLine: function() {
          leftOver.length = 0;
        },
        end: function() {
          if (i !== data.length) {
            throw new Error("extra data found");
          }
        }
      };
    }
    function mapImage8Bit(image, pxData, getPxPos, bpp, data, rawPos) {
      let imageWidth = image.width;
      let imageHeight = image.height;
      let imagePass = image.index;
      for (let y = 0; y < imageHeight; y++) {
        for (let x = 0; x < imageWidth; x++) {
          let pxPos = getPxPos(x, y, imagePass);
          pixelBppMapper[bpp](pxData, data, pxPos, rawPos);
          rawPos += bpp;
        }
      }
      return rawPos;
    }
    function mapImageCustomBit(image, pxData, getPxPos, bpp, bits, maxBit) {
      let imageWidth = image.width;
      let imageHeight = image.height;
      let imagePass = image.index;
      for (let y = 0; y < imageHeight; y++) {
        for (let x = 0; x < imageWidth; x++) {
          let pixelData = bits.get(bpp);
          let pxPos = getPxPos(x, y, imagePass);
          pixelBppCustomMapper[bpp](pxData, pixelData, pxPos, maxBit);
        }
        bits.resetAfterLine();
      }
    }
    exports.dataToBitMap = function(data, bitmapInfo) {
      let width = bitmapInfo.width;
      let height = bitmapInfo.height;
      let depth = bitmapInfo.depth;
      let bpp = bitmapInfo.bpp;
      let interlace = bitmapInfo.interlace;
      let bits;
      if (depth !== 8) {
        bits = bitRetriever(data, depth);
      }
      let pxData;
      if (depth <= 8) {
        pxData = Buffer.alloc(width * height * 4);
      } else {
        pxData = new Uint16Array(width * height * 4);
      }
      let maxBit = Math.pow(2, depth) - 1;
      let rawPos = 0;
      let images;
      let getPxPos;
      if (interlace) {
        images = interlaceUtils.getImagePasses(width, height);
        getPxPos = interlaceUtils.getInterlaceIterator(width, height);
      } else {
        let nonInterlacedPxPos = 0;
        getPxPos = function() {
          let returner = nonInterlacedPxPos;
          nonInterlacedPxPos += 4;
          return returner;
        };
        images = [{ width, height }];
      }
      for (let imageIndex = 0; imageIndex < images.length; imageIndex++) {
        if (depth === 8) {
          rawPos = mapImage8Bit(
            images[imageIndex],
            pxData,
            getPxPos,
            bpp,
            data,
            rawPos
          );
        } else {
          mapImageCustomBit(
            images[imageIndex],
            pxData,
            getPxPos,
            bpp,
            bits,
            maxBit
          );
        }
      }
      if (depth === 8) {
        if (rawPos !== data.length) {
          throw new Error("extra data found");
        }
      } else {
        bits.end();
      }
      return pxData;
    };
  }
});

// node_modules/pngjs/lib/format-normaliser.js
var require_format_normaliser = __commonJS({
  "node_modules/pngjs/lib/format-normaliser.js"(exports, module) {
    "use strict";
    function dePalette(indata, outdata, width, height, palette) {
      let pxPos = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let color = palette[indata[pxPos]];
          if (!color) {
            throw new Error("index " + indata[pxPos] + " not in palette");
          }
          for (let i = 0; i < 4; i++) {
            outdata[pxPos + i] = color[i];
          }
          pxPos += 4;
        }
      }
    }
    function replaceTransparentColor(indata, outdata, width, height, transColor) {
      let pxPos = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let makeTrans = false;
          if (transColor.length === 1) {
            if (transColor[0] === indata[pxPos]) {
              makeTrans = true;
            }
          } else if (transColor[0] === indata[pxPos] && transColor[1] === indata[pxPos + 1] && transColor[2] === indata[pxPos + 2]) {
            makeTrans = true;
          }
          if (makeTrans) {
            for (let i = 0; i < 4; i++) {
              outdata[pxPos + i] = 0;
            }
          }
          pxPos += 4;
        }
      }
    }
    function scaleDepth(indata, outdata, width, height, depth) {
      let maxOutSample = 255;
      let maxInSample = Math.pow(2, depth) - 1;
      let pxPos = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          for (let i = 0; i < 4; i++) {
            outdata[pxPos + i] = Math.floor(
              indata[pxPos + i] * maxOutSample / maxInSample + 0.5
            );
          }
          pxPos += 4;
        }
      }
    }
    module.exports = function(indata, imageData) {
      let depth = imageData.depth;
      let width = imageData.width;
      let height = imageData.height;
      let colorType = imageData.colorType;
      let transColor = imageData.transColor;
      let palette = imageData.palette;
      let outdata = indata;
      if (colorType === 3) {
        dePalette(indata, outdata, width, height, palette);
      } else {
        if (transColor) {
          replaceTransparentColor(indata, outdata, width, height, transColor);
        }
        if (depth !== 8) {
          if (depth === 16) {
            outdata = Buffer.alloc(width * height * 4);
          }
          scaleDepth(indata, outdata, width, height, depth);
        }
      }
      return outdata;
    };
  }
});

// node_modules/pngjs/lib/parser-async.js
var require_parser_async = __commonJS({
  "node_modules/pngjs/lib/parser-async.js"(exports, module) {
    "use strict";
    var util = __require("util");
    var zlib = __require("zlib");
    var ChunkStream = require_chunkstream();
    var FilterAsync = require_filter_parse_async();
    var Parser = require_parser();
    var bitmapper = require_bitmapper();
    var formatNormaliser = require_format_normaliser();
    var ParserAsync = module.exports = function(options) {
      ChunkStream.call(this);
      this._parser = new Parser(options, {
        read: this.read.bind(this),
        error: this._handleError.bind(this),
        metadata: this._handleMetaData.bind(this),
        gamma: this.emit.bind(this, "gamma"),
        palette: this._handlePalette.bind(this),
        transColor: this._handleTransColor.bind(this),
        finished: this._finished.bind(this),
        inflateData: this._inflateData.bind(this),
        simpleTransparency: this._simpleTransparency.bind(this),
        headersFinished: this._headersFinished.bind(this)
      });
      this._options = options;
      this.writable = true;
      this._parser.start();
    };
    util.inherits(ParserAsync, ChunkStream);
    ParserAsync.prototype._handleError = function(err) {
      this.emit("error", err);
      this.writable = false;
      this.destroy();
      if (this._inflate && this._inflate.destroy) {
        this._inflate.destroy();
      }
      if (this._filter) {
        this._filter.destroy();
        this._filter.on("error", function() {
        });
      }
      this.errord = true;
    };
    ParserAsync.prototype._inflateData = function(data) {
      if (!this._inflate) {
        if (this._bitmapInfo.interlace) {
          this._inflate = zlib.createInflate();
          this._inflate.on("error", this.emit.bind(this, "error"));
          this._filter.on("complete", this._complete.bind(this));
          this._inflate.pipe(this._filter);
        } else {
          let rowSize = (this._bitmapInfo.width * this._bitmapInfo.bpp * this._bitmapInfo.depth + 7 >> 3) + 1;
          let imageSize = rowSize * this._bitmapInfo.height;
          let chunkSize = Math.max(imageSize, zlib.Z_MIN_CHUNK);
          this._inflate = zlib.createInflate({ chunkSize });
          let leftToInflate = imageSize;
          let emitError = this.emit.bind(this, "error");
          this._inflate.on("error", function(err) {
            if (!leftToInflate) {
              return;
            }
            emitError(err);
          });
          this._filter.on("complete", this._complete.bind(this));
          let filterWrite = this._filter.write.bind(this._filter);
          this._inflate.on("data", function(chunk) {
            if (!leftToInflate) {
              return;
            }
            if (chunk.length > leftToInflate) {
              chunk = chunk.slice(0, leftToInflate);
            }
            leftToInflate -= chunk.length;
            filterWrite(chunk);
          });
          this._inflate.on("end", this._filter.end.bind(this._filter));
        }
      }
      this._inflate.write(data);
    };
    ParserAsync.prototype._handleMetaData = function(metaData) {
      this._metaData = metaData;
      this._bitmapInfo = Object.create(metaData);
      this._filter = new FilterAsync(this._bitmapInfo);
    };
    ParserAsync.prototype._handleTransColor = function(transColor) {
      this._bitmapInfo.transColor = transColor;
    };
    ParserAsync.prototype._handlePalette = function(palette) {
      this._bitmapInfo.palette = palette;
    };
    ParserAsync.prototype._simpleTransparency = function() {
      this._metaData.alpha = true;
    };
    ParserAsync.prototype._headersFinished = function() {
      this.emit("metadata", this._metaData);
    };
    ParserAsync.prototype._finished = function() {
      if (this.errord) {
        return;
      }
      if (!this._inflate) {
        this.emit("error", "No Inflate block");
      } else {
        this._inflate.end();
      }
    };
    ParserAsync.prototype._complete = function(filteredData) {
      if (this.errord) {
        return;
      }
      let normalisedBitmapData;
      try {
        let bitmapData = bitmapper.dataToBitMap(filteredData, this._bitmapInfo);
        normalisedBitmapData = formatNormaliser(bitmapData, this._bitmapInfo);
        bitmapData = null;
      } catch (ex) {
        this._handleError(ex);
        return;
      }
      this.emit("parsed", normalisedBitmapData);
    };
  }
});

// node_modules/pngjs/lib/bitpacker.js
var require_bitpacker = __commonJS({
  "node_modules/pngjs/lib/bitpacker.js"(exports, module) {
    "use strict";
    var constants = require_constants();
    module.exports = function(dataIn, width, height, options) {
      let outHasAlpha = [constants.COLORTYPE_COLOR_ALPHA, constants.COLORTYPE_ALPHA].indexOf(
        options.colorType
      ) !== -1;
      if (options.colorType === options.inputColorType) {
        let bigEndian = (function() {
          let buffer = new ArrayBuffer(2);
          new DataView(buffer).setInt16(
            0,
            256,
            true
            /* littleEndian */
          );
          return new Int16Array(buffer)[0] !== 256;
        })();
        if (options.bitDepth === 8 || options.bitDepth === 16 && bigEndian) {
          return dataIn;
        }
      }
      let data = options.bitDepth !== 16 ? dataIn : new Uint16Array(dataIn.buffer);
      let maxValue = 255;
      let inBpp = constants.COLORTYPE_TO_BPP_MAP[options.inputColorType];
      if (inBpp === 4 && !options.inputHasAlpha) {
        inBpp = 3;
      }
      let outBpp = constants.COLORTYPE_TO_BPP_MAP[options.colorType];
      if (options.bitDepth === 16) {
        maxValue = 65535;
        outBpp *= 2;
      }
      let outData = Buffer.alloc(width * height * outBpp);
      let inIndex = 0;
      let outIndex = 0;
      let bgColor = options.bgColor || {};
      if (bgColor.red === void 0) {
        bgColor.red = maxValue;
      }
      if (bgColor.green === void 0) {
        bgColor.green = maxValue;
      }
      if (bgColor.blue === void 0) {
        bgColor.blue = maxValue;
      }
      function getRGBA() {
        let red;
        let green;
        let blue;
        let alpha = maxValue;
        switch (options.inputColorType) {
          case constants.COLORTYPE_COLOR_ALPHA:
            alpha = data[inIndex + 3];
            red = data[inIndex];
            green = data[inIndex + 1];
            blue = data[inIndex + 2];
            break;
          case constants.COLORTYPE_COLOR:
            red = data[inIndex];
            green = data[inIndex + 1];
            blue = data[inIndex + 2];
            break;
          case constants.COLORTYPE_ALPHA:
            alpha = data[inIndex + 1];
            red = data[inIndex];
            green = red;
            blue = red;
            break;
          case constants.COLORTYPE_GRAYSCALE:
            red = data[inIndex];
            green = red;
            blue = red;
            break;
          default:
            throw new Error(
              "input color type:" + options.inputColorType + " is not supported at present"
            );
        }
        if (options.inputHasAlpha) {
          if (!outHasAlpha) {
            alpha /= maxValue;
            red = Math.min(
              Math.max(Math.round((1 - alpha) * bgColor.red + alpha * red), 0),
              maxValue
            );
            green = Math.min(
              Math.max(Math.round((1 - alpha) * bgColor.green + alpha * green), 0),
              maxValue
            );
            blue = Math.min(
              Math.max(Math.round((1 - alpha) * bgColor.blue + alpha * blue), 0),
              maxValue
            );
          }
        }
        return { red, green, blue, alpha };
      }
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let rgba = getRGBA(data, inIndex);
          switch (options.colorType) {
            case constants.COLORTYPE_COLOR_ALPHA:
            case constants.COLORTYPE_COLOR:
              if (options.bitDepth === 8) {
                outData[outIndex] = rgba.red;
                outData[outIndex + 1] = rgba.green;
                outData[outIndex + 2] = rgba.blue;
                if (outHasAlpha) {
                  outData[outIndex + 3] = rgba.alpha;
                }
              } else {
                outData.writeUInt16BE(rgba.red, outIndex);
                outData.writeUInt16BE(rgba.green, outIndex + 2);
                outData.writeUInt16BE(rgba.blue, outIndex + 4);
                if (outHasAlpha) {
                  outData.writeUInt16BE(rgba.alpha, outIndex + 6);
                }
              }
              break;
            case constants.COLORTYPE_ALPHA:
            case constants.COLORTYPE_GRAYSCALE: {
              let grayscale = (rgba.red + rgba.green + rgba.blue) / 3;
              if (options.bitDepth === 8) {
                outData[outIndex] = grayscale;
                if (outHasAlpha) {
                  outData[outIndex + 1] = rgba.alpha;
                }
              } else {
                outData.writeUInt16BE(grayscale, outIndex);
                if (outHasAlpha) {
                  outData.writeUInt16BE(rgba.alpha, outIndex + 2);
                }
              }
              break;
            }
            default:
              throw new Error("unrecognised color Type " + options.colorType);
          }
          inIndex += inBpp;
          outIndex += outBpp;
        }
      }
      return outData;
    };
  }
});

// node_modules/pngjs/lib/filter-pack.js
var require_filter_pack = __commonJS({
  "node_modules/pngjs/lib/filter-pack.js"(exports, module) {
    "use strict";
    var paethPredictor = require_paeth_predictor();
    function filterNone(pxData, pxPos, byteWidth, rawData, rawPos) {
      for (let x = 0; x < byteWidth; x++) {
        rawData[rawPos + x] = pxData[pxPos + x];
      }
    }
    function filterSumNone(pxData, pxPos, byteWidth) {
      let sum = 0;
      let length = pxPos + byteWidth;
      for (let i = pxPos; i < length; i++) {
        sum += Math.abs(pxData[i]);
      }
      return sum;
    }
    function filterSub(pxData, pxPos, byteWidth, rawData, rawPos, bpp) {
      for (let x = 0; x < byteWidth; x++) {
        let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
        let val = pxData[pxPos + x] - left;
        rawData[rawPos + x] = val;
      }
    }
    function filterSumSub(pxData, pxPos, byteWidth, bpp) {
      let sum = 0;
      for (let x = 0; x < byteWidth; x++) {
        let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
        let val = pxData[pxPos + x] - left;
        sum += Math.abs(val);
      }
      return sum;
    }
    function filterUp(pxData, pxPos, byteWidth, rawData, rawPos) {
      for (let x = 0; x < byteWidth; x++) {
        let up = pxPos > 0 ? pxData[pxPos + x - byteWidth] : 0;
        let val = pxData[pxPos + x] - up;
        rawData[rawPos + x] = val;
      }
    }
    function filterSumUp(pxData, pxPos, byteWidth) {
      let sum = 0;
      let length = pxPos + byteWidth;
      for (let x = pxPos; x < length; x++) {
        let up = pxPos > 0 ? pxData[x - byteWidth] : 0;
        let val = pxData[x] - up;
        sum += Math.abs(val);
      }
      return sum;
    }
    function filterAvg(pxData, pxPos, byteWidth, rawData, rawPos, bpp) {
      for (let x = 0; x < byteWidth; x++) {
        let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
        let up = pxPos > 0 ? pxData[pxPos + x - byteWidth] : 0;
        let val = pxData[pxPos + x] - (left + up >> 1);
        rawData[rawPos + x] = val;
      }
    }
    function filterSumAvg(pxData, pxPos, byteWidth, bpp) {
      let sum = 0;
      for (let x = 0; x < byteWidth; x++) {
        let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
        let up = pxPos > 0 ? pxData[pxPos + x - byteWidth] : 0;
        let val = pxData[pxPos + x] - (left + up >> 1);
        sum += Math.abs(val);
      }
      return sum;
    }
    function filterPaeth(pxData, pxPos, byteWidth, rawData, rawPos, bpp) {
      for (let x = 0; x < byteWidth; x++) {
        let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
        let up = pxPos > 0 ? pxData[pxPos + x - byteWidth] : 0;
        let upleft = pxPos > 0 && x >= bpp ? pxData[pxPos + x - (byteWidth + bpp)] : 0;
        let val = pxData[pxPos + x] - paethPredictor(left, up, upleft);
        rawData[rawPos + x] = val;
      }
    }
    function filterSumPaeth(pxData, pxPos, byteWidth, bpp) {
      let sum = 0;
      for (let x = 0; x < byteWidth; x++) {
        let left = x >= bpp ? pxData[pxPos + x - bpp] : 0;
        let up = pxPos > 0 ? pxData[pxPos + x - byteWidth] : 0;
        let upleft = pxPos > 0 && x >= bpp ? pxData[pxPos + x - (byteWidth + bpp)] : 0;
        let val = pxData[pxPos + x] - paethPredictor(left, up, upleft);
        sum += Math.abs(val);
      }
      return sum;
    }
    var filters = {
      0: filterNone,
      1: filterSub,
      2: filterUp,
      3: filterAvg,
      4: filterPaeth
    };
    var filterSums = {
      0: filterSumNone,
      1: filterSumSub,
      2: filterSumUp,
      3: filterSumAvg,
      4: filterSumPaeth
    };
    module.exports = function(pxData, width, height, options, bpp) {
      let filterTypes;
      if (!("filterType" in options) || options.filterType === -1) {
        filterTypes = [0, 1, 2, 3, 4];
      } else if (typeof options.filterType === "number") {
        filterTypes = [options.filterType];
      } else {
        throw new Error("unrecognised filter types");
      }
      if (options.bitDepth === 16) {
        bpp *= 2;
      }
      let byteWidth = width * bpp;
      let rawPos = 0;
      let pxPos = 0;
      let rawData = Buffer.alloc((byteWidth + 1) * height);
      let sel = filterTypes[0];
      for (let y = 0; y < height; y++) {
        if (filterTypes.length > 1) {
          let min = Infinity;
          for (let i = 0; i < filterTypes.length; i++) {
            let sum = filterSums[filterTypes[i]](pxData, pxPos, byteWidth, bpp);
            if (sum < min) {
              sel = filterTypes[i];
              min = sum;
            }
          }
        }
        rawData[rawPos] = sel;
        rawPos++;
        filters[sel](pxData, pxPos, byteWidth, rawData, rawPos, bpp);
        rawPos += byteWidth;
        pxPos += byteWidth;
      }
      return rawData;
    };
  }
});

// node_modules/pngjs/lib/packer.js
var require_packer = __commonJS({
  "node_modules/pngjs/lib/packer.js"(exports, module) {
    "use strict";
    var constants = require_constants();
    var CrcStream = require_crc();
    var bitPacker = require_bitpacker();
    var filter = require_filter_pack();
    var zlib = __require("zlib");
    var Packer = module.exports = function(options) {
      this._options = options;
      options.deflateChunkSize = options.deflateChunkSize || 32 * 1024;
      options.deflateLevel = options.deflateLevel != null ? options.deflateLevel : 9;
      options.deflateStrategy = options.deflateStrategy != null ? options.deflateStrategy : 3;
      options.inputHasAlpha = options.inputHasAlpha != null ? options.inputHasAlpha : true;
      options.deflateFactory = options.deflateFactory || zlib.createDeflate;
      options.bitDepth = options.bitDepth || 8;
      options.colorType = typeof options.colorType === "number" ? options.colorType : constants.COLORTYPE_COLOR_ALPHA;
      options.inputColorType = typeof options.inputColorType === "number" ? options.inputColorType : constants.COLORTYPE_COLOR_ALPHA;
      if ([
        constants.COLORTYPE_GRAYSCALE,
        constants.COLORTYPE_COLOR,
        constants.COLORTYPE_COLOR_ALPHA,
        constants.COLORTYPE_ALPHA
      ].indexOf(options.colorType) === -1) {
        throw new Error(
          "option color type:" + options.colorType + " is not supported at present"
        );
      }
      if ([
        constants.COLORTYPE_GRAYSCALE,
        constants.COLORTYPE_COLOR,
        constants.COLORTYPE_COLOR_ALPHA,
        constants.COLORTYPE_ALPHA
      ].indexOf(options.inputColorType) === -1) {
        throw new Error(
          "option input color type:" + options.inputColorType + " is not supported at present"
        );
      }
      if (options.bitDepth !== 8 && options.bitDepth !== 16) {
        throw new Error(
          "option bit depth:" + options.bitDepth + " is not supported at present"
        );
      }
    };
    Packer.prototype.getDeflateOptions = function() {
      return {
        chunkSize: this._options.deflateChunkSize,
        level: this._options.deflateLevel,
        strategy: this._options.deflateStrategy
      };
    };
    Packer.prototype.createDeflate = function() {
      return this._options.deflateFactory(this.getDeflateOptions());
    };
    Packer.prototype.filterData = function(data, width, height) {
      let packedData = bitPacker(data, width, height, this._options);
      let bpp = constants.COLORTYPE_TO_BPP_MAP[this._options.colorType];
      let filteredData = filter(packedData, width, height, this._options, bpp);
      return filteredData;
    };
    Packer.prototype._packChunk = function(type, data) {
      let len = data ? data.length : 0;
      let buf = Buffer.alloc(len + 12);
      buf.writeUInt32BE(len, 0);
      buf.writeUInt32BE(type, 4);
      if (data) {
        data.copy(buf, 8);
      }
      buf.writeInt32BE(
        CrcStream.crc32(buf.slice(4, buf.length - 4)),
        buf.length - 4
      );
      return buf;
    };
    Packer.prototype.packGAMA = function(gamma) {
      let buf = Buffer.alloc(4);
      buf.writeUInt32BE(Math.floor(gamma * constants.GAMMA_DIVISION), 0);
      return this._packChunk(constants.TYPE_gAMA, buf);
    };
    Packer.prototype.packIHDR = function(width, height) {
      let buf = Buffer.alloc(13);
      buf.writeUInt32BE(width, 0);
      buf.writeUInt32BE(height, 4);
      buf[8] = this._options.bitDepth;
      buf[9] = this._options.colorType;
      buf[10] = 0;
      buf[11] = 0;
      buf[12] = 0;
      return this._packChunk(constants.TYPE_IHDR, buf);
    };
    Packer.prototype.packIDAT = function(data) {
      return this._packChunk(constants.TYPE_IDAT, data);
    };
    Packer.prototype.packIEND = function() {
      return this._packChunk(constants.TYPE_IEND, null);
    };
  }
});

// node_modules/pngjs/lib/packer-async.js
var require_packer_async = __commonJS({
  "node_modules/pngjs/lib/packer-async.js"(exports, module) {
    "use strict";
    var util = __require("util");
    var Stream = __require("stream");
    var constants = require_constants();
    var Packer = require_packer();
    var PackerAsync = module.exports = function(opt) {
      Stream.call(this);
      let options = opt || {};
      this._packer = new Packer(options);
      this._deflate = this._packer.createDeflate();
      this.readable = true;
    };
    util.inherits(PackerAsync, Stream);
    PackerAsync.prototype.pack = function(data, width, height, gamma) {
      this.emit("data", Buffer.from(constants.PNG_SIGNATURE));
      this.emit("data", this._packer.packIHDR(width, height));
      if (gamma) {
        this.emit("data", this._packer.packGAMA(gamma));
      }
      let filteredData = this._packer.filterData(data, width, height);
      this._deflate.on("error", this.emit.bind(this, "error"));
      this._deflate.on(
        "data",
        function(compressedData) {
          this.emit("data", this._packer.packIDAT(compressedData));
        }.bind(this)
      );
      this._deflate.on(
        "end",
        function() {
          this.emit("data", this._packer.packIEND());
          this.emit("end");
        }.bind(this)
      );
      this._deflate.end(filteredData);
    };
  }
});

// node_modules/pngjs/lib/sync-inflate.js
var require_sync_inflate = __commonJS({
  "node_modules/pngjs/lib/sync-inflate.js"(exports, module) {
    "use strict";
    var assert = __require("assert").ok;
    var zlib = __require("zlib");
    var util = __require("util");
    var kMaxLength = __require("buffer").kMaxLength;
    function Inflate(opts) {
      if (!(this instanceof Inflate)) {
        return new Inflate(opts);
      }
      if (opts && opts.chunkSize < zlib.Z_MIN_CHUNK) {
        opts.chunkSize = zlib.Z_MIN_CHUNK;
      }
      zlib.Inflate.call(this, opts);
      this._offset = this._offset === void 0 ? this._outOffset : this._offset;
      this._buffer = this._buffer || this._outBuffer;
      if (opts && opts.maxLength != null) {
        this._maxLength = opts.maxLength;
      }
    }
    function createInflate(opts) {
      return new Inflate(opts);
    }
    function _close(engine, callback) {
      if (callback) {
        process.nextTick(callback);
      }
      if (!engine._handle) {
        return;
      }
      engine._handle.close();
      engine._handle = null;
    }
    Inflate.prototype._processChunk = function(chunk, flushFlag, asyncCb) {
      if (typeof asyncCb === "function") {
        return zlib.Inflate._processChunk.call(this, chunk, flushFlag, asyncCb);
      }
      let self = this;
      let availInBefore = chunk && chunk.length;
      let availOutBefore = this._chunkSize - this._offset;
      let leftToInflate = this._maxLength;
      let inOff = 0;
      let buffers = [];
      let nread = 0;
      let error;
      this.on("error", function(err) {
        error = err;
      });
      function handleChunk(availInAfter, availOutAfter) {
        if (self._hadError) {
          return;
        }
        let have = availOutBefore - availOutAfter;
        assert(have >= 0, "have should not go down");
        if (have > 0) {
          let out = self._buffer.slice(self._offset, self._offset + have);
          self._offset += have;
          if (out.length > leftToInflate) {
            out = out.slice(0, leftToInflate);
          }
          buffers.push(out);
          nread += out.length;
          leftToInflate -= out.length;
          if (leftToInflate === 0) {
            return false;
          }
        }
        if (availOutAfter === 0 || self._offset >= self._chunkSize) {
          availOutBefore = self._chunkSize;
          self._offset = 0;
          self._buffer = Buffer.allocUnsafe(self._chunkSize);
        }
        if (availOutAfter === 0) {
          inOff += availInBefore - availInAfter;
          availInBefore = availInAfter;
          return true;
        }
        return false;
      }
      assert(this._handle, "zlib binding closed");
      let res;
      do {
        res = this._handle.writeSync(
          flushFlag,
          chunk,
          // in
          inOff,
          // in_off
          availInBefore,
          // in_len
          this._buffer,
          // out
          this._offset,
          //out_off
          availOutBefore
        );
        res = res || this._writeState;
      } while (!this._hadError && handleChunk(res[0], res[1]));
      if (this._hadError) {
        throw error;
      }
      if (nread >= kMaxLength) {
        _close(this);
        throw new RangeError(
          "Cannot create final Buffer. It would be larger than 0x" + kMaxLength.toString(16) + " bytes"
        );
      }
      let buf = Buffer.concat(buffers, nread);
      _close(this);
      return buf;
    };
    util.inherits(Inflate, zlib.Inflate);
    function zlibBufferSync(engine, buffer) {
      if (typeof buffer === "string") {
        buffer = Buffer.from(buffer);
      }
      if (!(buffer instanceof Buffer)) {
        throw new TypeError("Not a string or buffer");
      }
      let flushFlag = engine._finishFlushFlag;
      if (flushFlag == null) {
        flushFlag = zlib.Z_FINISH;
      }
      return engine._processChunk(buffer, flushFlag);
    }
    function inflateSync(buffer, opts) {
      return zlibBufferSync(new Inflate(opts), buffer);
    }
    module.exports = exports = inflateSync;
    exports.Inflate = Inflate;
    exports.createInflate = createInflate;
    exports.inflateSync = inflateSync;
  }
});

// node_modules/pngjs/lib/sync-reader.js
var require_sync_reader = __commonJS({
  "node_modules/pngjs/lib/sync-reader.js"(exports, module) {
    "use strict";
    var SyncReader = module.exports = function(buffer) {
      this._buffer = buffer;
      this._reads = [];
    };
    SyncReader.prototype.read = function(length, callback) {
      this._reads.push({
        length: Math.abs(length),
        // if length < 0 then at most this length
        allowLess: length < 0,
        func: callback
      });
    };
    SyncReader.prototype.process = function() {
      while (this._reads.length > 0 && this._buffer.length) {
        let read = this._reads[0];
        if (this._buffer.length && (this._buffer.length >= read.length || read.allowLess)) {
          this._reads.shift();
          let buf = this._buffer;
          this._buffer = buf.slice(read.length);
          read.func.call(this, buf.slice(0, read.length));
        } else {
          break;
        }
      }
      if (this._reads.length > 0) {
        return new Error("There are some read requests waitng on finished stream");
      }
      if (this._buffer.length > 0) {
        return new Error("unrecognised content at end of stream");
      }
    };
  }
});

// node_modules/pngjs/lib/filter-parse-sync.js
var require_filter_parse_sync = __commonJS({
  "node_modules/pngjs/lib/filter-parse-sync.js"(exports) {
    "use strict";
    var SyncReader = require_sync_reader();
    var Filter = require_filter_parse();
    exports.process = function(inBuffer, bitmapInfo) {
      let outBuffers = [];
      let reader = new SyncReader(inBuffer);
      let filter = new Filter(bitmapInfo, {
        read: reader.read.bind(reader),
        write: function(bufferPart) {
          outBuffers.push(bufferPart);
        },
        complete: function() {
        }
      });
      filter.start();
      reader.process();
      return Buffer.concat(outBuffers);
    };
  }
});

// node_modules/pngjs/lib/parser-sync.js
var require_parser_sync = __commonJS({
  "node_modules/pngjs/lib/parser-sync.js"(exports, module) {
    "use strict";
    var hasSyncZlib = true;
    var zlib = __require("zlib");
    var inflateSync = require_sync_inflate();
    if (!zlib.deflateSync) {
      hasSyncZlib = false;
    }
    var SyncReader = require_sync_reader();
    var FilterSync = require_filter_parse_sync();
    var Parser = require_parser();
    var bitmapper = require_bitmapper();
    var formatNormaliser = require_format_normaliser();
    module.exports = function(buffer, options) {
      if (!hasSyncZlib) {
        throw new Error(
          "To use the sync capability of this library in old node versions, please pin pngjs to v2.3.0"
        );
      }
      let err;
      function handleError(_err_) {
        err = _err_;
      }
      let metaData;
      function handleMetaData(_metaData_) {
        metaData = _metaData_;
      }
      function handleTransColor(transColor) {
        metaData.transColor = transColor;
      }
      function handlePalette(palette) {
        metaData.palette = palette;
      }
      function handleSimpleTransparency() {
        metaData.alpha = true;
      }
      let gamma;
      function handleGamma(_gamma_) {
        gamma = _gamma_;
      }
      let inflateDataList = [];
      function handleInflateData(inflatedData2) {
        inflateDataList.push(inflatedData2);
      }
      let reader = new SyncReader(buffer);
      let parser = new Parser(options, {
        read: reader.read.bind(reader),
        error: handleError,
        metadata: handleMetaData,
        gamma: handleGamma,
        palette: handlePalette,
        transColor: handleTransColor,
        inflateData: handleInflateData,
        simpleTransparency: handleSimpleTransparency
      });
      parser.start();
      reader.process();
      if (err) {
        throw err;
      }
      let inflateData = Buffer.concat(inflateDataList);
      inflateDataList.length = 0;
      let inflatedData;
      if (metaData.interlace) {
        inflatedData = zlib.inflateSync(inflateData);
      } else {
        let rowSize = (metaData.width * metaData.bpp * metaData.depth + 7 >> 3) + 1;
        let imageSize = rowSize * metaData.height;
        inflatedData = inflateSync(inflateData, {
          chunkSize: imageSize,
          maxLength: imageSize
        });
      }
      inflateData = null;
      if (!inflatedData || !inflatedData.length) {
        throw new Error("bad png - invalid inflate data response");
      }
      let unfilteredData = FilterSync.process(inflatedData, metaData);
      inflateData = null;
      let bitmapData = bitmapper.dataToBitMap(unfilteredData, metaData);
      unfilteredData = null;
      let normalisedBitmapData = formatNormaliser(bitmapData, metaData);
      metaData.data = normalisedBitmapData;
      metaData.gamma = gamma || 0;
      return metaData;
    };
  }
});

// node_modules/pngjs/lib/packer-sync.js
var require_packer_sync = __commonJS({
  "node_modules/pngjs/lib/packer-sync.js"(exports, module) {
    "use strict";
    var hasSyncZlib = true;
    var zlib = __require("zlib");
    if (!zlib.deflateSync) {
      hasSyncZlib = false;
    }
    var constants = require_constants();
    var Packer = require_packer();
    module.exports = function(metaData, opt) {
      if (!hasSyncZlib) {
        throw new Error(
          "To use the sync capability of this library in old node versions, please pin pngjs to v2.3.0"
        );
      }
      let options = opt || {};
      let packer = new Packer(options);
      let chunks = [];
      chunks.push(Buffer.from(constants.PNG_SIGNATURE));
      chunks.push(packer.packIHDR(metaData.width, metaData.height));
      if (metaData.gamma) {
        chunks.push(packer.packGAMA(metaData.gamma));
      }
      let filteredData = packer.filterData(
        metaData.data,
        metaData.width,
        metaData.height
      );
      let compressedData = zlib.deflateSync(
        filteredData,
        packer.getDeflateOptions()
      );
      filteredData = null;
      if (!compressedData || !compressedData.length) {
        throw new Error("bad png - invalid compressed data response");
      }
      chunks.push(packer.packIDAT(compressedData));
      chunks.push(packer.packIEND());
      return Buffer.concat(chunks);
    };
  }
});

// node_modules/pngjs/lib/png-sync.js
var require_png_sync = __commonJS({
  "node_modules/pngjs/lib/png-sync.js"(exports) {
    "use strict";
    var parse = require_parser_sync();
    var pack = require_packer_sync();
    exports.read = function(buffer, options) {
      return parse(buffer, options || {});
    };
    exports.write = function(png, options) {
      return pack(png, options);
    };
  }
});

// node_modules/pngjs/lib/png.js
var require_png = __commonJS({
  "node_modules/pngjs/lib/png.js"(exports) {
    "use strict";
    var util = __require("util");
    var Stream = __require("stream");
    var Parser = require_parser_async();
    var Packer = require_packer_async();
    var PNGSync = require_png_sync();
    var PNG = exports.PNG = function(options) {
      Stream.call(this);
      options = options || {};
      this.width = options.width | 0;
      this.height = options.height | 0;
      this.data = this.width > 0 && this.height > 0 ? Buffer.alloc(4 * this.width * this.height) : null;
      if (options.fill && this.data) {
        this.data.fill(0);
      }
      this.gamma = 0;
      this.readable = this.writable = true;
      this._parser = new Parser(options);
      this._parser.on("error", this.emit.bind(this, "error"));
      this._parser.on("close", this._handleClose.bind(this));
      this._parser.on("metadata", this._metadata.bind(this));
      this._parser.on("gamma", this._gamma.bind(this));
      this._parser.on(
        "parsed",
        function(data) {
          this.data = data;
          this.emit("parsed", data);
        }.bind(this)
      );
      this._packer = new Packer(options);
      this._packer.on("data", this.emit.bind(this, "data"));
      this._packer.on("end", this.emit.bind(this, "end"));
      this._parser.on("close", this._handleClose.bind(this));
      this._packer.on("error", this.emit.bind(this, "error"));
    };
    util.inherits(PNG, Stream);
    PNG.sync = PNGSync;
    PNG.prototype.pack = function() {
      if (!this.data || !this.data.length) {
        this.emit("error", "No data provided");
        return this;
      }
      process.nextTick(
        function() {
          this._packer.pack(this.data, this.width, this.height, this.gamma);
        }.bind(this)
      );
      return this;
    };
    PNG.prototype.parse = function(data, callback) {
      if (callback) {
        let onParsed, onError;
        onParsed = function(parsedData) {
          this.removeListener("error", onError);
          this.data = parsedData;
          callback(null, this);
        }.bind(this);
        onError = function(err) {
          this.removeListener("parsed", onParsed);
          callback(err, null);
        }.bind(this);
        this.once("parsed", onParsed);
        this.once("error", onError);
      }
      this.end(data);
      return this;
    };
    PNG.prototype.write = function(data) {
      this._parser.write(data);
      return true;
    };
    PNG.prototype.end = function(data) {
      this._parser.end(data);
    };
    PNG.prototype._metadata = function(metadata) {
      this.width = metadata.width;
      this.height = metadata.height;
      this.emit("metadata", metadata);
    };
    PNG.prototype._gamma = function(gamma) {
      this.gamma = gamma;
    };
    PNG.prototype._handleClose = function() {
      if (!this._parser.writable && !this._packer.readable) {
        this.emit("close");
      }
    };
    PNG.bitblt = function(src, dst, srcX, srcY, width, height, deltaX, deltaY) {
      srcX |= 0;
      srcY |= 0;
      width |= 0;
      height |= 0;
      deltaX |= 0;
      deltaY |= 0;
      if (srcX > src.width || srcY > src.height || srcX + width > src.width || srcY + height > src.height) {
        throw new Error("bitblt reading outside image");
      }
      if (deltaX > dst.width || deltaY > dst.height || deltaX + width > dst.width || deltaY + height > dst.height) {
        throw new Error("bitblt writing outside image");
      }
      for (let y = 0; y < height; y++) {
        src.data.copy(
          dst.data,
          (deltaY + y) * dst.width + deltaX << 2,
          (srcY + y) * src.width + srcX << 2,
          (srcY + y) * src.width + srcX + width << 2
        );
      }
    };
    PNG.prototype.bitblt = function(dst, srcX, srcY, width, height, deltaX, deltaY) {
      PNG.bitblt(this, dst, srcX, srcY, width, height, deltaX, deltaY);
      return this;
    };
    PNG.adjustGamma = function(src) {
      if (src.gamma) {
        for (let y = 0; y < src.height; y++) {
          for (let x = 0; x < src.width; x++) {
            let idx = src.width * y + x << 2;
            for (let i = 0; i < 3; i++) {
              let sample = src.data[idx + i] / 255;
              sample = Math.pow(sample, 1 / 2.2 / src.gamma);
              src.data[idx + i] = Math.round(sample * 255);
            }
          }
        }
        src.gamma = 0;
      }
    };
    PNG.prototype.adjustGamma = function() {
      PNG.adjustGamma(this);
    };
  }
});

// node_modules/qrcode/lib/renderer/utils.js
var require_utils2 = __commonJS({
  "node_modules/qrcode/lib/renderer/utils.js"(exports) {
    function hex2rgba(hex) {
      if (typeof hex === "number") {
        hex = hex.toString();
      }
      if (typeof hex !== "string") {
        throw new Error("Color should be defined as hex string");
      }
      let hexCode = hex.slice().replace("#", "").split("");
      if (hexCode.length < 3 || hexCode.length === 5 || hexCode.length > 8) {
        throw new Error("Invalid hex color: " + hex);
      }
      if (hexCode.length === 3 || hexCode.length === 4) {
        hexCode = Array.prototype.concat.apply([], hexCode.map(function(c) {
          return [c, c];
        }));
      }
      if (hexCode.length === 6) hexCode.push("F", "F");
      const hexValue = parseInt(hexCode.join(""), 16);
      return {
        r: hexValue >> 24 & 255,
        g: hexValue >> 16 & 255,
        b: hexValue >> 8 & 255,
        a: hexValue & 255,
        hex: "#" + hexCode.slice(0, 6).join("")
      };
    }
    exports.getOptions = function getOptions(options) {
      if (!options) options = {};
      if (!options.color) options.color = {};
      const margin = typeof options.margin === "undefined" || options.margin === null || options.margin < 0 ? 4 : options.margin;
      const width = options.width && options.width >= 21 ? options.width : void 0;
      const scale = options.scale || 4;
      return {
        width,
        scale: width ? 4 : scale,
        margin,
        color: {
          dark: hex2rgba(options.color.dark || "#000000ff"),
          light: hex2rgba(options.color.light || "#ffffffff")
        },
        type: options.type,
        rendererOpts: options.rendererOpts || {}
      };
    };
    exports.getScale = function getScale(qrSize, opts) {
      return opts.width && opts.width >= qrSize + opts.margin * 2 ? opts.width / (qrSize + opts.margin * 2) : opts.scale;
    };
    exports.getImageWidth = function getImageWidth(qrSize, opts) {
      const scale = exports.getScale(qrSize, opts);
      return Math.floor((qrSize + opts.margin * 2) * scale);
    };
    exports.qrToImageData = function qrToImageData(imgData, qr2, opts) {
      const size = qr2.modules.size;
      const data = qr2.modules.data;
      const scale = exports.getScale(size, opts);
      const symbolSize = Math.floor((size + opts.margin * 2) * scale);
      const scaledMargin = opts.margin * scale;
      const palette = [opts.color.light, opts.color.dark];
      for (let i = 0; i < symbolSize; i++) {
        for (let j = 0; j < symbolSize; j++) {
          let posDst = (i * symbolSize + j) * 4;
          let pxColor = opts.color.light;
          if (i >= scaledMargin && j >= scaledMargin && i < symbolSize - scaledMargin && j < symbolSize - scaledMargin) {
            const iSrc = Math.floor((i - scaledMargin) / scale);
            const jSrc = Math.floor((j - scaledMargin) / scale);
            pxColor = palette[data[iSrc * size + jSrc] ? 1 : 0];
          }
          imgData[posDst++] = pxColor.r;
          imgData[posDst++] = pxColor.g;
          imgData[posDst++] = pxColor.b;
          imgData[posDst] = pxColor.a;
        }
      }
    };
  }
});

// node_modules/qrcode/lib/renderer/png.js
var require_png2 = __commonJS({
  "node_modules/qrcode/lib/renderer/png.js"(exports) {
    var fs = __require("fs");
    var PNG = require_png().PNG;
    var Utils = require_utils2();
    exports.render = function render(qrData, options) {
      const opts = Utils.getOptions(options);
      const pngOpts = opts.rendererOpts;
      const size = Utils.getImageWidth(qrData.modules.size, opts);
      pngOpts.width = size;
      pngOpts.height = size;
      const pngImage = new PNG(pngOpts);
      Utils.qrToImageData(pngImage.data, qrData, opts);
      return pngImage;
    };
    exports.renderToDataURL = function renderToDataURL(qrData, options, cb) {
      if (typeof cb === "undefined") {
        cb = options;
        options = void 0;
      }
      exports.renderToBuffer(qrData, options, function(err, output) {
        if (err) cb(err);
        let url = "data:image/png;base64,";
        url += output.toString("base64");
        cb(null, url);
      });
    };
    exports.renderToBuffer = function renderToBuffer(qrData, options, cb) {
      if (typeof cb === "undefined") {
        cb = options;
        options = void 0;
      }
      const png = exports.render(qrData, options);
      const buffer = [];
      png.on("error", cb);
      png.on("data", function(data) {
        buffer.push(data);
      });
      png.on("end", function() {
        cb(null, Buffer.concat(buffer));
      });
      png.pack();
    };
    exports.renderToFile = function renderToFile(path13, qrData, options, cb) {
      if (typeof cb === "undefined") {
        cb = options;
        options = void 0;
      }
      let called = false;
      const done = (...args) => {
        if (called) return;
        called = true;
        cb.apply(null, args);
      };
      const stream = fs.createWriteStream(path13);
      stream.on("error", done);
      stream.on("close", done);
      exports.renderToFileStream(stream, qrData, options);
    };
    exports.renderToFileStream = function renderToFileStream(stream, qrData, options) {
      const png = exports.render(qrData, options);
      png.pack().pipe(stream);
    };
  }
});

// node_modules/qrcode/lib/renderer/utf8.js
var require_utf8 = __commonJS({
  "node_modules/qrcode/lib/renderer/utf8.js"(exports) {
    var Utils = require_utils2();
    var BLOCK_CHAR = {
      WW: " ",
      WB: "\u2584",
      BB: "\u2588",
      BW: "\u2580"
    };
    var INVERTED_BLOCK_CHAR = {
      BB: " ",
      BW: "\u2584",
      WW: "\u2588",
      WB: "\u2580"
    };
    function getBlockChar(top, bottom, blocks) {
      if (top && bottom) return blocks.BB;
      if (top && !bottom) return blocks.BW;
      if (!top && bottom) return blocks.WB;
      return blocks.WW;
    }
    exports.render = function(qrData, options, cb) {
      const opts = Utils.getOptions(options);
      let blocks = BLOCK_CHAR;
      if (opts.color.dark.hex === "#ffffff" || opts.color.light.hex === "#000000") {
        blocks = INVERTED_BLOCK_CHAR;
      }
      const size = qrData.modules.size;
      const data = qrData.modules.data;
      let output = "";
      let hMargin = Array(size + opts.margin * 2 + 1).join(blocks.WW);
      hMargin = Array(opts.margin / 2 + 1).join(hMargin + "\n");
      const vMargin = Array(opts.margin + 1).join(blocks.WW);
      output += hMargin;
      for (let i = 0; i < size; i += 2) {
        output += vMargin;
        for (let j = 0; j < size; j++) {
          const topModule = data[i * size + j];
          const bottomModule = data[(i + 1) * size + j];
          output += getBlockChar(topModule, bottomModule, blocks);
        }
        output += vMargin + "\n";
      }
      output += hMargin.slice(0, -1);
      if (typeof cb === "function") {
        cb(null, output);
      }
      return output;
    };
    exports.renderToFile = function renderToFile(path13, qrData, options, cb) {
      if (typeof cb === "undefined") {
        cb = options;
        options = void 0;
      }
      const fs = __require("fs");
      const utf8 = exports.render(qrData, options);
      fs.writeFile(path13, utf8, cb);
    };
  }
});

// node_modules/qrcode/lib/renderer/terminal/terminal.js
var require_terminal = __commonJS({
  "node_modules/qrcode/lib/renderer/terminal/terminal.js"(exports) {
    exports.render = function(qrData, options, cb) {
      const size = qrData.modules.size;
      const data = qrData.modules.data;
      const black = "\x1B[40m  \x1B[0m";
      const white = "\x1B[47m  \x1B[0m";
      let output = "";
      const hMargin = Array(size + 3).join(white);
      const vMargin = Array(2).join(white);
      output += hMargin + "\n";
      for (let i = 0; i < size; ++i) {
        output += white;
        for (let j = 0; j < size; j++) {
          output += data[i * size + j] ? black : white;
        }
        output += vMargin + "\n";
      }
      output += hMargin + "\n";
      if (typeof cb === "function") {
        cb(null, output);
      }
      return output;
    };
  }
});

// node_modules/qrcode/lib/renderer/terminal/terminal-small.js
var require_terminal_small = __commonJS({
  "node_modules/qrcode/lib/renderer/terminal/terminal-small.js"(exports) {
    var backgroundWhite = "\x1B[47m";
    var backgroundBlack = "\x1B[40m";
    var foregroundWhite = "\x1B[37m";
    var foregroundBlack = "\x1B[30m";
    var reset = "\x1B[0m";
    var lineSetupNormal = backgroundWhite + foregroundBlack;
    var lineSetupInverse = backgroundBlack + foregroundWhite;
    var createPalette = function(lineSetup, foregroundWhite2, foregroundBlack2) {
      return {
        // 1 ... white, 2 ... black, 0 ... transparent (default)
        "00": reset + " " + lineSetup,
        "01": reset + foregroundWhite2 + "\u2584" + lineSetup,
        "02": reset + foregroundBlack2 + "\u2584" + lineSetup,
        10: reset + foregroundWhite2 + "\u2580" + lineSetup,
        11: " ",
        12: "\u2584",
        20: reset + foregroundBlack2 + "\u2580" + lineSetup,
        21: "\u2580",
        22: "\u2588"
      };
    };
    var mkCodePixel = function(modules, size, x, y) {
      const sizePlus = size + 1;
      if (x >= sizePlus || y >= sizePlus || y < -1 || x < -1) return "0";
      if (x >= size || y >= size || y < 0 || x < 0) return "1";
      const idx = y * size + x;
      return modules[idx] ? "2" : "1";
    };
    var mkCode = function(modules, size, x, y) {
      return mkCodePixel(modules, size, x, y) + mkCodePixel(modules, size, x, y + 1);
    };
    exports.render = function(qrData, options, cb) {
      const size = qrData.modules.size;
      const data = qrData.modules.data;
      const inverse = !!(options && options.inverse);
      const lineSetup = options && options.inverse ? lineSetupInverse : lineSetupNormal;
      const white = inverse ? foregroundBlack : foregroundWhite;
      const black = inverse ? foregroundWhite : foregroundBlack;
      const palette = createPalette(lineSetup, white, black);
      const newLine = reset + "\n" + lineSetup;
      let output = lineSetup;
      for (let y = -1; y < size + 1; y += 2) {
        for (let x = -1; x < size; x++) {
          output += palette[mkCode(data, size, x, y)];
        }
        output += palette[mkCode(data, size, size, y)] + newLine;
      }
      output += reset;
      if (typeof cb === "function") {
        cb(null, output);
      }
      return output;
    };
  }
});

// node_modules/qrcode/lib/renderer/terminal.js
var require_terminal2 = __commonJS({
  "node_modules/qrcode/lib/renderer/terminal.js"(exports) {
    var big = require_terminal();
    var small = require_terminal_small();
    exports.render = function(qrData, options, cb) {
      if (options && options.small) {
        return small.render(qrData, options, cb);
      }
      return big.render(qrData, options, cb);
    };
  }
});

// node_modules/qrcode/lib/renderer/svg-tag.js
var require_svg_tag = __commonJS({
  "node_modules/qrcode/lib/renderer/svg-tag.js"(exports) {
    var Utils = require_utils2();
    function getColorAttrib(color, attrib) {
      const alpha = color.a / 255;
      const str = attrib + '="' + color.hex + '"';
      return alpha < 1 ? str + " " + attrib + '-opacity="' + alpha.toFixed(2).slice(1) + '"' : str;
    }
    function svgCmd(cmd, x, y) {
      let str = cmd + x;
      if (typeof y !== "undefined") str += " " + y;
      return str;
    }
    function qrToPath(data, size, margin) {
      let path13 = "";
      let moveBy = 0;
      let newRow = false;
      let lineLength = 0;
      for (let i = 0; i < data.length; i++) {
        const col = Math.floor(i % size);
        const row = Math.floor(i / size);
        if (!col && !newRow) newRow = true;
        if (data[i]) {
          lineLength++;
          if (!(i > 0 && col > 0 && data[i - 1])) {
            path13 += newRow ? svgCmd("M", col + margin, 0.5 + row + margin) : svgCmd("m", moveBy, 0);
            moveBy = 0;
            newRow = false;
          }
          if (!(col + 1 < size && data[i + 1])) {
            path13 += svgCmd("h", lineLength);
            lineLength = 0;
          }
        } else {
          moveBy++;
        }
      }
      return path13;
    }
    exports.render = function render(qrData, options, cb) {
      const opts = Utils.getOptions(options);
      const size = qrData.modules.size;
      const data = qrData.modules.data;
      const qrcodesize = size + opts.margin * 2;
      const bg = !opts.color.light.a ? "" : "<path " + getColorAttrib(opts.color.light, "fill") + ' d="M0 0h' + qrcodesize + "v" + qrcodesize + 'H0z"/>';
      const path13 = "<path " + getColorAttrib(opts.color.dark, "stroke") + ' d="' + qrToPath(data, size, opts.margin) + '"/>';
      const viewBox = 'viewBox="0 0 ' + qrcodesize + " " + qrcodesize + '"';
      const width = !opts.width ? "" : 'width="' + opts.width + '" height="' + opts.width + '" ';
      const svgTag = '<svg xmlns="http://www.w3.org/2000/svg" ' + width + viewBox + ' shape-rendering="crispEdges">' + bg + path13 + "</svg>\n";
      if (typeof cb === "function") {
        cb(null, svgTag);
      }
      return svgTag;
    };
  }
});

// node_modules/qrcode/lib/renderer/svg.js
var require_svg = __commonJS({
  "node_modules/qrcode/lib/renderer/svg.js"(exports) {
    var svgTagRenderer = require_svg_tag();
    exports.render = svgTagRenderer.render;
    exports.renderToFile = function renderToFile(path13, qrData, options, cb) {
      if (typeof cb === "undefined") {
        cb = options;
        options = void 0;
      }
      const fs = __require("fs");
      const svgTag = exports.render(qrData, options);
      const xmlStr = '<?xml version="1.0" encoding="utf-8"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">' + svgTag;
      fs.writeFile(path13, xmlStr, cb);
    };
  }
});

// node_modules/qrcode/lib/renderer/canvas.js
var require_canvas = __commonJS({
  "node_modules/qrcode/lib/renderer/canvas.js"(exports) {
    var Utils = require_utils2();
    function clearCanvas(ctx, canvas, size) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!canvas.style) canvas.style = {};
      canvas.height = size;
      canvas.width = size;
      canvas.style.height = size + "px";
      canvas.style.width = size + "px";
    }
    function getCanvasElement() {
      try {
        return document.createElement("canvas");
      } catch (e) {
        throw new Error("You need to specify a canvas element");
      }
    }
    exports.render = function render(qrData, canvas, options) {
      let opts = options;
      let canvasEl = canvas;
      if (typeof opts === "undefined" && (!canvas || !canvas.getContext)) {
        opts = canvas;
        canvas = void 0;
      }
      if (!canvas) {
        canvasEl = getCanvasElement();
      }
      opts = Utils.getOptions(opts);
      const size = Utils.getImageWidth(qrData.modules.size, opts);
      const ctx = canvasEl.getContext("2d");
      const image = ctx.createImageData(size, size);
      Utils.qrToImageData(image.data, qrData, opts);
      clearCanvas(ctx, canvasEl, size);
      ctx.putImageData(image, 0, 0);
      return canvasEl;
    };
    exports.renderToDataURL = function renderToDataURL(qrData, canvas, options) {
      let opts = options;
      if (typeof opts === "undefined" && (!canvas || !canvas.getContext)) {
        opts = canvas;
        canvas = void 0;
      }
      if (!opts) opts = {};
      const canvasEl = exports.render(qrData, canvas, opts);
      const type = opts.type || "image/png";
      const rendererOpts = opts.rendererOpts || {};
      return canvasEl.toDataURL(type, rendererOpts.quality);
    };
  }
});

// node_modules/qrcode/lib/browser.js
var require_browser = __commonJS({
  "node_modules/qrcode/lib/browser.js"(exports) {
    var canPromise = require_can_promise();
    var QRCode2 = require_qrcode();
    var CanvasRenderer = require_canvas();
    var SvgRenderer = require_svg_tag();
    function renderCanvas(renderFunc, canvas, text, opts, cb) {
      const args = [].slice.call(arguments, 1);
      const argsNum = args.length;
      const isLastArgCb = typeof args[argsNum - 1] === "function";
      if (!isLastArgCb && !canPromise()) {
        throw new Error("Callback required as last argument");
      }
      if (isLastArgCb) {
        if (argsNum < 2) {
          throw new Error("Too few arguments provided");
        }
        if (argsNum === 2) {
          cb = text;
          text = canvas;
          canvas = opts = void 0;
        } else if (argsNum === 3) {
          if (canvas.getContext && typeof cb === "undefined") {
            cb = opts;
            opts = void 0;
          } else {
            cb = opts;
            opts = text;
            text = canvas;
            canvas = void 0;
          }
        }
      } else {
        if (argsNum < 1) {
          throw new Error("Too few arguments provided");
        }
        if (argsNum === 1) {
          text = canvas;
          canvas = opts = void 0;
        } else if (argsNum === 2 && !canvas.getContext) {
          opts = text;
          text = canvas;
          canvas = void 0;
        }
        return new Promise(function(resolve, reject) {
          try {
            const data = QRCode2.create(text, opts);
            resolve(renderFunc(data, canvas, opts));
          } catch (e) {
            reject(e);
          }
        });
      }
      try {
        const data = QRCode2.create(text, opts);
        cb(null, renderFunc(data, canvas, opts));
      } catch (e) {
        cb(e);
      }
    }
    exports.create = QRCode2.create;
    exports.toCanvas = renderCanvas.bind(null, CanvasRenderer.render);
    exports.toDataURL = renderCanvas.bind(null, CanvasRenderer.renderToDataURL);
    exports.toString = renderCanvas.bind(null, function(data, _, opts) {
      return SvgRenderer.render(data, opts);
    });
  }
});

// node_modules/qrcode/lib/server.js
var require_server = __commonJS({
  "node_modules/qrcode/lib/server.js"(exports) {
    var canPromise = require_can_promise();
    var QRCode2 = require_qrcode();
    var PngRenderer = require_png2();
    var Utf8Renderer = require_utf8();
    var TerminalRenderer = require_terminal2();
    var SvgRenderer = require_svg();
    function checkParams(text, opts, cb) {
      if (typeof text === "undefined") {
        throw new Error("String required as first argument");
      }
      if (typeof cb === "undefined") {
        cb = opts;
        opts = {};
      }
      if (typeof cb !== "function") {
        if (!canPromise()) {
          throw new Error("Callback required as last argument");
        } else {
          opts = cb || {};
          cb = null;
        }
      }
      return {
        opts,
        cb
      };
    }
    function getTypeFromFilename(path13) {
      return path13.slice((path13.lastIndexOf(".") - 1 >>> 0) + 2).toLowerCase();
    }
    function getRendererFromType(type) {
      switch (type) {
        case "svg":
          return SvgRenderer;
        case "txt":
        case "utf8":
          return Utf8Renderer;
        case "png":
        case "image/png":
        default:
          return PngRenderer;
      }
    }
    function getStringRendererFromType(type) {
      switch (type) {
        case "svg":
          return SvgRenderer;
        case "terminal":
          return TerminalRenderer;
        case "utf8":
        default:
          return Utf8Renderer;
      }
    }
    function render(renderFunc, text, params) {
      if (!params.cb) {
        return new Promise(function(resolve, reject) {
          try {
            const data = QRCode2.create(text, params.opts);
            return renderFunc(data, params.opts, function(err, data2) {
              return err ? reject(err) : resolve(data2);
            });
          } catch (e) {
            reject(e);
          }
        });
      }
      try {
        const data = QRCode2.create(text, params.opts);
        return renderFunc(data, params.opts, params.cb);
      } catch (e) {
        params.cb(e);
      }
    }
    exports.create = QRCode2.create;
    exports.toCanvas = require_browser().toCanvas;
    exports.toString = function toString(text, opts, cb) {
      const params = checkParams(text, opts, cb);
      const type = params.opts ? params.opts.type : void 0;
      const renderer = getStringRendererFromType(type);
      return render(renderer.render, text, params);
    };
    exports.toDataURL = function toDataURL(text, opts, cb) {
      const params = checkParams(text, opts, cb);
      const renderer = getRendererFromType(params.opts.type);
      return render(renderer.renderToDataURL, text, params);
    };
    exports.toBuffer = function toBuffer(text, opts, cb) {
      const params = checkParams(text, opts, cb);
      const renderer = getRendererFromType(params.opts.type);
      return render(renderer.renderToBuffer, text, params);
    };
    exports.toFile = function toFile(path13, text, opts, cb) {
      if (typeof path13 !== "string" || !(typeof text === "string" || typeof text === "object")) {
        throw new Error("Invalid argument");
      }
      if (arguments.length < 3 && !canPromise()) {
        throw new Error("Too few arguments provided");
      }
      const params = checkParams(text, opts, cb);
      const type = params.opts.type || getTypeFromFilename(path13);
      const renderer = getRendererFromType(type);
      const renderToFile = renderer.renderToFile.bind(null, path13);
      return render(renderToFile, text, params);
    };
    exports.toFileStream = function toFileStream(stream, text, opts) {
      if (arguments.length < 2) {
        throw new Error("Too few arguments provided");
      }
      const params = checkParams(text, opts, stream.emit.bind(stream, "error"));
      const renderer = getRendererFromType("png");
      const renderToFileStream = renderer.renderToFileStream.bind(null, stream);
      render(renderToFileStream, text, params);
    };
  }
});

// node_modules/qrcode/lib/index.js
var require_lib = __commonJS({
  "node_modules/qrcode/lib/index.js"(exports, module) {
    module.exports = require_server();
  }
});

// src/index.js
import { spawn as spawn7 } from "node:child_process";
import { existsSync as existsSync8 } from "node:fs";
import path12 from "node:path";

// src/host/const.js
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
var name = "browserctl";
var __dirname = path.dirname(fileURLToPath(import.meta.url));
var PKG_ROOT = path.resolve(__dirname, "..");
var DEV_ROOT = path.resolve(__dirname, "..", "..");
function _coreCandidates() {
  const list = [];
  const envHome = String(process.env.BROWSERCTL_HOME || "").trim();
  if (envHome) list.push(path.resolve(envHome));
  for (const dir of [PKG_ROOT, DEV_ROOT]) {
    if (!list.includes(dir)) list.push(dir);
  }
  return list;
}
function resolveCoreRoot() {
  for (const dir of _coreCandidates()) {
    try {
      if (existsSync(path.join(dir, "browserctl.py"))) return dir;
    } catch {
    }
  }
  return null;
}
function coreNotFoundError() {
  const lines = ["\u627E\u4E0D\u5230\u6D4F\u89C8\u5668\u63A7\u5236\u6838\u5FC3\u6587\u4EF6 browserctl.py\u3002\u5DF2\u63A2\u6D4B\u7684\u76EE\u5F55:"];
  const envHome = String(process.env.BROWSERCTL_HOME || "").trim();
  if (envHome) lines.push("  - " + path.resolve(envHome) + "  (\u73AF\u5883\u53D8\u91CF BROWSERCTL_HOME)");
  lines.push("  - " + PKG_ROOT + "  (\u53D1\u5E03\u5305\u5E03\u5C40:browserctl.py \u5E94\u4E0E package.json \u540C\u7EA7)");
  lines.push("  - " + DEV_ROOT + "  (\u6E90\u7801\u514B\u9686\u5E03\u5C40:\u4ED3\u5E93\u6839)");
  lines.push("\u53D1\u5E03\u5305\u5E94\u5305\u542B browserctl.py(\u4E0E package.json \u540C\u7EA7);\u6E90\u7801\u514B\u9686\u8BF7\u4ECE\u4ED3\u5E93\u6839\u8FD0\u884C,\u6216\u5728\u63D2\u4EF6\u76EE\u5F55 npm install/link\u3002");
  return lines.join("\n");
}
var ROOT = resolveCoreRoot();
var CORE_DIR = ROOT || DEV_ROOT;
var STATE_PATH = path.join(CORE_DIR, "browserctl_state.json");
var BLACKLIST_PATH = path.join(CORE_DIR, "browserctl_blacklist.json");
var SESSIONS_PATH = path.join(CORE_DIR, "browserctl_sessions.json");
var EVENTS_PATH = path.join(CORE_DIR, "browserctl_events.json");
var DEVICES_PATH = path.join(CORE_DIR, "browserctl_devices.json");
var SCRIPT_PATH = path.join(CORE_DIR, "browserctl.py");
var SECRETS_PATH = path.join(CORE_DIR, "browserctl_secrets.json");
var FRPC_LOG = path.join(CORE_DIR, "browserctl_frpc.log");
var ADMIN_TOKEN_PATH = path.join(CORE_DIR, "browserctl_admin_token");
function adminHeaders() {
  try {
    const tok = readFileSync(ADMIN_TOKEN_PATH, "utf8").trim();
    if (tok) return { "x-bc-admin": tok };
  } catch {
  }
  return {};
}
var VERSION = true ? "1.1.50" : "dev";
var OFFICIAL_API_BASE = "https://remote.ymzcc.com/dsh-remote";
var OAUTH_CLIENT_ID = "dsh-plugin-desktop";
var PLUGIN_VERSION_API = OFFICIAL_API_BASE + "/api/plugin/version";
var GITHUB_RELEASE_API = "https://api.github.com/repos/Memorial-coder/dsh-remote-plugin/releases/latest";
var GITHUB_RELEASES_PAGE = "https://github.com/Memorial-coder/dsh-remote-plugin/releases/latest";
var PLUGIN_ZIP_RE = /^dsh-remote-plugin-\d+\.\d+\.\d+\.zip$/i;
var GITHUB_ADD_CMD = "dsh plugin add github:Memorial-coder/dsh-remote-plugin";
var EXTRACT_PY = [
  "import os, sys, zipfile",
  "zip_path, dest = sys.argv[1], sys.argv[2]",
  "os.makedirs(dest, exist_ok=True)",
  "dest_real = os.path.realpath(dest)",
  "count = 0",
  "with zipfile.ZipFile(zip_path) as z:",
  "    for info in z.infolist():",
  '        name = info.filename.replace("\\\\", "/")',
  '        parts = [p for p in name.split("/") if p not in ("", ".")]',
  '        if not parts or name.endswith("/") or ".." in parts:',
  "            continue",
  "        if os.path.splitdrive(parts[0])[0]:",
  "            continue",
  "        target = os.path.join(dest_real, *parts)",
  "        target_real = os.path.realpath(target)",
  "        try:",
  "            if os.path.commonpath([dest_real, target_real]) != dest_real:",
  "                continue",
  "        except ValueError:",
  "            continue",
  "        os.makedirs(os.path.dirname(target_real), exist_ok=True)",
  '        with z.open(info) as fsrc, open(target_real, "wb") as fdst:',
  "            while True:",
  "                chunk = fsrc.read(1 << 20)",
  "                if not chunk:",
  "                    break",
  "                fdst.write(chunk)",
  "        count += 1",
  'print("EXTRACTED", count)'
].join("\n");
var START_LOG = path.join(path.dirname(SCRIPT_PATH), "browserctl_start.log");
var START_LOG_MAX = 256 * 1024;
var FWD_LOG = path.join(CORE_DIR, "browserctl_fwd.log");
var WATCH_LOG = path.join(CORE_DIR, "browserctl_watch.log");
var CSRF_PROTECTED = /* @__PURE__ */ new Set([
  "/browserctl/api/ensure",
  "/browserctl/api/stop",
  "/browserctl/api/update-apply",
  // 2026-12-19:导入插件包更新(POST 文件体,覆盖安装)——同 update-apply 口径纳入防护
  "/browserctl/api/update-import",
  // 2026-12-19:立即热重载(POST,调 hmr 重组 profile)——重启门的替代出路
  "/browserctl/api/hot-reload",
  // 2026-12-20:真正重启 DSH 桌面端(POST,结束主进程再拉起)——仅本机
  "/browserctl/api/dsh-restart",
  "/browserctl/api/elevate",
  "/browserctl/api/link",
  "/browserctl/api/pair",
  "/browserctl/api/pair-long",
  "/browserctl/api/totp-toggle",
  "/browserctl/api/totp-kick",
  "/browserctl/api/sig-toggle",
  "/browserctl/api/blacklist-add",
  "/browserctl/api/blacklist-remove",
  "/browserctl/api/server/login",
  "/browserctl/api/server/logout",
  // 2026-12-24：逐条已读（POST）与工单详情 GET（官方端点会把未读置 false）。
  "/browserctl/api/server/messages/read-one",
  "/browserctl/api/server/ticket",
  // 弹窗公告显式确认(2026-12-21 批次二):POST 写操作,进 CSRF 清单(csrf-coverage.cjs 双向断言)
  "/browserctl/api/server/messages/ack",
  "/browserctl/api/server/messages/read",
  "/browserctl/api/server/oauth/begin",
  "/browserctl/api/server/oauth/open",
  "/browserctl/api/server/oauth/poll",
  "/browserctl/api/config",
  // 2026-12-02：webpair 的开关/同意/拒绝/移除授权都是写操作，必须过 CSRF 判定，
  // 否则任意网页可用 fetch(no-cors) 静默关掉用户的「允许网页配对」开关。
  "/browserctl/api/webpair",
  // 2026-12-04:批次②路由表化后新增的 5 条写路由补进清单(revoke-all 清空全部会话+设备密钥、
  // gate-restart 重启闸机、fix-av 弹 UAC、repair-tunnel 重建隧道、session-days 改会话有效期),
  // 之前不在清单:本机恶意网页跨站请求恰好满足 apiAuthorized 的本机直连通道,可无 CSRF 直接触发。
  // test/csrf-coverage.cjs 双向断言锁死:非只读路由必须在本清单,且清单不含已删路由。
  "/browserctl/api/revoke-all",
  "/browserctl/api/gate-restart",
  "/browserctl/api/fix-av",
  "/browserctl/api/repair-tunnel",
  "/browserctl/api/session-days",
  "/browserctl/api/computer-name",
  // 2026-12-11(M2/P1,测试报告):带副作用的 GET 不算只读——export-diag 可把诊断 txt
  // 写进 ?dir= 指定的任意已存在目录,qr 会铸造 24h 引导 token;此前登记在只读白名单,
  // 本机恶意网页的跨站 GET(no-cors)可无 CSRF 触发。与 ticket/reveal 同口径纳入防护:
  // 同源 fetch 与带转发头的远程面板不受影响(csrfBlocked 对两者本就放行)。
  "/browserctl/api/ticket/export-diag",
  "/browserctl/api/qr"
]);
var GATE_PFX = "/browserctl-gate";
var GATE_WRITE_PATHS = [
  "/kick",
  "/kick-all",
  "/blacklist",
  "/blacklist/remove",
  "/push-config",
  "/notify",
  "/pair",
  "/link",
  "/verify",
  "/totp-toggle",
  "/totp-reset",
  "/bootstrap"
];
var LOCAL_ONLY_DENY = { ok: false, error: "\u4EC5\u9650\u5728\u8FD9\u53F0\u7535\u8111\u4E0A\u64CD\u4F5C(\u8FDC\u7A0B\u9762\u677F\u4E0D\u80FD\u6267\u884C\u6B64\u64CD\u4F5C)" };

// src/host/hostver.js
import { closeSync, openSync, readFileSync as readFileSync2, readSync } from "node:fs";
import path2 from "node:path";
var EDITION_LABELS = {
  "dsh-next": "DSH.Next",
  official: "DeepSeek \u5B98\u65B9",
  other: "\u5176\u4ED6\u8F6F\u4EF6"
};
function editionLabel(edition) {
  return EDITION_LABELS[edition] || "\u5176\u4ED6\u8F6F\u4EF6";
}
function readAsarJsonManual(asarPath, innerPath) {
  let fd = -1;
  try {
    fd = openSync(asarPath, "r");
    const sizeBuf = Buffer.alloc(8);
    if (readSync(fd, sizeBuf, 0, 8, 0) !== 8) return null;
    const headerSize = sizeBuf.readUInt32LE(4);
    if (!headerSize || headerSize > 64 * 1024 * 1024) return null;
    const headerBuf = Buffer.alloc(headerSize);
    if (readSync(fd, headerBuf, 0, headerSize, 8) !== headerSize) return null;
    const jsonLen = headerBuf.readUInt32LE(4);
    if (!jsonLen || jsonLen > headerSize - 8) return null;
    const header = JSON.parse(headerBuf.slice(8, 8 + jsonLen).toString("utf8"));
    let node = header;
    for (const part of String(innerPath).split("/").filter(Boolean)) {
      const files = node && node.files;
      node = files ? files[part] || null : null;
      if (!node) return null;
    }
    if (!node || node.offset === void 0 || node.size === void 0 || node.files) return null;
    const base = 8 + headerSize;
    const buf = Buffer.alloc(Number(node.size) || 0);
    if (!buf.length) return null;
    if (readSync(fd, buf, 0, buf.length, base + Number(node.offset)) !== buf.length) return null;
    return JSON.parse(buf.toString("utf8"));
  } catch {
    return null;
  } finally {
    if (fd >= 0) {
      try {
        closeSync(fd);
      } catch {
      }
    }
  }
}
function readPkgJson(asarPath, innerPath) {
  try {
    const txt = readFileSync2(path2.join(asarPath, innerPath), "utf8");
    const m = JSON.parse(txt);
    if (m && typeof m === "object") return m;
  } catch {
  }
  return readAsarJsonManual(asarPath, innerPath);
}
function asarCandidates() {
  const list = [];
  const envDir = String(process.env.DSH_INSTALL_DIR || "").trim();
  if (envDir && envDir.toLowerCase().endsWith(".asar")) list.push(envDir);
  try {
    const exeDir = path2.dirname(String(process.execPath || ""));
    if (exeDir) {
      list.push(path2.join(exeDir, "resources", "app.asar"));
      list.push(path2.join(exeDir, "..", "Resources", "app.asar"));
    }
  } catch {
  }
  return [...new Set(list)];
}
function classifyEdition(pkgName) {
  const name2 = String(pkgName || "").toLowerCase();
  let exe = "";
  try {
    exe = String(process.execPath || "").toLowerCase();
  } catch {
    exe = "";
  }
  if (name2.includes("desktop-next") || name2.includes("dsh-next") || exe.includes("dsh next") || exe.includes("dsh-next")) return "dsh-next";
  if (name2.includes("deepseek-harness") || exe.includes("deepseek harness")) return "official";
  return "other";
}
var _cached = null;
function readHostVersions() {
  if (_cached) return _cached;
  const out = { edition: "other", editionLabel: editionLabel("other"), hostApp: "", hostAppVersion: "", dshVersion: "", exe: "" };
  try {
    out.exe = path2.basename(String(process.execPath || ""));
  } catch {
    out.exe = "";
  }
  for (const asar of asarCandidates()) {
    const m = readPkgJson(asar, "package.json");
    if (!m || !m.version) continue;
    out.hostApp = String(m.name || "").slice(0, 60);
    out.hostAppVersion = String(m.version || "").slice(0, 40);
    out.edition = classifyEdition(out.hostApp);
    out.editionLabel = editionLabel(out.edition);
    const rt = "node_modules/@deepseek-ai/dsh/package.json";
    const dshPkg = m.name === "@deepseek-ai/dsh-desktop" ? readPkgJson(asar, "dsh/" + rt) || readPkgJson(asar, rt) : readPkgJson(asar, rt);
    if (dshPkg && dshPkg.version) out.dshVersion = String(dshPkg.version).slice(0, 40);
    if (!out.dshVersion && m.dependencies && m.dependencies["@deepseek-ai/dsh"]) {
      out.dshVersion = String(m.dependencies["@deepseek-ai/dsh"]).slice(0, 40);
    }
    break;
  }
  _cached = out;
  return out;
}
function hostVersionLines() {
  const h = readHostVersions();
  const lines = [];
  lines.push("\u5BBF\u4E3B\u73AF\u5883: " + h.editionLabel + (h.hostApp ? "\uFF08" + h.hostApp + (h.hostAppVersion ? " " + h.hostAppVersion : "") + "\uFF09" : "") + (h.exe && !h.hostApp ? "\uFF08" + h.exe + "\uFF09" : ""));
  lines.push("DSH \u8FD0\u884C\u65F6: " + (h.dshVersion || "-"));
  return lines;
}
function versionsPayload(pluginVersion) {
  const h = readHostVersions();
  return {
    plugin: String(pluginVersion || "").slice(0, 40),
    edition: h.edition,
    hostApp: h.hostApp,
    hostAppVersion: h.hostAppVersion,
    dsh: h.dshVersion
  };
}

// src/host/tunnel-state.js
var SELF_HEAL_COOLDOWN_MS = 10 * 60 * 1e3;
var tunnelState = {
  lastSelfHealAt: 0,
  // 本 DSH 会话是否已建过隧道。首次 ensure(DSH 刚启动)必须重建:claim 全新随机端口,
  // 并清掉上次会话残留的分离 frpc/fwd(崩溃退出时 dispose 钩子不会跑)。会话内再次
  // ensure 只要隧道在跑就幂等返回 —— 开关插件面板绝不拆正在运行的隧道。
  sessionTunnel: false,
  // ensure 并发互斥:快速连点「开始控制」时只让一个真正执行,其余返回 pending
  ensureRunning: null,
  // /stop 正在执行(本机 browserctl.py stop + 服务端 release-port 的整个窗口)。
  // 审计 P1-3:stop 与 ensure/repair 必须共用这一互斥状态 —— 否则 ensure 刚 claim
  // 到新端口,晚到的 stop release 会按服务端当前 user.remotePort 把新端口删掉,
  // registry 缺端口 → 公网 502。ensure/repair 启动前等待它,buildTunnel 检测到就
  // 拒绝启动(含 selfheal/index 等绕过路由的调用方)。
  stopRunning: null,
  // repair-tunnel 正在执行(就地 browserctl.py start + 最长 100s 轮询)。
  // 审计 P1-3:stop 要等它结束,ensure 检测到就返回 pending,避免 start 与 stop 交叉。
  repairRunning: null,
  // 上一次 ensure 的失败原因。ensure 是后台跑的(前端拿到的是 pending),
  // 前端随后轮询 /browserctl/api/status;失败时若不在 status 里透出来,
  // 面板就会永远停在"隧道正在建立",用户完全看不到原因(同学实测反馈)。
  lastEnsureError: ""
};

// src/host/state-io.js
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import {
  chmodSync,
  closeSync as closeSync2,
  fstatSync,
  openSync as openSync2,
  readFileSync as readFileSync3,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
var MAX_WRITE_ATTEMPTS = 3;
var RENAME_RETRY_DELAYS_MS = [10, 20, 40];
var StateIoError = class extends Error {
  constructor(message, code, cause) {
    super(message);
    this.name = "StateIoError";
    this.code = code;
    if (cause !== void 0) this.cause = cause;
  }
};
var StateReadError = class extends StateIoError {
  constructor(message, code = "E_STATE_READ", cause) {
    super(message, code, cause);
    this.name = "StateReadError";
  }
};
var StateConflictError = class extends StateIoError {
  constructor(message, cause) {
    super(message, "E_STATE_CONFLICT", cause);
    this.name = "StateConflictError";
  }
};
var AclError = class extends StateIoError {
  constructor(message, cause) {
    super(message, "E_ACL", cause);
    this.name = "AclError";
  }
};
function sleepMs(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
  }
}
function statSignature(st) {
  if (!st) return "missing";
  return [st.dev, st.ino, st.size, st.mtimeMs].join(":");
}
function readRawSnapshot(file) {
  let fd;
  try {
    fd = openSync2(file, "r");
  } catch (e) {
    if (e && e.code === "ENOENT") return { exists: false, raw: null, stat: null, sig: "missing" };
    throw new StateReadError(
      "\u65E0\u6CD5\u8BFB\u53D6\u6587\u4EF6(\u6743\u9650/\u5360\u7528): " + file + " [" + (e && e.code || "UNKNOWN") + "]",
      "E_STATE_READ",
      e
    );
  }
  try {
    const stat = fstatSync(fd);
    const raw = readFileSync3(fd, "utf8");
    return { exists: true, raw, stat, sig: statSignature(stat) };
  } catch (e) {
    throw new StateReadError(
      "\u8BFB\u53D6\u6587\u4EF6\u5931\u8D25(\u6743\u9650/\u5360\u7528): " + file + " [" + (e && e.code || "UNKNOWN") + "]",
      "E_STATE_READ",
      e
    );
  } finally {
    try {
      closeSync2(fd);
    } catch {
    }
  }
}
function readJsonObjectForWrite(file) {
  const snap = readRawSnapshot(file);
  if (!snap.exists) return { ...snap, value: {} };
  let value;
  try {
    value = JSON.parse(snap.raw);
  } catch (e) {
    throw new StateReadError("JSON \u89E3\u6790\u5931\u8D25,\u5DF2\u62D2\u7EDD\u5199\u5165(\u539F\u6587\u4EF6\u4FDD\u7559): " + file, "E_STATE_CORRUPT", e);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new StateReadError("\u9876\u5C42\u4E0D\u662F JSON \u5BF9\u8C61,\u5DF2\u62D2\u7EDD\u5199\u5165(\u539F\u6587\u4EF6\u4FDD\u7559): " + file, "E_STATE_CORRUPT");
  }
  return { ...snap, value };
}
function readStateForWrite() {
  return readJsonObjectForWrite(STATE_PATH).value;
}
function readSecretsForWrite() {
  return readJsonObjectForWrite(SECRETS_PATH).value;
}
function tempPathFor(file) {
  return file + ".tmp." + process.pid + "." + crypto.randomBytes(6).toString("hex");
}
function assertTargetUnchanged(file, expected) {
  const cur = readRawSnapshot(file);
  const same = expected.exists === cur.exists && (!expected.exists || expected.raw === cur.raw && expected.sig === cur.sig);
  if (!same) {
    throw new StateConflictError("\u76EE\u6807\u6587\u4EF6\u5728\u5199\u5165\u671F\u95F4\u88AB\u5176\u5B83\u8FDB\u7A0B\u4FEE\u6539,\u5DF2\u653E\u5F03\u672C\u6B21\u5199\u5165: " + file);
  }
}
function renameWithRetry(tmp, file) {
  let lastErr;
  for (let attempt = 0; attempt <= RENAME_RETRY_DELAYS_MS.length; attempt++) {
    try {
      renameSync(tmp, file);
      return;
    } catch (e) {
      lastErr = e;
      const transient = e && (e.code === "EPERM" || e.code === "EACCES" || e.code === "EBUSY");
      if (!transient || attempt === RENAME_RETRY_DELAYS_MS.length) throw e;
      sleepMs(RENAME_RETRY_DELAYS_MS[attempt]);
    }
  }
  throw lastErr;
}
function atomicWrite(file, dataOrFactory, options = {}) {
  const maxAttempts = Math.max(1, Math.min(5, Number(options.maxAttempts) || MAX_WRITE_ATTEMPTS));
  let conflict = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let data;
    let expected;
    if (typeof dataOrFactory === "function") {
      const built = dataOrFactory(attempt);
      if (built && typeof built === "object" && typeof built.data === "string") {
        data = built.data;
        expected = built.expected;
      } else {
        data = built;
        expected = options.expected;
      }
    } else {
      data = dataOrFactory;
      expected = options.expected;
    }
    if (typeof data !== "string") {
      throw new TypeError("atomicWrite \u53EA\u63A5\u53D7\u5B57\u7B26\u4E32\u6216\u8FD4\u56DE {data, expected} \u7684\u5DE5\u5382\u51FD\u6570");
    }
    const tmp = tempPathFor(file);
    try {
      writeFileSync(tmp, data, { encoding: "utf8", mode: 384 });
      hardenFileAcl(tmp);
      if (expected) assertTargetUnchanged(file, expected);
      renameWithRetry(tmp, file);
      return;
    } catch (e) {
      try {
        unlinkSync(tmp);
      } catch {
      }
      if (e instanceof StateConflictError && typeof dataOrFactory === "function") {
        conflict = e;
        continue;
      }
      throw e;
    }
  }
  throw conflict || new StateConflictError("\u5199\u5165\u51B2\u7A81\u91CD\u8BD5\u8017\u5C3D: " + file);
}
var _aclRunner = null;
var _aclWarned = /* @__PURE__ */ new Set();
function defaultHardener(file) {
  if (process.platform === "win32") {
    const user = process.env.USERNAME || "";
    if (!user) throw new AclError("\u65E0\u6CD5\u6536\u7D27 ACL:\u5F53\u524D\u8FDB\u7A0B\u7F3A\u5C11 USERNAME \u73AF\u5883\u53D8\u91CF: " + file);
    const res = spawnSync(
      "icacls",
      [file, "/inheritance:r", "/grant:r", user + ":F"],
      { windowsHide: true, encoding: "utf8", timeout: 15e3 }
    );
    if (res.error) {
      throw new AclError(
        "\u65E0\u6CD5\u6536\u7D27 ACL(icacls \u672A\u80FD\u542F\u52A8/\u8D85\u65F6): " + file + " [" + (res.error && res.error.code || "UNKNOWN") + "]",
        res.error
      );
    }
    if (res.status !== 0) {
      const detail = String(res.stderr || "").replace(/\s+/g, " ").trim().slice(0, 200);
      throw new AclError(
        "\u65E0\u6CD5\u6536\u7D27 ACL(icacls \u9000\u51FA\u7801 " + res.status + "): " + file + (detail ? " \u2014 " + detail : "")
      );
    }
    return;
  }
  try {
    chmodSync(file, 384);
  } catch (e) {
    throw new AclError(
      "\u65E0\u6CD5\u6536\u7D27\u6587\u4EF6\u6743\u9650(chmod 0600 \u5931\u8D25): " + file + " [" + (e && e.code || "UNKNOWN") + "]",
      e
    );
  }
}
function hardenFileAcl(file) {
  const runner = _aclRunner || defaultHardener;
  try {
    runner(file);
  } catch (e) {
    const err = e instanceof AclError ? e : new AclError("\u65E0\u6CD5\u6536\u7D27\u6587\u4EF6 ACL: " + file + " \u2014 " + (e && e.message || String(e)), e);
    const key = err.code + "|" + (err.cause && err.cause.code || "") + "|" + (err.cause && err.cause.status || "");
    if (!_aclWarned.has(key)) {
      _aclWarned.add(key);
      console.error("[browserctl] [\u5B89\u5168\u544A\u8B66] " + err.message + "(\u672C\u6B21\u672A\u843D\u76D8)");
    }
    throw err;
  }
}
function readState() {
  try {
    return JSON.parse(readFileSync3(STATE_PATH, "utf8"));
  } catch {
    return {};
  }
}
function pidAlive(pid) {
  const n = Number(pid) || 0;
  if (n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (e) {
    return !!e && e.code === "EPERM";
  }
}
function readBlacklist() {
  try {
    const rows = JSON.parse(readFileSync3(BLACKLIST_PATH, "utf8"));
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
function writeBlacklist(rows) {
  const seen = /* @__PURE__ */ new Set();
  const deduped = [];
  for (const r of rows || []) {
    const ip = String(r && r.ip || "").trim();
    const dev = String(r && r.dev || "").trim();
    const key = ip || (dev ? "dev:" + dev : "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push({ ...r, ip });
  }
  atomicWrite(BLACKLIST_PATH, JSON.stringify(deduped, null, 2));
  return deduped;
}
function writeStateFields(patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new TypeError("writeStateFields \u53EA\u63A5\u53D7\u5BF9\u8C61 patch");
  }
  atomicWrite(STATE_PATH, () => {
    const snap = readJsonObjectForWrite(STATE_PATH);
    const st = snap.value;
    for (const [k, v] of Object.entries(patch)) {
      if (v === void 0) delete st[k];
      else st[k] = v;
    }
    return { data: JSON.stringify(st, null, 2), expected: snap };
  }, { maxAttempts: MAX_WRITE_ATTEMPTS });
}
function readSecrets() {
  try {
    return JSON.parse(readFileSync3(SECRETS_PATH, "utf8"));
  } catch {
    return {};
  }
}
function writeSecrets(sec) {
  if (!sec || typeof sec !== "object" || Array.isArray(sec)) {
    throw new TypeError("writeSecrets \u53EA\u63A5\u53D7 JSON \u5BF9\u8C61");
  }
  const snap = readJsonObjectForWrite(SECRETS_PATH);
  atomicWrite(SECRETS_PATH, JSON.stringify(sec, null, 2), { expected: snap });
}

// src/host/tunnel.js
import { spawn as spawn2 } from "node:child_process";
import net from "node:net";
import { closeSync as closeSync3, existsSync as existsSync4, openSync as openSync3, readFileSync as readFileSync5, readSync as readSync2, statSync, truncateSync } from "node:fs";
import path5 from "node:path";

// src/host/elevate.js
import { spawn, spawnSync as spawnSync2 } from "node:child_process";
import { existsSync as existsSync3, readdirSync, readFileSync as readFileSync4 } from "node:fs";
import path4 from "node:path";

// src/host/dsh-identity.js
import { existsSync as existsSync2 } from "node:fs";
import path3 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import os from "node:os";
var _webServer = null;
var _patched = false;
function dataRootFromModulePath() {
  try {
    let dir = path3.dirname(fileURLToPath2(import.meta.url));
    for (let i = 0; i < 8; i++) {
      const parent = path3.dirname(dir);
      if (parent === dir) break;
      dir = parent;
      if (existsSync2(path3.join(dir, ".credentials.yaml")) && existsSync2(path3.join(dir, "profiles"))) return dir;
    }
  } catch {
  }
  return "";
}
function expandDshHomePath(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s === "~") return os.homedir();
  if (s.startsWith("~/") || s.startsWith("~\\")) return path3.join(os.homedir(), s.slice(2));
  return s;
}
function dshDataRootCandidates() {
  const out = [];
  const add = (v) => {
    if (!v) return;
    let abs;
    try {
      abs = path3.resolve(v);
    } catch {
      return;
    }
    if (!out.includes(abs)) out.push(abs);
  };
  const profileDir = expandDshHomePath(process.env.DSH_PROFILE_DIR);
  if (profileDir) add(path3.resolve(profileDir, "..", ".."));
  add(expandDshHomePath(process.env.DSH_HOME));
  add(dataRootFromModulePath());
  return out;
}
function tryPatch() {
  if (!_webServer) return;
  if (_patched && process.env.BC_DSH_PORT && process.env.BC_DSH_CRED) return;
  const patch = {};
  try {
    const origin = String(_webServer.getOrigin() || "");
    const m = /:(\d+)\/?$/.exec(origin);
    const port = m ? Number(m[1]) : 0;
    if (port > 0 && port <= 65535) patch.BC_DSH_PORT = String(port);
    if (origin) patch.BC_DSH_ORIGIN = origin;
  } catch {
  }
  try {
    for (const dataRoot of dshDataRootCandidates()) {
      const cred = path3.join(dataRoot, ".credentials.yaml");
      if (existsSync2(cred)) {
        patch.BC_DSH_CRED = cred;
        break;
      }
    }
  } catch {
  }
  if (!patch.BC_DSH_PORT && !patch.BC_DSH_CRED) return;
  patch.BC_DSH_HOST_PID = String(process.pid);
  for (const [k, v] of Object.entries(patch)) process.env[k] = v;
  _patched = true;
}
function rememberWebServer(webServer) {
  _webServer = webServer || null;
  tryPatch();
}
function ensureDshIdentityEnv() {
  tryPatch();
  return _patched;
}
function dshBindingInfo() {
  const port = Number(process.env.BC_DSH_PORT) || 0;
  const origin = String(process.env.BC_DSH_ORIGIN || "");
  const cred = String(process.env.BC_DSH_CRED || "");
  return {
    pinned: _patched,
    port,
    origin,
    credDir: cred ? path3.basename(path3.dirname(cred)) : ""
  };
}

// src/host/elevate.js
var _pyResolved = null;
function _pythonCandidates() {
  const exe = process.platform === "win32" ? "python.exe" : "python3";
  const list = [];
  const envPy = process.env.BROWSERCTL_PYTHON || process.env.DSHREMOTE_PYTHON;
  if (envPy) list.push({ cmd: envPy, pre: [] });
  const root = path4.dirname(SCRIPT_PATH);
  list.push({ cmd: path4.join(root, "python", exe), pre: [] });
  list.push({ cmd: path4.join(root, "python", "bin", "python3"), pre: [] });
  const home = process.env.USERPROFILE || process.env.HOME || "";
  const runtimeDirs = dshDataRootCandidates().map((r) => path4.join(r, "dsh-runtimes"));
  if (home) runtimeDirs.push(path4.join(home, ".dsh", "dsh-runtimes"));
  const seen = /* @__PURE__ */ new Set();
  for (const rtDir of runtimeDirs) {
    const key = rtDir.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      for (const d of readdirSync(rtDir)) {
        const base = path4.join(rtDir, d, "dependencies", "python");
        list.push({ cmd: path4.join(base, "python.exe"), pre: [] });
        list.push({ cmd: path4.join(base, exe), pre: [] });
        list.push({ cmd: path4.join(base, "bin", "python3"), pre: [] });
      }
    } catch {
    }
  }
  list.push({ cmd: "python", pre: [] });
  list.push({ cmd: "python3", pre: [] });
  if (process.platform === "win32") list.push({ cmd: "py", pre: ["-3"] });
  return list;
}
function _pythonUsable(cand) {
  try {
    const r = spawnSync2(cand.cmd, [
      ...cand.pre,
      "-c",
      "import sys; raise SystemExit(0 if sys.version_info >= (3, 8) else 1)"
    ], {
      stdio: "ignore",
      timeout: 8e3,
      windowsHide: true
    });
    return r && r.status === 0;
  } catch {
    return false;
  }
}
var PY_NOT_FOUND = '\u627E\u4E0D\u5230\u53EF\u7528\u7684 Python \u89E3\u91CA\u5668\u3002\u672C\u63D2\u4EF6\u9700\u8981 Python 3.8+,\u4F46\u901A\u5E38**\u65E0\u9700\u624B\u52A8\u5B89\u88C5**\u2014\u2014DSH \u81EA\u5E26\u8FD0\u884C\u65F6\u3002\n\u5DF2\u5C1D\u8BD5:\u73AF\u5883\u53D8\u91CF BROWSERCTL_PYTHON\u3001\u5305\u5185 python/\u3001DSH \u8FD0\u884C\u65F6 ($DSH_HOME/dsh-runtimes/*/dependencies/python\uFF0C\u9ED8\u8BA4 ~/.dsh)\u3001PATH \u4E0A\u7684 python/python3/py\u3002\n\u89E3\u51B3\u529E\u6CD5(\u4EFB\u9009\u5176\u4E00):\n  1. \u5B89\u88C5 Python 3.10+ \u5E76\u52FE\u9009 "Add python.exe to PATH"(https://www.python.org/downloads/);\n  2. \u8BBE\u7F6E\u73AF\u5883\u53D8\u91CF BROWSERCTL_PYTHON \u6307\u5411 python.exe \u7684\u5B8C\u6574\u8DEF\u5F84;\n  3. \u786E\u8BA4 DSH \u5B89\u88C5\u5B8C\u6574(\u81EA\u5E26\u8FD0\u884C\u65F6\u76EE\u5F55\u672A\u88AB\u6E05\u7406),\u7136\u540E\u91CD\u542F DSH\u3002';
function resolvePython() {
  if (_pyResolved) return _pyResolved;
  for (const c of _pythonCandidates()) {
    if (path4.isAbsolute(c.cmd) && !existsSync3(c.cmd)) continue;
    if (_pythonUsable(c)) {
      _pyResolved = c;
      return c;
    }
  }
  _pyResolved = { cmd: "python", pre: [], missing: true };
  return _pyResolved;
}
var PS_EXE = "powershell.exe";
function _psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}
function runElevated(action = "start") {
  if (process.platform !== "win32") {
    return Promise.resolve({ ok: false, error: "\u63D0\u6743\u542F\u52A8\u53EA\u652F\u6301 Windows(\u5F53\u524D\u5E73\u53F0 " + process.platform + ")" });
  }
  if (!ROOT) return Promise.resolve({ ok: false, error: coreNotFoundError() });
  if (!existsSync3(SCRIPT_PATH)) {
    return Promise.resolve({ ok: false, error: "browserctl.py \u4E0D\u5B58\u5728: " + SCRIPT_PATH });
  }
  const py = resolvePython();
  if (py.missing) return Promise.resolve({ ok: false, error: PY_NOT_FOUND });
  ensureDshIdentityEnv();
  const argList = [...py.pre, SCRIPT_PATH, action].map(_psQuote).join(",");
  const cmd = "$ErrorActionPreference='Stop'; try { $p = Start-Process -FilePath " + _psQuote(py.cmd) + " -ArgumentList @(" + argList + ") -WorkingDirectory " + _psQuote(path4.dirname(SCRIPT_PATH)) + " -Verb RunAs -WindowStyle Hidden -PassThru; Write-Output ('ELEVATED_PID=' + $p.Id) } catch { Write-Output ('ELEVATE_ERROR=' + $_.Exception.Message); exit 3 }";
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let done = false;
    let timer = null;
    const finish = (v) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve(v);
    };
    let child = null;
    try {
      child = spawn(PS_EXE, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", cmd], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"]
      });
    } catch (e) {
      finish({ ok: false, error: "\u65E0\u6CD5\u8C03\u7528 PowerShell: " + String(e && e.message || e) });
      return;
    }
    child.stdout.on("data", (d) => {
      out += String(d);
    });
    child.stderr.on("data", (d) => {
      err += String(d);
    });
    child.on("error", (e) => finish({ ok: false, error: "\u65E0\u6CD5\u8C03\u7528 PowerShell: " + String(e && e.message || e) }));
    timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
      }
      finish({ ok: true, pending: true });
    }, 9e4);
    child.on("exit", (code) => {
      const m = /ELEVATED_PID=(\d+)/.exec(out);
      if (code === 0 && m) {
        finish({ ok: true, elevated: true, pid: Number(m[1]) });
        return;
      }
      const reason = (/ELEVATE_ERROR=(.+)/.exec(out) || [])[1] || err.trim() || out.trim();
      finish({
        ok: false,
        canceled: code === 3,
        error: reason ? "\u63D0\u6743\u88AB\u62D2\u7EDD\u6216\u6267\u884C\u5931\u8D25:" + reason : "\u63D0\u6743\u88AB\u53D6\u6D88(UAC \u5BF9\u8BDD\u6846\u6CA1\u6709\u786E\u8BA4)\u3002"
      });
    });
  });
}
function runAntivirusFix(timeoutMs = 18e4) {
  return runAntivirusFixWithDeps(timeoutMs, null);
}
function runAntivirusFixWithDeps(timeoutMs = 18e4, deps = null) {
  const d = deps || {};
  const platform = d.platform || process.platform;
  const root = Object.prototype.hasOwnProperty.call(d, "root") ? d.root : ROOT;
  const scriptPath = Object.prototype.hasOwnProperty.call(d, "scriptPath") ? d.scriptPath : SCRIPT_PATH;
  const exists = d.existsSync || existsSync3;
  const readFile = d.readFileSync || readFileSync4;
  const spawnFn = d.spawn || spawn;
  if (platform !== "win32") {
    return Promise.resolve({ ok: false, error: "\u6740\u8F6F\u4FEE\u590D\u53EA\u652F\u6301 Windows(\u5F53\u524D\u5E73\u53F0 " + platform + ")" });
  }
  if (!root) return Promise.resolve({ ok: false, error: coreNotFoundError() });
  const avScript = path4.join(root, "fix-antivirus.ps1");
  if (!exists(avScript)) {
    return Promise.resolve({ ok: false, error: "fix-antivirus.ps1 \u4E0D\u5B58\u5728: " + avScript });
  }
  const avLog = path4.join(path4.dirname(scriptPath), "browserctl_antivirus.log");
  const inner = "& " + _psQuote(avScript) + " -NoPause *>&1 | Out-File -FilePath " + _psQuote(avLog) + " -Encoding utf8";
  const b64 = Buffer.from(inner, "utf16le").toString("base64");
  const cmd = "$ErrorActionPreference='Stop'; try { $p = Start-Process -FilePath " + _psQuote("powershell.exe") + " -ArgumentList @(" + ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", b64].map(_psQuote).join(",") + ") -WorkingDirectory " + _psQuote(path4.dirname(avScript)) + " -Verb RunAs -WindowStyle Hidden -PassThru; Write-Output ('FIX_PID=' + $p.Id); $p.WaitForExit(); Write-Output ('FIX_EXIT=' + $p.ExitCode) } catch { Write-Output ('ELEVATE_ERROR=' + $_.Exception.Message); exit 3 }";
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let done = false;
    let timer = null;
    let child = null;
    const finish = (v) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve(v);
    };
    const tailLog = (n = 1500) => {
      try {
        const buf = readFile(avLog);
        let t;
        if (buf.length >= 2 && buf[0] === 255 && buf[1] === 254) t = buf.toString("utf16le").slice(1);
        else if (buf.length >= 3 && buf[0] === 239 && buf[1] === 187 && buf[2] === 191) t = buf.toString("utf8").slice(1);
        else t = buf.toString("utf8");
        return t.slice(-n).trim();
      } catch {
        return "";
      }
    };
    try {
      child = spawnFn(PS_EXE, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", cmd], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"]
      });
    } catch (e) {
      finish({ ok: false, error: "\u65E0\u6CD5\u8C03\u7528 PowerShell: " + String(e && e.message || e) });
      return;
    }
    child.stdout.on("data", (d2) => {
      out += String(d2);
    });
    child.stderr.on("data", (d2) => {
      err += String(d2);
    });
    child.on("error", (e) => finish({ ok: false, error: "\u65E0\u6CD5\u8C03\u7528 PowerShell: " + String(e && e.message || e) }));
    timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
      }
      finish({ ok: false, timedOut: true, error: "\u6740\u8F6F\u4FEE\u590D\u8D85\u65F6(3 \u5206\u949F\u672A\u7ED3\u675F),\u53EF\u7A0D\u540E\u91CD\u8BD5\u6216\u624B\u52A8\u8FD0\u884C fix-antivirus.bat" });
    }, timeoutMs);
    child.on("exit", (code) => {
      const pid = (/FIX_PID=(\d+)/.exec(out) || [])[1];
      const ex = (/FIX_EXIT=(-?\d+)/.exec(out) || [])[1];
      const exitCode = ex === void 0 ? null : Number(ex);
      if (code === 0 && pid && exitCode === 0) {
        finish({ ok: true, fixed: true, pid: Number(pid), exitCode: 0, log: tailLog() });
        return;
      }
      if (code === 0) {
        const log = tailLog();
        const tail = log ? " \u65E5\u5FD7\u5C3E\u90E8: " + log.slice(-500) : "";
        let why;
        if (exitCode === null) {
          why = "\u6740\u8F6F\u4FEE\u590D\u672A\u786E\u8BA4\u7ED3\u679C:\u811A\u672C\u6CA1\u6709\u56DE\u62A5 FIX_EXIT(\u63D0\u6743\u8FDB\u7A0B\u53EF\u80FD\u88AB\u7EC8\u6B62\u6216\u811A\u672C\u672A\u6267\u884C\u5B8C)";
        } else if (!pid && exitCode === 0) {
          why = "\u6740\u8F6F\u4FEE\u590D\u672A\u786E\u8BA4\u7ED3\u679C:\u811A\u672C\u9000\u51FA\u7801 0,\u4F46\u6CA1\u6709\u56DE\u62A5 FIX_PID(\u65E0\u6CD5\u786E\u8BA4\u63D0\u6743\u8FDB\u7A0B\u5DF2\u542F\u52A8)";
        } else {
          why = "\u6740\u8F6F\u4FEE\u590D\u5931\u8D25:fix-antivirus.ps1 \u9000\u51FA\u7801 " + exitCode;
        }
        const fail = { ok: false, exitCode, log, error: why + tail };
        if (pid) fail.pid = Number(pid);
        finish(fail);
        return;
      }
      const reason = (/ELEVATE_ERROR=(.+)/.exec(out) || [])[1] || err.trim() || out.trim();
      finish({
        ok: false,
        canceled: code === 3,
        error: reason ? "\u63D0\u6743\u88AB\u62D2\u7EDD\u6216\u6267\u884C\u5931\u8D25:" + reason : "\u63D0\u6743\u88AB\u53D6\u6D88(UAC \u5BF9\u8BDD\u6846\u6CA1\u6709\u786E\u8BA4)\u3002"
      });
    });
  });
}

// src/host/auth.js
var import_qrcode = __toESM(require_lib(), 1);
import crypto2 from "node:crypto";
async function qrSvg(text) {
  return import_qrcode.default.toString(text, {
    type: "svg",
    margin: 1,
    width: 220,
    color: { dark: "#101014", light: "#ffffff" }
  });
}
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}
function readRawBody(req, maxBytes) {
  const cap = maxBytes || 2 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let done = false;
    req.on("data", (chunk) => {
      if (done) return;
      total += chunk.length;
      if (total > cap) {
        done = true;
        try {
          req.removeAllListeners("data");
          req.removeAllListeners("end");
          req.removeAllListeners("error");
        } catch (e) {
        }
        try {
          req.destroy();
        } catch (e2) {
        }
        reject(new Error("PAYLOAD_TOO_LARGE:" + cap));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!done) {
        done = true;
        resolve(Buffer.concat(chunks));
      }
    });
    req.on("error", (e) => {
      if (!done) {
        done = true;
        reject(e);
      }
    });
  });
}
var LOOPBACK_HOSTS = /* @__PURE__ */ new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
function isLoopbackHost(value) {
  let host = String(value || "").trim().toLowerCase();
  if (!host) return false;
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    if (end > 0) host = host.slice(0, end + 1);
  } else {
    const colon = host.lastIndexOf(":");
    if (colon > 0 && host.indexOf(":") === colon) host = host.slice(0, colon);
  }
  return LOOPBACK_HOSTS.has(host);
}
function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (!k || Object.prototype.hasOwnProperty.call(out, k)) continue;
    out[k] = part.slice(idx + 1).trim();
  }
  return out;
}
function b64u(buf) {
  return Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function verifyGateCookie(raw, linkSecret) {
  const parts = String(raw || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const body = parts[1];
  const sig2 = parts[2];
  const expect = b64u(crypto2.createHmac("sha256", String(linkSecret)).update(body).digest());
  if (sig2.length !== expect.length) return false;
  try {
    if (!crypto2.timingSafeEqual(Buffer.from(sig2), Buffer.from(expect))) return false;
  } catch {
    return false;
  }
  try {
    const pad = "=".repeat((4 - body.length % 4) % 4);
    const payload = JSON.parse(Buffer.from(
      body.replace(/-/g, "+").replace(/_/g, "/") + pad,
      "base64"
    ).toString("utf8"));
    if (payload.v !== 1) return false;
    if (!payload.exp || Number(payload.exp) <= Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}
function apiAuthorized(req) {
  const host = req.headers.host;
  if (host && !isLoopbackHost(host)) return false;
  const st = readState();
  const cookies = parseCookies(req.headers.cookie);
  if (cookies["bc-gate"] && st.link_secret && verifyGateCookie(cookies["bc-gate"], st.link_secret)) {
    return true;
  }
  if (st.cookie_name && Object.prototype.hasOwnProperty.call(cookies, st.cookie_name)) {
    const got = String(cookies[st.cookie_name] || "");
    if (!st.cookie_value) return true;
    const want = String(st.cookie_value);
    try {
      const a = Buffer.from(got);
      const b = Buffer.from(want);
      if (a.length === b.length && crypto2.timingSafeEqual(a, b)) return true;
    } catch {
    }
  }
  const peer = String(req.socket && req.socket.remoteAddress || "");
  const loopback = peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1";
  if (loopback && !req.headers["x-real-ip"] && !req.headers["x-forwarded-for"]) {
    return true;
  }
  return false;
}
function isLocalCall(req) {
  return !req.headers["x-real-ip"] && !req.headers["x-forwarded-for"];
}
var CSRF_LOOPBACK_HOST = /^(?:127\.0\.0\.1|localhost|\[::1\]|::1)(?::\d+)?$/i;
function csrfBlocked(req) {
  if (req.headers["x-real-ip"] || req.headers["x-forwarded-for"]) return false;
  const site = String(req.headers["sec-fetch-site"] || "").trim().toLowerCase();
  if (site === "cross-site") return true;
  const origin = String(req.headers.origin || "").trim();
  if (!origin) return false;
  let oh = null;
  try {
    oh = new URL(origin);
  } catch {
    return true;
  }
  if (oh.host === String(req.headers.host || "")) return false;
  if (CSRF_LOOPBACK_HOST.test(oh.host) && CSRF_LOOPBACK_HOST.test(String(req.headers.host || ""))) return false;
  return true;
}

// src/host/tunnel.js
var DEFAULT_STOP_TIMEOUT_MS = 60 * 1e3;
function stopTimeoutMs() {
  const n = Number(process.env.BC_STOP_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_STOP_TIMEOUT_MS;
}
var runtime = { spawn: spawn2, resolvePython };
var DIAG_UTF8_STRICT = new TextDecoder("utf-8", { fatal: true });
var DIAG_GBK_DECODER = null;
try {
  DIAG_GBK_DECODER = new TextDecoder("gbk");
} catch {
  DIAG_GBK_DECODER = null;
}
function decodeLogLine(lineBuf) {
  try {
    return DIAG_UTF8_STRICT.decode(lineBuf);
  } catch {
  }
  if (DIAG_GBK_DECODER) {
    try {
      return DIAG_GBK_DECODER.decode(lineBuf);
    } catch {
    }
  }
  return lineBuf.toString("utf8");
}
function decodeLogBuffer(buf) {
  let out = "";
  let i = 0;
  const n = buf.length;
  while (i < n) {
    let j = buf.indexOf(10, i);
    if (j < 0) j = n;
    out += decodeLogLine(buf.subarray(i, j < n ? j + 1 : n));
    i = j < n ? j + 1 : n;
  }
  return out;
}
function readTextTail(file, maxBytes = 262144) {
  try {
    const info = statSync(file);
    if (!info.isFile() || info.size <= 0) return "";
    const start = Math.max(0, info.size - maxBytes);
    const len = info.size - start;
    const fd = openSync3(file, "r");
    try {
      const buf = Buffer.alloc(len);
      readSync2(fd, buf, 0, len, start);
      return decodeLogBuffer(buf);
    } finally {
      closeSync3(fd);
    }
  } catch {
    return "";
  }
}
var FRPC_START_MARK = "start frpc service for config file";
function logSinceLastStart(text) {
  const s = String(text || "");
  const i = s.lastIndexOf(FRPC_START_MARK);
  return i >= 0 ? s.slice(i) : s;
}
function lastSuccessPort(text) {
  let port = 0;
  for (const line of logSinceLastStart(text).split("\n")) {
    if (!line.includes("start proxy success")) continue;
    const m = line.match(/dsh_web_(\d+)/);
    if (m) port = parseInt(m[1], 10) || 0;
  }
  return port;
}
function frpcWaitingRelease() {
  try {
    const st = readState();
    const pid = Number(st.frpc_pid) || 0;
    if (pid <= 0 || !pidAlive(pid)) return false;
    const seg = logSinceLastStart(readTextTail(FRPC_LOG));
    return /already exists/.test(seg) && lastSuccessPort(seg) === 0;
  } catch {
    return false;
  }
}
var TRANSIENT_TUNNEL_RE = /正在启动|正在重拉|等待端口注册|正在按新端口重启|正在重建/;
function tunnelReady() {
  const st = readState();
  const pid = Number(st.frpc_pid) || 0;
  const want = Number(st.remote_port) || 0;
  const tunnel = {
    ok: false,
    error: "",
    port: want,
    pid,
    ts: Number(st.tunnel_ts) || 0,
    pending: false
  };
  if (st.lease_lost === 1 && readSecrets().server_mode !== "selfhost") {
    const leaseErr = String(st.tunnel_error || "\u670D\u52A1\u7AEF\u5DF2\u56DE\u6536\u7AEF\u53E3\u6216\u8FDE\u63A5\u5BC6\u94A5\u5931\u6548:\u6B63\u5728\u81EA\u52A8\u91CD\u5EFA\u96A7\u9053");
    tunnel.ok = false;
    tunnel.error = leaseErr;
    tunnel.pending = !!tunnelState.ensureRunning || !tunnelState.lastSelfHealAt || Date.now() - tunnelState.lastSelfHealAt >= SELF_HEAL_COOLDOWN_MS;
    if (!tunnel.pending) {
      tunnel.error = tunnelState.lastEnsureError || "\u7AEF\u53E3\u672A\u80FD\u81EA\u52A8\u6062\u590D\uFF0C\u8BF7\u91CD\u5EFA\u96A7\u9053\u3002";
      return { ok: false, error: tunnel.error, tunnel };
    }
    return { ok: false, error: leaseErr, tunnel };
  }
  const hasFlag = Object.prototype.hasOwnProperty.call(st, "tunnel_ok");
  if (pid > 0 && Number(st.frpc_local_port) > 0 && Number(st.fwd_port) > 0 && Number(st.frpc_local_port) !== Number(st.fwd_port) && pidAlive(pid)) {
    const error = "\u672C\u673A\u8F6C\u53D1\u7AEF\u53E3\u5DF2\u53D8\u5316\uFF0C\u96A7\u9053\u5C1A\u672A\u5207\u6362\u5230\u5F53\u524D\u95F8\u673A\u3002";
    return { ok: false, error, tunnel: { ...tunnel, error, pending: pidAlive(st.watchdog_pid) } };
  }
  if ((!hasFlag || st.tunnel_ok !== true) && pid > 0 && pidAlive(pid)) {
    if (want > 0 && lastSuccessPort(readTextTail(FRPC_LOG)) === want) {
      try {
        writeStateFields({ tunnel_ok: true, tunnel_error: "", tunnel_ts: Date.now() / 1e3 });
      } catch {
      }
      return { ok: true, tunnel: { ...tunnel, ok: true } };
    }
  }
  if (hasFlag) {
    if (st.tunnel_ok === true) {
      const watchdogPid = Number(st.watchdog_pid) || 0;
      const watchdogUp = watchdogPid > 0 && pidAlive(watchdogPid);
      const frpcUp = pid > 0 && pidAlive(pid);
      const logText = readTextTail(FRPC_LOG);
      const logPort = want > 0 ? lastSuccessPort(logText) : 0;
      if (want > 0 && frpcUp && !logPort && logText.includes(FRPC_START_MARK) && !/already exists/.test(logSinceLastStart(logText))) {
        const error2 = "\u6B63\u5728\u7B49\u5F85\u5F53\u524D\u96A7\u9053\u6CE8\u518C\u7AEF\u53E3\uFF0C\u8BF7\u7A0D\u5019\u3002";
        return { ok: false, error: error2, tunnel: { ...tunnel, error: error2, pending: true } };
      }
      const waitingRelease = logPort === 0 && frpcUp && /already exists/.test(logSinceLastStart(logText));
      if (waitingRelease) {
        const error2 = "\u96A7\u9053\u6B63\u5728\u91CD\u5EFA:\u65E7\u8FDE\u63A5\u6B63\u5728\u91CA\u653E(\u7EA6 30 \u79D2),\u8BF7\u7A0D\u5019;\u4E0D\u8981\u91CD\u590D\u91CD\u542F";
        return { ok: false, error: error2, tunnel: { ...tunnel, ok: false, error: error2, pending: true } };
      }
      const portMismatch = logPort > 0 && want > 0 && logPort !== want;
      const frpcStale = pid > 0 && !frpcUp;
      if (portMismatch || frpcStale) {
        const error2 = portMismatch ? "\u96A7\u9053\u7AEF\u53E3\u4E0D\u4E00\u81F4(\u672C\u673A frpc \u6CE8\u518C\u7684\u662F " + logPort + ",\u670D\u52A1\u5668\u5206\u914D\u7684\u5E94\u662F " + want + "):" + (watchdogUp || frpcUp ? "\u770B\u95E8\u72D7\u6B63\u5728\u6309\u65B0\u7AEF\u53E3\u91CD\u5EFA,\u8BF7\u7A0D\u5019" : "\u70B9\u300C\u91CD\u5EFA\u96A7\u9053\u300D\u91CD\u65B0\u62C9\u8D77 frpc") : "\u96A7\u9053\u8FDB\u7A0B\u5DF2\u9000\u51FA(frpc pid=" + pid + "):" + (watchdogUp ? "\u770B\u95E8\u72D7\u6B63\u5728\u91CD\u62C9,\u8BF7\u7A0D\u5019" : "\u70B9\u300C\u91CD\u5EFA\u96A7\u9053\u300D\u91CD\u65B0\u62C9\u8D77 frpc");
        const pending2 = watchdogUp || frpcUp;
        return { ok: false, error: error2, tunnel: { ...tunnel, ok: false, error: error2, pending: pending2 } };
      }
      return { ok: true, tunnel: { ...tunnel, ok: true } };
    }
    const reason = String(st.tunnel_error || "").trim();
    const error = reason || "\u96A7\u9053\u5C1A\u672A\u5EFA\u7ACB(frpc \u672A\u8FDE\u63A5),\u8BF7\u7A0D\u5019\u6216\u91CD\u65B0\u70B9\u300C\u5F00\u59CB\u63A7\u5236\u300D";
    const pending = pid > 0 && pidAlive(pid) || TRANSIENT_TUNNEL_RE.test(error);
    return { ok: false, error, tunnel: { ...tunnel, error, pending } };
  }
  if (want > 0 || pid > 0) {
    if (want > 0 && pidAlive(pid)) return { ok: true, tunnel: { ...tunnel, ok: true } };
    const error = "\u96A7\u9053\u5C1A\u672A\u5EFA\u7ACB(frpc \u8FDB\u7A0B\u672A\u8FD0\u884C),\u8BF7\u5148\u70B9\u300C\u5F00\u59CB\u63A7\u5236\u300D";
    return { ok: false, error, tunnel: { ...tunnel, error } };
  }
  return { ok: true, tunnel: { ...tunnel, ok: true } };
}
async function tunnelGuard(res) {
  const ready = tunnelReady();
  if (ready.ok) {
    if (await portOpen(gatePort())) return true;
    sendJson(res, 503, {
      ok: false,
      error: '\u95F8\u673A\u672A\u8FD0\u884C:\u5148\u70B9"\u5F00\u59CB\u63A7\u5236"\u542F\u52A8\u96A7\u9053(\u6216\u8FD0\u884C browserctl.py start)',
      tunnel: { ...ready.tunnel, ok: false, pending: false }
    });
    return false;
  }
  sendJson(res, 503, {
    ok: false,
    error: "\u96A7\u9053\u672A\u5EFA\u7ACB\uFF1A" + (ready.error || "\u8BF7\u5148\u70B9\u300C\u5F00\u59CB\u63A7\u5236\u300D"),
    tunnel: ready.tunnel
  });
  return false;
}
function startLogFd() {
  try {
    if (existsSync4(START_LOG) && statSync(START_LOG).size > START_LOG_MAX) {
      truncateSync(START_LOG, 0);
    }
    return openSync3(START_LOG, "a");
  } catch {
    return null;
  }
}
function startLogTail(n = 25) {
  try {
    const txt = decodeLogBuffer(readFileSync5(START_LOG));
    const lines = txt.split(/\r?\n/).filter((l) => l.trim());
    return lines.slice(-n).join("\n");
  } catch {
    return "";
  }
}
function spawnEnv() {
  ensureDshIdentityEnv();
  return { ...process.env, BC_FWD_PROBE_SEC: "75" };
}
function runBrowserctl(args) {
  const script = SCRIPT_PATH;
  if (!existsSync4(script)) {
    return { started: false, error: ROOT ? "browserctl.py \u4E0D\u5B58\u5728: " + script : coreNotFoundError() };
  }
  const py = runtime.resolvePython();
  if (py.missing) return { started: false, error: PY_NOT_FOUND };
  const creationflags = process.platform === "win32" ? 8 | 512 | 16777216 | 134217728 : 0;
  const fd = startLogFd();
  const child = runtime.spawn(py.cmd, [...py.pre, script, ...args], {
    cwd: path5.dirname(script),
    // 有 fd 就把子进程输出落盘(失败原因可回读);拿不到 fd 才退回忽略
    stdio: fd === null ? "ignore" : ["ignore", fd, fd],
    detached: true,
    creationflags,
    env: spawnEnv()
  });
  if (fd !== null) {
    try {
      closeSync3(fd);
    } catch {
    }
  }
  child.on("error", () => {
  });
  child.unref();
  return { started: true };
}
function killProcessTree(child) {
  const pid = Number(child && child.pid);
  if (!(pid > 0)) {
    try {
      child.kill();
    } catch {
    }
    return;
  }
  if (process.platform === "win32") {
    try {
      const killer = runtime.spawn(
        "taskkill",
        ["/PID", String(pid), "/T", "/F"],
        { stdio: "ignore", windowsHide: true }
      );
      if (killer) {
        killer.on("error", () => {
        });
        if (typeof killer.unref === "function") killer.unref();
      }
      return;
    } catch {
    }
  } else {
    try {
      process.kill(-pid, "SIGKILL");
      return;
    } catch {
    }
  }
  try {
    child.kill();
  } catch {
  }
}
function describeRunFailure(r, action) {
  const what = action || "browserctl.py stop";
  if (!r) return what + " \u5931\u8D25:\u672A\u77E5\u9519\u8BEF";
  if (r.timedOut) {
    return what + " \u8D85\u65F6(" + (Number(r.timeoutMs) || 0) + "ms),\u5DF2\u7EC8\u6B62\u8FDB\u7A0B\u6811;\u672A\u7EE7\u7EED\u7533\u8BF7\u7AEF\u53E3\u6216\u542F\u52A8,\u8BF7\u7A0D\u540E\u91CD\u8BD5";
  }
  if (r.error) return what + " \u5931\u8D25:" + String(r.error);
  if (r.exitCode !== void 0 && r.exitCode !== null) {
    return what + " \u5931\u8D25:\u9000\u51FA\u7801 " + r.exitCode;
  }
  if (r.started === false) return what + " \u5931\u8D25:\u672A\u6210\u529F\u542F\u52A8";
  return what + " \u5931\u8D25";
}
function runBrowserctlAsync(args, timeoutMs = 8e3) {
  return new Promise((resolve) => {
    const script = SCRIPT_PATH;
    if (!existsSync4(script)) {
      resolve({ started: false, ok: false, error: ROOT ? "browserctl.py \u4E0D\u5B58\u5728: " + script : coreNotFoundError() });
      return;
    }
    const py = runtime.resolvePython();
    if (py.missing) {
      resolve({ started: false, ok: false, error: PY_NOT_FOUND });
      return;
    }
    const creationflags = process.platform === "win32" ? 8 | 512 | 16777216 | 134217728 : 0;
    let done = false;
    let timer = null;
    let stdoutTail = "";
    let stderrTail = "";
    const finish = (payload) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve(payload);
    };
    let child;
    try {
      child = runtime.spawn(py.cmd, [...py.pre, script, ...args], {
        cwd: path5.dirname(script),
        // 同 runBrowserctl:不注入 PYTHONUTF8(见其注释,2026-11-09 已撤);探活窗口同注入。
        // 捕获输出:stop 抢 _ctl_lock 超时时 cmd_stop 会打印原因,旧实现
        // stdio:'ignore' 只能给用户看「退出码 1」,面板无从判断是启动尚未结束。
        stdio: ["ignore", "pipe", "pipe"],
        detached: true,
        creationflags,
        env: spawnEnv()
      });
    } catch (e) {
      finish({ started: false, ok: false, error: String(e && e.message || e) });
      return;
    }
    const collect = (stream, which) => {
      if (!stream || typeof stream.on !== "function") return;
      stream.on("data", (chunk) => {
        const text = String(chunk);
        if (which === "out") stdoutTail = (stdoutTail + text).slice(-2e3);
        else stderrTail = (stderrTail + text).slice(-2e3);
      });
    };
    collect(child.stdout, "out");
    collect(child.stderr, "err");
    timer = setTimeout(() => {
      if (done) return;
      done = true;
      killProcessTree(child);
      const detail = String(stderrTail || stdoutTail || "").trim().split(/\r?\n/).slice(-4).join(" | ");
      resolve({
        started: false,
        ok: false,
        timedOut: true,
        timeoutMs,
        error: "browserctl.py " + String(args && args[0] || "") + " \u8D85\u65F6(" + timeoutMs + "ms),\u5DF2\u7EC8\u6B62\u8FDB\u7A0B\u6811" + (detail ? " \u2014 " + detail : "")
      });
    }, timeoutMs);
    child.on("exit", (code, signal) => {
      const detail = String(stderrTail || stdoutTail || "").trim().split(/\r?\n/).slice(-6).join(" | ");
      finish({
        started: true,
        ok: code === 0,
        exitCode: code === void 0 ? null : code,
        signal: signal || null,
        ...code === 0 ? {} : { error: "\u9000\u51FA\u7801 " + code + (signal ? " / \u4FE1\u53F7 " + signal : "") + (detail ? " \u2014 " + detail : "") }
      });
    });
    child.on("error", (e) => {
      finish({ started: false, ok: false, error: String(e && e.message || e) });
    });
  });
}
function gatePort() {
  try {
    return Number(readState().fwd_port) || 3080;
  } catch {
    return 3080;
  }
}
function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: "127.0.0.1", timeout: 1500 });
    s.on("connect", () => {
      s.destroy();
      resolve(true);
    });
    s.on("error", () => resolve(false));
    s.on("timeout", () => {
      s.destroy();
      resolve(false);
    });
  });
}
function waitTunnelReady(deadline) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const tick = () => {
      const st = readState();
      const hasFlag = Object.prototype.hasOwnProperty.call(st, "tunnel_ok");
      if (hasFlag) {
        if (st.tunnel_ok === true) {
          resolve(tunnelReady());
          return;
        }
      } else if (Date.now() - startedAt >= 4e3) {
        resolve(tunnelReady());
        return;
      }
      if (Date.now() >= deadline) {
        resolve(tunnelReady());
        return;
      }
      setTimeout(tick, 400);
    };
    tick();
  });
}
async function publicLeaseProbe(port) {
  const p = Number(port) || 0;
  if (!(p > 0)) return "broken";
  let origin = "https://remote.ymzcc.com";
  try {
    origin = new URL(OFFICIAL_API_BASE).origin;
  } catch {
  }
  try {
    const r = await fetch(origin + "/p/" + p + "/", {
      signal: AbortSignal.timeout(1e4),
      redirect: "manual",
      headers: { "user-agent": "browserctl-lease-probe" }
    });
    if (r.status === 403) {
      const body = await r.text();
      return body.length > 0 ? "alive" : "broken";
    }
    if (r.body) await r.body.cancel().catch(() => {
    });
    if (r.status === 200 || r.status === 401) return "alive";
    return r.status === 502 ? "broken" : "unknown";
  } catch {
    return "unknown";
  }
}
async function tryReuseLease() {
  const sec = readSecretsForWrite();
  if (!(Number(sec.frp_remote_port) > 0) || readState().lease_lost === 1) return null;
  const result = runBrowserctl(["start"]);
  if (result.started === false) return null;
  const deadline = Date.now() + 1e5;
  let fwd = false;
  let tunnel = tunnelReady();
  while (Date.now() < deadline) {
    fwd = await portOpen(gatePort());
    if (fwd) {
      tunnel = tunnelReady();
      if (tunnel.ok) break;
    }
    await new Promise((r) => setTimeout(r, 600));
  }
  if (!fwd || !tunnel.ok) return null;
  const probe = await publicLeaseProbe(tunnel.tunnel.port);
  checkClaimAccount(sec);
  const current = tunnelReady();
  if (!current.ok || current.tunnel.port !== tunnel.tunnel.port) {
    return {
      ok: false,
      started: true,
      forwarder: fwd,
      pending: true,
      error: current.error || "\u7EBF\u8DEF\u72B6\u6001\u5DF2\u6539\u53D8\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5\u3002",
      tunnel: current.tunnel
    };
  }
  if (probe === "broken") return null;
  tunnelState.sessionTunnel = true;
  return { ok: true, started: true, forwarder: true, tunnel: tunnel.tunnel, reusedLease: true };
}
function checkClaimAccount(expected, uid) {
  const current = readSecretsForWrite();
  if (current.server_mode !== expected.server_mode || current.server_uid !== expected.server_uid || current.server_token !== expected.server_token || current.frp_remote_port !== expected.frp_remote_port || uid && current.server_uid && uid !== current.server_uid) {
    throw new Error("\u8D26\u53F7\u6216\u7EBF\u8DEF\u914D\u7F6E\u5DF2\u6539\u53D8\uFF0C\u5DF2\u53D6\u6D88\u672C\u6B21\u8FDE\u63A5\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5\u3002");
  }
  return current;
}
async function buildTunnel(options = {}) {
  if (!ROOT) return { ok: false, started: false, forwarder: false, error: coreNotFoundError() };
  if (tunnelState.stopRunning) {
    return {
      ok: false,
      started: false,
      forwarder: false,
      error: "\u96A7\u9053\u6B63\u5728\u505C\u6B62(/stop \u8FDB\u884C\u4E2D),\u5DF2\u53D6\u6D88\u672C\u6B21\u542F\u52A8;\u8BF7\u7A0D\u540E\u91CD\u8BD5"
    };
  }
  if (tunnelState.repairRunning) {
    return {
      ok: false,
      started: false,
      forwarder: false,
      error: "\u96A7\u9053\u6B63\u5728\u5C31\u5730\u4FEE\u590D(repair-tunnel \u8FDB\u884C\u4E2D),\u5DF2\u53D6\u6D88\u672C\u6B21\u542F\u52A8;\u8BF7\u7A0D\u540E\u91CD\u8BD5"
    };
  }
  const stopWaitMs = Number(options && options.stopTimeoutMs) > 0 ? Number(options.stopTimeoutMs) : stopTimeoutMs();
  const sec = readSecretsForWrite();
  const official = sec.server_mode === "official" && !!sec.server_token;
  const needsClaim = official && (!(Number(sec.frp_remote_port) > 0) || readState().lease_lost === 1);
  if (!needsClaim && tunnelState.sessionTunnel) {
    const fwd2 = await portOpen(gatePort());
    if (fwd2) {
      const ready = tunnelReady();
      if (ready.ok) return { ok: true, alreadyRunning: true, forwarder: true, tunnel: ready.tunnel };
    }
  }
  if (!needsClaim && frpcWaitingRelease()) {
    return {
      ok: false,
      started: true,
      forwarder: await portOpen(gatePort()),
      pending: true,
      error: "\u96A7\u9053\u6B63\u5728\u91CD\u5EFA:\u65E7\u8FDE\u63A5\u6B63\u5728\u91CA\u653E(\u7EA6 30 \u79D2),\u8BF7\u7A0D\u5019;\u4E0D\u8981\u91CD\u590D\u91CD\u542F"
    };
  }
  if (official) {
    const reused = needsClaim ? null : await tryReuseLease();
    if (reused) return reused;
    checkClaimAccount(sec);
    const stopRes = await runBrowserctlAsync(["stop"], 12e3);
    if (stopRes.timedOut || stopRes.error || stopRes.started === false) {
      throw new Error("\u505C\u6B62\u65E7\u96A7\u9053\u5931\u8D25,\u5DF2\u53D6\u6D88\u672C\u6B21\u7AEF\u53E3\u7533\u8BF7\u4E0E\u542F\u52A8:" + String(stopRes.error || "\u8D85\u65F6"));
    }
    checkClaimAccount(sec);
    const claimRes = await fetch(OFFICIAL_API_BASE + "/api/claim-port", {
      method: "POST",
      headers: { authorization: "Bearer " + sec.server_token },
      signal: AbortSignal.timeout(8e3)
    }).then(async (r) => ({ ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) })).catch((e) => ({ ok: false, status: 0, j: { error: String(e && e.message || e) } }));
    const j = claimRes.j || {};
    if (!claimRes.ok || !j.ok || !(Number(j.remotePort) > 0)) {
      throw new Error("\u65E0\u6CD5\u83B7\u53D6\u7AEF\u53E3:" + (j.error || "HTTP " + claimRes.status));
    }
    const sec2 = checkClaimAccount(sec, j.uid);
    sec2.frp_remote_port = Number(j.remotePort);
    if (j.linkSecret) sec2.server_link_secret = j.linkSecret;
    writeSecrets(sec2);
    writeStateFields({
      remote_port: Number(j.remotePort),
      lease_lost: 0,
      tunnel_ok: false,
      tunnel_error: "\u6B63\u5728\u542F\u52A8\u96A7\u9053\uFF0C\u7B49\u5F85\u7AEF\u53E3\u6CE8\u518C",
      tunnel_ts: Date.now() / 1e3,
      ...j.linkSecret ? { link_secret: j.linkSecret } : {}
    });
  }
  const startedAt = Date.now();
  const result = runBrowserctl(["start"]);
  const hasLeftovers = (() => {
    try {
      const s = readState();
      return Array.isArray(s.elevated_leftovers) && s.elevated_leftovers.length > 0;
    } catch {
      return false;
    }
  })();
  const fwdDeadlineMs = hasLeftovers ? 9e4 : 75e3;
  const tunnelDeadlineMs = hasLeftovers ? 12e4 : 1e5;
  if (result.started === false) {
    return { ok: false, ...result, forwarder: false };
  }
  let fwd = false;
  const deadline = Date.now() + fwdDeadlineMs;
  while (Date.now() < deadline) {
    fwd = await portOpen(gatePort());
    if (fwd) break;
    await new Promise((r) => setTimeout(r, 400));
  }
  if (!fwd) {
    const tail = startLogTail(25);
    return {
      ok: false,
      started: true,
      forwarder: false,
      error: "\u672C\u673A\u95F8\u673A(127.0.0.1:" + gatePort() + ")\u542F\u52A8\u5931\u8D25\u3002\n\u6700\u5E38\u89C1\u539F\u56E0:Windows Defender / \u5B89\u5168\u8F6F\u4EF6\u628A frpc.exe \u5224\u4E3A PUA \u62D2\u7EDD\u6267\u884C(WinError 5 \u62D2\u7EDD\u8BBF\u95EE)\u3002\n\u5904\u7406:\u5728 kit \u76EE\u5F55\u53CC\u51FB fix-antivirus.bat(\u63A8\u8350;\u6216\u53F3\u952E fix-antivirus.ps1 \u2192\u300C\u4F7F\u7528 PowerShell \u8FD0\u884C\u300D),\u8BE6\u89C1 INSTALL.md\u300C\u5E38\u89C1\u95EE\u9898\u300D\u7B2C 1 \u6761\u3002\n\u8BE6\u89C1 browserctl_start.log \u4E0E browserctl_fwd.log\u3002" + (tail ? "\n\n\u2014 \u542F\u52A8\u65E5\u5FD7\u5C3E\u90E8 \u2014\n" + tail : ""),
      logTail: tail
    };
  }
  const tunnel = await waitTunnelReady(startedAt + tunnelDeadlineMs);
  if (!tunnel.ok) {
    const tail = startLogTail(20);
    return {
      ok: false,
      started: true,
      forwarder: true,
      tunnel: tunnel.tunnel,
      error: "frp \u96A7\u9053\u672A\u8FDE\u901A(\u516C\u7F51\u5165\u53E3\u6682\u65F6\u6253\u4E0D\u5F00,\u4E8C\u7EF4\u7801\u5DF2\u9690\u85CF)\u3002\n" + (tunnel.error || "\u96A7\u9053\u5C1A\u672A\u5EFA\u7ACB(frpc \u672A\u8FDE\u63A5)") + "\n\u5904\u7406:\u786E\u8BA4\u672C\u673A\u80FD\u8BBF\u95EE frps(\u7AEF\u53E3/UDP \u672A\u88AB\u5B89\u5168\u8F6F\u4EF6\u62E6\u622A),\u7136\u540E\u91CD\u65B0\u70B9\u300C\u5F00\u59CB\u63A7\u5236\u300D;\u4ECD\u5931\u8D25\u8BF7\u67E5\u770B kit \u76EE\u5F55\u4E0B browserctl_frpc.log \u4E0E browserctl_start.log\u3002" + (tail ? "\n\n\u2014 \u542F\u52A8\u65E5\u5FD7\u5C3E\u90E8 \u2014\n" + tail : ""),
      logTail: tail
    };
  }
  tunnelState.sessionTunnel = true;
  return { ok: true, ...result, forwarder: true, tunnel: tunnel.tunnel };
}

// src/host/gate-readers.js
import crypto3 from "node:crypto";
import { closeSync as closeSync4, existsSync as existsSync5, openSync as openSync4, readFileSync as readFileSync6, readSync as readSync3, statSync as statSync2 } from "node:fs";
import os2 from "node:os";
import path6 from "node:path";
function applyOfficialSession(j) {
  if (!j.uid || !(j.access_token || j.token)) throw new Error("\u8D26\u53F7\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u3002");
  const sec = readSecretsForWrite();
  if (sec.server_mode === "selfhost") {
    if (sec.frp_token_official) sec.frp_token = sec.frp_token_official;
    else delete sec.frp_token;
  }
  sec.server_mode = "official";
  sec.server_uid = j.uid;
  sec.server_email = j.email || "";
  sec.server_token = j.access_token || j.token;
  sec.server_link_secret = j.linkSecret || "";
  sec.server_panel_url = j.panelUrl || "";
  if (Number(j.remotePort) > 0) sec.frp_remote_port = Number(j.remotePort);
  else delete sec.frp_remote_port;
  if (j.frpToken) sec.frp_token = j.frpToken;
  delete sec.ssh_host;
  delete sec.frp_server_host;
  delete sec.frp_server_port;
  writeSecrets(sec);
  try {
    const patch = {};
    if (j.linkSecret) patch.link_secret = j.linkSecret;
    if (Number(j.remotePort) > 0) patch.remote_port = Number(j.remotePort);
    if (Object.keys(patch).length) writeStateFields(patch);
  } catch (e) {
  }
}
function uidPanelBase() {
  try {
    const sec = readSecrets();
    if (sec && sec.server_mode === "official" && sec.server_uid) {
      return "https://remote.ymzcc.com/dsh-remote/p/" + sec.server_uid + "/";
    }
  } catch {
  }
  return null;
}
function effectivePanelUrl() {
  try {
    const sec = readSecrets();
    if (sec && sec.server_mode === "selfhost" && sec.ssh_host) {
      const host = String(sec.ssh_host).replace(/^https?:\/\//, "").replace(/\/+$/, "");
      const rp = Number(sec.frp_remote_port);
      if (host && rp > 0) return "https://" + host + "/p/" + rp + "/";
    }
    if (sec && sec.server_mode === "official" && sec.server_uid) {
      const uidBase = uidPanelBase();
      if (uidBase) return uidBase;
      if (sec.server_panel_url) return String(sec.server_panel_url);
      const rp = Number(sec.frp_remote_port);
      if (rp > 0) return "https://remote.ymzcc.com/p/" + rp + "/";
    }
  } catch {
  }
  return null;
}
function toUidUrl(url) {
  const base = uidPanelBase();
  if (!base || !url) return url;
  const s = String(url);
  if (/^https:\/\/remote\.ymzcc\.com\/p\/\d{4,5}\//.test(s)) {
    return s.replace(/^https:\/\/remote\.ymzcc\.com\/p\/\d{4,5}\//, base);
  }
  try {
    const u = new URL(s);
    if (u.hostname === "remote.ymzcc.com" && u.pathname === "/dsh-auth.html") {
      const k = u.searchParams.get("k");
      if (k) return base + "browserctl-gate/bootstrap?k=" + encodeURIComponent(k);
    }
  } catch {
  }
  return s;
}
function secretLink() {
  return null;
}
var TICKET_DIAG_LOG_SPECS = [
  { name: "browserctl_fwd.log", file: FWD_LOG, max: 64 * 1024 },
  { name: "browserctl_frpc.log", file: FRPC_LOG, max: 48 * 1024 },
  { name: "browserctl_start.log", file: START_LOG, max: 48 * 1024 },
  { name: "browserctl_watch.log", file: WATCH_LOG, max: 48 * 1024 }
];
function tailLogText(file, maxBytes) {
  try {
    const st = statSync2(file);
    if (!Number(st.size)) return { text: "", truncated: false };
    const start = Math.max(0, Number(st.size) - maxBytes);
    const fd = openSync4(file, "r");
    try {
      const buf = Buffer.alloc(Number(st.size) - start);
      readSync3(fd, buf, 0, buf.length, start);
      let text = decodeLogBuffer(buf);
      if (start > 0) {
        const nl = text.indexOf("\n");
        if (nl >= 0 && nl < text.length - 1) text = text.slice(nl + 1);
        return { text: "\u2026\uFF08\u65E5\u5FD7\u8FC7\u957F\uFF0C\u4EC5\u4FDD\u7559\u6700\u540E " + Math.round(maxBytes / 1024) + " KB\uFF09\n" + text, truncated: true };
      }
      return { text, truncated: false };
    } finally {
      closeSync4(fd);
    }
  } catch {
    return { text: "", truncated: false };
  }
}
function diagRedact(input) {
  let s = String(input == null ? "" : input);
  s = s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
  s = s.replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g, "***");
  s = s.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1***");
  s = s.replace(/\b(token|access_token|refresh_token|secret|password|passwd|pwd|sig|signature|apikey|api_key|key|code|session|frp_token|server_token|access_key|auth_key|privkey)\b("?|'?)\s*([=:])\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s&,;"'}]{3,})/gi, '$1$2$3"***"');
  s = s.replace(/(?:^|[?&;])(k|at|g|ticket|cookie|sessid)=[^&\s;"'<>]+/gim, "$1$2=***");
  s = s.replace(/(^|[\s\[])(cookie|set-cookie|authorization|x-bc-admin|x-api-key)[ \t]*:[ \t]*[^\r\n]+/gim, "$1$2: ***");
  s = s.replace(/\b(sshpass\s+-p\s+)(\S+)/gi, "$1***");
  s = s.replace(/\b[A-Z2-7]{32}={0,6}\b/g, "***");
  s = s.replace(/\b[0-9a-f]{32,}\b/gi, "***");
  s = s.replace(/\b[A-Za-z0-9_-]{40,}\b/g, "***");
  s = s.replace(/[A-Z]:\\Users\\[^\\\s"']+/gi, (m) => m.split("\\").slice(0, 2).join("\\") + "\\***");
  s = s.replace(/\/home\/[^/\s"']+/g, "/home/***");
  s = s.replace(/\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, "***@$1");
  s = s.replace(/(?<![\w./-])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\w/-])/g, (m, a, b, c, d) => {
    const n = [a, b, c, d].map(Number);
    if (n.some((x) => x > 255)) return m;
    if (m === "127.0.0.1" || m === "0.0.0.0" || m === "255.255.255.255") return m;
    return a + "." + b + ".x.x";
  });
  s = s.replace(/(?<![\w/])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?=\.[A-Za-z0-9]{1,8}\b)/g, (m, a, b) => a + "." + b + ".x.x");
  return s;
}
function exportDir() {
  let base = String(process.env.USERPROFILE || process.env.HOME || ".");
  try {
    base = os2.homedir();
  } catch {
  }
  const candidates = [
    path6.join(base, "Desktop"),
    path6.join(base, "Downloads"),
    base
  ];
  for (const dir of candidates) {
    try {
      if (existsSync5(dir) && statSync2(dir).isDirectory()) return dir;
    } catch {
    }
  }
  return base;
}
var TOTP_RECOVERY_COUNT = 8;
var TOTP_RECOVERY_ITERATIONS = 12e4;
var TOTP_RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function totpRecoveryGenerate() {
  const salt = crypto3.randomBytes(16);
  const codes = [];
  const plain = [];
  for (let i = 0; i < TOTP_RECOVERY_COUNT; i++) {
    let norm = "";
    for (let j = 0; j < 8; j++) norm += TOTP_RECOVERY_ALPHABET[crypto3.randomInt(TOTP_RECOVERY_ALPHABET.length)];
    const hash = crypto3.pbkdf2Sync(norm, salt, TOTP_RECOVERY_ITERATIONS, 32, "sha256").toString("hex");
    codes.push({ hash, usedAt: 0 });
    plain.push(norm.slice(0, 4) + "-" + norm.slice(4));
  }
  return {
    record: {
      version: 1,
      salt: salt.toString("hex"),
      iterations: TOTP_RECOVERY_ITERATIONS,
      createdAt: Math.floor(Date.now() / 1e3),
      codes
    },
    codes: plain
  };
}
function totpRecoveryRemaining(rec) {
  if (!rec || typeof rec !== "object" || !Array.isArray(rec.codes)) return 0;
  return rec.codes.filter((c) => c && typeof c === "object" && !c.usedAt).length;
}
function totpWrite(enabled, reset) {
  let cur;
  try {
    cur = readStateForWrite();
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
  const patch = {
    totp_enabled: !!enabled,
    gate_kick_seq: (cur.gate_kick_seq || 0) + 1
  };
  const needNewSecret = !!(enabled && (reset || !cur.totp_secret));
  if (needNewSecret) {
    patch.totp_secret = base32Encode(crypto3.randomBytes(20));
  }
  let recoveryCodes = [];
  if (!enabled) {
    patch.totp_recovery = void 0;
    if (reset) patch.totp_secret = void 0;
  } else if (needNewSecret || reset || totpRecoveryRemaining(cur.totp_recovery) <= 0) {
    const made = totpRecoveryGenerate();
    patch.totp_recovery = made.record;
    recoveryCodes = made.codes;
  }
  if (enabled) patch.gate_kicked_devs = void 0;
  try {
    writeStateFields(patch);
  } catch (e) {
    return { ok: false, error: String(e) };
  }
  const fresh = readState();
  const out = {
    ok: true,
    enabled: !!enabled,
    secret: fresh.totp_secret || null,
    recoveryRemaining: enabled ? totpRecoveryRemaining(fresh.totp_recovery) : 0
  };
  if (recoveryCodes.length) out.recoveryCodes = recoveryCodes;
  return out;
}
var B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Encode(buf) {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = value << 8 | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[value >>> bits - 5 & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[value << 5 - bits & 31];
  return out;
}
function readSessions() {
  try {
    let rows = JSON.parse(readFileSync6(SESSIONS_PATH, "utf8"));
    if (!Array.isArray(rows)) return [];
    const now = Date.now() / 1e3;
    const seen = /* @__PURE__ */ new Map();
    for (const r of rows) {
      if (!r || !r.dev) continue;
      const age = now - (r.ts || r.since || now);
      if (age > 30 * 86400) continue;
      const key = (r.ip || "") + "::" + (r.name || "");
      const prev = seen.get(key);
      if (!prev || (r.ts || 0) > (prev.ts || 0)) {
        seen.set(key, r);
      }
    }
    return [...seen.values()];
  } catch {
    return [];
  }
}
function readEvents() {
  try {
    const rows = JSON.parse(readFileSync6(EVENTS_PATH, "utf8"));
    return Array.isArray(rows) ? rows.slice(-60) : [];
  } catch {
    return [];
  }
}
var DEVICE_DISPLAY_FIELDS = [
  "key",
  "dev",
  "name",
  "kind",
  "ip",
  "loc",
  "ua",
  "online",
  "online_since",
  "last_seen",
  "first_seen",
  "times",
  "total_online"
];
function projectDeviceRow(row) {
  const out = {};
  for (const field of DEVICE_DISPLAY_FIELDS) {
    if (row[field] !== void 0) out[field] = row[field];
  }
  return out;
}
function readDevices() {
  try {
    const rows = JSON.parse(readFileSync6(DEVICES_PATH, "utf8"));
    if (!Array.isArray(rows)) return [];
    return rows.filter((r) => r && typeof r === "object" && !Array.isArray(r)).map(projectDeviceRow);
  } catch {
    return [];
  }
}
function totpUri(secret) {
  const issuer = "DSH remote panel";
  let account = "panel";
  try {
    const email = String(readSecrets().server_email || "").trim();
    if (email) account = email;
  } catch {
  }
  const label = encodeURIComponent(issuer) + ":" + encodeURIComponent(account);
  return "otpauth://totp/" + label + "?secret=" + secret + "&issuer=" + encodeURIComponent(issuer) + "&algorithm=SHA1&digits=6&period=30";
}

// src/host/hotreload.js
import { readFileSync as readFileSync7 } from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import path7 from "node:path";
var hostCtx = null;
function rememberHostContext(ctx) {
  hostCtx = ctx;
}
var STATE_KEY = /* @__PURE__ */ Symbol.for("dsh-plugin-browserctl.hotreload");
function state() {
  return globalThis[STATE_KEY] ??= {
    last: { status: "idle", at: 0, error: "", warnings: [], pending: [], restartReason: "", diskVersion: "" }
  };
}
function hotReloadStatus() {
  const s = state().last;
  return {
    status: String(s.status || "idle"),
    at: Number(s.at) || 0,
    error: String(s.error || ""),
    warnings: Array.isArray(s.warnings) ? s.warnings.slice() : [],
    pending: Array.isArray(s.pending) ? s.pending.slice() : [],
    restartReason: String(s.restartReason || ""),
    diskVersion: String(s.diskVersion || "")
  };
}
function safeGet(ctx, service) {
  try {
    return ctx ? ctx.get(service) : null;
  } catch {
    return null;
  }
}
function loaderEntryStates(ctx) {
  try {
    const loader = safeGet(ctx, "loader");
    if (!loader || typeof loader.entries !== "function") return null;
    const states = /* @__PURE__ */ new Map();
    for (const entry of loader.entries()) {
      const id = entry && entry.options && entry.options.id;
      if (typeof id === "string" && id !== "") states.set(id, entry.fiber && entry.fiber.state || null);
    }
    return states;
  } catch {
    return null;
  }
}
function activeEntryIds(ctx) {
  const states = loaderEntryStates(ctx);
  if (!states) return [];
  return [...states].filter(([, state2]) => state2 === 2).map(([id]) => id);
}
function transactionContext(service) {
  try {
    if (service && service.executing && typeof service.executing.exit === "function") return service.executing;
    if (service) for (const value of Object.values(service)) {
      if (value instanceof AsyncLocalStorage) return value;
    }
  } catch {
  }
  return null;
}
function isNestedTransaction(error) {
  return /\btransactions? cannot be nested\b/iu.test(String(error && error.message || error));
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function reconcileWithRetry(hmr, required) {
  for (let attempt = 0; ; attempt++) {
    const exit = transactionContext(hmr);
    const inside = async () => hmr.reconcileProfile(required);
    try {
      return await (exit ? exit.exit(() => hmr.runExclusive(inside)) : hmr.runExclusive(inside));
    } catch (error) {
      if (!isNestedTransaction(error) || attempt >= 9) throw error;
      await sleep(250);
    }
  }
}
function readDiskVersion() {
  try {
    return String(JSON.parse(readFileSync7(path7.join(PKG_ROOT, "package.json"), "utf8")).version || "");
  } catch {
    return "";
  }
}
var hotReload = async (req, res, url) => {
  if ((req.method || "GET") !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST only" });
    return;
  }
  if (!isLocalCall(req)) {
    sendJson(res, 403, { ok: false, error: "\u4EC5\u9650\u5728\u8FD9\u53F0\u7535\u8111\u4E0A\u64CD\u4F5C(\u8FDC\u7A0B\u9762\u677F\u4E0D\u80FD\u6267\u884C\u6B64\u64CD\u4F5C)" });
    return;
  }
  const hmr = safeGet(hostCtx, "hmr");
  if (!hmr || typeof hmr.reconcileProfile !== "function" || typeof hmr.runExclusive !== "function") {
    sendJson(res, 503, { ok: false, hotReloadSupported: false, error: "\u6B64 DSH \u672A\u63D0\u4F9B\u70ED\u91CD\u8F7D\u670D\u52A1(hmr),\u8BF7\u91CD\u542F DSH \u5B8C\u6210\u66F4\u65B0" });
    return;
  }
  const required = activeEntryIds(hostCtx).filter((id) => !/browserctl/i.test(id));
  const diskVersion = readDiskVersion();
  state().last = { status: "running", at: Date.now(), error: "", warnings: [], pending: [], restartReason: "", diskVersion };
  const run = async () => {
    try {
      const result = await reconcileWithRetry(hmr, required);
      const warnings = Array.isArray(result && result.warnings) ? result.warnings.map((x) => String(x)).slice(0, 20) : [];
      const pending = Array.isArray(result && result.pending) ? result.pending.map((p) => ({
        url: String(p && p.url || "").slice(0, 500),
        reason: String(p && p.reason || "")
      })).slice(0, 20) : [];
      const restartReason = String(result && result.restartReason || "");
      state().last = {
        status: restartReason || pending.length ? "needsRestart" : "done",
        at: Date.now(),
        error: "",
        warnings,
        pending,
        restartReason,
        diskVersion
      };
      try {
        console.error("[browserctl] hot reload " + state().last.status + (restartReason ? " (" + restartReason + ")" : ""));
      } catch {
      }
    } catch (error) {
      const msg = String(error && error.message || error);
      state().last = { status: "failed", at: Date.now(), error: msg.slice(0, 500), warnings: [], pending: [], restartReason: "", diskVersion };
      try {
        console.error("[browserctl] hot reload failed:", error);
      } catch {
      }
    }
  };
  try {
    void run();
  } catch {
  }
  sendJson(res, 200, { ok: true, started: true, diskVersion });
};

// src/host/routes/lifecycle.js
var HOST_STARTED_AT = Math.round(Date.now() - process.uptime() * 1e3);
var DEFAULT_STOP_JOIN_TIMEOUT_MS = 180 * 1e3;
function stopJoinTimeoutMs() {
  const n = Number(process.env.BC_STOP_JOIN_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_STOP_JOIN_TIMEOUT_MS;
}
function waitForBusy(promise) {
  if (!promise) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(false);
    }, stopJoinTimeoutMs());
    Promise.resolve(promise).then(
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(true);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(true);
        }
      }
    );
  });
}
async function waitForStopIdle() {
  for (let i = 0; i < 4; i++) {
    const gate = tunnelState.stopRunning;
    if (!gate) return true;
    if (!await waitForBusy(gate)) return false;
    if (tunnelState.stopRunning === gate) return true;
  }
  return false;
}
async function waitForStartIdle() {
  for (let i = 0; i < 4; i++) {
    const gate = tunnelState.ensureRunning || tunnelState.repairRunning;
    if (!gate) return true;
    if (!await waitForBusy(gate)) return false;
    if (tunnelState.ensureRunning === gate || tunnelState.repairRunning === gate) return true;
  }
  return false;
}
var ensure = async (req, res, url) => {
  if (tunnelState.stopRunning) {
    const idle = await waitForStopIdle();
    if (!idle) {
      sendJson(res, 409, {
        ok: false,
        pending: false,
        error: "\u96A7\u9053\u6B63\u5728\u505C\u6B62,\u8BF7\u7A0D\u540E\u91CD\u8BD5",
        link: secretLink(),
        tunnel: tunnelReady().tunnel
      });
      return;
    }
  }
  if (tunnelState.repairRunning || tunnelState.ensureRunning) {
    sendJson(res, 200, {
      ok: true,
      pending: true,
      forwarder: await portOpen(gatePort()),
      link: secretLink(),
      tunnel: tunnelReady().tunnel
    });
    return;
  }
  tunnelState.lastEnsureError = "";
  const inFlight = (async () => {
    try {
      const r = await buildTunnel();
      const code = r && r.ok === false ? 503 : 200;
      tunnelState.lastEnsureError = r && r.ok === false ? String(r.error || "") : "";
      sendJson(res, code, { ...r, link: secretLink(), tunnel: r && r.tunnel || tunnelReady().tunnel });
    } catch (e) {
      console.error("[browserctl] ensure \u5F02\u5E38:", e);
      tunnelState.lastEnsureError = "\u542F\u52A8\u5931\u8D25:" + String(e && e.message || e);
      sendJson(res, 503, { ok: false, error: tunnelState.lastEnsureError, tunnel: tunnelReady().tunnel });
    } finally {
      tunnelState.ensureRunning = null;
    }
  })();
  tunnelState.ensureRunning = inFlight;
  return;
};
var status = async (req, res, url) => {
  const fwd = await portOpen(gatePort());
  const ready = tunnelReady();
  const dsh = dshBindingInfo();
  sendJson(res, 200, {
    forwarder: fwd,
    link: secretLink(),
    startError: fwd && ready.ok ? "" : tunnelState.lastEnsureError,
    dsh: { pinned: !!dsh.pinned, port: dsh.port, origin: dsh.origin },
    // 重启门(kb/34.7):host 半自报内存版本,client 侧比对判错配
    // 2026-12-20:pid/startedAt 用于识破假重启;features 让新
    // client 知道这个 host 是否具备热重载/重启 DSH 能力;
    // hotReload 是最近一次热重载的结果(轮询用)。
    host: {
      version: VERSION,
      pid: process.pid,
      startedAt: HOST_STARTED_AT,
      features: { hotReload: true, dshRestart: true },
      hotReload: hotReloadStatus()
    },
    tunnel: {
      ok: ready.ok,
      error: ready.ok ? "" : String(ready.error || ""),
      port: ready.tunnel.port,
      // pending = 闸机正在自愈(启动中/重拉中):前端据此自动重试
      // 二维码,用户不必再点一次「开始控制」(2026-11-07 用户反馈)
      pending: !ready.ok && !!ready.tunnel.pending
    }
  });
  return;
};
var stop = async (req, res, url) => {
  if (tunnelState.stopRunning) {
    sendJson(res, 409, { ok: false, pending: true, error: "\u96A7\u9053\u6B63\u5728\u505C\u6B62,\u8BF7\u7A0D\u540E\u91CD\u8BD5" });
    return;
  }
  let settle = null;
  const gate = new Promise((resolve) => {
    settle = resolve;
  });
  tunnelState.stopRunning = gate;
  try {
    if (tunnelState.ensureRunning || tunnelState.repairRunning) {
      const idle = await waitForStartIdle();
      if (!idle) {
        sendJson(res, 409, {
          ok: false,
          pending: true,
          error: "\u96A7\u9053\u6B63\u5728\u542F\u52A8/\u4FEE\u590D,\u672A\u80FD\u505C\u6B62;\u8BF7\u7B49\u542F\u52A8\u5B8C\u6210\u540E\u518D\u8BD5"
        });
        return;
      }
    }
    const stopRes = await runBrowserctlAsync(["stop"], stopTimeoutMs());
    if (stopRes.timedOut || stopRes.error || stopRes.started === false || stopRes.ok === false) {
      const timedOut = !!stopRes.timedOut;
      sendJson(res, timedOut ? 504 : 500, {
        ok: false,
        started: false,
        stopped: false,
        timedOut,
        error: describeRunFailure(stopRes)
      });
      return;
    }
    tunnelState.sessionTunnel = false;
    let sec = {};
    try {
      sec = readSecrets();
    } catch {
      sec = {};
    }
    const official = sec.server_mode === "official" && !!sec.server_token;
    let released = false;
    if (official) {
      let detail = "";
      try {
        const r = await fetch(OFFICIAL_API_BASE + "/api/release-port", {
          method: "POST",
          headers: { authorization: "Bearer " + sec.server_token },
          signal: AbortSignal.timeout(5e3)
        });
        let j = {};
        try {
          j = await r.json();
        } catch {
          j = {};
        }
        if (!r.ok) {
          detail = "HTTP " + r.status + (j && j.error ? ": " + j.error : "");
        } else if (!j || j.ok !== true) {
          detail = "\u54CD\u5E94\u672A\u786E\u8BA4\u6210\u529F" + (j && j.error ? ": " + j.error : "");
        } else {
          released = true;
        }
      } catch (e) {
        detail = String(e && e.message || e);
      }
      if (!released) {
        sendJson(res, 502, {
          ok: false,
          started: true,
          stopped: true,
          released: false,
          error: "\u672C\u673A\u96A7\u9053\u5DF2\u505C\u6B62,\u4F46\u91CA\u653E\u670D\u52A1\u7AEF\u7AEF\u53E3\u5931\u8D25:" + detail + "(\u7AEF\u53E3\u79DF\u7EA6\u53EF\u80FD\u4ECD\u88AB\u5360\u7528,\u4E0B\u6B21\u5EFA\u7ACB\u65F6\u4F1A\u7531 claim \u8986\u76D6)"
        });
        return;
      }
    }
    sendJson(res, 200, { ok: true, started: true, stopped: true, released });
  } finally {
    if (tunnelState.stopRunning === gate) tunnelState.stopRunning = null;
    if (settle) settle();
  }
};
var elevate = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  const action = (url.searchParams.get("action") || "start").toLowerCase();
  if (action !== "start" && action !== "stop") {
    sendJson(res, 400, { ok: false, error: "action \u53EA\u80FD\u662F start \u6216 stop" });
    return;
  }
  const r = await runElevated(action);
  sendJson(res, r.ok ? 200 : r.canceled ? 409 : 500, {
    ...r,
    action,
    forwarder: await portOpen(gatePort()),
    tunnel: tunnelReady().tunnel
  });
  return;
};
var qr = async (req, res, url) => {
  if (!await tunnelGuard(res)) return;
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/link?ttl=86400", {
      method: "GET",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(4e3)
    });
    const j = await r.json();
    if (!j.ok) {
      sendJson(res, 503, { error: j.error || "\u95F8\u673A\u672A\u5C31\u7EEA" });
      return;
    }
    const uidUrl = toUidUrl(j.url);
    const svg = await qrSvg(uidUrl);
    sendJson(res, 200, { url: uidUrl, svg, ttl: j.ttl, exp: j.exp, panel: effectivePanelUrl() });
  } catch (e) {
    sendJson(res, 503, { error: "\u65E0\u6CD5\u8FDE\u63A5\u6D4F\u89C8\u5668\u63A7\u5236\u95F8\u673A:" + String(e && e.message || e) + ' (\u5148\u70B9"\u5F00\u59CB\u63A7\u5236"\u542F\u52A8\u96A7\u9053)' });
  }
  return;
};
var link = async (req, res, url) => {
  if (!await tunnelGuard(res)) return;
  let ttl = 86400;
  const rawTtl = parseInt(url.searchParams.get("ttl") || "", 10);
  if (!Number.isNaN(rawTtl)) ttl = Math.max(60, Math.min(604800, rawTtl));
  let uses = 1;
  const rawUses = parseInt(url.searchParams.get("uses") || "", 10);
  if (!Number.isNaN(rawUses)) uses = Math.max(0, Math.min(99, rawUses));
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/link?ttl=" + ttl + "&uses=" + uses, {
      method: "GET",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(4e3)
    });
    const j = await r.json();
    if (!j.ok) {
      sendJson(res, 503, { error: j.error || "\u95F8\u673A\u672A\u5C31\u7EEA" });
      return;
    }
    let svg = "";
    const uidUrl = toUidUrl(j.url);
    try {
      svg = await qrSvg(uidUrl);
    } catch (e) {
      svg = "";
    }
    sendJson(res, 200, { url: uidUrl, svg, ttl: j.ttl, exp: j.exp, uses: j.uses, panel: effectivePanelUrl() });
  } catch (e) {
    sendJson(res, 503, { error: "\u65E0\u6CD5\u8FDE\u63A5\u6D4F\u89C8\u5668\u63A7\u5236\u95F8\u673A:" + String(e && e.message || e) + ' (\u5148\u70B9"\u5F00\u59CB\u63A7\u5236"\u542F\u52A8\u96A7\u9053)' });
  }
  return;
};
var fixAv = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  const r = await runAntivirusFix();
  sendJson(res, r.ok ? 200 : r.canceled ? 409 : 500, r);
  return;
};
var repairTunnel = async (req, res, url) => {
  if (tunnelState.stopRunning) {
    const idle = await waitForStopIdle();
    if (!idle) {
      sendJson(res, 409, {
        ok: false,
        pending: true,
        error: "\u96A7\u9053\u6B63\u5728\u505C\u6B62,\u8BF7\u7A0D\u540E\u91CD\u8BD5",
        tunnel: tunnelReady().tunnel
      });
      return;
    }
  }
  if (tunnelState.ensureRunning || tunnelState.repairRunning) {
    sendJson(res, 409, {
      ok: false,
      pending: true,
      error: "\u96A7\u9053\u6B63\u5728\u542F\u52A8/\u4FEE\u590D\u4E2D,\u8BF7\u7A0D\u540E\u91CD\u8BD5",
      tunnel: tunnelReady().tunnel
    });
    return;
  }
  const sec = readSecrets();
  if (sec.server_mode === "official" && sec.server_token && (!(Number(sec.frp_remote_port) > 0) || readState().lease_lost === 1)) {
    return ensure(req, res, url);
  }
  let settle = null;
  const gate = new Promise((resolve) => {
    settle = resolve;
  });
  tunnelState.repairRunning = gate;
  try {
    const result = runBrowserctl(["start"]);
    if (result.started === false) {
      sendJson(res, 503, { ok: false, error: result.error || "\u65E0\u6CD5\u542F\u52A8 browserctl.py", tunnel: tunnelReady().tunnel });
      return;
    }
    const deadline = Date.now() + 1e5;
    let fwd = false;
    let tunnel = tunnelReady();
    while (Date.now() < deadline) {
      fwd = await portOpen(gatePort());
      if (fwd) {
        tunnel = tunnelReady();
        if (tunnel.ok) break;
      }
      await new Promise((r) => setTimeout(r, 600));
    }
    const ok = !!(fwd && tunnel.ok);
    sendJson(res, ok ? 200 : 503, {
      ok,
      forwarder: fwd,
      error: ok ? "" : tunnel.error || (fwd ? "frp \u96A7\u9053\u672A\u5C31\u7EEA" : "\u672C\u673A\u95F8\u673A\u672A\u5C31\u7EEA"),
      tunnel: tunnel.tunnel
    });
    return;
  } finally {
    if (tunnelState.repairRunning === gate) tunnelState.repairRunning = null;
    if (settle) settle();
  }
};
var ROUTES = {
  "/browserctl/api/ensure": ensure,
  "/browserctl/api/status": status,
  "/browserctl/api/stop": stop,
  "/browserctl/api/elevate": elevate,
  "/browserctl/api/fix-av": fixAv,
  "/browserctl/api/repair-tunnel": repairTunnel,
  "/browserctl/api/qr": qr,
  "/browserctl/api/link": link
};

// src/host/routes/pairing.js
var pair = async (req, res, url) => {
  if (!await tunnelGuard(res)) return;
  try {
    const uses = Math.max(1, Math.min(50, parseInt(url.searchParams.get("uses") || "1", 10) || 1));
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/pair?uses=" + uses, {
      method: "POST",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(4e3)
    });
    const j = await r.json();
    if (!j.ok) {
      sendJson(res, 502, { error: j.error || "\u95F8\u673A\u62D2\u7EDD\u521B\u5EFA\u914D\u5BF9", tunnel: j.tunnel });
      return;
    }
    const uidUrl = toUidUrl(j.url);
    const svg = await qrSvg(uidUrl);
    sendJson(res, 200, {
      url: uidUrl,
      svg,
      ttl: j.ttl || 60,
      panel: effectivePanelUrl(),
      once: true,
      grant: j.grant || "",
      uses: j.uses || uses,
      remaining: j.remaining || uses,
      kind: j.kind || "pair",
      // 闸机实例(2026-11-29 防呆):remote_port,面板卡片据此提示「码属于本机
      // 实例」,与 App 报错里的实例对照;老闸机无此字段时为 0。
      inst: j.inst || 0
    });
  } catch (e) {
    sendJson(res, 503, { error: "\u65E0\u6CD5\u8FDE\u63A5\u6D4F\u89C8\u5668\u63A7\u5236\u95F8\u673A:" + String(e && e.message || e) + ' (\u5148\u70B9"\u5F00\u59CB\u63A7\u5236"\u542F\u52A8\u96A7\u9053)' });
  }
  return;
};
var pairStatus = async (req, res, url) => {
  const grant = (url.searchParams.get("g") || "").trim();
  if (!grant) {
    sendJson(res, 400, { ok: false, error: "\u7F3A\u5C11 g \u53C2\u6570" });
    return;
  }
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/pair/status?g=" + encodeURIComponent(grant), {
      headers: adminHeaders(),
      signal: AbortSignal.timeout(4e3)
    });
    const j = await r.json();
    sendJson(res, 200, j);
  } catch (e) {
    sendJson(res, 503, { ok: false, error: "\u95F8\u673A\u672A\u8FD0\u884C" });
  }
  return;
};
var pairLong = async (req, res, url) => {
  if (!await tunnelGuard(res)) return;
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/pair?ttl=long", {
      method: "POST",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(6e3)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
      sendJson(res, r.ok ? 502 : 503, { error: j && j.error || "\u95F8\u673A HTTP " + r.status, tunnel: j && j.tunnel });
      return;
    }
    const uidUrl = toUidUrl(j.url);
    let svg = "";
    try {
      svg = await qrSvg(uidUrl);
    } catch (e) {
      svg = "";
    }
    sendJson(res, 200, { ok: true, url: uidUrl, svg, long: true, ttl: j.ttl || 0, panel: effectivePanelUrl(), kind: j.kind || "long_pair", grant: j.grant || "", uses: j.uses || 1, remaining: j.remaining || 1, inst: j.inst || 0 });
  } catch (e) {
    sendJson(res, 503, { error: "\u65E0\u6CD5\u8FDE\u63A5\u6D4F\u89C8\u5668\u63A7\u5236\u95F8\u673A:" + String(e && e.message || e) + ' (\u5148\u70B9"\u5F00\u59CB\u63A7\u5236"\u542F\u52A8\u96A7\u9053)' });
  }
  return;
};
var SESSION_DISPLAY_FIELDS = ["dev", "devid", "name", "kind", "ip", "ua", "ts", "since", "loc"];
function projectSessions(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const out = {};
    for (const field of SESSION_DISPLAY_FIELDS) {
      if (row && row[field] !== void 0) out[field] = row[field];
    }
    return out;
  });
}
var totp = async (req, res, url) => {
  const local = isLocalCall(req);
  const st = readState();
  const enabled = !!st.totp_enabled;
  const recoveryRemaining = enabled ? totpRecoveryRemaining(st.totp_recovery) : 0;
  const sessions = projectSessions(readSessions());
  const devices = readDevices();
  if (!local) {
    sendJson(res, 200, {
      enabled,
      local: false,
      sessions,
      devices,
      recoveryRemaining,
      recoveryTotal: 8
    });
    return;
  }
  const secret = st.totp_secret || null;
  const base = {
    enabled,
    local: true,
    secret,
    sessions,
    devices,
    events: readEvents(),
    recoveryRemaining,
    recoveryTotal: 8
  };
  if (enabled && secret) {
    base.uri = totpUri(secret);
    try {
      base.svg = await qrSvg(base.uri);
    } catch {
    }
  } else if (secret) {
    base.uri = totpUri(secret);
  }
  sendJson(res, 200, base);
  return;
};
var totpToggle = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  const enabled = (url.searchParams.get("enabled") || "").trim();
  const reset = (url.searchParams.get("reset") || "").trim();
  const result = totpWrite(enabled === "1", reset === "1");
  if (result.ok && result.enabled && result.secret) {
    result.uri = totpUri(result.secret);
    try {
      result.svg = await qrSvg(result.uri);
    } catch {
    }
  }
  sendJson(res, 200, result);
  return;
};
var totpKick = async (req, res, url) => {
  const dev = (url.searchParams.get("dev") || "").trim();
  const isLocalCall3 = !req.headers["x-real-ip"] && !req.headers["x-forwarded-for"];
  if (isLocalCall3) {
    try {
      const target = dev ? "http://127.0.0.1:" + gatePort() + "/browserctl-gate/kick?dev=" + encodeURIComponent(dev) : "http://127.0.0.1:" + gatePort() + "/browserctl-gate/kick-all";
      const r = await fetch(target, {
        method: "POST",
        headers: adminHeaders(),
        signal: AbortSignal.timeout(6e3)
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j && j.ok) {
        sendJson(res, 200, { ok: true });
        return;
      }
      if (r.status === 400 || r.status === 401 || r.status === 403) {
        sendJson(res, r.status, { ok: false, error: j && j.error || "\u95F8\u673A\u62D2\u7EDD " + r.status });
        return;
      }
    } catch {
    }
  }
  let st;
  try {
    st = readStateForWrite();
  } catch (e) {
    sendJson(res, 500, { ok: false, error: "\u72B6\u6001\u6587\u4EF6\u4E0D\u53EF\u8BFB,\u5DF2\u62D2\u7EDD\u5199\u5165:" + String(e && e.message || e) });
    return;
  }
  const kickPatch = dev ? { gate_kick_devs: [...st.gate_kick_devs || [], dev] } : { gate_kick_seq: (st.gate_kick_seq || 0) + 1 };
  try {
    writeStateFields(kickPatch);
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e) });
    return;
  }
  sendJson(res, 200, { ok: true });
  return;
};
var ROUTES2 = {
  "/browserctl/api/pair": pair,
  "/browserctl/api/pair-status": pairStatus,
  "/browserctl/api/pair-long": pairLong,
  "/browserctl/api/totp": totp,
  "/browserctl/api/totp-toggle": totpToggle,
  "/browserctl/api/totp-kick": totpKick
};

// src/host/routes/security.js
var blacklistRemove = async (req, res, url) => {
  const ip = (url.searchParams.get("ip") || "").trim();
  const dev = (url.searchParams.get("dev") || "").trim();
  if (!ip && !dev) {
    sendJson(res, 400, { ok: false, error: "\u7F3A\u5C11 ip \u6216 dev \u53C2\u6570" });
    return;
  }
  const rows = readBlacklist();
  const next = ip ? rows.filter((r) => r.ip !== ip) : rows.filter((r) => !(!(r.ip || "").trim() && (r.dev || "").trim() === dev));
  try {
    writeBlacklist(next);
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e) });
    return;
  }
  sendJson(res, 200, { ok: true, blacklist: next });
  return;
};
var blacklistAdd = async (req, res, url) => {
  const ip = (url.searchParams.get("ip") || "").trim();
  const dev = (url.searchParams.get("dev") || "").trim();
  if (!ip && !dev) {
    sendJson(res, 400, { ok: false, error: "\u7F3A\u5C11 ip \u6216 dev \u53C2\u6570" });
    return;
  }
  if (ip) {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    if (!m || m.slice(1).some((x) => Number(x) > 255)) {
      sendJson(res, 400, { ok: false, error: "IP \u683C\u5F0F\u4E0D\u6B63\u786E(\u4EC5\u652F\u6301 IPv4)" });
      return;
    }
  }
  const rows = readBlacklist();
  const existing = ip ? rows.find((r) => r.ip === ip) : rows.find((r) => !(r.ip || "").trim() && (r.dev || "").trim() === dev);
  if (existing) {
    const n = (url.searchParams.get("name") || "").trim();
    const rs = (url.searchParams.get("reason") || "").trim();
    if (n) existing.name = n;
    if (rs) existing.reason = rs;
  } else {
    rows.push({
      ip,
      dev,
      name: (url.searchParams.get("name") || "\u672A\u77E5").trim(),
      reason: (url.searchParams.get("reason") || "\u7BA1\u7406\u5458\u5C01\u7981").trim(),
      since: Date.now() / 1e3
    });
  }
  try {
    writeBlacklist(rows);
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String(e) });
    return;
  }
  sendJson(res, 200, { ok: true, blacklist: readBlacklist() });
  return;
};
var sessionDays = async (req, res, url) => {
  const isPost = req.method === "POST";
  if (isPost && !isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  try {
    const target = "http://127.0.0.1:" + gatePort() + "/browserctl-gate/session-days" + (isPost ? "?days=" + encodeURIComponent(url.searchParams.get("days") || "") : "");
    const r = await fetch(target, {
      method: isPost ? "POST" : "GET",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(6e3)
    });
    const j = await r.json().catch(() => ({}));
    sendJson(res, r.status, j && j.ok ? j : { ok: false, error: j && j.error || "\u95F8\u673A\u8FD4\u56DE " + r.status });
  } catch (e) {
    sendJson(res, 503, { ok: false, error: "\u95F8\u673A\u672A\u8FD0\u884C\u6216\u4E0D\u53EF\u8FBE: " + String(e) });
  }
  return;
};
var sig = async (req, res, url) => {
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/sig-toggle", {
      method: "GET",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(4e3)
    });
    const j = await r.json();
    sendJson(res, j && j.ok ? 200 : 503, j);
  } catch (e) {
    sendJson(res, 503, { ok: false, error: "\u95F8\u673A\u672A\u8FD0\u884C" });
  }
  return;
};
var computerName = async (req, res, url) => {
  const isPost = req.method === "POST";
  if (isPost && !isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  try {
    const nm = encodeURIComponent(url.searchParams.get("name") || "");
    const target = "http://127.0.0.1:" + gatePort() + "/browserctl-gate/computer-name" + (isPost ? "?name=" + nm : "");
    const r = await fetch(target, {
      method: isPost ? "POST" : "GET",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(6e3)
    });
    const j = await r.json().catch(() => ({}));
    sendJson(res, r.status, j && j.ok ? j : { ok: false, error: j && j.error || "\u95F8\u673A\u8FD4\u56DE " + r.status });
  } catch (e) {
    sendJson(res, 503, { ok: false, error: "\u95F8\u673A\u672A\u8FD0\u884C\u6216\u4E0D\u53EF\u8FBE: " + String(e) });
  }
  return;
};
var sigToggle = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  const enforce = (url.searchParams.get("enforce") || "").trim() === "1" ? "1" : "0";
  const force = (url.searchParams.get("force") || "").trim() === "1" ? "&force=1" : "";
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/sig-toggle?enforce=" + enforce + force, {
      method: "POST",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(4e3)
    });
    const j = await r.json();
    sendJson(res, r.status, j);
  } catch (e) {
    sendJson(res, 503, { ok: false, error: "\u95F8\u673A\u672A\u8FD0\u884C" });
  }
  return;
};
var sigHealth = async (req, res, url) => {
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/healthz", {
      method: "GET",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(4e3)
    });
    const j = await r.json();
    sendJson(res, j && j.ok ? 200 : 503, j);
  } catch (e) {
    sendJson(res, 503, { ok: false, error: "\u95F8\u673A\u672A\u8FD0\u884C" });
  }
  return;
};
var gateRestart = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/gate-restart", {
      method: "POST",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(4e3)
    });
    const j = await r.json().catch(() => ({}));
    const confirmed = r.ok && j && j.ok === true && j.restarting === true;
    if (confirmed) {
      sendJson(res, 200, j);
    } else {
      sendJson(res, 502, {
        ok: false,
        error: j && j.error || "\u95F8\u673A\u672A\u786E\u8BA4\u91CD\u542F(HTTP " + r.status + ")",
        gateStatus: r.status
      });
    }
  } catch (e) {
    sendJson(res, 503, {
      ok: false,
      error: "\u95F8\u673A\u672A\u8FD0\u884C\u6216\u4E0D\u53EF\u8FBE,\u65E0\u6CD5\u91CD\u542F: " + String(e && e.message || e)
    });
  }
  return;
};
var revokeAll = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/revoke-all", {
      method: "POST",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(15e3)
    });
    const j = await r.json();
    sendJson(res, j && j.ok ? 200 : 502, j);
  } catch (e) {
    sendJson(res, 503, { ok: false, error: "\u95F8\u673A\u672A\u8FD0\u884C" });
  }
  return;
};
var ROUTES3 = {
  "/browserctl/api/blacklist-remove": blacklistRemove,
  "/browserctl/api/blacklist-add": blacklistAdd,
  "/browserctl/api/session-days": sessionDays,
  "/browserctl/api/computer-name": computerName,
  "/browserctl/api/sig": sig,
  "/browserctl/api/sig-toggle": sigToggle,
  "/browserctl/api/sig-health": sigHealth,
  "/browserctl/api/gate-restart": gateRestart,
  "/browserctl/api/revoke-all": revokeAll
};

// src/host/routes/account.js
import { spawn as spawn3 } from "node:child_process";
import crypto4 from "node:crypto";
import path8 from "node:path";
var oauthBegin = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST only" });
    return;
  }
  try {
    const r = await fetch(OFFICIAL_API_BASE + "/api/oauth/device", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_id: OAUTH_CLIENT_ID }),
      signal: AbortSignal.timeout(1e4)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
      sendJson(res, r.ok ? 400 : r.status, { ok: false, error: j.error || "\u5B98\u65B9\u670D\u52A1\u5668 HTTP " + r.status });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      deviceCode: j.device_code,
      userCode: j.user_code,
      verificationUri: j.verification_uri_complete || j.verification_uri,
      expiresIn: Number(j.expires_in) || 900,
      interval: Math.max(3, Number(j.interval) || 5)
    });
  } catch (e) {
    sendJson(res, 502, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668:" + String(e && e.message || e) });
  }
  return;
};
var oauthOpen = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST only" });
    return;
  }
  const raw = (url.searchParams.get("url") || "").trim();
  let target;
  try {
    target = new URL(raw);
  } catch {
    sendJson(res, 400, { ok: false, error: "url \u53C2\u6570\u65E0\u6548" });
    return;
  }
  const host = target.hostname.toLowerCase();
  if (!(host === "remote.ymzcc.com" || host.endsWith(".ymzcc.com"))) {
    sendJson(res, 400, { ok: false, error: "\u4E0D\u5141\u8BB8\u6253\u5F00\u8BE5\u5730\u5740" });
    return;
  }
  const href = target.toString();
  const candidates = [
    ["rundll32", ["url.dll,FileProtocolHandler", href]],
    ["explorer", [href]]
  ];
  let launched = false;
  for (const [bin, args] of candidates) {
    try {
      const child = spawn3(bin, args, {
        cwd: path8.dirname(SCRIPT_PATH),
        stdio: "ignore",
        detached: true,
        windowsHide: true
      });
      child.on("error", () => {
      });
      child.unref();
      launched = true;
      break;
    } catch {
    }
  }
  if (!launched) {
    sendJson(res, 500, { ok: false, error: "\u65E0\u6CD5\u6253\u5F00\u6D4F\u89C8\u5668,\u8BF7\u7528\u4E0B\u65B9\u94FE\u63A5\u624B\u52A8\u6253\u5F00" });
    return;
  }
  sendJson(res, 200, { ok: true });
  return;
};
var oauthPoll = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST only" });
    return;
  }
  const deviceCode = (url.searchParams.get("device_code") || "").trim();
  if (!deviceCode) {
    sendJson(res, 400, { ok: false, error: "\u7F3A\u5C11 device_code \u53C2\u6570" });
    return;
  }
  try {
    const r = await fetch(OFFICIAL_API_BASE + "/api/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: deviceCode,
        client_id: OAUTH_CLIENT_ID
      }),
      signal: AbortSignal.timeout(1e4)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
      const code = j.code || "";
      if (code === "authorization_pending" || code === "slow_down") {
        sendJson(res, 200, { ok: false, pending: true, interval: Math.max(3, Number(j.interval) || 5), error: j.error || "\u7B49\u5F85\u6388\u6743" });
        return;
      }
      sendJson(res, 200, { ok: false, pending: false, error: j.error || "\u5B98\u65B9\u670D\u52A1\u5668 HTTP " + r.status, code });
      return;
    }
    applyOfficialSession(j);
    sendJson(res, 200, {
      ok: true,
      email: j.email || "",
      uid: j.uid,
      remotePort: Number(j.remotePort) || null,
      panelUrl: j.panelUrl || null
    });
  } catch (e) {
    sendJson(res, 502, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668:" + String(e && e.message || e) });
  }
  return;
};
var serverLogout = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST only" });
    return;
  }
  let sec;
  try {
    sec = readSecretsForWrite();
  } catch (e) {
    sendJson(res, 500, { ok: false, error: "\u51ED\u636E\u6587\u4EF6\u4E0D\u53EF\u8BFB,\u5DF2\u62D2\u7EDD\u5199\u5165:" + String(e && e.message || e) });
    return;
  }
  delete sec.server_uid;
  delete sec.server_email;
  delete sec.server_token;
  delete sec.server_link_secret;
  delete sec.server_panel_url;
  delete sec.frp_remote_port;
  delete sec.frp_token;
  delete sec.frp_token_official;
  try {
    writeSecrets(sec);
  } catch (e) {
    sendJson(res, 500, {
      ok: false,
      error: "\u767B\u51FA\u672A\u80FD\u5199\u5165\u51ED\u636E\u6587\u4EF6(\u6743\u9650/\u78C1\u76D8/\u5E76\u53D1\u51B2\u7A81),\u539F\u767B\u5F55\u6001\u53EF\u80FD\u4ECD\u6709\u6548:" + String(e && e.message || e)
    });
    return;
  }
  try {
    const cur = readStateForWrite();
    writeStateFields({
      link_secret: crypto4.randomBytes(16).toString("hex"),
      gate_kick_seq: (cur.gate_kick_seq || 0) + 1
    });
  } catch (e) {
    sendJson(res, 500, {
      ok: false,
      error: "\u8D26\u53F7\u51ED\u636E\u5DF2\u6E05\u7406,\u4F46\u72B6\u6001\u6587\u4EF6\u5199\u5165\u5931\u8D25,\u65E7\u4F1A\u8BDD\u53EF\u80FD\u4ECD\u6709\u6548:" + String(e && e.message || e)
    });
    return;
  }
  sendJson(res, 200, { ok: true });
  return;
};
var serverLogin = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST only" });
    return;
  }
  try {
    let body = {};
    try {
      body = JSON.parse((await readRawBody(req)).toString("utf-8") || "{}");
    } catch {
      body = {};
    }
    const email = String(body.email || "").trim();
    const password = String(body.password || "");
    if (!email || !password) {
      sendJson(res, 400, { ok: false, error: "\u8BF7\u8F93\u5165\u90AE\u7BB1\u548C\u5BC6\u7801" });
      return;
    }
    const r = await fetch(OFFICIAL_API_BASE + "/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: email, password }),
      signal: AbortSignal.timeout(15e3)
    });
    const j = await r.json().catch(() => ({}));
    if (j && j.need2FA) {
      sendJson(res, 401, { ok: false, need2FA: true, error: "\u8BE5\u8D26\u53F7\u5F00\u4E86\u4E24\u6B65\u9A8C\u8BC1,\u8BF7\u6539\u7528\u300C\u8BBE\u5907\u6388\u6743\u300D\u767B\u5F55" });
      return;
    }
    if (!(j && j.token)) {
      sendJson(res, r.ok ? 401 : r.status, { ok: false, error: j && j.error || "\u767B\u5F55\u5931\u8D25,\u8BF7\u68C0\u67E5\u90AE\u7BB1\u548C\u5BC6\u7801" });
      return;
    }
    const uid = j.uid || j.user?.uid;
    applyOfficialSession({ ...j, uid, email: j.email || email });
    sendJson(res, 200, { ok: true, email: j.email || email, uid });
  } catch (e) {
    sendJson(res, 502, { ok: false, error: "\u767B\u5F55\u8BF7\u6C42\u5931\u8D25:" + String(e && e.message || e) });
  }
  return;
};
var serverMe = async (req, res, url) => {
  const sec = readSecrets();
  if (!sec.server_token) {
    sendJson(res, 200, { ok: false, loggedIn: false });
    return;
  }
  try {
    const r = await fetch(OFFICIAL_API_BASE + "/api/me", {
      headers: { authorization: "Bearer " + sec.server_token },
      signal: AbortSignal.timeout(8e3)
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) {
      sendJson(res, 200, { ok: true, loggedIn: false, stale: true });
      return;
    }
    if (!r.ok || !j?.ok) {
      sendJson(res, 502, { ok: false, error: "\u6682\u65F6\u65E0\u6CD5\u786E\u8BA4\u8D26\u53F7\u72B6\u6001\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002" });
      return;
    }
    sendJson(res, 200, { ok: true, loggedIn: true, email: j.email, uid: j.uid, remotePort: j.remotePort, panelUrl: j.panelUrl, status: j.status });
  } catch (e) {
    sendJson(res, 502, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668:" + String(e && e.message || e) });
  }
  return;
};
var serverMessages = async (req, res, url) => {
  const sec = readSecrets();
  if (sec.server_token) {
    try {
      const r = await fetch(OFFICIAL_API_BASE + "/api/messages?client=plugin", {
        headers: { authorization: "Bearer " + sec.server_token },
        signal: AbortSignal.timeout(8e3)
      });
      if (r.status === 401) {
      } else {
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sendJson(res, 200, { ok: true, loggedIn: true, messages: Array.isArray(j.messages) ? j.messages : [], unread: Number(j.unread) || 0 });
          return;
        }
        sendJson(res, 200, { ok: false, error: j && j.error || "HTTP " + r.status });
        return;
      }
    } catch (e) {
      sendJson(res, 200, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668:" + String(e && e.message || e) });
      return;
    }
  }
  try {
    const r = await fetch(OFFICIAL_API_BASE + "/api/messages/public", { signal: AbortSignal.timeout(8e3) });
    const j = await r.json().catch(() => ({}));
    sendJson(res, 200, { ok: true, loggedIn: false, messages: Array.isArray(j.messages) ? j.messages : [] });
  } catch (e) {
    sendJson(res, 502, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668:" + String(e && e.message || e) });
  }
  return;
};
var serverMessagesRead = async (req, res, url) => {
  const sec = readSecrets();
  if (!sec.server_token) {
    sendJson(res, 200, { ok: true, unread: 0 });
    return;
  }
  try {
    const r = await fetch(OFFICIAL_API_BASE + "/api/messages/read", {
      method: "POST",
      headers: { authorization: "Bearer " + sec.server_token },
      signal: AbortSignal.timeout(8e3)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
      sendJson(res, 200, { ok: false, error: j && j.error || "HTTP " + r.status });
      return;
    }
    sendJson(res, 200, { ok: true, unread: Number(j.unread) || 0 });
  } catch (e) {
    sendJson(res, 502, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668:" + String(e && e.message || e) });
  }
  return;
};
var serverMessageReadOne = async (req, res, url) => {
  if ((req.method || "GET") !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST only" });
    return;
  }
  const id = String(url.searchParams.get("id") || "").trim();
  if (!/^[A-Za-z0-9]+$/.test(id)) {
    sendJson(res, 400, { ok: false, error: "\u6D88\u606F ID \u4E0D\u5408\u6CD5" });
    return;
  }
  const sec = readSecrets();
  if (!sec.server_token) {
    sendJson(res, 200, { ok: false, loggedIn: false, error: "\u672A\u767B\u5F55" });
    return;
  }
  try {
    const r = await fetch(OFFICIAL_API_BASE + "/api/messages/" + encodeURIComponent(id) + "/read", {
      method: "POST",
      headers: { authorization: "Bearer " + sec.server_token },
      signal: AbortSignal.timeout(8e3)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
      sendJson(res, 200, { ok: false, error: j && j.error || "HTTP " + r.status });
      return;
    }
    sendJson(res, 200, { ok: true, id: j.id || id, unread: Number(j.unread) || 0 });
  } catch (e) {
    sendJson(res, 502, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668:" + String(e && e.message || e) });
  }
  return;
};
var serverMessagesAck = async (req, res, url) => {
  if ((req.method || "GET") !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST only" });
    return;
  }
  const id = String(url.searchParams.get("id") || "").trim();
  if (!/^[A-Za-z0-9]+$/.test(id)) {
    sendJson(res, 400, { ok: false, error: "\u6D88\u606F ID \u4E0D\u5408\u6CD5" });
    return;
  }
  const sec = readSecrets();
  if (!sec.server_token) {
    sendJson(res, 200, { ok: false, loggedIn: false });
    return;
  }
  try {
    const r = await fetch(OFFICIAL_API_BASE + "/api/messages/" + id + "/ack?client=plugin", {
      method: "POST",
      headers: { authorization: "Bearer " + sec.server_token },
      signal: AbortSignal.timeout(8e3)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
      sendJson(res, 200, { ok: false, error: j && j.error || "HTTP " + r.status });
      return;
    }
    sendJson(res, 200, { ok: true, id: j.id || id, acked: true });
  } catch (e) {
    sendJson(res, 502, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668:" + String(e && e.message || e) });
  }
  return;
};
var serverTickets = async (req, res, url) => {
  const sec = readSecrets();
  if (!sec.server_token) {
    sendJson(res, 200, { ok: false, loggedIn: false, error: "\u8BF7\u5148\u767B\u5F55\u8D26\u53F7" });
    return;
  }
  const q = url.searchParams;
  const page = Math.max(1, parseInt(q.get("page") || "1", 10) || 1);
  const status2 = String(q.get("status") || "").trim();
  const u = new URL(OFFICIAL_API_BASE + "/api/tickets");
  u.searchParams.set("page", String(page));
  u.searchParams.set("pageSize", "20");
  if (["pending", "processing", "replied", "completed", "closed"].includes(status2)) u.searchParams.set("status", status2);
  try {
    const r = await fetch(u, {
      headers: { authorization: "Bearer " + sec.server_token },
      signal: AbortSignal.timeout(8e3)
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) {
      sendJson(res, 200, { ok: false, loggedIn: false, error: "\u767B\u5F55\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u8D26\u53F7" });
      return;
    }
    if (!r.ok || !j.ok) {
      sendJson(res, 200, { ok: false, error: j && j.error || "HTTP " + r.status });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      loggedIn: true,
      tickets: Array.isArray(j.tickets) ? j.tickets : [],
      total: Number(j.total) || 0,
      page: Number(j.page) || page,
      pageSize: Number(j.pageSize) || 20,
      hasMore: j.hasMore === true,
      unread: Number(j.unread) || 0
    });
  } catch (e) {
    sendJson(res, 502, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668:" + String(e && e.message || e) });
  }
  return;
};
var serverTicketDetail = async (req, res, url) => {
  const sec = readSecrets();
  if (!sec.server_token) {
    sendJson(res, 200, { ok: false, loggedIn: false, error: "\u8BF7\u5148\u767B\u5F55\u8D26\u53F7" });
    return;
  }
  const id = String(url.searchParams.get("id") || "").trim();
  if (!/^T-\d{8}-[a-f0-9]{6}$/i.test(id)) {
    sendJson(res, 400, { ok: false, error: "\u5DE5\u5355 ID \u4E0D\u5408\u6CD5" });
    return;
  }
  try {
    const r = await fetch(OFFICIAL_API_BASE + "/api/tickets/" + encodeURIComponent(id), {
      headers: { authorization: "Bearer " + sec.server_token },
      signal: AbortSignal.timeout(8e3)
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) {
      sendJson(res, 200, { ok: false, loggedIn: false, error: "\u767B\u5F55\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u8D26\u53F7" });
      return;
    }
    if (!r.ok || !j.ok) {
      sendJson(res, 200, { ok: false, error: j && j.error || "\u5DE5\u5355\u4E0D\u5B58\u5728" });
      return;
    }
    sendJson(res, 200, { ok: true, ticket: j.ticket || null });
  } catch (e) {
    sendJson(res, 502, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668:" + String(e && e.message || e) });
  }
  return;
};
var ROUTES4 = {
  "/browserctl/api/server/oauth/begin": oauthBegin,
  "/browserctl/api/server/oauth/open": oauthOpen,
  "/browserctl/api/server/oauth/poll": oauthPoll,
  "/browserctl/api/server/logout": serverLogout,
  "/browserctl/api/server/login": serverLogin,
  "/browserctl/api/server/me": serverMe,
  "/browserctl/api/server/messages": serverMessages,
  "/browserctl/api/server/messages/read": serverMessagesRead,
  "/browserctl/api/server/messages/read-one": serverMessageReadOne,
  "/browserctl/api/server/messages/ack": serverMessagesAck,
  "/browserctl/api/server/tickets": serverTickets,
  "/browserctl/api/server/ticket": serverTicketDetail
};

// src/host/routes/plugin.js
import { spawn as spawn5 } from "node:child_process";
import net2 from "node:net";
import os4 from "node:os";
import { existsSync as existsSync7, mkdirSync as mkdirSync2, readFileSync as readFileSync9, rmSync as rmSync2, statSync as statSync3, writeFileSync as writeFileSync2 } from "node:fs";
import path10 from "node:path";

// src/host/update.js
import { spawn as spawn4 } from "node:child_process";
import crypto5 from "node:crypto";
import os3 from "node:os";
import { chmodSync as chmodSync2, copyFileSync, existsSync as existsSync6, mkdirSync, mkdtempSync, readdirSync as readdirSync2, readFileSync as readFileSync8, realpathSync, renameSync as renameSync2, rmSync } from "node:fs";
import path9 from "node:path";
function cmpVersion(a, b) {
  const pa = String(a || "").replace(/^v/i, "").split(".").map((x) => Number(x) || 0);
  const pb = String(b || "").replace(/^v/i, "").split(".").map((x) => Number(x) || 0);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}
function detectInstallForm() {
  try {
    const real = realpathSync(PKG_ROOT);
    return { form: /[\\/]node_modules[\\/]/.test(real) ? "package" : "local", dir: real };
  } catch {
    return { form: "local", dir: PKG_ROOT };
  }
}
async function fetchJson(url, ms, headers) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, cache: "no-store", headers: headers || void 0 });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}
function splitNotes(text) {
  return String(text || "").split(/\r?\n/).map((s) => s.trim()).filter((s) => /^[-*]\s+/.test(s)).map((s) => s.replace(/^[-*]\s+/, "").trim()).filter(Boolean).slice(0, 20);
}
function normalizeReleaseSha256(value) {
  const raw = String(value || "").trim().toLowerCase().replace(/^sha256:/, "");
  return /^[0-9a-f]{64}$/.test(raw) ? raw : "";
}
function verifyUpdateDownload(buf, release) {
  const expected = normalizeReleaseSha256(release && release.zipSha256);
  if (!expected) return { ok: false, error: "\u66F4\u65B0\u6E90\u672A\u63D0\u4F9B SHA-256 \u6458\u8981\uFF0C\u4E3A\u907F\u514D\u6267\u884C\u672A\u6821\u9A8C\u4EE3\u7801\u5DF2\u4E2D\u6B62" };
  const actual = crypto5.createHash("sha256").update(buf).digest("hex");
  if (actual !== expected) {
    return { ok: false, error: "\u5B89\u88C5\u5305 SHA-256 \u6821\u9A8C\u4E0D\u7B26\uFF0C\u5DF2\u653E\u5F03\uFF08\u671F\u671B " + expected + "\uFF0C\u5B9E\u5F97 " + actual + "\uFF09" };
  }
  if (release.zipSize && buf.length !== release.zipSize) {
    return { ok: false, error: "\u5B89\u88C5\u5305\u5927\u5C0F\u6821\u9A8C\u4E0D\u7B26(\u671F\u671B " + release.zipSize + " \u5B57\u8282,\u5B9E\u5F97 " + buf.length + " \u5B57\u8282),\u5DF2\u653E\u5F03" };
  }
  return { ok: true, sha256: actual };
}
function looksLikeZip(buf) {
  if (!buf || buf.length < 4) return false;
  const sig2 = buf.subarray(0, 4).toString("latin1");
  return sig2 === "PK" || sig2 === "PK";
}
function validatePackageRoot(extDir, currentVersion) {
  const pkgRoot = findPackageRoot(extDir, 0);
  if (!pkgRoot) {
    return { ok: false, error: "\u5B89\u88C5\u5305\u91CC\u627E\u4E0D\u5230\u63D2\u4EF6\u5305\u6839(package.json + browserctl.py),\u5DF2\u4E2D\u6B62" };
  }
  let pkgVer = "";
  try {
    pkgVer = String(JSON.parse(readFileSync8(path9.join(pkgRoot, "package.json"), "utf8")).version || "");
  } catch {
  }
  if (!pkgVer) {
    return { ok: false, error: "\u5B89\u88C5\u5305 package.json \u7F3A version \u5B57\u6BB5\u6216\u65E0\u6CD5\u89E3\u6790,\u5DF2\u4E2D\u6B62" };
  }
  if (cmpVersion(pkgVer, String(currentVersion || "")) < 0) {
    return { ok: false, error: "\u5BFC\u5165\u7684\u5305\u7248\u672C(v" + pkgVer + ")\u6BD4\u5F53\u524D\u7248\u672C(v" + String(currentVersion || "?") + ")\u65E7,\u5DF2\u4E2D\u6B62;\u5982\u9700\u56DE\u9000\u8BF7\u5148\u5378\u8F7D\u518D\u624B\u52A8\u5B89\u88C5\u65E7\u7248" };
  }
  for (const f of ["lib/index.js", "lib/client.js", "browserctl.py", "cordis.patch.yml"]) {
    if (!existsSync6(path9.join(pkgRoot, f))) {
      return { ok: false, error: "\u5B89\u88C5\u5305\u7F3A\u5173\u952E\u6587\u4EF6 " + f + ",\u5DF2\u4E2D\u6B62" };
    }
  }
  return { ok: true, pkgRoot, pkgVer, sameVersion: cmpVersion(pkgVer, String(currentVersion || "")) === 0 };
}
function officialBearerToken(opts) {
  if (opts && Object.prototype.hasOwnProperty.call(opts, "secretToken")) return String(opts.secretToken || "");
  try {
    const sec = readSecrets();
    if (sec && sec.server_mode === "official" && sec.server_token) return String(sec.server_token);
  } catch {
  }
  return "";
}
function pickOfficialZipMeta(j, du) {
  const zips = Array.isArray(j && j.zips) ? j.zips.filter(Boolean) : [];
  let meta = null;
  const base = String(du || "").split(/[?#]/)[0].split("/").pop() || "";
  if (base) {
    try {
      const want = decodeURIComponent(base);
      meta = zips.find((z) => String(z.filename || "") === want) || null;
    } catch {
      meta = null;
    }
  }
  if (!meta && zips.length) meta = zips[0];
  return {
    size: Number(j && j.zip_size) || 0 || (meta ? Number(meta.size) || 0 : 0),
    sha256: normalizeReleaseSha256(j && j.sha256) || normalizeReleaseSha256(meta && (meta.sha256 || meta.digest))
  };
}
var lastOfficialMinCode = 0;
async function fetchLatestRelease(opts) {
  const siteOrigin = new URL(OFFICIAL_API_BASE).origin;
  const authHeader = officialBearerToken(opts);
  let officialWithoutSha = null;
  try {
    const j = await fetchJson(PLUGIN_VERSION_API, 5e3, authHeader ? { authorization: "Bearer " + authHeader } : void 0);
    const latest = String(j && j.version || "").trim();
    if (latest) {
      let du = String(j && (j.download_url || j.website_download_url) || "");
      const zipMeta = pickOfficialZipMeta(j, du);
      const zipSize = zipMeta.size;
      const zipSha256 = zipMeta.sha256;
      if (!du && zipSize) du = String(Array.isArray(j && j.zips) && j.zips[0] && j.zips[0].url || "");
      if (du && du.startsWith("/")) du = siteOrigin + du;
      const minCode = Math.max(0, Number(j && j.min_supported_version_code || 0)) || 0;
      lastOfficialMinCode = minCode;
      const rel = { latest, downloadUrl: du, notes: splitNotes(j && j.release_notes), source: "official-api", zipSize, zipSha256, minCode };
      if (zipSha256) return rel;
      officialWithoutSha = rel;
    }
  } catch {
  }
  try {
    const j = await fetchJson(GITHUB_RELEASE_API, 6e3, {
      "user-agent": "dsh-plugin-browserctl-update-check",
      accept: "application/vnd.github+json"
    });
    const latest = String(j && j.tag_name || "").replace(/^v/i, "").trim();
    if (latest) {
      let du = "";
      const assets = Array.isArray(j && j.assets) ? j.assets : [];
      const zip = assets.find((a) => PLUGIN_ZIP_RE.test(String(a && a.name || "")));
      if (zip) du = String(zip.browser_download_url || "");
      if (!du) du = GITHUB_RELEASES_PAGE;
      const rel = {
        latest,
        downloadUrl: du,
        notes: splitNotes(j && j.body),
        source: "github",
        zipSize: zip ? Number(zip.size) || 0 : 0,
        zipSha256: normalizeReleaseSha256(zip && zip.digest),
        minCode: lastOfficialMinCode
      };
      if (officialWithoutSha && cmpVersion(officialWithoutSha.latest, latest) > 0) return officialWithoutSha;
      return rel;
    }
  } catch {
  }
  return officialWithoutSha;
}
function isRuntimeArtifact(basename) {
  if (basename === "browserctl.py") return false;
  if (/^browserctl_/i.test(basename)) return true;
  if (/^__pycache__$/i.test(basename)) return true;
  return false;
}
function findPackageRoot(dir, depth) {
  if (depth > 3) return null;
  try {
    if (existsSync6(path9.join(dir, "package.json")) && existsSync6(path9.join(dir, "browserctl.py"))) return dir;
  } catch {
  }
  try {
    for (const e of readdirSync2(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const found = findPackageRoot(path9.join(dir, e.name), depth + 1);
      if (found) return found;
    }
  } catch {
  }
  return null;
}
function runProcessAsync(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    let out = "";
    const child = spawn4(cmd, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try {
        child.kill();
      } catch {
      }
      resolve({ status: -1, out: out + "\n[\u6267\u884C\u8D85\u65F6]" });
    }, timeoutMs);
    child.stdout.on("data", (c) => {
      out += String(c);
    });
    child.stderr.on("data", (c) => {
      out += String(c);
    });
    child.on("error", (e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ status: -1, out: out + String(e && e.message || e) });
    });
    child.on("exit", (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ status: code, out });
    });
  });
}
function collectTreeFiles(srcDir, dstDir, rows, result, skipNames) {
  let entries = [];
  try {
    entries = readdirSync2(srcDir, { withFileTypes: true });
  } catch (e) {
    result.errors.push({ file: path9.basename(srcDir), error: String(e && e.message || e) });
    return;
  }
  for (const entry of entries) {
    const s = path9.join(srcDir, entry.name);
    const d = path9.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      if (/^__pycache__$/i.test(entry.name)) continue;
      try {
        mkdirSync(d, { recursive: true });
      } catch (e) {
        result.errors.push({ file: entry.name, error: String(e && e.message || e) });
        continue;
      }
      collectTreeFiles(s, d, rows, result, skipNames);
    } else if (entry.isFile()) {
      if (isRuntimeArtifact(entry.name)) {
        result.skipped.push(entry.name);
        continue;
      }
      if (skipNames && skipNames.has(entry.name)) {
        ;
        (result.unchanged || (result.unchanged = [])).push(entry.name);
        continue;
      }
      rows.push({ src: s, dst: d, file: entry.name });
    }
  }
}
async function copyTreeInto(srcDir, dstDir, result, skipNames = null) {
  const rows = [];
  collectTreeFiles(srcDir, dstDir, rows, result, skipNames);
  if (result.errors.length) return false;
  if (!rows.length) return true;
  const backupRoot = mkdtempSync(path9.join(os3.tmpdir(), "dshremote-update-backup-"));
  const token = String(process.pid) + "-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  const staged = [];
  const backups = [];
  const committed = /* @__PURE__ */ new Set();
  const cleanupTemps = () => {
    for (const f of staged) {
      try {
        rmSync(f.tmp, { force: true });
      } catch {
      }
    }
  };
  try {
    for (const row of rows) {
      const tmp = row.dst + ".updating-" + token;
      try {
        copyFileSync(row.src, tmp);
        staged.push({ ...row, tmp });
      } catch (e) {
        try {
          rmSync(tmp, { force: true });
        } catch {
        }
        result.errors.push({ file: row.file, error: String(e && e.message || e) });
        if (/^frpc\.exe$/i.test(row.file)) continue;
        throw e;
      }
    }
    for (const row of staged) {
      if (!existsSync6(row.dst)) continue;
      const backup = path9.join(backupRoot, "backup-" + backups.length);
      try {
        copyFileSync(row.dst, backup);
        backups.push({ dst: row.dst, backup });
      } catch (e) {
        result.errors.push({ file: row.file, error: "\u5907\u4EFD\u5931\u8D25:" + String(e && e.message || e) });
        throw e;
      }
    }
    for (const row of staged) {
      try {
        renameSync2(row.tmp, row.dst);
        committed.add(row.dst);
        result.copied++;
      } catch (e) {
        result.errors.push({ file: row.file, error: String(e && e.message || e) });
        throw e;
      }
    }
    if (process.platform !== "win32") {
      for (const row of staged) {
        if (/^frpc-linux-/.test(row.file)) {
          try {
            chmodSync2(row.dst, 493);
          } catch {
          }
        }
      }
    }
    try {
      rmSync(backupRoot, { recursive: true, force: true });
    } catch {
    }
    return true;
  } catch (e) {
    cleanupTemps();
    const backupSet = new Set(backups.map((b) => b.dst));
    for (const b of backups.reverse()) {
      if (!committed.has(b.dst)) continue;
      try {
        copyFileSync(b.backup, b.dst);
      } catch (restoreErr) {
        result.errors.push({ file: path9.basename(b.dst), error: "\u56DE\u6EDA\u5931\u8D25:" + String(restoreErr && restoreErr.message || restoreErr) });
      }
    }
    for (const dst of committed) {
      if (backupSet.has(dst)) continue;
      try {
        rmSync(dst, { force: true });
      } catch {
      }
    }
    try {
      rmSync(backupRoot, { recursive: true, force: true });
    } catch {
    }
    return false;
  }
}

// src/host/routes/plugin.js
var updateCheckCache = null;
var updateApplying = false;
var applyProgress = { phase: "idle", pct: 0, done: 0, total: 0, error: "", at: 0 };
var IMPORT_MAX_BYTES = 64 * 1024 * 1024;
function tunnelWasRunning() {
  try {
    return readState().tunnel_ok === true;
  } catch {
    return false;
  }
}
function sameFile(a, b) {
  try {
    const x = readFileSync9(a);
    const y = readFileSync9(b);
    return x.length === y.length && x.equals(y);
  } catch {
    return false;
  }
}
function activeFrpcName() {
  if (process.platform === "win32") return "frpc.exe";
  if (process.platform === "linux") {
    const a = process.arch === "x64" ? "amd64" : process.arch === "arm64" ? "arm64" : "";
    if (a) return "frpc-linux-" + a;
  }
  return "frpc";
}
function planUpdate(pkgRoot) {
  const frpcName = activeFrpcName();
  return {
    frpcChanged: !sameFile(path10.join(pkgRoot, frpcName), path10.join(PKG_ROOT, frpcName)),
    gateChanged: !sameFile(path10.join(pkgRoot, "browserctl.py"), path10.join(PKG_ROOT, "browserctl.py"))
  };
}
async function restartGateOnly() {
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/gate-restart", {
      method: "POST",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(4e3)
    });
    return { restarted: true, status: r.status, error: "" };
  } catch (e) {
    return { restarted: false, error: String(e && e.message || e) };
  }
}
async function applyUpdateAfterCopy({ wasRunning, frpcChanged, gateChanged }) {
  if (frpcChanged) {
    if (!wasRunning) return { action: "none", tunnelRestarting: false, gateRestarting: false };
    try {
      const r = runBrowserctl(["start"]);
      return {
        action: "tunnel",
        tunnelRestarting: !!(r && r.started),
        tunnelRestartError: String(r && r.error || "")
      };
    } catch (e) {
      return { action: "tunnel", tunnelRestarting: false, tunnelRestartError: String(e && e.message || e) };
    }
  }
  if (gateChanged) {
    const g = await restartGateOnly();
    return {
      action: "gate",
      tunnelRestarting: false,
      gateRestarting: g.restarted,
      gateRestartError: g.error || ""
    };
  }
  return { action: "hot-reload", tunnelRestarting: false, gateRestarting: false };
}
function restoreTunnelAfterFailedUpdate() {
  try {
    const r = runBrowserctl(["start"]);
    if (r && r.started === false) {
      console.error("[browserctl] \u66F4\u65B0\u5931\u8D25\u540E\u6062\u590D\u96A7\u9053\u672A\u542F\u52A8:", r.error || "unknown");
    }
  } catch (e) {
    console.error("[browserctl] \u66F4\u65B0\u5931\u8D25\u540E\u6062\u590D\u96A7\u9053\u5F02\u5E38:", e);
  }
}
function findGitAncestor(startDir) {
  let d = startDir;
  for (let i = 0; d && i < 8; i++) {
    const marker = path10.join(d, ".git");
    if (existsSync7(marker)) {
      try {
        if (statSync3(marker).isFile() || existsSync7(path10.join(marker, "HEAD"))) return d;
      } catch {
      }
    }
    const parent = path10.dirname(d);
    if (parent === d) break;
    d = parent;
  }
  return null;
}
var sysinfo = async (req, res, url) => {
  try {
    const r = await fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/sysinfo", {
      headers: adminHeaders(),
      signal: AbortSignal.timeout(2e4)
    });
    const j = await r.json().catch(() => ({}));
    sendJson(res, r.status, j && j.ok ? j : { ok: false, error: j && j.error || "\u95F8\u673A\u8FD4\u56DE " + r.status });
  } catch (e) {
    sendJson(res, 503, { ok: false, error: "\u95F8\u673A\u672A\u8FD0\u884C\u6216\u4E0D\u53EF\u8FBE: " + String(e) });
  }
  return;
};
function serverHost(raw) {
  const host = String(raw || "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  if (!host || /[\s/@?#\\%"']/.test(host) || host.includes(":") && !/^\[[\da-f:]+\]$/i.test(host)) return "";
  try {
    return new URL("https://" + host).hostname;
  } catch {
    return "";
  }
}
function configPort(raw, fallback) {
  const text = String(raw || "").trim();
  if (!text) return fallback;
  return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 65535 ? Number(text) : NaN;
}
var config = async (req, res, url) => {
  if (req.method === "POST" || req.method === "PUT") {
    if (!isLocalCall(req)) {
      sendJson(res, 403, LOCAL_ONLY_DENY);
      return;
    }
    const mode = (url.searchParams.get("mode") || "official").trim();
    try {
      if (!["official", "selfhost"].includes(mode)) {
        sendJson(res, 400, { ok: false, error: "\u8BF7\u9009\u62E9\u5B98\u65B9\u6216\u81EA\u5EFA\u670D\u52A1\u5668\u3002" });
        return;
      }
      let body = {};
      if (mode === "selfhost") {
        try {
          body = JSON.parse((await readRawBody(req)).toString("utf-8") || "{}");
        } catch {
          sendJson(res, 400, { ok: false, error: "\u65E0\u6CD5\u8BFB\u53D6\u7EBF\u8DEF\u914D\u7F6E\uFF0C\u8BF7\u91CD\u8BD5\u3002" });
          return;
        }
      }
      const sec2 = readSecretsForWrite();
      const previous = { ...sec2 };
      if (mode === "selfhost") {
        const host = serverHost(url.searchParams.get("host"));
        const port = configPort(url.searchParams.get("port"), 17e3);
        const remotePort = configPort(url.searchParams.get("remotePort"), 0);
        if (!host) {
          sendJson(res, 400, { ok: false, error: "\u670D\u52A1\u5668\u5730\u5740\u53EA\u586B\u57DF\u540D\u6216 IP\uFF0C\u7AEF\u53E3\u8BF7\u5355\u72EC\u586B\u5199\u3002" });
          return;
        }
        if (!Number.isFinite(port) || !Number.isFinite(remotePort) || port === remotePort) {
          sendJson(res, 400, { ok: false, error: "\u7AEF\u53E3\u5E94\u4E3A 1 \u5230 65535 \u7684\u6574\u6570\uFF0C\u8FDC\u7A0B\u7AEF\u53E3\u4E0D\u80FD\u4E0E frps \u7AEF\u53E3\u76F8\u540C\u3002" });
          return;
        }
        const token = String(body?.frp_token || url.searchParams.get("token") || "").trim();
        const sameHost = sec2.server_mode === "selfhost" && host === serverHost(sec2.ssh_host);
        if (!token && !(sameHost && sec2.frp_token && sec2.frp_token !== sec2.frp_token_official)) {
          sendJson(res, 400, { ok: false, error: "\u9996\u6B21\u914D\u7F6E\u6216\u66F4\u6362\u81EA\u5EFA\u670D\u52A1\u5668\u65F6\uFF0C\u8BF7\u586B\u5199\u8BE5\u670D\u52A1\u5668\u7684 FRP token\u3002" });
          return;
        }
        if (sec2.server_mode === "official" && sec2.frp_token) sec2.frp_token_official = sec2.frp_token;
        if (!sameHost) delete sec2.frp_server_host;
        sec2.server_mode = "selfhost";
        sec2.ssh_host = host;
        sec2.frp_server_port = port;
        if (remotePort) sec2.frp_remote_port = remotePort;
        else delete sec2.frp_remote_port;
        if (token) sec2.frp_token = token;
      } else {
        if (sec2.server_mode === "selfhost") {
          if (sec2.frp_token_official) sec2.frp_token = sec2.frp_token_official;
          else delete sec2.frp_token;
          delete sec2.frp_remote_port;
        }
        sec2.server_mode = "official";
        if (!sec2.server_uid) delete sec2.frp_remote_port;
        delete sec2.ssh_host;
        delete sec2.frp_server_host;
        delete sec2.frp_server_port;
      }
      const st = readState();
      const changed = ["server_mode", "ssh_host", "frp_server_host", "frp_server_port", "frp_remote_port", "frp_token"].some((key) => previous[key] !== sec2[key]);
      if (changed && (tunnelState.ensureRunning || tunnelState.repairRunning || tunnelState.stopRunning || pidAlive(st.frpc_pid) || pidAlive(st.watchdog_pid) || pidAlive(st.fwd_pid))) {
        sendJson(res, 409, { ok: false, error: "\u5F53\u524D\u7EBF\u8DEF\u4ECD\u5728\u4F7F\u7528\uFF0C\u8BF7\u5148\u505C\u6B62\u63A7\u5236\uFF0C\u518D\u4FEE\u6539\u7EBF\u8DEF\u3002" });
        return;
      }
      writeSecrets(sec2);
      sendJson(res, 200, {
        ok: true,
        mode: sec2.server_mode,
        account: sec2.server_uid ? { email: sec2.server_email, uid: sec2.server_uid, remotePort: Number(sec2.frp_remote_port) || null } : null
      });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: String(e) });
    }
    return;
  }
  const sec = readSecrets();
  const canElevate = process.platform === "win32";
  const canFixAv = canElevate && existsSync7(path10.join(ROOT || "", "fix-antivirus.ps1"));
  if (sec.server_mode === "selfhost") {
    sendJson(res, 200, {
      mode: "selfhost",
      host: sec.ssh_host || "",
      port: Number(sec.frp_server_port) || 17e3,
      remotePort: Number(sec.frp_remote_port) || 0,
      hasToken: !!sec.frp_token,
      version: VERSION,
      hostEnv: readHostVersions(),
      canElevate,
      canFixAv
    });
  } else {
    sendJson(res, 200, {
      mode: "official",
      account: sec.server_uid ? { email: sec.server_email || "", uid: sec.server_uid, remotePort: Number(sec.frp_remote_port) || null } : null,
      version: VERSION,
      hostEnv: readHostVersions(),
      canElevate,
      canFixAv
    });
  }
  return;
};
var updateCheck = async (req, res, url) => {
  let rel = null;
  if (updateCheckCache && Date.now() - updateCheckCache.at < 6e4) {
    rel = updateCheckCache.rel;
  } else {
    rel = await fetchLatestRelease();
    updateCheckCache = rel ? { at: Date.now(), rel } : null;
  }
  if (!rel) {
    sendJson(res, 200, { ok: false, error: "\u65E0\u6CD5\u8FDE\u63A5\u66F4\u65B0\u670D\u52A1\u5668(\u5B98\u7F51\u4E0E GitHub \u5747\u5931\u8D25)" });
    return;
  }
  const latest = String(rel.latest || "").trim() || VERSION;
  let app = null;
  try {
    const origin = new URL(OFFICIAL_API_BASE).origin;
    const appUrl = OFFICIAL_API_BASE + "/api/app/version";
    const ctrl2 = new AbortController();
    const timer2 = setTimeout(() => ctrl2.abort(), 5e3);
    let r2;
    try {
      r2 = await fetch(appUrl, { signal: ctrl2.signal, cache: "no-store" });
    } finally {
      clearTimeout(timer2);
    }
    if (r2.ok) {
      const aj = await r2.json();
      let du = String(aj.download_url || "");
      if (du && du.startsWith("/")) du = origin + du;
      app = {
        enabled: !!aj.enabled,
        latest: String(aj.latest_version_name || ""),
        downloadUrl: du,
        notes: String(aj.release_notes || "")
      };
    }
  } catch {
  }
  sendJson(res, 200, {
    ok: true,
    current: VERSION,
    latest,
    hasUpdate: cmpVersion(latest, VERSION) > 0,
    downloadUrl: rel.downloadUrl || "",
    notes: Array.isArray(rel.notes) ? rel.notes : [],
    // 插件强更线（2026-12-21，弹窗公告批次二）：官网 plugin-config 的
    // min_supported_version_code 透传（GitHub 兜底源为 0=不强制）。
    // client 按 x*10000+y*100+z 折算自身版本，低于此线打开面板强弹更新窗。
    minSupportedCode: Number(rel.minCode) || 0,
    app,
    // 安装形态(local=解压目录/link,package=npm/github)+ 本次结果来源,供前端分形态给更新指引
    install: detectInstallForm(),
    // DSH profile 名(host 进程环境变量):「关于」页据此把安装命令补全成
    // dsh plugin add … --profile <name>,第三方照抄不会再报缺 --profile。
    profile: String(process.env.DSH_PROFILE || "").trim(),
    source: rel.source || ""
  });
  return;
};
var updateApply = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if (updateApplying) {
    sendJson(res, 409, { ok: false, error: "\u5DF2\u6709\u4E00\u6B21\u66F4\u65B0\u5728\u8FDB\u884C\u4E2D,\u8BF7\u7A0D\u5019" });
    return;
  }
  applyProgress = { phase: "idle", pct: 0, done: 0, total: 0, error: "", at: Date.now() };
  if (/-test$/.test(name)) {
    sendJson(res, 403, { ok: false, error: "\u6D4B\u8BD5\u526F\u672C\u4E0D\u652F\u6301\u4E00\u952E\u81EA\u66F4\u65B0:\u8986\u76D6\u5DE5\u4F5C\u533A\u4F1A\u4E22\u5F00\u53D1\u6001,\u8BF7\u7528\u53D1\u5E03\u5DE5\u5177\u540C\u6B65\u6B63\u5F0F\u7248" });
    return;
  }
  const updForm = detectInstallForm();
  if (updForm.form !== "local") {
    const profile = String(process.env.DSH_PROFILE || "").trim();
    sendJson(res, 400, { ok: false, error: "\u5F53\u524D\u662F\u5305\u5B89\u88C5(node_modules),\u8BF7\u7528\u547D\u4EE4\u884C\u66F4\u65B0:" + (profile ? GITHUB_ADD_CMD + " --profile " + profile : GITHUB_ADD_CMD) });
    return;
  }
  let gitRoot = null;
  for (let d = updForm.dir, i = 0; d && i < 8; i++) {
    if (existsSync7(path10.join(d, ".git"))) {
      gitRoot = d;
      break;
    }
    const parent = path10.dirname(d);
    if (parent === d) break;
    d = parent;
  }
  if (gitRoot) {
    sendJson(res, 403, { ok: false, error: "\u63D2\u4EF6\u76EE\u5F55\u4F4D\u4E8E git \u4ED3\u5E93\u5185,\u81EA\u66F4\u65B0\u4F1A\u5F04\u810F\u5DE5\u4F5C\u533A;\u8BF7\u5728\u4ED3\u5E93 git pull,\u6216\u628A zip \u89E3\u538B\u5230\u72EC\u7ACB\u76EE\u5F55\u5B89\u88C5" });
    return;
  }
  updateApplying = true;
  let stoppedForUpdate = false;
  const updTunnelRunning = tunnelWasRunning();
  applyProgress = { phase: "downloading", pct: 2, done: 0, total: 0, error: "", at: Date.now() };
  const fail = (code, obj) => {
    applyProgress = {
      phase: "error",
      pct: applyProgress.pct,
      done: applyProgress.done,
      total: applyProgress.total,
      error: String(obj.error || ""),
      at: Date.now()
    };
    sendJson(res, code, obj);
  };
  try {
    const rel = await fetchLatestRelease();
    if (!rel) {
      fail(502, { ok: false, error: "\u65E0\u6CD5\u83B7\u53D6\u6700\u65B0\u7248\u672C(\u5B98\u7F51\u4E0E GitHub \u5747\u5931\u8D25)" });
      return;
    }
    if (cmpVersion(rel.latest, VERSION) <= 0) {
      applyProgress = { phase: "idle", pct: 0, done: 0, total: 0, error: "", at: Date.now() };
      sendJson(res, 200, { ok: true, upToDate: true, current: VERSION, latest: rel.latest });
      return;
    }
    if (!rel.downloadUrl || !/\.zip(?:\?|$)/i.test(rel.downloadUrl)) {
      fail(502, { ok: false, error: "\u66F4\u65B0\u6E90\u6CA1\u6709\u53EF\u7528\u7684 zip \u76F4\u94FE" });
      return;
    }
    const tmpDir = path10.join(os4.tmpdir(), "dshremote-update-" + Date.now());
    mkdirSync2(tmpDir, { recursive: true });
    const zipPath = path10.join(tmpDir, "update.zip");
    let buf = null;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9e4);
      try {
        const r = await fetch(rel.downloadUrl, { signal: ctrl.signal, cache: "no-store" });
        if (!r.ok) throw new Error("HTTP " + r.status);
        const dlTotal = Number(r.headers.get("content-length")) || rel.zipSize || 0;
        applyProgress.total = dlTotal;
        const chunks = [];
        let dlDone = 0;
        for await (const chunk of r.body) {
          chunks.push(chunk);
          dlDone += chunk.length;
          applyProgress.done = dlDone;
          applyProgress.pct = dlTotal > 0 ? Math.min(95, 5 + Math.floor(dlDone * 90 / dlTotal)) : 50;
        }
        buf = Buffer.concat(chunks);
        applyProgress.pct = 96;
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      fail(502, { ok: false, error: "\u4E0B\u8F7D\u5B89\u88C5\u5305\u5931\u8D25:" + String(e && e.message || e) });
      return;
    }
    const integrity = verifyUpdateDownload(buf, rel);
    if (!integrity.ok) {
      fail(422, { ok: false, error: integrity.error });
      return;
    }
    writeFileSync2(zipPath, buf);
    applyProgress.phase = "unpacking";
    const py = resolvePython();
    if (py.missing) {
      fail(500, { ok: false, error: PY_NOT_FOUND });
      return;
    }
    const extDir = path10.join(tmpDir, "pkg");
    mkdirSync2(extDir, { recursive: true });
    const scriptPath = path10.join(tmpDir, "_extract.py");
    writeFileSync2(scriptPath, EXTRACT_PY, "utf8");
    const xr = await runProcessAsync(py.cmd, [...py.pre, scriptPath, zipPath, extDir], 6e4);
    if (xr.status !== 0 || xr.out.indexOf("EXTRACTED") === -1) {
      fail(500, { ok: false, error: "\u89E3\u5305\u5931\u8D25,\u4E34\u65F6\u76EE\u5F55\u5DF2\u4FDD\u7559\u4F9B\u624B\u52A8\u5904\u7406:" + tmpDir, detail: xr.out.slice(-400) });
      return;
    }
    const pkgRoot = findPackageRoot(extDir, 0);
    if (!pkgRoot) {
      fail(422, { ok: false, error: "\u5B89\u88C5\u5305\u91CC\u627E\u4E0D\u5230\u63D2\u4EF6\u5305\u6839(package.json + browserctl.py),\u5DF2\u4E2D\u6B62" });
      return;
    }
    let pkgVer = "";
    try {
      pkgVer = String(JSON.parse(readFileSync9(path10.join(pkgRoot, "package.json"), "utf8")).version || "");
    } catch {
    }
    if (pkgVer !== rel.latest) {
      fail(422, { ok: false, error: "\u5305\u5185\u7248\u672C(" + (pkgVer || "\u672A\u77E5") + ")\u4E0E\u76EE\u6807\u7248\u672C(" + rel.latest + ")\u4E0D\u4E00\u81F4,\u5DF2\u4E2D\u6B62" });
      return;
    }
    for (const f of ["lib/index.js", "lib/client.js", "browserctl.py", "cordis.patch.yml"]) {
      if (!existsSync7(path10.join(pkgRoot, f))) {
        fail(422, { ok: false, error: "\u5B89\u88C5\u5305\u7F3A\u5173\u952E\u6587\u4EF6 " + f + ",\u5DF2\u4E2D\u6B62" });
        return;
      }
    }
    const plan = planUpdate(pkgRoot);
    if (plan.frpcChanged && updTunnelRunning) {
      applyProgress.phase = "stopping";
      const stopRes = await runBrowserctlAsync(["stop"], stopTimeoutMs());
      if (stopRes.timedOut || stopRes.error || stopRes.started === false || stopRes.ok === false) {
        fail(502, { ok: false, error: "\u66F4\u65B0\u524D\u505C\u6B62\u96A7\u9053\u5931\u8D25,\u672A\u8986\u76D6\u4EFB\u4F55\u6587\u4EF6:" + (stopRes.error || (stopRes.timedOut ? "stop \u8D85\u65F6" : "stop \u672A\u6210\u529F")) });
        return;
      }
      await new Promise((r) => setTimeout(r, 1e3));
      stoppedForUpdate = true;
    }
    const result = { copied: 0, skipped: [], unchanged: [], errors: [] };
    applyProgress.phase = "copying";
    applyProgress.pct = 98;
    const copyOk = await copyTreeInto(
      pkgRoot,
      PKG_ROOT,
      result,
      plan.frpcChanged ? null : /* @__PURE__ */ new Set([activeFrpcName()])
    );
    if (!copyOk || result.copied === 0 && result.errors.length > 0) {
      if (stoppedForUpdate) restoreTunnelAfterFailedUpdate();
      fail(500, {
        ok: false,
        error: "\u6587\u4EF6\u8986\u76D6\u672A\u5B8C\u6210(\u5DF2\u56DE\u6EDA):" + (result.errors.map((e) => e.file).join(", ") || "\u6CA1\u6709\u6587\u4EF6\u88AB\u590D\u5236"),
        copied: result.copied
      });
      return;
    }
    const fatal = result.errors.filter((e) => !/^frpc\.exe$/i.test(e.file));
    rmSync2(tmpDir, { recursive: true, force: true });
    if (fatal.length) {
      if (stoppedForUpdate) restoreTunnelAfterFailedUpdate();
      fail(500, {
        ok: false,
        error: "\u90E8\u5206\u6587\u4EF6\u8986\u76D6\u5931\u8D25(\u88AB\u5360\u7528):" + fatal.map((e) => e.file).join(", ") + "\u3002\u8BF7\u5173\u95ED\u5360\u7528\u7A0B\u5E8F\u540E\u91CD\u8BD5",
        copied: result.copied
      });
      return;
    }
    applyProgress = {
      phase: "done",
      pct: 100,
      done: applyProgress.done,
      total: applyProgress.total,
      error: "",
      at: Date.now()
    };
    const after = await applyUpdateAfterCopy({
      wasRunning: updTunnelRunning,
      frpcChanged: plan.frpcChanged,
      gateChanged: plan.gateChanged
    });
    sendJson(res, 200, {
      ok: true,
      updatedVersion: rel.latest,
      filesCopied: result.copied,
      skippedRuntime: result.skipped.length,
      unchangedFiles: result.unchanged.length,
      frpcChanged: plan.frpcChanged,
      gateChanged: plan.gateChanged,
      ...result.errors.length ? { warning: "frpc.exe \u88AB\u5360\u7528\u672A\u66F4\u65B0(\u65E7\u7248\u53EF\u7EE7\u7EED\u7528,\u91CD\u542F DSH \u540E\u53EF\u518D\u8BD5)" } : {},
      ...after.tunnelRestarting ? { tunnelRestarting: true } : {},
      ...after.tunnelRestartError ? { tunnelRestartError: after.tunnelRestartError } : {},
      ...after.gateRestarting ? { gateRestarting: true } : {},
      ...after.gateRestartError ? { gateRestartError: after.gateRestartError } : {},
      applyAction: after.action,
      restartRequired: true
    });
  } catch (e) {
    if (stoppedForUpdate) restoreTunnelAfterFailedUpdate();
    fail(500, { ok: false, error: "\u81EA\u66F4\u65B0\u5931\u8D25:" + (e && e.message || String(e)) });
  } finally {
    updateApplying = false;
  }
};
var updateApplyStatus = async (req, res, url) => {
  sendJson(res, 200, { ok: true, applying: updateApplying, ...applyProgress });
  return;
};
var updateImport = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if ((req.method || "GET") !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST only" });
    return;
  }
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if (/-test$/.test(name)) {
    sendJson(res, 403, { ok: false, error: "\u6D4B\u8BD5\u526F\u672C\u4E0D\u652F\u6301\u5BFC\u5165\u66F4\u65B0:\u8986\u76D6\u5DE5\u4F5C\u533A\u4F1A\u4E22\u5F00\u53D1\u6001,\u8BF7\u7528\u53D1\u5E03\u5DE5\u5177\u540C\u6B65\u6B63\u5F0F\u7248" });
    return;
  }
  if (updateApplying) {
    sendJson(res, 409, { ok: false, error: "\u5DF2\u6709\u4E00\u6B21\u66F4\u65B0\u5728\u8FDB\u884C\u4E2D,\u8BF7\u7A0D\u5019" });
    return;
  }
  applyProgress = { phase: "idle", pct: 0, done: 0, total: 0, error: "", at: Date.now() };
  const impForm = detectInstallForm();
  const gitRoot = findGitAncestor(impForm.dir);
  if (gitRoot) {
    sendJson(res, 403, { ok: false, error: "\u63D2\u4EF6\u76EE\u5F55\u4F4D\u4E8E git \u4ED3\u5E93\u5185,\u5BFC\u5165\u66F4\u65B0\u4F1A\u5F04\u810F\u5DE5\u4F5C\u533A;\u8BF7\u5728\u4ED3\u5E93 git pull,\u6216\u628A zip \u89E3\u538B\u5230\u72EC\u7ACB\u76EE\u5F55\u5B89\u88C5" });
    return;
  }
  updateApplying = true;
  const abortBeforeImport = (code, obj) => {
    updateApplying = false;
    sendJson(res, code, obj);
  };
  let buf = null;
  try {
    buf = await readRawBody(req, IMPORT_MAX_BYTES);
  } catch (e) {
    const msg = String(e && e.message || e);
    if (msg.indexOf("PAYLOAD_TOO_LARGE") === 0) {
      abortBeforeImport(413, { ok: false, error: "\u6587\u4EF6\u8D85\u8FC7 " + Math.round(IMPORT_MAX_BYTES / 1024 / 1024) + "MB \u4E0A\u9650,\u4E0D\u662F\u6709\u6548\u7684\u63D2\u4EF6\u5305" });
    } else {
      abortBeforeImport(400, { ok: false, error: "\u8BFB\u53D6\u4E0A\u4F20\u5185\u5BB9\u5931\u8D25:" + msg });
    }
    return;
  }
  if (!buf || !buf.length) {
    abortBeforeImport(400, { ok: false, error: "\u6CA1\u6709\u6536\u5230\u6587\u4EF6\u5185\u5BB9,\u8BF7\u91CD\u65B0\u9009\u62E9 zip \u5B89\u88C5\u5305" });
    return;
  }
  if (!looksLikeZip(buf)) {
    abortBeforeImport(422, { ok: false, error: "\u6240\u9009\u6587\u4EF6\u4E0D\u662F zip \u5B89\u88C5\u5305(\u53EF\u80FD\u6CA1\u4E0B\u5B8C\u6216\u9009\u9519\u6587\u4EF6),\u8BF7\u91CD\u65B0\u4E0B\u8F7D\u5B98\u65B9 zip" });
    return;
  }
  let stoppedForUpdate = false;
  const impTunnelRunning = tunnelWasRunning();
  const fail = (code, obj) => {
    applyProgress = {
      phase: "error",
      pct: applyProgress.pct,
      done: applyProgress.done,
      total: applyProgress.total,
      error: String(obj.error || ""),
      at: Date.now()
    };
    sendJson(res, code, obj);
  };
  try {
    const tmpDir = path10.join(os4.tmpdir(), "dshremote-import-" + Date.now());
    mkdirSync2(tmpDir, { recursive: true });
    applyProgress = { phase: "validating", pct: 20, done: 0, total: buf.length, error: "", at: Date.now() };
    const zipPath = path10.join(tmpDir, "import.zip");
    writeFileSync2(zipPath, buf);
    const py = resolvePython();
    if (py.missing) {
      fail(500, { ok: false, error: PY_NOT_FOUND });
      return;
    }
    const extDir = path10.join(tmpDir, "pkg");
    mkdirSync2(extDir, { recursive: true });
    const scriptPath = path10.join(tmpDir, "_extract.py");
    writeFileSync2(scriptPath, EXTRACT_PY, "utf8");
    applyProgress.pct = 40;
    const xr = await runProcessAsync(py.cmd, [...py.pre, scriptPath, zipPath, extDir], 6e4);
    if (xr.status !== 0 || xr.out.indexOf("EXTRACTED") === -1) {
      fail(500, { ok: false, error: "\u89E3\u5305\u5931\u8D25,\u5B89\u88C5\u5305\u53EF\u80FD\u5DF2\u635F\u574F,\u4E34\u65F6\u76EE\u5F55\u5DF2\u4FDD\u7559\u4F9B\u624B\u52A8\u5904\u7406:" + tmpDir, detail: xr.out.slice(-400) });
      return;
    }
    applyProgress.pct = 70;
    const v = validatePackageRoot(extDir, VERSION);
    if (!v.ok) {
      fail(422, { ok: false, error: v.error });
      return;
    }
    const plan = planUpdate(v.pkgRoot);
    if (plan.frpcChanged && impTunnelRunning) {
      applyProgress.phase = "stopping";
      applyProgress.pct = 80;
      const stopRes = await runBrowserctlAsync(["stop"], stopTimeoutMs());
      if (stopRes.timedOut || stopRes.error || stopRes.started === false || stopRes.ok === false) {
        fail(502, { ok: false, error: "\u5BFC\u5165\u66F4\u65B0\u524D\u505C\u6B62\u96A7\u9053\u5931\u8D25,\u672A\u8986\u76D6\u4EFB\u4F55\u6587\u4EF6:" + (stopRes.error || (stopRes.timedOut ? "stop \u8D85\u65F6" : "stop \u672A\u6210\u529F")) });
        return;
      }
      await new Promise((r) => setTimeout(r, 1e3));
      stoppedForUpdate = true;
    }
    const result = { copied: 0, skipped: [], unchanged: [], errors: [] };
    applyProgress.phase = "copying";
    applyProgress.pct = 98;
    const copyOk = await copyTreeInto(
      v.pkgRoot,
      PKG_ROOT,
      result,
      plan.frpcChanged ? null : /* @__PURE__ */ new Set([activeFrpcName()])
    );
    if (!copyOk || result.copied === 0 && result.errors.length > 0) {
      if (stoppedForUpdate) restoreTunnelAfterFailedUpdate();
      fail(500, {
        ok: false,
        error: "\u6587\u4EF6\u8986\u76D6\u672A\u5B8C\u6210(\u5DF2\u56DE\u6EDA):" + (result.errors.map((e) => e.file).join(", ") || "\u6CA1\u6709\u6587\u4EF6\u88AB\u590D\u5236"),
        copied: result.copied
      });
      return;
    }
    const fatal = result.errors.filter((e) => !/^frpc\.exe$/i.test(e.file));
    rmSync2(tmpDir, { recursive: true, force: true });
    if (fatal.length) {
      if (stoppedForUpdate) restoreTunnelAfterFailedUpdate();
      fail(500, {
        ok: false,
        error: "\u90E8\u5206\u6587\u4EF6\u8986\u76D6\u5931\u8D25(\u88AB\u5360\u7528):" + fatal.map((e) => e.file).join(", ") + "\u3002\u8BF7\u5173\u95ED\u5360\u7528\u7A0B\u5E8F\u540E\u91CD\u8BD5",
        copied: result.copied
      });
      return;
    }
    applyProgress = { phase: "done", pct: 100, done: buf.length, total: buf.length, error: "", at: Date.now() };
    const warnings = [];
    if (v.sameVersion) warnings.push("\u5BFC\u5165\u5305\u4E0E\u5F53\u524D\u7248\u672C\u76F8\u540C,\u5DF2\u6309\u4FEE\u590D\u65B9\u5F0F\u91CD\u65B0\u5B89\u88C5");
    if (result.errors.length) warnings.push("frpc.exe \u88AB\u5360\u7528\u672A\u66F4\u65B0(\u65E7\u7248\u53EF\u7EE7\u7EED\u7528,\u91CD\u542F DSH \u540E\u53EF\u518D\u8BD5)");
    const after = await applyUpdateAfterCopy({
      wasRunning: impTunnelRunning,
      frpcChanged: plan.frpcChanged,
      gateChanged: plan.gateChanged
    });
    sendJson(res, 200, {
      ok: true,
      updatedVersion: v.pkgVer,
      filesCopied: result.copied,
      skippedRuntime: result.skipped.length,
      unchangedFiles: result.unchanged.length,
      frpcChanged: plan.frpcChanged,
      gateChanged: plan.gateChanged,
      ...v.sameVersion ? { sameVersion: true } : {},
      ...warnings.length ? { warning: warnings.join(";") } : {},
      ...after.tunnelRestarting ? { tunnelRestarting: true } : {},
      ...after.tunnelRestartError ? { tunnelRestartError: after.tunnelRestartError } : {},
      ...after.gateRestarting ? { gateRestarting: true } : {},
      ...after.gateRestartError ? { gateRestartError: after.gateRestartError } : {},
      applyAction: after.action,
      restartRequired: true
    });
  } catch (e) {
    if (stoppedForUpdate) restoreTunnelAfterFailedUpdate();
    fail(500, { ok: false, error: "\u5BFC\u5165\u66F4\u65B0\u5931\u8D25:" + (e && e.message || String(e)) });
  } finally {
    updateApplying = false;
  }
};
var ticketExportDiag = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if ((req.method || "GET") !== "GET") {
    sendJson(res, 405, { ok: false, error: "GET only" });
    return;
  }
  if (!apiAuthorized(req)) {
    sendJson(res, 401, { ok: false, error: "\u672A\u6388\u6743:\u8BF7\u901A\u8FC7\u9762\u677F\u8BBF\u95EE" });
    return;
  }
  const dirParam = String(url.searchParams.get("dir") || "").trim();
  const withText = url.searchParams.get("withText") === "1";
  let targetDir = exportDir();
  if (dirParam) {
    let resolved = "";
    try {
      resolved = path10.resolve(dirParam);
    } catch (e) {
      resolved = "";
    }
    let okDir = false;
    try {
      okDir = !!resolved && existsSync7(resolved) && statSync3(resolved).isDirectory();
    } catch {
      okDir = false;
    }
    if (!okDir) {
      sendJson(res, 400, { ok: false, error: "\u76EE\u5F55\u4E0D\u5B58\u5728\u6216\u4E0D\u662F\u6587\u4EF6\u5939: " + (resolved || dirParam) });
      return;
    }
    targetDir = resolved;
  }
  const st = readState();
  const sec = readSecrets();
  const pad = (n) => String(n).padStart(2, "0");
  const now = /* @__PURE__ */ new Date();
  const y = now.getFullYear();
  const mo = pad(now.getMonth() + 1);
  const dd = pad(now.getDate());
  const hh = pad(now.getHours());
  const mi = pad(now.getMinutes());
  const ss = pad(now.getSeconds());
  const parts = [];
  parts.push("DSH \u8FDC\u7A0B\u52A9\u624B \xB7 \u8BCA\u65AD\u65E5\u5FD7\u5BFC\u51FA");
  parts.push("\u5BFC\u51FA\u65F6\u95F4: " + y + "-" + mo + "-" + dd + " " + hh + ":" + mi + ":" + ss);
  parts.push("\u63D2\u4EF6\u7248\u672C: " + VERSION);
  for (const line of hostVersionLines()) parts.push(line);
  parts.push("\u8FDE\u63A5\u6A21\u5F0F: " + String(sec.server_mode || "unknown"));
  parts.push("\u95F8\u673A: running=" + !!st.fwd_pid + " port=" + (Number(st.fwd_port) || 3080) + " remotePort=" + (Number(st.remote_port) || 0) + " tunnelOk=" + (st.tunnel_ok === true) + " dshPort=" + (Number(st.dsh_port) || 0));
  if (st.last_error) parts.push("\u6700\u8FD1\u9519\u8BEF: " + diagRedact(String(st.last_error)));
  parts.push("");
  const fmtSec = (s) => {
    const n = Number(s);
    if (!n) return "-";
    try {
      return new Date(n * 1e3).toLocaleString("sv-SE");
    } catch {
      return String(s);
    }
  };
  const readJsonFile = (file) => {
    try {
      const v = JSON.parse(readFileSync9(file, "utf8"));
      return v;
    } catch {
      return null;
    }
  };
  try {
    parts.push("---- \u7CFB\u7EDF\u4FE1\u606F ----");
    parts.push("\u4E3B\u673A\u540D: " + (os4.hostname() || "-"));
    parts.push("\u7CFB\u7EDF: " + os4.type() + " " + os4.release() + " (" + os4.arch() + ")");
    const cpus = os4.cpus() || [];
    parts.push("CPU: " + (cpus[0] && cpus[0].model || "-") + " \xD7" + cpus.length);
    parts.push("\u5185\u5B58: \u53EF\u7528 " + Math.round(os4.freemem() / 1048576) + " MB / \u5171 " + Math.round(os4.totalmem() / 1048576) + " MB");
    parts.push("\u5F00\u673A\u65F6\u957F: " + Math.round(os4.uptime() / 3600) + " \u5C0F\u65F6");
    parts.push("\u63D2\u4EF6\u8FD0\u884C\u65F6: Node " + process.version);
    if (Number(st.watchdog_last_respawn) > 0) parts.push("\u770B\u95E8\u72D7\u6700\u8FD1\u91CD\u62C9: " + fmtSec(st.watchdog_last_respawn));
    if (Number(st.tunnel_ts) > 0) parts.push("\u96A7\u9053\u72B6\u6001\u66F4\u65B0: " + fmtSec(st.tunnel_ts));
    if (st.push_enabled !== void 0) {
      parts.push("\u624B\u673A\u63A8\u9001: \u603B\u5F00\u5173" + (st.push_enabled ? "\u5F00" : "\u5173") + "\uFF1B\u7CFB\u7EDF\u4E8B\u4EF6\u63A8\u9001" + (st.push_system ? "\u5F00" : "\u5173"));
    }
    if (Number(st.elevated_leftovers) > 0) parts.push("\u63D0\u6743\u6B8B\u7559\u8FDB\u7A0B: " + st.elevated_leftovers + "\uFF08\u4E0B\u6B21\u542F\u52A8\u4F1A\u5F39 UAC \u6E05\u7406\uFF09");
    if (Number(st.gate_kick_seq) > 0) {
      parts.push("\u95F8\u673A\u8E22\u51FA\u5E8F\u53F7: " + st.gate_kick_seq + (st.gate_kicked_devs ? "\uFF08" + diagRedact(String(st.gate_kicked_devs)) + "\uFF09" : ""));
    }
    parts.push("");
  } catch {
  }
  try {
    const fwdPort = Number(st.fwd_port) || 3080;
    const remotePort = Number(st.remote_port) || 0;
    const binding = dshBindingInfo();
    const dshPort = binding.port;
    const probeTcp = (host, port, timeoutMs) => new Promise((resolve) => {
      let done = false;
      const t0 = Date.now();
      const sock = net2.connect({ host, port });
      const fin = (r) => {
        if (done) return;
        done = true;
        try {
          sock.destroy();
        } catch {
        }
        resolve(r + "\uFF08" + (Date.now() - t0) + "ms\uFF09");
      };
      sock.setTimeout(timeoutMs);
      sock.on("connect", () => fin("\u53EF\u8FBE"));
      sock.on("timeout", () => fin("\u8D85\u65F6\uFF08" + timeoutMs + "ms \u65E0\u54CD\u5E94\uFF09"));
      sock.on("error", (e) => fin("\u5931\u8D25\uFF08" + (e && e.code || e && e.message || "error") + "\uFF09"));
    });
    const probeHttp = async (url2, timeoutMs) => {
      const t0 = Date.now();
      try {
        const r = await fetch(url2, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
        try {
          if (r.body) await r.body.cancel();
        } catch {
        }
        return "HTTP " + r.status + "\uFF08" + (Date.now() - t0) + "ms\uFF09";
      } catch (e) {
        const code = e && e.cause && e.cause.code || e && e.code || "";
        const msg = (e && e.name) === "TimeoutError" ? "\u8D85\u65F6\uFF08" + timeoutMs + "ms \u65E0\u54CD\u5E94\uFF09" : code || e && e.message || "\u5931\u8D25";
        return "\u5931\u8D25\uFF08" + msg + "\uFF0C" + (Date.now() - t0) + "ms\uFF09";
      }
    };
    parts.push("---- \u8FDE\u901A\u6027\u63A2\u6D4B ----");
    const probes = [
      probeTcp("127.0.0.1", fwdPort, 1500).then((r) => "\u672C\u673A\u95F8\u673A\u7AEF\u53E3 " + fwdPort + ": " + r),
      binding.pinned && Number.isInteger(dshPort) && dshPort > 0 && dshPort <= 65535 ? probeTcp("127.0.0.1", dshPort, 2e3).then((r) => "\u5BBF\u4E3B\u4E0A\u62A5\u7684 DSH \u7AEF\u53E3 " + dshPort + "\uFF08TCP \u76F4\u8FDE\uFF09: " + r) : Promise.resolve("\u5BBF\u4E3B\u672A\u4E0A\u62A5 DSH \u7AEF\u53E3\uFF0C\u672A\u505A TCP \u76F4\u8FDE\u6D4B\u8BD5"),
      remotePort > 0 ? probeHttp("https://remote.ymzcc.com/p/" + remotePort + "/", 6e3).then((r) => "\u516C\u7F51\u5165\u53E3 /p/" + remotePort + "/: " + r) : Promise.resolve("\u516C\u7F51\u5165\u53E3: \u672A\u5206\u914D\u516C\u7F51\u7AEF\u53E3"),
      probeHttp(OFFICIAL_API_BASE + "/api/health", 6e3).then((r) => "\u5B98\u65B9\u670D\u52A1\u5668 /api/health: " + r)
    ];
    const results = await Promise.all(probes);
    for (const line of results) parts.push(diagRedact(line));
    parts.push("");
  } catch {
  }
  try {
    const evs = readJsonFile(EVENTS_PATH);
    const rows = Array.isArray(evs) ? evs.slice(-24) : [];
    parts.push("---- \u95F8\u673A\u4E8B\u4EF6\uFF08\u6700\u8FD1 " + rows.length + (Array.isArray(evs) ? "/" + evs.length : "") + " \u6761\uFF09----");
    if (!rows.length) parts.push("\uFF08\u65E0\u4E8B\u4EF6\u8BB0\u5F55\uFF09");
    for (const ev of rows) {
      if (!ev || typeof ev !== "object") continue;
      parts.push(fmtSec(ev.t) + "  [" + String(ev.typ || "?").slice(0, 20) + "]  " + diagRedact(String(ev.msg || "")));
    }
    parts.push("");
  } catch {
  }
  try {
    const sess = readJsonFile(SESSIONS_PATH);
    const rows = Array.isArray(sess) ? sess : [];
    parts.push("---- \u4F1A\u8BDD\u8BB0\u5F55\uFF08" + rows.length + " \u6761\uFF09----");
    if (!rows.length) parts.push("\uFF08\u5F53\u524D\u65E0\u5728\u7EBF\u4F1A\u8BDD\uFF09");
    for (const s of rows.slice(-10)) {
      if (!s || typeof s !== "object") continue;
      parts.push(fmtSec(s.ts || s.since) + "  " + diagRedact(String(s.name || s.devid || s.dev || "?")).slice(0, 60) + "  IP " + diagRedact(String(s.ip || "-")));
    }
    parts.push("");
  } catch {
  }
  try {
    const bl = readJsonFile(BLACKLIST_PATH);
    const rows = Array.isArray(bl) ? bl : [];
    parts.push("---- IP \u9ED1\u540D\u5355\uFF08" + rows.length + " \u6761\uFF09----");
    for (const b of rows.slice(-10)) {
      if (!b || typeof b !== "object") continue;
      parts.push(diagRedact(String(b.ip || "?")) + "  " + diagRedact(String(b.reason || "")).slice(0, 80) + (b.until ? "  \u81F3 " + fmtSec(b.until) : ""));
    }
    if (!rows.length) parts.push("\uFF08\u7A7A\uFF09");
    parts.push("");
  } catch {
  }
  try {
    const dv = readJsonFile(DEVICES_PATH);
    const rows = Array.isArray(dv) ? dv.filter((x) => x && typeof x === "object") : [];
    parts.push("---- \u914D\u5BF9\u8BBE\u5907\uFF08" + rows.length + " \u53F0\uFF09----");
    if (!rows.length) parts.push("\uFF08\u65E0\uFF0C\u91CD\u65B0\u626B\u7801\u914D\u5BF9\u540E\u51FA\u73B0\uFF09");
    for (const dvc of rows.slice(-10)) {
      parts.push((dvc.name || "\u672A\u547D\u540D") + "  " + String(dvc.kind || "-") + "  \u8FDE\u63A5 " + (Number(dvc.times) || 0) + " \u6B21  \u6700\u8FD1\u6D3B\u8DC3 " + fmtSec(dvc.last_seen) + (dvc.online ? "  [\u5F53\u524D\u5728\u7EBF]" : ""));
    }
    parts.push("");
  } catch {
  }
  try {
    const nt = readJsonFile(path10.join(CORE_DIR, "browserctl_notifications.json"));
    const rows = Array.isArray(nt) ? nt.filter((x) => x && typeof x === "object") : [];
    if (rows.length) {
      parts.push("---- \u63A8\u9001\u901A\u77E5\u5386\u53F2\uFF08\u5171 " + rows.length + " \u6761\uFF0C\u5217\u6700\u8FD1 3 \u6761\uFF09----");
      for (const n of rows.slice(-3)) {
        parts.push(fmtSec(n.t) + "  [" + String(n.kind || "?") + "]  " + diagRedact(String(n.title || "")).slice(0, 60));
      }
      parts.push("");
    }
  } catch {
  }
  let logCount = 0;
  for (const spec of TICKET_DIAG_LOG_SPECS) {
    const r = tailLogText(spec.file, spec.max);
    if (!r.text || !r.text.trim()) continue;
    logCount++;
    parts.push("==================== " + spec.name + (r.truncated ? "\uFF08\u622A\u5C3E\uFF09" : "") + " ====================");
    parts.push(diagRedact(r.text));
    parts.push("");
  }
  if (!logCount) parts.push("\uFF08\u672C\u673A\u6682\u65E0\u53EF\u8BFB\u53D6\u7684\u8FD0\u884C\u65E5\u5FD7:\u95F8\u673A\u53EF\u80FD\u8FD8\u6CA1\u542F\u52A8\u8FC7\uFF09");
  const content = parts.join("\n");
  const baseName = "DSH\u8BCA\u65AD\u65E5\u5FD7-" + y + mo + dd + "-" + hh + mi + ss + ".txt";
  let name2 = baseName;
  for (let i = 2; i <= 9; i++) {
    if (!existsSync7(path10.join(targetDir, name2))) break;
    name2 = baseName.replace(/\.txt$/, "-" + i + ".txt");
  }
  const full = path10.join(targetDir, name2);
  const fileContent = "\uFEFF" + content;
  try {
    writeFileSync2(full, fileContent, "utf8");
  } catch (e) {
    sendJson(res, 500, { ok: false, error: "\u5199\u5165\u5931\u8D25: " + String(e && e.message || e) });
    return;
  }
  const fileBytes = Buffer.byteLength(fileContent);
  sendJson(res, 200, withText ? { ok: true, name: name2, path: full, bytes: fileBytes, content } : { ok: true, name: name2, path: full, bytes: fileBytes });
  return;
};
var ticketReveal = async (req, res, url) => {
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  if ((req.method || "GET") !== "GET") {
    sendJson(res, 405, { ok: false, error: "GET only" });
    return;
  }
  if (!apiAuthorized(req) || csrfBlocked(req)) {
    sendJson(res, 403, { ok: false, error: "\u672A\u6388\u6743:\u8BF7\u901A\u8FC7\u9762\u677F\u8BBF\u95EE" });
    return;
  }
  if (process.platform !== "win32") {
    sendJson(res, 400, { ok: false, error: "\u4EC5\u652F\u6301 Windows" });
    return;
  }
  const p = String(url.searchParams.get("path") || "").trim();
  let resolved = "";
  try {
    resolved = p ? path10.resolve(p) : "";
  } catch {
    resolved = "";
  }
  if (!resolved || !existsSync7(resolved)) {
    sendJson(res, 400, { ok: false, error: "\u6587\u4EF6\u4E0D\u5B58\u5728: " + (resolved || p) });
    return;
  }
  try {
    const child = spawn5("explorer", ["/select," + resolved], { detached: true, stdio: "ignore" });
    child.on("error", () => {
    });
    child.unref();
  } catch (e) {
    sendJson(res, 500, { ok: false, error: "\u6253\u5F00\u5931\u8D25: " + String(e && e.message || e) });
    return;
  }
  sendJson(res, 200, { ok: true });
  return;
};
var ROUTES5 = {
  "/browserctl/api/sysinfo": sysinfo,
  "/browserctl/api/config": config,
  "/browserctl/api/update-check": updateCheck,
  "/browserctl/api/update-apply": updateApply,
  "/browserctl/api/update-apply/status": updateApplyStatus,
  "/browserctl/api/update-import": updateImport,
  "/browserctl/api/hot-reload": hotReload,
  "/browserctl/api/ticket/export-diag": ticketExportDiag,
  "/browserctl/api/ticket/reveal": ticketReveal
};

// src/host/routes/webpair.js
var adminUrl = () => "http://127.0.0.1:" + gatePort() + "/browserctl-gate/webpair/admin";
var isLocalCall2 = (req) => !req.headers["x-real-ip"] && !req.headers["x-forwarded-for"];
var DENY_REMOTE = { ok: false, error: "\u4EC5\u9650\u5728\u8FD9\u53F0\u7535\u8111\u4E0A\u64CD\u4F5C\uFF08\u8FDC\u7A0B\u9762\u677F\u4E0D\u80FD\u4EE3\u70B9\u540C\u610F\uFF09" };
var webpairGet = async (req, res) => {
  if (!isLocalCall2(req)) {
    sendJson(res, 403, DENY_REMOTE);
    return;
  }
  try {
    const r = await fetch(adminUrl(), {
      method: "GET",
      headers: adminHeaders(),
      signal: AbortSignal.timeout(5e3)
    });
    const j = await r.json().catch(() => ({}));
    if (j && j.ok) {
      sendJson(res, 200, j);
      return;
    }
    sendJson(
      res,
      r.status === 200 ? 503 : r.status,
      { ok: false, error: j && j.error || "\u95F8\u673A\u672A\u54CD\u5E94" }
    );
  } catch (e) {
    sendJson(res, 503, { ok: false, error: "\u95F8\u673A\u672A\u8FD0\u884C\u6216\u4E0D\u53EF\u8FBE" });
  }
};
var webpairPost = async (req, res, url) => {
  if (!isLocalCall2(req)) {
    sendJson(res, 403, DENY_REMOTE);
    return;
  }
  let body = {};
  try {
    const raw = (await readRawBody(req)).toString("utf8");
    if (raw) body = JSON.parse(raw);
  } catch {
    body = {};
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) body = {};
  const q = url && url.searchParams || null;
  const action = String(body.action || q && q.get("action") || "");
  if (!["toggle", "approve", "deny", "revoke"].includes(action)) {
    sendJson(res, 400, { ok: false, error: "\u672A\u77E5\u64CD\u4F5C" });
    return;
  }
  if (action === "toggle") {
    if (body.enabled === void 0 && q && q.get("enabled") !== null) {
      body.enabled = q.get("enabled") === "1";
    }
  } else if (!body.uid && q && q.get("uid")) {
    body.uid = String(q.get("uid"));
  }
  try {
    const r = await fetch(adminUrl(), {
      method: "POST",
      headers: { ...adminHeaders(), "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12e3)
    });
    const j = await r.json().catch(() => ({}));
    sendJson(res, r.status, j && typeof j === "object" ? j : { ok: false, error: "\u95F8\u673A\u8FD4\u56DE\u5F02\u5E38" });
  } catch (e) {
    sendJson(res, 503, { ok: false, error: "\u95F8\u673A\u672A\u8FD0\u884C\u6216\u4E0D\u53EF\u8FBE" });
  }
};
var ROUTES6 = {
  "/browserctl/api/webpair": (req, res, url) => req.method === "POST" ? webpairPost(req, res, url) : webpairGet(req, res)
};

// src/host/routes/dsh-restart.js
import { spawn as spawn6 } from "node:child_process";
import { mkdirSync as mkdirSync3, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import os5 from "node:os";
import path11 from "node:path";
var DETACHED_PROCESS = 8;
var CREATE_NEW_PROCESS_GROUP = 512;
var CREATE_BREAKAWAY_FROM_JOB = 16777216;
var CREATE_NO_WINDOW = 134217728;
var WIN_FLAGS = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB | CREATE_NO_WINDOW;
function psSingleQuote(value) {
  return "'" + String(value || "").replace(/'/g, "''") + "'";
}
function dshExecutable() {
  const exe = String(process.execPath || "");
  const base = path11.basename(exe).toLowerCase();
  const lower = exe.toLowerCase();
  if (/dsh next|deepseek harness|dsh-next/.test(base) || /dsh next|deepseek harness/.test(lower)) return exe;
  return "";
}
function buildHelper(ppid, exe) {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "Start-Sleep -Seconds 2",
    "taskkill /PID " + ppid + " /T /F | Out-Null",
    "Start-Sleep -Seconds 2",
    "Start-Process -FilePath " + psSingleQuote(exe) + " -WorkingDirectory " + psSingleQuote(path11.dirname(exe))
  ].join("\r\n");
}
function buildLauncher(helperPath) {
  return [
    "$ErrorActionPreference = 'Stop'",
    "$cmd = " + psSingleQuote('powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + helperPath + '"'),
    "Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd } | Out-Null"
  ].join("\r\n");
}
var dshRestart = async (req, res, url) => {
  if ((req.method || "GET") !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST only" });
    return;
  }
  if (!isLocalCall(req)) {
    sendJson(res, 403, LOCAL_ONLY_DENY);
    return;
  }
  const exe = dshExecutable();
  const ppid = Number(process.ppid) || 0;
  if (!exe || !ppid) {
    sendJson(res, 501, { ok: false, error: "\u4EC5\u652F\u6301\u5728 DSH \u684C\u9762\u7AEF\u5185\u91CD\u542F\uFF08\u5F00\u53D1\u547D\u4EE4\u884C\u73AF\u5883\u8BF7\u624B\u52A8\u91CD\u542F\uFF09" });
    return;
  }
  const tmpDir = path11.join(os5.tmpdir(), "dshremote-restart-" + ppid + "-" + Date.now());
  const helperPath = path11.join(tmpDir, "restart.ps1");
  const launcherPath = path11.join(tmpDir, "launch.ps1");
  try {
    mkdirSync3(tmpDir, { recursive: true });
    writeFileSync3(helperPath, buildHelper(ppid, exe), "utf8");
    writeFileSync3(launcherPath, buildLauncher(helperPath), "utf8");
    const child = spawn6("powershell.exe", [
      "-NoProfile",
      "-WindowStyle",
      "Hidden",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      launcherPath
    ], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      creationflags: WIN_FLAGS
    });
    child.on("error", () => {
    });
    child.unref();
  } catch (e) {
    sendJson(res, 500, { ok: false, error: "\u51C6\u5907\u91CD\u542F DSH \u5931\u8D25:" + String(e && e.message || e) });
    return;
  }
  const cleanup = setTimeout(() => {
    try {
      rmSync3(tmpDir, { recursive: true, force: true });
    } catch {
    }
  }, 5 * 60 * 1e3);
  if (cleanup.unref) cleanup.unref();
  sendJson(res, 200, { ok: true, restarting: true, pid: ppid, exe });
};
var ROUTES7 = {
  "/browserctl/api/dsh-restart": dshRestart
};

// src/host/routes/index.js
var ROUTES8 = {
  ...ROUTES,
  ...ROUTES2,
  ...ROUTES3,
  ...ROUTES4,
  ...ROUTES5,
  ...ROUTES6,
  ...ROUTES7
};

// src/host/selfheal.js
var SELF_HEAL_INTERVAL_MS = 60 * 1e3;
var BOOT_ENSURE_DELAY_MS = 20 * 1e3;
function officialReady() {
  let sec = null;
  try {
    sec = readSecrets();
  } catch {
    return null;
  }
  if (!sec || sec.server_mode !== "official" || !sec.server_token) return null;
  return sec;
}
function busy() {
  return !!(tunnelState.ensureRunning || tunnelState.stopRunning || tunnelState.repairRunning);
}
async function runEnsure() {
  if (busy()) return;
  let settle;
  const gate = new Promise((r) => {
    settle = r;
  });
  tunnelState.ensureRunning = gate;
  try {
    const result = await buildTunnel();
    tunnelState.lastEnsureError = result?.ok === false ? String(result.error || "") : "";
  } catch (error) {
    tunnelState.lastEnsureError = String(error?.message || error);
  } finally {
    if (tunnelState.ensureRunning === gate) tunnelState.ensureRunning = null;
    settle();
  }
}
async function selfHealTick() {
  if (busy() || !officialReady()) return;
  const st = readState();
  if (st.lease_lost !== 1) return;
  if (String(st.tunnel_mode || "active") !== "active") return;
  if (!await portOpen(gatePort())) return;
  const current = readState();
  if (busy() || !officialReady() || current.lease_lost !== 1 || (current.tunnel_mode || "active") !== "active") return;
  const now = Date.now();
  if (now - (tunnelState.lastSelfHealAt || 0) < SELF_HEAL_COOLDOWN_MS) return;
  tunnelState.lastSelfHealAt = now;
  await runEnsure();
}
async function bootEnsureTick() {
  if (!officialReady()) return;
  const st = readState();
  if (!(Number(st.remote_port) > 0)) return;
  if (st.tunnel_ok !== true) return;
  if (await portOpen(gatePort())) return;
  if (Array.isArray(st.elevated_leftovers) && st.elevated_leftovers.length) return;
  if (readState().tunnel_ok !== true || !officialReady()) return;
  await runEnsure();
}
var selfHealTimer = null;
var bootTimer = null;
function stopTunnelSelfHeal() {
  if (selfHealTimer) {
    clearInterval(selfHealTimer);
    selfHealTimer = null;
  }
  if (bootTimer) {
    clearTimeout(bootTimer);
    bootTimer = null;
  }
}
function startTunnelSelfHeal() {
  if (selfHealTimer) return stopTunnelSelfHeal;
  selfHealTimer = setInterval(() => {
    selfHealTick().catch(() => {
    });
  }, SELF_HEAL_INTERVAL_MS);
  if (selfHealTimer.unref) selfHealTimer.unref();
  bootTimer = setTimeout(() => {
    bootEnsureTick().catch(() => {
    });
  }, BOOT_ENSURE_DELAY_MS);
  if (bootTimer.unref) bootTimer.unref();
  return stopTunnelSelfHeal;
}

// src/host/waiting-push.js
import { createHash } from "node:crypto";
var WAITING_PUSH_GRACE_MS = 400;
var WAITING_PUSH_NOTIFY_TIMEOUT_MS = 2e3;
var SID_RE = /^[A-Za-z0-9_-]{1,120}$/;
var TITLE_MAX = 120;
var BODY_MAX = 500;
var LINK_MAX = 200;
var CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g;
function asText(value) {
  if (typeof value === "string") return value;
  if (value === null || value === void 0) return "";
  try {
    return String(value);
  } catch {
    return "";
  }
}
function oneLine(value) {
  return asText(value).replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim();
}
function clip(value, max) {
  const chars = Array.from(asText(value));
  if (chars.length <= max) return chars.join("");
  if (max <= 1) return "\u2026";
  return chars.slice(0, max - 1).join("") + "\u2026";
}
function fingerprint(value) {
  try {
    const text = JSON.stringify(value);
    if (text === void 0) return "";
    return createHash("sha256").update(text).digest("hex");
  } catch {
    return "";
  }
}
function requestTag(key) {
  try {
    return createHash("sha256").update(asText(key)).digest("hex").slice(0, 8);
  } catch {
    return "request";
  }
}
function readSessionTitle(ctx, agent) {
  try {
    if (!agent || !agent.session || typeof ctx.get !== "function") return "";
    const titles = ctx.get("sessionTitle");
    if (!titles || typeof titles.get !== "function") return "";
    return oneLine(titles.get(agent.session)?.title);
  } catch {
    return "";
  }
}
function buildMeta(ctx, event, req) {
  const sid = asText(req?.agent?.id);
  if (!sid) return null;
  let key = "";
  let label = "";
  if (event === "approval/request") {
    const callId = asText(req?.callId);
    if (callId) {
      key = JSON.stringify(["approval", sid, "call", callId]);
    } else {
      const fp = fingerprint([req?.toolName, req?.reason, req?.displayReason]);
      if (!fp) return null;
      key = JSON.stringify(["approval", sid, "fp", fp.slice(0, 24)]);
    }
    label = "\u5BA1\u6279";
  } else if (event === "user-questions/request") {
    const callId = asText(req?.wait?.callId);
    const timeoutId = asText(req?.timeout?.id);
    if (callId) {
      key = JSON.stringify(["user-questions", sid, "call", callId]);
    } else if (timeoutId) {
      key = JSON.stringify(["user-questions", sid, "timeout", timeoutId]);
    } else {
      const fp = fingerprint(req?.questions);
      if (!fp) return null;
      key = JSON.stringify(["user-questions", sid, "fp", fp.slice(0, 24)]);
    }
    label = "\u56DE\u7B54";
  } else {
    return null;
  }
  return { event, sid, key, label, title: readSessionTitle(ctx, req.agent) };
}
function notificationText(meta) {
  const prefix = `\u9700\u8981\u4F60${meta.label} \xB7 `;
  const tag = requestTag(meta.key);
  const suffix = ` \xB7 #${tag}`;
  const budget = Math.max(1, TITLE_MAX - Array.from(prefix).length - Array.from(suffix).length);
  const title = prefix + clip(oneLine(meta.title) || "\u672A\u547D\u540D\u4F1A\u8BDD", budget) + suffix;
  const body = clip(`\u5F53\u524D\u4F1A\u8BDD\u6B63\u5728\u7B49\u5F85\u4F60\u7684${meta.label}\u3002\u8BF7\u6253\u5F00 DSH \u5728\u5BF9\u5E94\u4F1A\u8BDD\u4E2D\u5904\u7406\uFF1B\u672C\u63D0\u9192\u4E0D\u4F1A\u4EE3\u4F60\u64CD\u4F5C\u3002`, BODY_MAX);
  return { title, body };
}
function normalizePrefix(value) {
  let text = asText(value).trim();
  if (!text) return "";
  if (!text.startsWith("/")) text = "/" + text;
  return text.replace(/\/+$/, "");
}
function installWaitingPush(ctx, options = {}) {
  let stopped = false;
  let missingGatewayLogged = false;
  const groups = /* @__PURE__ */ new Map();
  const records = /* @__PURE__ */ new Set();
  const fetches = /* @__PURE__ */ new Set();
  const disposers = [];
  const graceMs = options.graceMs === void 0 ? WAITING_PUSH_GRACE_MS : Math.max(0, Number(options.graceMs) || 0);
  const notifyTimeoutMs = options.notifyTimeoutMs === void 0 ? WAITING_PUSH_NOTIFY_TIMEOUT_MS : Math.max(1, Number(options.notifyTimeoutMs) || 1);
  const fetchImpl = typeof options.fetchImpl === "function" ? options.fetchImpl : typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null;
  const resolveGatePort = typeof options.gatePort === "function" ? options.gatePort : gatePort;
  const resolveGatePrefix = typeof options.gatePrefix === "function" ? options.gatePrefix : () => options.gatePrefix === void 0 ? GATE_PFX : options.gatePrefix;
  const resolveAdminHeaders = typeof options.adminHeaders === "function" ? options.adminHeaders : adminHeaders;
  const logger = ctx && ctx.logger;
  function debug(message) {
    try {
      if (logger && typeof logger.debug === "function") logger.debug("dshremote: waiting push: " + message);
    } catch {
    }
  }
  function finishRecord(record) {
    if (!record || record.done) return;
    record.done = true;
    try {
      if (record.timer) clearTimeout(record.timer);
    } catch {
    }
    try {
      if (record.abortHandler && record.signal && typeof record.signal.removeEventListener === "function") {
        record.signal.removeEventListener("abort", record.abortHandler);
      }
    } catch {
    }
    try {
      records.delete(record);
    } catch {
    }
    try {
      const group = record.group;
      if (group) {
        group.active -= 1;
        if (group.active <= 0 && groups.get(record.key) === group) groups.delete(record.key);
      }
    } catch {
    }
    record.group = null;
    record.signal = null;
    record.abortHandler = null;
    record.timer = null;
  }
  function stop2() {
    if (stopped) return;
    stopped = true;
    for (const record of [...records]) finishRecord(record);
    groups.clear();
    for (const off of disposers.splice(0)) {
      try {
        if (typeof off === "function") off();
      } catch {
      }
    }
    for (const job of fetches) {
      try {
        clearTimeout(job.timeout);
      } catch {
      }
      try {
        job.controller.abort();
      } catch {
      }
    }
    fetches.clear();
  }
  function gateway() {
    try {
      if (!ctx || typeof ctx.get !== "function") return void 0;
      return ctx.get("typertGateway");
    } catch {
      return void 0;
    }
  }
  function pendingEvidence(record) {
    const gw = gateway();
    if (!gw || typeof gw.getPendingRemoteEvents !== "function") {
      if (!missingGatewayLogged) {
        missingGatewayLogged = true;
        debug("typertGateway.getPendingRemoteEvents \u4E0D\u53EF\u7528\uFF0C\u4FDD\u6301\u9759\u9ED8");
      }
      return false;
    }
    let pending;
    try {
      pending = gw.getPendingRemoteEvents();
    } catch {
      return false;
    }
    if (!Array.isArray(pending)) return false;
    try {
      return pending.some((item) => item && item.event === record.event && item.agentId === record.sid);
    } catch {
      return false;
    }
  }
  async function sendPush(meta) {
    if (stopped) return;
    let job = null;
    try {
      if (typeof fetchImpl !== "function") return;
      const port = Number(resolveGatePort());
      if (!Number.isInteger(port) || port < 1 || port > 65535) return;
      const prefix = normalizePrefix(resolveGatePrefix());
      const url = new URL("http://127.0.0.1:" + String(port) + prefix + "/notify");
      let headers = {};
      try {
        const admin = resolveAdminHeaders();
        if (admin && typeof admin === "object") headers = { ...admin };
      } catch {
      }
      const { title, body } = notificationText(meta);
      url.searchParams.set("title", clip(title, TITLE_MAX));
      url.searchParams.set("body", clip(body, BODY_MAX));
      url.searchParams.set("kind", "need_input");
      if (SID_RE.test(meta.sid)) {
        const link2 = "dshsession:" + meta.sid;
        if (link2.length <= LINK_MAX) url.searchParams.set("link", link2);
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => {
        try {
          controller.abort();
        } catch {
        }
      }, notifyTimeoutMs);
      if (timeout && typeof timeout.unref === "function") timeout.unref();
      job = { controller, timeout };
      fetches.add(job);
      const response = await fetchImpl(url.href, {
        method: "GET",
        headers,
        signal: controller.signal
      });
      if (response && typeof response.text === "function") {
        try {
          await response.text();
        } catch {
        }
      }
    } catch {
    } finally {
      if (job) {
        try {
          clearTimeout(job.timeout);
        } catch {
        }
        fetches.delete(job);
      }
    }
  }
  function maybeNotify(record) {
    if (stopped || record.done) return;
    const group = record.group;
    if (!group || group.notified) return;
    if (record.signal && record.signal.aborted) return;
    if (!pendingEvidence(record)) return;
    if (stopped || record.done || record.group !== group) return;
    if (record.signal && record.signal.aborted) return;
    group.notified = true;
    void sendPush(record.meta);
  }
  function observe(event, req, pending) {
    if (stopped) return;
    let meta;
    try {
      meta = buildMeta(ctx, event, req);
    } catch {
      return;
    }
    if (!meta) return;
    let group = groups.get(meta.key);
    if (!group) {
      group = { active: 0, notified: false };
      groups.set(meta.key, group);
    }
    group.active += 1;
    const signal = req && req.signal;
    const record = {
      group,
      key: meta.key,
      meta,
      event,
      sid: meta.sid,
      signal: signal || null,
      abortHandler: null,
      timer: null,
      done: false
    };
    records.add(record);
    const cleanup = () => finishRecord(record);
    try {
      Promise.resolve(pending).then(cleanup, cleanup);
      if (signal && typeof signal.addEventListener === "function") {
        if (signal.aborted) {
          cleanup();
          return;
        }
        record.abortHandler = cleanup;
        signal.addEventListener("abort", cleanup, { once: true });
      }
      if (stopped || record.done) {
        cleanup();
        return;
      }
      const timer = setTimeout(() => {
        record.timer = null;
        maybeNotify(record);
      }, graceMs);
      if (timer && typeof timer.unref === "function") timer.unref();
      record.timer = timer;
    } catch {
      cleanup();
    }
  }
  function onApproval(req, next) {
    const pending = next();
    try {
      observe("approval/request", req, pending);
    } catch {
    }
    return pending;
  }
  function onQuestions(req, next) {
    const pending = next();
    try {
      observe("user-questions/request", req, pending);
    } catch {
    }
    return pending;
  }
  try {
    if (!ctx || typeof ctx.on !== "function") return stop2;
    const offApproval = ctx.on("approval/request", onApproval, { prepend: true });
    if (typeof offApproval === "function") disposers.push(offApproval);
    const offQuestions = ctx.on("user-questions/request", onQuestions, { prepend: true });
    if (typeof offQuestions === "function") disposers.push(offQuestions);
    if (typeof ctx.effect === "function") {
      try {
        ctx.effect(() => () => stop2(), "dshremote: waiting push");
      } catch {
        stop2();
        return stop2;
      }
    }
  } catch {
    stop2();
  }
  return stop2;
}

// src/index.js
var inject = ["webServer"];
function apply(ctx, config2 = {}) {
  let prevHostPid = 0;
  let prevFwdPid = 0;
  try {
    const prev = readState();
    prevHostPid = Number(prev.dsh_host_pid) || 0;
    prevFwdPid = Number(prev.fwd_pid) || 0;
  } catch {
  }
  try {
    writeStateFields({ dsh_host_pid: process.pid });
  } catch {
  }
  if (prevHostPid && prevHostPid !== process.pid && prevFwdPid && pidAlive(prevFwdPid)) {
    setTimeout(() => {
      try {
        fetch("http://127.0.0.1:" + gatePort() + "/browserctl-gate/gate-restart", {
          method: "POST",
          headers: adminHeaders(),
          signal: AbortSignal.timeout(4e3)
        }).catch(() => {
        });
      } catch {
      }
    }, 1500);
  }
  rememberWebServer(ctx.webServer);
  rememberHostContext(ctx);
  ctx.effect(() => ctx.webServer.register({
    kind: "prefix",
    path: "/browserctl/api",
    // 内核 prefix 匹配自动补 '/',带尾斜杠会变成双斜杠永不匹配
    handler: async (req, res) => {
      const url = new URL(req.url || "/", "http://dsh.invalid");
      if (!apiAuthorized(req)) {
        sendJson(res, 401, { ok: false, error: "\u672A\u6388\u6743:\u8BF7\u901A\u8FC7\u9762\u677F\u8BBF\u95EE(\u7F3A\u5C11\u6709\u6548\u4F1A\u8BDD)" });
        return;
      }
      const route = url.pathname.replace(/\/+$/, "") || url.pathname;
      if (CSRF_PROTECTED.has(route) && csrfBlocked(req)) {
        sendJson(res, 403, { ok: false, error: "\u8DE8\u7AD9\u8BF7\u6C42\u88AB\u62D2\u7EDD:\u72B6\u6001\u53D8\u66F4\u4EC5\u63A5\u53D7\u540C\u6E90\u8C03\u7528" });
        return;
      }
      const routeHandler = ROUTES8[route];
      if (routeHandler) {
        await routeHandler(req, res, url);
        return;
      }
      sendJson(res, 404, { error: "unknown route" });
    }
  }), "dshremote: routes");
  ctx.effect(() => ctx.webServer.register({
    kind: "prefix",
    path: "/browserctl-gate",
    handler: async (req, res) => {
      const url = new URL(req.url || "/", "http://dsh.invalid");
      const gPath = url.pathname.slice(GATE_PFX.length);
      const gMethod = String(req.method || "GET").toUpperCase();
      const gWrite = gMethod !== "GET" && gMethod !== "HEAD" || GATE_WRITE_PATHS.some((w) => gPath === w || gPath.startsWith(w + "/"));
      if (gWrite && csrfBlocked(req)) {
        sendJson(res, 403, { ok: false, error: "\u8DE8\u7AD9\u8BF7\u6C42\u88AB\u62D2\u7EDD:\u72B6\u6001\u53D8\u66F4\u4EC5\u63A5\u53D7\u540C\u6E90\u8C03\u7528" });
        return;
      }
      if (!apiAuthorized(req)) {
        sendJson(res, 401, { ok: false, error: "\u672A\u6388\u6743:\u8BF7\u901A\u8FC7\u9762\u677F\u8BBF\u95EE(\u7F3A\u5C11\u6709\u6548\u4F1A\u8BDD)" });
        return;
      }
      const chunks = [];
      let bodyTotal = 0;
      let bodyTooLarge = false;
      try {
        for await (const c of req) {
          bodyTotal += c.length;
          if (bodyTotal > 2 * 1024 * 1024) {
            bodyTooLarge = true;
            break;
          }
          chunks.push(c);
        }
      } catch {
      }
      if (bodyTooLarge) {
        sendJson(res, 413, { ok: false, error: "\u8BF7\u6C42\u4F53\u8D85\u8FC7 2MB \u4E0A\u9650" });
        return;
      }
      const body = Buffer.concat(chunks);
      const isLocalCall3 = !req.headers["x-real-ip"] && !req.headers["x-forwarded-for"];
      let upstream;
      try {
        upstream = await fetch("http://127.0.0.1:" + gatePort() + url.pathname + url.search, {
          method: req.method || "GET",
          headers: {
            "content-type": req.headers["content-type"] || "application/json",
            cookie: req.headers["cookie"] || "",
            ...isLocalCall3 ? adminHeaders() : {}
          },
          body: body.length ? body : void 0,
          signal: AbortSignal.timeout(1e4)
        });
      } catch (e) {
        sendJson(res, 502, { ok: false, error: "\u95F8\u673A\u4E0D\u53EF\u8FBE(\u672A\u542F\u52A8?)" });
        return;
      }
      const text = await upstream.text();
      const headers = { "cache-control": "no-store" };
      const ct = upstream.headers.get("content-type");
      if (ct) headers["content-type"] = ct;
      const setCookies = upstream.headers.getSetCookie ? upstream.headers.getSetCookie() : [];
      if (setCookies.length) headers["set-cookie"] = setCookies;
      res.writeHead(upstream.status, headers);
      res.end(text);
    }
  }), "dshremote: gate proxy");
  ctx.effect(() => {
    let timer = null;
    let interval = null;
    let stopped = false;
    const push = async () => {
      if (stopped) return;
      try {
        const body = JSON.stringify(versionsPayload(VERSION));
        try {
          await fetch("http://127.0.0.1:" + gatePort() + GATE_PFX + "/versions", {
            method: "POST",
            headers: { "content-type": "application/json", ...adminHeaders() },
            body,
            signal: AbortSignal.timeout(5e3)
          });
        } catch {
        }
        try {
          const sec = readSecrets();
          if (sec.server_mode === "official" && sec.server_token) {
            await fetch(OFFICIAL_API_BASE + "/api/client/versions", {
              method: "POST",
              headers: { "content-type": "application/json", authorization: "Bearer " + sec.server_token },
              body,
              signal: AbortSignal.timeout(8e3)
            });
          }
        } catch {
        }
      } catch {
      }
    };
    try {
      timer = setTimeout(() => {
        void push();
        interval = setInterval(push, 6 * 3600 * 1e3);
        if (interval && interval.unref) interval.unref();
      }, 8e3);
      if (timer.unref) timer.unref();
    } catch {
    }
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (interval) clearInterval(interval);
    };
  }, "dshremote: client versions telemetry");
  ctx.effect(() => startTunnelSelfHeal(), "dshremote: tunnel self-heal");
  if (process.platform === "win32") {
    ctx.effect(() => {
      const script = path12.join(CORE_DIR, "win_push.py");
      if (!existsSync8(script)) return void 0;
      const py = resolvePython();
      if (py.missing) {
        ctx.logger.warn("dshremote: \u672A\u627E\u5230 Python,\u8DF3\u8FC7 Windows \u63A8\u9001\u9A7B\u7559(\u96A7\u9053\u529F\u80FD\u4E0D\u53D7\u5F71\u54CD)");
        return void 0;
      }
      try {
        const child = spawn7(py.cmd, [...py.pre, script], {
          cwd: CORE_DIR,
          env: { ...process.env, BC_FWD_PORT: String(gatePort()) },
          stdio: "ignore",
          windowsHide: true
          // 防 CMD 窗口弹出(win_push 是控制台程序,不隐藏会闪黑框)
        });
        child.on("error", () => {
        });
        return () => {
          try {
            child.kill();
          } catch {
          }
        };
      } catch {
        return void 0;
      }
    }, "dshremote: win push");
  }
  ctx.effect(() => {
    let timer = null;
    try {
      const sec = readSecrets();
      const st = readState();
      const ready = sec.server_mode === "official" && sec.server_token || Number(sec.frp_remote_port) > 0 || Number(st.remote_port) > 0;
      if (!ready) return void 0;
      timer = setTimeout(() => {
        if (tunnelState.ensureRunning) return;
        tunnelState.ensureRunning = (async () => {
          try {
            for (let attempt = 1; attempt <= 10; attempt++) {
              try {
                const r = await buildTunnel();
                if (r && r.forwarder) {
                  ctx.logger.info("dshremote: \u81EA\u52A8\u5EFA\u96A7\u9053\u6210\u529F(\u7B2C %d \u6B21\u5C1D\u8BD5,forwarder=%s)", attempt, r.forwarder);
                  return r;
                }
                ctx.logger.warn("dshremote: \u81EA\u52A8\u5EFA\u96A7\u9053 forwarder \u672A\u5C31\u7EEA(\u7B2C %d \u6B21\u5C1D\u8BD5)", attempt);
              } catch (e) {
                ctx.logger.warn("dshremote: \u81EA\u52A8\u5EFA\u96A7\u9053\u5931\u8D25(\u7B2C %d \u6B21\u5C1D\u8BD5):%s", attempt, String(e && e.message || e));
              }
              if (attempt < 10) await new Promise((res) => setTimeout(res, 5e3));
            }
          } catch (e) {
            ctx.logger.error("dshremote: \u542F\u52A8\u81EA\u52A8\u5EFA\u96A7\u9053\u5F02\u5E38:", e);
          } finally {
            tunnelState.ensureRunning = null;
          }
        })();
      }, 4e3);
    } catch (e) {
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, "dshremote: auto-start tunnel on DSH launch");
  ctx.effect(() => {
    return () => {
      try {
        const py = resolvePython();
        if (py.missing) return;
        const guard = [
          "import json, os, subprocess, sys, time",
          "pid = " + Number(process.pid),
          "state_path = " + JSON.stringify(String(STATE_PATH)),
          "time.sleep(30)",
          "alive = False",
          "try:",
          '    if os.name == "nt":',
          '        out = subprocess.run(["tasklist", "/FI", "PID eq %d" % pid], capture_output=True, text=True, timeout=20).stdout',
          '        alive = (str(pid) in (out or ""))',
          "    else:",
          "        os.kill(pid, 0)",
          "        alive = True",
          "except Exception:",
          "    alive = True   # \u5224\u522B\u4E0D\u4E86 \u2192 \u5B81\u53EF\u6F0F\u505C,\u7EDD\u4E0D\u8BEF\u6740",
          "try:",
          '    with open(state_path, encoding="utf-8") as f:',
          "        st = json.load(f)",
          '    if int(st.get("dsh_host_pid") or 0) not in (0, pid):',
          "        sys.exit(0)   # \u65B0 DSH \u5B9E\u4F8B\u5DF2\u63A5\u7BA1,\u4FDD\u7559\u96A7\u9053/frpc",
          "except Exception:",
          "    pass",
          "if alive:",
          "    sys.exit(0)",
          "subprocess.Popen([sys.executable, " + JSON.stringify(String(SCRIPT_PATH)) + ', "stop"],',
          "    cwd=" + JSON.stringify(String(path12.dirname(SCRIPT_PATH))) + ",",
          '    creationflags=(0x00000008 | 0x00000200 | 0x01000000 | 0x08000000) if os.name == "nt" else 0)'
        ].join("\n");
        const stopper = spawn7(py.cmd, [...py.pre, "-c", guard], {
          cwd: path12.dirname(SCRIPT_PATH),
          stdio: "ignore",
          detached: true,
          windowsHide: true,
          // DETACHED | NEW_PROCESS_GROUP | BREAKAWAY | NO_WINDOW:guard 必须能活过
          // host 进程死亡(真退出时它要在 12s 后替我们收尾)
          creationflags: process.platform === "win32" ? 8 | 512 | 16777216 | 134217728 : 0
        });
        stopper.on("error", () => {
        });
        stopper.unref();
      } catch (e) {
      }
    };
  }, "dshremote: release tunnel on DSH exit");
  installWaitingPush(ctx);
  ctx.logger.info("dshremote: host half ready");
}
export {
  PY_NOT_FOUND,
  apply,
  coreNotFoundError,
  decodeLogBuffer,
  decodeLogLine,
  diagRedact,
  inject,
  name,
  resolveCoreRoot,
  resolvePython,
  tailLogText,
  tryReuseLease,
  tunnelReady
};

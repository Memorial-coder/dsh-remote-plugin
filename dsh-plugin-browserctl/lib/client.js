var module = { exports: {} }; var exports = module.exports;
window.__ModuleLoader__.load({ id: "dsh-plugin-browserctl", factory: (require) => {
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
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
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// node_modules/qrcode/lib/can-promise.js
var require_can_promise = __commonJS({
  "node_modules/qrcode/lib/can-promise.js"(exports, module2) {
    module2.exports = function() {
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
  "node_modules/qrcode/lib/core/bit-buffer.js"(exports, module2) {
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
    module2.exports = BitBuffer;
  }
});

// node_modules/qrcode/lib/core/bit-matrix.js
var require_bit_matrix = __commonJS({
  "node_modules/qrcode/lib/core/bit-matrix.js"(exports, module2) {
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
    module2.exports = BitMatrix;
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
          let module3 = data.get(row, col);
          if (module3 === lastCol) {
            sameCountCol++;
          } else {
            if (sameCountCol >= 5) points += PenaltyScores.N1 + (sameCountCol - 5);
            lastCol = module3;
            sameCountCol = 1;
          }
          module3 = data.get(col, row);
          if (module3 === lastRow) {
            sameCountRow++;
          } else {
            if (sameCountRow >= 5) points += PenaltyScores.N1 + (sameCountRow - 5);
            lastRow = module3;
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
  "node_modules/qrcode/lib/core/reed-solomon-encoder.js"(exports, module2) {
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
    module2.exports = ReedSolomonEncoder;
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
  "node_modules/qrcode/lib/core/numeric-data.js"(exports, module2) {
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
    module2.exports = NumericData;
  }
});

// node_modules/qrcode/lib/core/alphanumeric-data.js
var require_alphanumeric_data = __commonJS({
  "node_modules/qrcode/lib/core/alphanumeric-data.js"(exports, module2) {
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
    module2.exports = AlphanumericData;
  }
});

// node_modules/qrcode/lib/core/byte-data.js
var require_byte_data = __commonJS({
  "node_modules/qrcode/lib/core/byte-data.js"(exports, module2) {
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
    module2.exports = ByteData;
  }
});

// node_modules/qrcode/lib/core/kanji-data.js
var require_kanji_data = __commonJS({
  "node_modules/qrcode/lib/core/kanji-data.js"(exports, module2) {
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
    module2.exports = KanjiData;
  }
});

// node_modules/dijkstrajs/dijkstra.js
var require_dijkstra = __commonJS({
  "node_modules/dijkstrajs/dijkstra.js"(exports, module2) {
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
          var msg2 = ["Could not find a path from ", s, " to ", d, "."].join("");
          throw new Error(msg2);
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
    if (typeof module2 !== "undefined") {
      module2.exports = dijkstra;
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
      const path = dijkstra.find_path(graph.map, "start", "end");
      const optimizedSegs = [];
      for (let i = 1; i < path.length - 1; i++) {
        optimizedSegs.push(graph.table[path[i]].node);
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
    exports.qrToImageData = function qrToImageData(imgData, qr, opts) {
      const size = qr.modules.size;
      const data = qr.modules.data;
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
      let path = "";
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
            path += newRow ? svgCmd("M", col + margin, 0.5 + row + margin) : svgCmd("m", moveBy, 0);
            moveBy = 0;
            newRow = false;
          }
          if (!(col + 1 < size && data[i + 1])) {
            path += svgCmd("h", lineLength);
            lineLength = 0;
          }
        } else {
          moveBy++;
        }
      }
      return path;
    }
    exports.render = function render(qrData, options, cb) {
      const opts = Utils.getOptions(options);
      const size = qrData.modules.size;
      const data = qrData.modules.data;
      const qrcodesize = size + opts.margin * 2;
      const bg = !opts.color.light.a ? "" : "<path " + getColorAttrib(opts.color.light, "fill") + ' d="M0 0h' + qrcodesize + "v" + qrcodesize + 'H0z"/>';
      const path = "<path " + getColorAttrib(opts.color.dark, "stroke") + ' d="' + qrToPath(data, size, opts.margin) + '"/>';
      const viewBox = 'viewBox="0 0 ' + qrcodesize + " " + qrcodesize + '"';
      const width = !opts.width ? "" : 'width="' + opts.width + '" height="' + opts.width + '" ';
      const svgTag = '<svg xmlns="http://www.w3.org/2000/svg" ' + width + viewBox + ' shape-rendering="crispEdges">' + bg + path + "</svg>\n";
      if (typeof cb === "function") {
        cb(null, svgTag);
      }
      return svgTag;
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

// src/client.jsx
var client_exports = {};
__export(client_exports, {
  __demoPanel: () => __demoPanel,
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(client_exports);
var import_react24 = require("react");
var import_dsh_client_store = require("@deepseek-ai/dsh-client-store");
var import_dsh_client_ui_primitives6 = require("@deepseek-ai/dsh-client-ui-primitives");

// src/client/const.js
var NS = "browserctl";
var IS_TEST = /-test$/.test(NS);
var PANEL_EVT = "bc:panel:" + NS;
var STYLE_ID = NS + "/styles";
var VERSION = true ? "1.1.50" : "dev";
var ABOUT_LINKS = {
  website: "https://remote.ymzcc.com/dsh-remote/",
  github: "https://github.com/Memorial-coder/dsh-remote-plugin",
  app: "https://github.com/Memorial-coder/dsh-remote-plugin/releases/latest",
  qq: "https://qm.qq.com/q/K6RXqOKLAu"
};
var LEGAL_LINKS = {
  terms: "https://remote.ymzcc.com/dsh-remote/docs/terms.html",
  privacy: "https://remote.ymzcc.com/dsh-remote/docs/privacy.html"
};
var PLUGIN_ADD_CMD = "dsh plugin add github:Memorial-coder/dsh-remote-plugin";
var MS_AUTHENTICATOR_URL = "https://www.microsoft.com/zh-cn/security/authenticator/mobile-app";
function lsGet(k) {
  try {
    return window.localStorage.getItem(k) || "";
  } catch (e) {
    return "";
  }
}
function lsSet(k, v) {
  try {
    window.localStorage.setItem(k, v);
  } catch (e) {
  }
}
function versionCodeOf(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(String(v || "").trim());
  if (!m) return 0;
  return Number(m[1]) * 1e4 + Number(m[2]) * 100 + Number(m[3]);
}
var STAR_ASK_KEY = "dsh_star_ask_closed_" + NS;
var MSG_SEEN_KEY = "dsh_msg_seen_" + NS;
function msgSeenTs() {
  const v = parseInt(lsGet(MSG_SEEN_KEY), 10);
  return Number.isFinite(v) ? v : 0;
}
function msgIsSeen(msg2) {
  return (Number(msg2 && msg2.createdAt) || 0) <= msgSeenTs();
}
var MSG_LOCAL_READ_KEY = "dsh_msg_local_read_" + NS;
function msgLocalReadIds() {
  try {
    const a = JSON.parse(lsGet(MSG_LOCAL_READ_KEY) || "[]");
    return new Set(Array.isArray(a) ? a.filter((x) => typeof x === "string" && x) : []);
  } catch (e) {
    return /* @__PURE__ */ new Set();
  }
}
function msgSaveLocalReadIds(set) {
  try {
    lsSet(MSG_LOCAL_READ_KEY, JSON.stringify(Array.from(set).slice(-500)));
  } catch (e) {
  }
}
var DEEPLINK_HASH_KEY = "dshremote-open";
var DEEPLINK_SID_RE = /^[A-Za-z0-9_-]{1,120}$/;
function consumeOpenSessionHash(openSession) {
  try {
    const h = String(typeof location !== "undefined" && location.hash || "");
    if (!h || h.length < DEEPLINK_HASH_KEY.length + 2) return;
    const m = new RegExp("[#&]" + DEEPLINK_HASH_KEY + "=([^&]+)").exec(h);
    if (!m) return;
    const raw = decodeURIComponent(m[1] || "");
    const sid = raw.startsWith("dshsession:") ? raw.slice(11) : raw;
    try {
      history.replaceState(null, "", location.pathname + location.search);
    } catch (e) {
    }
    if (!sid || !DEEPLINK_SID_RE.test(sid)) return;
    const tryOpen = (delay) => setTimeout(() => {
      try {
        openSession(sid);
      } catch (e) {
      }
    }, delay);
    tryOpen(0);
    tryOpen(1500);
  } catch (e) {
  }
}
function panelPathPrefix(pathname) {
  try {
    const p = String(pathname == null ? typeof location !== "undefined" && location.pathname || "" : pathname);
    const m = /^\/(?:p\/[0-9]+|dsh-remote\/p\/[a-z0-9]{8,32})(?=\/|$)/i.exec(p);
    if (!m) return "";
    return m[0].charAt(m[0].length - 1) === "/" ? m[0] : m[0] + "/";
  } catch {
    return "";
  }
}
function apiPrefix() {
  const p = panelPathPrefix();
  return p ? p.slice(0, -1) : "";
}
var API_P = apiPrefix();
function cmpVer3(a, b) {
  const pa = String(a).split(".");
  const pb = String(b).split(".");
  for (let i = 0; i < 3; i++) {
    const x = parseInt(pa[i], 10) || 0;
    const y = parseInt(pb[i], 10) || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
var HOST_VERSION_FIELD_SINCE = "1.1.22";
var HOT_RELOAD_SINCE = "1.1.26";
function hostVersionMismatch(clientVersion, hostVersion) {
  const c = String(clientVersion || "");
  if (!c || c === "dev") return false;
  const h = String(hostVersion || "");
  if (!h) return cmpVer3(c, HOST_VERSION_FIELD_SINCE) >= 0;
  return c !== h;
}

// src/client/styles.js
var css = `
.dshBrowserCtlLauncher {
  flex: none;
  box-sizing: border-box;
  width: calc(100% + 4px);
  height: 42px;
  margin: 4px -2px;
  padding: 0 10px 0 8px;
  gap: 8px;
  justify-content: flex-start;
  overflow: hidden;
  border-radius: 12px;
  white-space: nowrap;
}
.dshBrowserCtlLauncher[data-wide='false'] {
  width: 36px;
  height: 36px;
  margin: 8px 0 10px;
  justify-content: center;
  gap: 0;
  padding: 0;
  border-radius: 50%;
}
.dshBrowserCtlOverlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  pointer-events: auto;
}
.dshBrowserCtlOverlayMask {
  position: absolute;
  inset: 0;
  border: none;
  padding: 0;
  background: var(--dshb-mask);
  cursor: default;
}
.dshBrowserCtlPanel {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(880px, 94vw);
  max-height: min(680px, 90vh);
  box-sizing: border-box;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  overscroll-behavior: contain;
  padding: 18px;
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-2, var(--dshb-bg));
  color: var(--dsw-alias-label-primary, inherit);
  box-shadow: 0 16px 48px rgba(0,0,0,0.4);
}
.dshBrowserCtlHeader {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  row-gap: 6px;
}
.dshBrowserCtlHeader > div {
  flex: 1 1 auto;
  min-width: 0;
}
.dshBrowserCtlHeader h1 {
  margin: 0;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
}
.dshBrowserCtlHeader p {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 17px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
/* \u5934\u90E8\u6536\u7EB3(2026-11-29 \u52A0 GitHub \u6309\u94AE\u540E\u8865):\u6807\u9898/\u526F\u6807\u9898\u8D85\u957F\u4E00\u5F8B\u7701\u7565\u53F7,\u4E0D\u6362\u884C\u3002
   \u5426\u5219\u7A84\u5C4F(\u624B\u673A 94vw)\u65F6\u6807\u9898\u5757\u88AB\u6324\u6210\u4E00\u5217\u7AD6\u5B57,\u5934\u90E8\u6574\u884C\u62D4\u9AD8\u5230 200px+\u3002 */
.dshBrowserCtlHeader h1,
.dshBrowserCtlHeader p {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* \u89E6\u63A7\u70ED\u533A(2026-12-20 \u5BA1\u8BA1 P3-2):\u9875\u5934\u56FE\u6807\u6309\u94AE\u7684\u53EF\u89C1\u9AD8\u5EA6\u6B64\u524D\u53EA\u6709 24-29px,
   \u4F4E\u4E8E\u79FB\u52A8\u7AEF\u5E38\u7528\u7684 40-44px\u3002\u89C6\u89C9\u5B57\u53F7\u4E0D\u53D8,\u53EA\u7528 min-height/min-width \u6269\u547D\u4E2D\u5E26\u3002 */
.dshBrowserCtlHeader button {
  min-height: 36px;
}
.dshBrowserCtlHeader button[aria-label] {
  min-width: 36px;
}
/* \u624B\u673A\u7A84\u5C4F:\u8D26\u53F7\u6309\u94AE\u53EA\u7559\u4EBA\u50CF\u56FE\u6807(\u6587\u6848\u8FDB tooltip/\u70B9\u51FB\u5F39\u7A97),\u7ED9\u53F3\u4FA7\u56FE\u6807\u884C\u817E\u4F4D\u3002
    560px \u6309\u300C\u5185\u5BB9\u5BBD 490 \u2212 \u8D26\u53F7 138 \u2212 \u56FE\u6807\u884C 5\xD728+\u95F4\u8DDD 60\u300D\u4F30\u7B97,\u518D\u7A84\u624D\u6536\u3002 */
@media (max-width: 560px) {
  .dshBrowserCtlHeaderAcct { max-width: none; }
  .dshBrowserCtlHeaderAcctLabel { display: none; }
  /* 2026-12-20 \u5BA1\u8BA1 P2-7:390px \u4E0B\u516D\u4E2A\u56FE\u6807\u6309\u94AE\u628A\u6807\u9898\u6324\u5230\u7EA6 26px \u5BBD\u3002
     \u7A84\u5C4F\u6539\u4E24\u884C:\u6807\u9898\u533A\u72EC\u5360\u6574\u884C(\u53EF\u8BFB),\u52A8\u4F5C\u6309\u94AE\u6362\u5230\u7B2C\u4E8C\u884C;\u4E0D\u9690\u85CF\u4EFB\u4F55\u5165\u53E3,
     GitHub/\u5DE5\u5355/\u901A\u77E5/\u8BBE\u7F6E/\u5173\u95ED/\u8D26\u53F7\u4ECD\u5168\u90E8\u53EF\u8FBE\u3002 */
  .dshBrowserCtlHeader > div {
    flex: 1 1 100%;
    min-width: 160px;
  }
  .dshBrowserCtlHeader h1,
  .dshBrowserCtlHeader p {
    overflow: visible;
    text-overflow: clip;
    white-space: normal;
  }
}
.dshBrowserCtlStatus {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  line-height: 17px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlStatus::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  flex: none;
}
.dshBrowserCtlStatus[data-ok='true'] { color: var(--dsw-alias-state-success-primary, var(--dshb-ok)); }
.dshBrowserCtlStatus[data-ok='true']::before { background: var(--dsw-alias-state-success-primary, var(--dshb-ok)); }
.dshBrowserCtlStatus[data-ok='false'] { color: var(--dsw-alias-state-error-primary, var(--dshb-danger)); }
.dshBrowserCtlStatus[data-ok='false']::before { background: var(--dsw-alias-state-error-primary, var(--dshb-danger)); }
/* \u5F02\u6B65\u64CD\u4F5C(\u542F\u52A8/\u505C\u6B62\u96A7\u9053\u7B49)\u7684\u8F6C\u5708\u52A0\u8F7D\u6307\u793A:\u8DDF\u968F\u5F53\u524D\u6587\u5B57\u989C\u8272,\u653E\u8FDB\u6309\u94AE/\u72B6\u6001\u680F/\u5360\u4F4D\u6846 */
.dshBrowserCtlSpinner {
  display: inline-block;
  width: 13px;
  height: 13px;
  border: 2px solid var(--dshb-toggle);
  border-top-color: currentColor;
  border-radius: 50%;
  animation: dshBrowserCtlSpin .7s linear infinite;
  flex: none;
  vertical-align: -2px;
}
/* \u4E8C\u7EF4\u7801\u5360\u4F4D\u6846\u91CC\u7684\u52A0\u8F7D\u6001:spinner + \u63D0\u793A\u6587\u5B57\u4E00\u884C\u5C45\u4E2D */
.dshBrowserCtlQrLoading {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  font-size: 13px;
  padding: 0 14px;
  text-align: center;
}
/* \u9876\u90E8\u529F\u80FD\u9875\u7B7E:\u8FDE\u63A5 / \u8BBE\u5907 / 2FA / \u9ED1\u540D\u5355 / \u65E5\u5FD7,\u4E00\u6B21\u53EA\u663E\u793A\u4E00\u4E2A\u529F\u80FD\u533A */
.dshBrowserCtlTabs {
  display: flex;
  gap: 4px;
  padding: 3px;
  border: none;
  border-radius: 10px;
  background: transparent;
  overflow-x: auto;
  flex: none;
}
.dshBrowserCtlTab {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 6px 6px;
  border: none;
  /* \u9009\u4E2D/hover \u9AD8\u4EAE\u5706\u89D2\u53E3\u5F84(2026-11-27 \u7528\u6237\u53CD\u9988\u2460):\u5185\u5C42\u5706\u89D2 = \u5916\u5C42\u5BB9\u5668\u5706\u89D2 \u2212 padding\u3002
     Tabs \u5BB9\u5668 radius 10 + padding 3 \u2192 \u5185\u5C42 7px;8px \u4F1A\u5728\u56DB\u89D2\u8D8A\u51FA\u5BB9\u5668\u5706\u89D2\u3002 */
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  font-size: 12.5px;
  line-height: 17px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  box-sizing: border-box;
  min-height: 36px;
  transition: background .15s ease, color .15s ease;
}
.dshBrowserCtlTab:hover {
  background: var(--dsw-alias-bg-layer-2, var(--dshb-seg-on));
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlTab[data-active='true'] {
  background: var(--dsw-alias-bg-layer-3, var(--dshb-seg-on));
  color: var(--dsw-alias-label-primary, inherit);
  box-shadow: 0 1px 3px rgba(0,0,0,0.35);
}
.dshBrowserCtlTab:disabled { opacity: .55; cursor: not-allowed; }
.dshBrowserCtlTabBody {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  /* \u5185\u5BB9\u533A\u72EC\u7ACB\u6EDA\u52A8\uFF1A\u5934\u90E8/\u9875\u7B7E\u9489\u4F4F\uFF0C\u5185\u5BB9\u8D85\u51FA\u9762\u677F\u9AD8\u5EA6\u65F6\u5728\u6B64\u6EDA\u52A8\uFF08\u6BD4\u6574\u5361\u6EDA\u52A8\u66F4\u53EF\u9760\uFF09 */
  flex: 1 1 auto;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}
/* flex \u5217\u7684\u5B50\u5143\u7D20\u9ED8\u8BA4 flex-shrink:1\uFF0C\u5728\u6709\u754C\u9AD8\u5EA6\u91CC\u4F1A\u88AB\u538B\u6241/\u88C1\u5207\u800C\u4E0D\u662F\u6EA2\u51FA\u6EDA\u52A8\u3002
   \u5FC5\u987B\u7981\u6B62\u6536\u7F29\uFF0C\u5B50\u5143\u7D20\u4FDD\u6301\u81EA\u7136\u9AD8\u5EA6\uFF0C\u7531\u5185\u5BB9\u533A\u81EA\u8EAB\u6EDA\u52A8\uFF08\u5B9E\u6D4B\uFF1A\u4E0D\u52A0\u5219\u5361\u7247 body \u88AB\u88C1\uFF09\u3002 */
.dshBrowserCtlTabBody > * {
  flex: 0 0 auto;
}
.dshBrowserCtlQrBox {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  border: none;
  border-radius: 12px;
  background: var(--dshb-qr-bg);
  align-self: center;
}
.dshBrowserCtlQrBox img,
.dshBrowserCtlQrBox svg {
  width: 180px;
  height: 180px;
  display: block;
}
/* \u5361\u7247\u5934\u90E8\u63CF\u8FF0\u6587\u5B57(\u56FE\u4E8C:\u5361\u7247\u4E0B\u65B9\u4E00\u5C0F\u884C\u7070\u8272\u8BF4\u660E) */
.dshBrowserCtlCardDesc {
  margin: 0;
  font-size: 11.5px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
/* \u5361\u7247\u5934\u90E8\u53F3\u4FA7\u72B6\u6001\u6587\u5B57 */
.dshBrowserCtlCardStat {
  margin-left: auto;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}
/* \u8FDB\u884C\u4E2D\u64CD\u4F5C:\u6574\u5361\u534A\u900F\u660E,\u63D0\u793A"\u6B63\u5728\u5904\u7406" */
.dshBrowserCtlCard[data-busy='true'] {
  opacity: 0.65;
  pointer-events: none;
}
.dshBrowserCtlUrlRow {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 7px 10px;
  border: 1px solid var(--dshb-div);
  border-radius: 9px;
  background: transparent;
}
.dshBrowserCtlUrl {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  line-height: 16px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
}
.dshBrowserCtlActions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
}
/* P-07:\u96A7\u9053\u5EFA\u7ACB\u4E2D\u52A8\u4F5C\u6761\u7684\u7B49\u5F85\u63D0\u793A(spinner + \u300C\u6B63\u5728\u542F\u52A8\u300D),\u4E0E\u5176\u5B83\u6309\u94AE\u540C\u4E00\u884C */
.dshBrowserCtlActionWait {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  white-space: nowrap;
}
/* P-05:\u7834\u574F\u6027\u64CD\u4F5C\u4E24\u6BB5\u5F0F\u786E\u8BA4\u7684\u540E\u679C\u8BF4\u660E\u2014\u2014\u5360\u6EE1\u6574\u884C\u3001\u4F4D\u4E8E\u52A8\u4F5C\u6309\u94AE\u4E0A\u65B9,\u7528 warning \u8272 */
.dshBrowserCtlConfirmHint {
  flex: 1 0 100%;
  font-size: 11px;
  line-height: 1.5;
  color: var(--dsw-alias-state-warning-primary, var(--dshb-warn));
}
/* \u52A8\u4F5C\u6761\u5931\u8D25\u539F\u56E0(2026-12-20 P1-7):\u542F\u52A8/\u91CD\u5EFA\u5931\u8D25\u540E\u5FC5\u987B\u5E38\u9A7B\u4E00\u884C\u53EF\u8BFB\u539F\u56E0,
   \u4E0D\u518D\u53EA\u85CF\u5728\u4E8C\u7EF4\u7801\u5360\u4F4D\u6846\u91CC\u3002\u72EC\u5360\u6574\u884C\u3001\u53EF\u6362\u884C\u3001\u4E0D\u6324\u538B\u6309\u94AE\u3002 */
.dshBrowserCtlActionErr {
  flex: 1 0 100%;
  box-sizing: border-box;
  padding: 4px 2px 0;
  font-size: 11.5px;
  line-height: 1.55;
  text-align: left;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-state-error-primary, var(--dshb-danger));
}
/* ---------- \u5E95\u90E8\u300C\u6C42 star\u300D\u6761(2026-11-29 \u7528\u6237\u8981\u6C42) ----------
   \u9762\u677F\u6700\u4E0B\u65B9\u8D34\u5E95\u7684\u4E00\u6761\u7A84\u63D0\u793A:\u6587\u6848\u5C45\u4E2D\u3001\u6574\u884C\u9EC4\u8272\u52A0\u7C97,\u70B9=\u6253\u5F00 GitHub \u4ED3\u5E93;
   \u53F3\u4FA7 \xD7 \u6C38\u4E45\u5173\u95ED\u3002TabBody \u672C\u6765\u5C31\u662F\u72EC\u7ACB\u6EDA\u52A8\u533A(flex:1 + overflow-y:auto),
   \u6240\u4EE5\u8FD9\u6761\u9875\u811A\u5929\u7136\u5E38\u9A7B,\u5185\u5BB9\u600E\u4E48\u6EDA\u90FD\u5728\u9762\u677F\u5E95\u8FB9;\u8D1F\u5916\u8FB9\u8DDD\u62B5\u6D88 panel \u7684 18px
   \u5185\u8FB9\u8DDD\u505A\u6210\u901A\u680F,\u5706\u89D2\u53D6\u9762\u677F\u5185\u5706\u89D2(16-1)\u3002\u5173\u95ED\u540E\u6574\u6761\u5378\u8F7D,\u4E0D\u7559\u5360\u4F4D\u3002
   \u5173\u95ED\u6309\u94AE\u7EDD\u5BF9\u5B9A\u4F4D(\u4E0D\u5360\u884C\u5BBD),\u6587\u6848\u5DE6\u53F3\u7559\u540C\u5BBD\u5185\u8FB9\u8DDD \u2192 \u89C6\u89C9\u4E0A\u771F\u6B63\u5C45\u4E2D\u3002 */
.dshBrowserCtlStarAsk {
  position: relative;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  margin: 0 -18px -18px;
  padding: 8px 10px;
  border-top: 1px solid var(--dsw-alias-border-l1, var(--dshb-div));
  border-radius: 0 0 15px 15px;
  background: var(--dsw-alias-bg-layer-2, var(--dshb-bg));
}
.dshBrowserCtlStarAskMain {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  box-sizing: border-box;
  min-height: 36px;
  padding: 4px 34px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-state-warning-primary, var(--dshb-warn));
  font: inherit;
  font-size: 12px;
  line-height: 17px;
  font-weight: 600;
  text-align: center;
  cursor: pointer;
}
.dshBrowserCtlStarAskMain:hover { background: var(--dshb-soft); }
.dshBrowserCtlStarAskIcon {
  display: inline-flex;
  flex: none;
  color: var(--dsw-alias-state-warning-primary, var(--dshb-warn));
}
.dshBrowserCtlStarAskText { min-width: 0; }
.dshBrowserCtlStarAskClose {
  position: absolute;
  top: 50%;
  right: 10px;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  cursor: pointer;
}
/* \u89E6\u63A7\u70ED\u533A\u6269\u70ED(2026-12-04):\u89C6\u89C9 24\xD724 \u4E0D\u53D8,\u900F\u660E\u4F2A\u5143\u7D20\u628A\u547D\u4E2D\u533A\u6269\u5230 40\xD740;
   \u60AC\u505C\u9AD8\u4EAE\u4ECD\u53EA\u753B\u5728\u672C\u4F53 24px \u4E0A\u3002 */
.dshBrowserCtlStarAskClose::after {
  content: '';
  position: absolute;
  inset: -8px;
}
.dshBrowserCtlStarAskClose:hover {
  background: var(--dshb-soft);
  color: var(--dsw-alias-label-primary, inherit);
}
/* ---------- \u6587\u5B57\u6309\u94AE\u7EDF\u4E00\u8F6F\u5E95(2026-11-25) ----------
   primitives Button \u65E0 secondary \u53D8\u4F53,ghost/secondary \u6587\u5B57\u6309\u94AE\u6B64\u524D=\u900F\u660E\u5E95,
   \u548C\u8BF4\u660E\u6587\u5B57\u6DF7\u5728\u4E00\u8D77\u5206\u4E0D\u6E05\u662F\u6309\u94AE\u3002\u7EDF\u4E00\u8865:\u7070\u5E95+\u7EC6\u63CF\u8FB9,\u60AC\u505C/\u6309\u4E0B\u52A0\u6DF1;
   primary(\u767D\u5E95)\u4E0E\u56FE\u6807\u6309\u94AE\u4E0D\u53D7\u5F71\u54CD(\u5305\u88C5\u5668\u53EA\u7ED9\u6587\u5B57\u7C7B\u6309\u94AE\u52A0 dshBrowserCtlBtnSoft)\u3002 */
.dshBrowserCtlBtnSoft {
  background: var(--dsw-alias-fill-control-secondary, var(--dshb-soft)) !important;
  box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px) var(--dsw-alias-border-l3, var(--dshb-toggle));
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlBtnSoft:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, var(--dshb-seg-on)) !important;
}
.dshBrowserCtlBtnSoft:active:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-active, var(--dshb-toggle)) !important;
}
/* ---------- \u5371\u9669\u8BED\u4E49\u6309\u94AE(B1,2026-11-26;mockup \u53E3\u5F84) ----------
   \u5371\u9669\u52A8\u4F5C = 13% \u4F4E\u9971\u548C\u7EA2\u5E95 + \u7EA2\u5B57 + \u65E0\u8FB9\u6846(BtnDangerSoft),\u4E0D\u7ED9\u63CF\u8FB9\u3001\u4E0D\u7ED9\u5B9E\u8272;
   \u5B9E\u8272\u7EA2\u53EA\u4FDD\u7559\u7ED9\u300C\u505C\u6B62\u63A7\u5236\u300D(BtnDanger)\u4E0E\u300C\u91CD\u542F\u95F8\u673A\u300D(MiniBtnDanger)\u4E24\u4E2A\u52A8\u4F5C\u3002
   \u5E26 BtnDanger \u7C7B\u540D\u7684\u6309\u94AE\u7531 Button \u5305\u88C5\u5668\u8DF3\u8FC7 BtnSoft,\u907F\u514D\u4E24\u5957 !important \u80CC\u666F\u6253\u67B6\u3002 */
.dshBrowserCtlBtnDangerSoft {
  background: var(--dshb-danger-soft) !important;
  box-shadow: none !important;
  color: var(--dsw-alias-state-error-primary, var(--dshb-danger)) !important;
}
.dshBrowserCtlBtnDangerSoft:hover:not(:disabled) {
  background: var(--dshb-danger-soft-hover) !important;
}
.dshBrowserCtlBtnDangerSoft:active:not(:disabled) {
  background: var(--dshb-danger-soft-active) !important;
}
.dshBrowserCtlBtnDanger {
  background: var(--dsw-alias-state-error-primary, var(--dshb-danger)) !important;
  box-shadow: none !important;
  color: var(--dshb-contrast) !important;
}
.dshBrowserCtlBtnDanger:hover:not(:disabled) {
  background: var(--dsw-alias-state-error-primary, var(--dshb-danger)) !important;
  filter: brightness(0.93);
}
/* \u5361\u7247\u5185\u5C0F\u6587\u5B57\u6309\u94AE(\u7B7E\u540D\u5065\u5EB7\u884C\u7684\u300C\u5237\u65B0/\u91CD\u542F\u95F8\u673A\u300D\u7B49):\u540C\u6837\u7ED9\u5E95,\u522B\u6DF7\u8FDB\u6B63\u6587\u3002
   \u89E6\u63A7\u70ED\u533A\u6269\u70ED(2026-12-04):min-height 28 + \u5782\u76F4 margin 4(=36px \u547D\u4E2D\u5E26),border-box
   \u9501\u603B\u9AD8,\u539F\u751F button \u5BF9\u8D85\u9AD8\u4E2D\u5782\u76F4\u5C45\u4E2D,\u89C6\u89C9\u53EA\u589E\u9AD8\u4E0D\u504F\u79FB\u3002 */
.dshBrowserCtlMiniBtn {
  appearance: none;
  border: none;
  background: var(--dsw-alias-fill-control-secondary, var(--dshb-soft));
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  font: inherit;
  font-size: 11px;
  line-height: 16px;
  padding: 2px 8px;
  border-radius: 7px;
  cursor: pointer;
  flex: 0 0 auto;
  box-sizing: border-box;
  min-height: 28px;
  margin: 4px 0;
}
.dshBrowserCtlMiniBtn:hover:not(:disabled) {
  color: var(--dsw-alias-label-primary, inherit);
  background: var(--dsw-alias-interactive-bg-hover, var(--dshb-seg-on));
}
.dshBrowserCtlMiniBtn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
/* MiniBtn \u5371\u9669\u53D8\u4F53(\u300C\u91CD\u542F\u95F8\u673A\u300D\u4FDD\u7559\u5B9E\u8272\u7EA2,mockup \u53E3\u5F84):\u7F6E\u4E8E MiniBtn \u89C4\u5219\u4E4B\u540E,\u540C\u7279\u5F02\u6027\u540E\u8005\u80DC */
.dshBrowserCtlMiniBtnDanger {
  background: var(--dsw-alias-state-error-primary, var(--dshb-danger));
  border-color: transparent;
  color: var(--dshb-contrast);
}
.dshBrowserCtlCard {
  background: transparent;
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  border-radius: 12px;
  overflow: hidden;
}
.dshBrowserCtlCardHead {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  box-sizing: border-box;
  padding: 13px 16px;
  border: none;
  background: transparent;
  color: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
}
.dshBrowserCtlCardHead:hover { background: var(--dshb-soft); }
/* \u5361\u4F53\u5185\u90E8\u6298\u53E0\u884C(\u7B7E\u540D\u5361\u300C\u8BBE\u5907\u51ED\u8BC1\u300D/\u63A8\u9001\u5361\u300C\u624B\u52A8\u53D1\u9001 \u25BC\u300D):\u590D\u7528 CardHead \u9AA8\u67B6 */
.dshBrowserCtlFoldBtn {
  width: 100%;
  padding: 6px 8px;
  gap: 6px;
  /* \u9AD8\u4EAE\u5E26\u81EA\u5E26\u5706\u89D2(2026-11-27 \u7528\u6237\u53CD\u9988 P6):\u624B\u673A tap \u540E :hover \u5E38\u9A7B,\u65B9\u89D2\u5E26\u5F88\u624E\u773C\u3002
     \u5361\u5185\u884C\u4E0D\u518D\u5403\u300C\u88AB\u5361\u7247 overflow:hidden \u88C1\u9F50\u300D\u8C41\u514D\u2014\u2014\u884C\u5728\u5361\u7247\u4E2D\u90E8\u65F6\u56DB\u89D2\u662F\u81EA\u5DF1\u7684\u65B9\u89D2\u3002
     \u5DE6\u53F3 -8px \u51FA\u8840\u88AB padding 8px \u62B5\u6D88:\u9AD8\u4EAE\u5E26\u5185\u7F29\u5230\u8DDD\u5361\u7F18 8px,\u6587\u5B57\u4ECD\u5BF9\u9F50 body \u539F 16px \u8FB9\u8DDD\u3002 */
  border-radius: 8px;
  margin: 0 -8px;
}
/* \u72EC\u7ACB\u5728\u9762\u677F\u4E0A\u7684\u6298\u53E0\u884C\u5DF2\u4E0D\u5B58\u5728(iOS \u5F15\u5BFC 2026-11-27 \u5347\u4E3A\u6807\u51C6\u5361\u7247,FoldFree \u5220\u9664) */
/* \u5C55\u5F00\u6001\u7684\u6298\u53E0\u5206\u533A\u6807\u9898(\u8BBE\u5907\u51ED\u636E/\u624B\u52A8\u53D1\u9001/\u9AD8\u7EA7)\u4E0E\u4E0B\u65B9\u5185\u5BB9\u4E4B\u95F4\u540C\u6837\u52A0\u4E00\u9053
   \u6D45\u7EC6\u5206\u5272\u7EBF(2026-11-27 \u7528\u6237\u53CD\u9988\u2461,\u540C InsetHead \u53E3\u5F84,\u590D\u7528 dsw-alias-border-l1);
   \u6536\u8D77\u6001\u4E0B\u65B9\u65E0\u5185\u5BB9,\u4E0D\u52A0\u7EBF,\u907F\u514D\u5B64\u7EBF\u3002 */
.dshBrowserCtlFoldBtn[data-open='true'] {
  border-bottom: 1px solid var(--dsw-alias-border-l1, var(--dshb-div));
}
.dshBrowserCtlCardArrow {
  margin-left: auto;
  display: inline-flex;
  transition: transform 0.15s ease;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlCardHead[data-open='true'] .dshBrowserCtlCardArrow { transform: rotate(90deg); }
.dshBrowserCtlCardBody {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 0;
  opacity: 0;
  overflow: hidden;
  padding: 0 16px;
  transition: max-height 0.28s ease, opacity 0.22s ease, padding 0.25s ease;
}
.dshBrowserCtlCardBody[data-open='true'] {
  max-height: 450px;
  opacity: 1;
  padding: 2px 16px 16px;
}
/* \u9AD8\u5185\u5BB9\u5361\u7247(\u4E8C\u7EF4\u7801 + \u8BBE\u5907/\u63A8\u9001\u5217\u8868):450px \u4F1A\u628A\u5E95\u90E8\u5217\u8868\u88C1\u6389\u4E14\u65E0\u6CD5\u6EDA\u52A8\u3002
   \u653E\u5BBD\u5230 2400px,\u5185\u5BB9\u8D85\u9AD8\u65F6\u7531\u5916\u5C42 TabBody \u8D1F\u8D23\u6EDA\u52A8,\u4E0D\u518D\u85CF\u5185\u5BB9\u3002 */
.dshBrowserCtlCardBodyTall[data-open='true'] {
  max-height: 2400px;
}
/* \u300C\u8BBE\u5907\u51ED\u8BC1\u300D\u5217\u8868:\u5185\u90E8\u72EC\u7ACB\u6EDA\u52A8(\u540C DevBody \u60EF\u4F8B,kb/10 #4 \u8BBE\u5907\u533A\u72EC\u7ACB\u6EDA\u52A8)\u3002
   \u9ED8\u8BA4 body \u5C55\u5F00\u6001 max-height 450px + overflow hidden,35 \u53F0\u8BBE\u5907 ~2000px \u5185\u5BB9
   \u4F1A\u88AB\u88C1\u6B7B\u4E14\u5916\u5C42\u65E0\u5904\u53EF\u6EDA(2026-11-22 \u7528\u6237\u5B9E\u6D4B"\u65E0\u6CD5\u6B63\u5E38\u4E0B\u6ED1")\u3002
   flex \u5217\u6EDA\u52A8\u5BB9\u5668\u5FC5\u987B\u7981\u5B50\u5143\u7D20\u6536\u7F29,\u5426\u5219\u884C\u88AB\u538B\u6241/\u88C1\u5207\u3002 */
.dshBrowserCtlSigDevs {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 320px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  /* 2026-11-27 \u5185\u6846\u56DE\u5F52:\u4E0E\u8BBE\u5907\u9875 InsetBox \u540C\u8BED\u4E49(\u5C55\u5F00\u5206\u533A=\u7EC6\u63CF\u8FB9+3% \u5E95),\u884C\u76D2\u7EC6\u63CF\u8FB9\u4FDD\u6301 */
  padding: 8px 10px;
  border: 1px solid var(--dshb-inset-border, var(--dshb-div));
  border-radius: 12px;
  background: var(--dshb-inset);
}
.dshBrowserCtlSigDevs > * { flex: 0 0 auto; }
/* B1:.dshBrowserCtlActions \u7684\u91CD\u590D\u5B9A\u4E49\u5DF2\u53BB\u91CD(\u4FDD\u7559 L636 \u9996\u4E2A,\u4E24\u5904\u89C4\u5219\u5B8C\u5168\u76F8\u540C) */
.dshBrowserCtlSecretRow {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border: 1px solid var(--dshb-div);
  border-radius: 9px;
  background: transparent;
}
.dshBrowserCtlSecret {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  font-family: ui-monospace, Consolas, Menlo, monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshBrowserCtlRecoveryBox {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--dsw-alias-state-warning-primary, #c78d33);
  border-radius: 10px;
}
.dshBrowserCtlRecoveryCodes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.dshBrowserCtlRecoveryCodes code {
  padding: 6px 4px;
  border-radius: 6px;
  background: var(--dshb-inset);
  font-family: ui-monospace, Consolas, Menlo, monospace;
  font-size: 13px;
  line-height: 18px;
  text-align: center;
  letter-spacing: .4px;
  user-select: all;
}
.dshBrowserCtlTotpQr {
  display: flex;
  justify-content: center;
  padding: 8px;
  border: none;
  border-radius: 10px;
  background: var(--dshb-qr-bg);
  align-self: center;
}
.dshBrowserCtlTotpQr img,
.dshBrowserCtlTotpQr svg {
  width: 132px;
  height: 132px;
  display: block;
}

/* \u63A8\u9001\u5361\u300C\u6700\u8FD1\u63A8\u9001\u300D\u5206\u533A(2026-11-27 \u5185\u6846\u56DE\u5F52:\u6807\u9898+\u884C\u5217\u8868,\u4E0E\u8BBE\u5907\u9875\u5206\u533A\u540C\u8BED\u4E49\u540C\u6846) */
.dshBrowserCtlPairedList {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--dshb-inset-border, var(--dshb-div));
  background: var(--dshb-inset);
  border-radius: 12px;
}
.dshBrowserCtlPairedHead {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  /* \u6807\u9898\u4E0E\u884C\u5217\u8868\u4E4B\u95F4\u7684\u6D45\u7EC6\u5206\u5272\u7EBF(2026-11-27 \u7528\u6237\u53CD\u9988\u2461,\u540C InsetHead \u53E3\u5F84) */
  padding-bottom: 6px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, var(--dshb-div));
}
.dshBrowserCtlPairedCount {
  margin-left: auto;
  font-weight: 500;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlPairedRow {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: none;
  background: transparent;
  border-radius: 8px;
  font-size: 12px;
  line-height: 17px;
}
.dshBrowserCtlPairedInfo {
  flex: 1;
  min-width: 0;
}
.dshBrowserCtlPairedName {
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshBrowserCtlPairedMeta {
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* \u6765\u6E90\u5FBD\u6807:App=\u84DD\u5B57\u6D45\u84DD\u5E95,\u7F51\u9875=\u7070\u5B57\u63CF\u8FB9(\u8BBE\u5907\u884C/\u914D\u5BF9\u884C\u901A\u7528) */
.dshBrowserCtlPairedNameRow {
  display: flex;
  align-items: center;
  min-width: 0;
}
.dshBrowserCtlPairedNameRow .dshBrowserCtlPairedName {
  flex: 0 1 auto;
  min-width: 0;
}
.dshBrowserCtlKindTag {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  height: 16px;
  padding: 0 6px;
  margin-left: 6px;
  border-radius: 4px;
  font-size: 10px;
  line-height: 1;
  font-weight: 600;
}
.dshBrowserCtlKindTag[data-kind='app'] {
  color: var(--dshb-accent-text);
  border: none;
  background: var(--dshb-accent-soft);
}
.dshBrowserCtlKindTag[data-kind='web'] {
  color: var(--dsw-alias-label-tertiary, var(--dshb-muted));
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  background: transparent;
}
/* \u300C\u91CD\u590D N \u6761\u300D\u5FBD\u6807(P5 \u5C55\u793A\u5C42\u53BB\u91CD,2026-11-27):\u5408\u5E76\u884C\u6807\u51FA\u88AB\u5F52\u5E76\u7684\u6761\u6570\u3002
   \u7070\u63CF\u8FB9 chip,\u4E0E KindTag web \u6863\u540C\u65CF,\u4E2D\u6027\u4E0D\u62A2\u773C;\u96F6\u65B0\u8272,\u5168\u8D70\u65E2\u6709 token\u3002 */
.dshBrowserCtlDupBadge {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  height: 16px;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 10px;
  line-height: 1;
  font-weight: 600;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  border: 1px solid var(--dshb-div);
  background: transparent;
}
.dshBrowserCtlPairedEmpty {
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  padding: 2px 0;
}
.dshBrowserCtlPairedMsg {
  font-size: 12px;
  text-align: center;
  color: var(--dsw-alias-state-success-primary, var(--dshb-ok));
  padding-top: 2px;
}
.dshBrowserCtlDevBody {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 150px;
  overflow-y: auto;
}
.dshBrowserCtlDevTable {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: none;
  border-radius: 8px;
  font-size: 12px;
  line-height: 16px;
  background: transparent;
}
.dshBrowserCtlDevInfo {
  flex: 1;
  min-width: 0;
}
.dshBrowserCtlDevTop {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.dshBrowserCtlDevPlatform {
  font-size: 13px;
  line-height: 18px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshBrowserCtlDevIp {
  font-size: 12px;
  line-height: 16px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshBrowserCtlDevSeen {
  margin-left: auto;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  font-size: 11px;
  white-space: nowrap;
  flex: none;
}
.dshBrowserCtlDevActions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.dshBrowserCtlHistDot {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlHistDot i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: none;
  background: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlHistDot[data-on="true"] {
  color: var(--dsw-alias-state-success-primary, var(--dshb-ok));
}
.dshBrowserCtlHistDot[data-on="true"] i {
  background: var(--dsw-alias-state-success-primary, var(--dshb-ok));
}
/* \u9ED1\u540D\u5355 */
.dshBrowserCtlBanBody {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 150px;
  overflow-y: auto;
}
.dshBrowserCtlBanRow {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px;
  border: none;
  border-radius: 7px;
  font-size: 11.5px;
  line-height: 16px;
  background: transparent;
}
.dshBrowserCtlBanInfo {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}
.dshBrowserCtlBanReason {
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  font-size: 10.5px;
}
.dshBrowserCtlDevEmpty {
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  font-size: 12px;
  line-height: 17px;
  padding: 2px 0;
}
/* \u8FD0\u884C\u65E5\u5FD7:\u53EF\u6298\u53E0,\u6700\u591A\u663E\u793A\u4E00\u5C4F,\u5185\u90E8\u6EDA\u52A8 */
/* \u5206\u7C7B\u9875\u7B7E(2026-11-16):\u6A2A\u5411\u53EF\u6362\u884C\u7684\u5C0F chip,\u9009\u4E2D\u9AD8\u4EAE;\u8BA1\u6570\u7528\u5F31\u5316\u8272 */
.dshBrowserCtlLogTabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding-bottom: 6px;
}
.dshBrowserCtlLogTab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--dshb-div);
  background: transparent;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  border-radius: 999px;
  font-size: 11px;
  line-height: 1;
  padding: 5px 9px;
  cursor: pointer;
  flex: 0 0 auto;
  /* \u89E6\u63A7\u70ED\u533A\u6269\u70ED(2026-12-04):min-height 28 + \u5782\u76F4 margin 4(=36px \u547D\u4E2D\u5E26),
     border-box \u9501\u603B\u9AD8,\u53EA\u589E\u9AD8\u4E0D\u504F\u79FB;\u6C34\u5E73 padding 9px \u4FDD\u6301 chip \u89C2\u611F */
  box-sizing: border-box;
  min-height: 28px;
  margin: 4px 0;
}
.dshBrowserCtlLogTab:hover { color: var(--dsw-alias-label-primary, var(--dshb-text)); }
.dshBrowserCtlLogTab[data-on='true'] {
  background: var(--dshb-accent-soft);
  color: var(--dshb-accent-text);
}
.dshBrowserCtlLogTabN {
  font-size: 10px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlLogBody {
  max-height: 168px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dshBrowserCtlLogRow {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 11.5px;
  line-height: 17px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  padding: 2px 0;
  border-bottom: 1px solid var(--dsw-alias-border-l1, var(--dshb-div-soft));
}
.dshBrowserCtlLogRow:last-child { border-bottom: none; }
.dshBrowserCtlLogType {
  flex: none;
  font-size: 11px;
}
.dshBrowserCtlLogMsg {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshBrowserCtlLogTime {
  flex: none;
  font-size: 10.5px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  font-variant-numeric: tabular-nums;
}
/* footer \u69FD\u4F4D\u951A\u70B9:renderSlot \u9ED8\u8BA4\u7ED9 display:contents(\u5185\u8054\u6837\u5F0F),
   \u591A\u4E2A launchers \u4F1A\u53D8\u6210\u6A2A\u5411 flex \u5144\u5F1F\u4E92\u76F8\u53E0\u538B\u3002\u5F3A\u5236\u7EB5\u5411\u7D27\u51D1\u5806\u53E0\u3002
   align-self:flex-start:\u951A\u70B9\u81EA\u8EAB\u4E0D\u541E footer \u7684\u7A7A\u4F59\u9AD8\u5EA6 \u2014\u2014 \u5426\u5219\u684C\u9762\u7AEF
   footer \u6709\u7A7A\u4F59\u9AD8\u5EA6\u65F6\u6761\u76EE\u4F1A\u88AB\u62C9\u6210\u4E00\u5927\u5757(\u5E26\u6EDA\u52A8\u6761\u7684\u9AD8\u76D2\u5B50)\u3002 */
div[data-slot='sidebar.footer.action'] {
  display: flex !important;
  flex-direction: column;
  align-items: stretch;
  align-self: flex-start !important;
  gap: 2px;
}
/* \u4F38\u7F29\u9501\u53CC\u5199,\u65B0\u65E7\u7248 DSH \u90FD\u517C\u5BB9:
   \u65E7\u7248\u69FD\u4F4D\u5305\u88C5\u5C42\u662F\u771F\u76D2\u5B50,'> *' \u76F4\u63A5\u547D\u4E2D;\u65B0\u7248(2026-12 \u8D77)\u5305\u88C5\u5C42\u662F
   display:contents(\u76D2\u5C5E\u6027\u60F0\u6027),\u5FC5\u987B\u6253\u5230 [data-slot-item] \u7684\u5B50\u5143\u7D20
   (\u6309\u94AE/trigger \u672C\u4F53)\u624D\u751F\u6548\u3002\u4E24\u6761\u5E76\u5B58\u4E92\u4E0D\u51B2\u7A81\u3002 */
div[data-slot='sidebar.footer.action'] > * {
  flex: none !important;
  margin: 2px -2px !important;
  width: calc(100% + 4px);
  align-self: stretch;
}
div[data-slot='sidebar.footer.action'] [data-slot-item] > * {
  flex: none !important;
  margin: 2px -2px !important;
  width: calc(100% + 4px);
  align-self: stretch;
}
/* DSH 0.3 \u7684\u5916\u5C42 scrollport + \u5185\u5C42\u4F1A\u8BDD\u5217\u8868\u5728\u77EE\u5C4F\u4F1A\u628A\u5217\u8868\u6324\u5230 0px\uFF0C
   \u89E6\u5C4F\u4E5F\u6CA1\u6709 wheel \u90A3\u6837\u7684\u53CC\u5C42\u6EDA\u52A8\u63A5\u7EED\u3002\u624B\u673A\u6539\u4E3A\u5916\u5C42\u5355\u5C42\u6EDA\u52A8\uFF1A
   \u5DE5\u4F5C\u533A\u6309\u5185\u5BB9\u5C55\u5F00\uFF0C\u5E95\u90E8\u56FA\u5B9A\u533A\u4E0D\u518D\u51B3\u5B9A\u5217\u8868\u80FD\u5426\u89E6\u6478\u548C\u6EDA\u5230\u5E95\u3002 */
@media (pointer: coarse), (hover: none) {
  /* \u89E6\u63A7\u70ED\u533A(2026-12-20 P3-2):\u7C97\u6307\u9488\u8BBE\u5907\u7EDF\u4E00\u62AC\u5230 40px,\u8986\u76D6\u9875\u5934\u3001\u9875\u7B7E\u3001
     \u52A8\u4F5C\u6761\u4E0E\u5E95\u90E8\u6C42 star \u6761;\u4EC5\u6269\u547D\u4E2D\u5E26,\u4E0D\u653E\u5927\u56FE\u6807\u672C\u8EAB\u3002 */
  .dshBrowserCtlHeader button,
  .dshBrowserCtlTab,
  .dshBrowserCtlActions button,
  .dshBrowserCtlStarAskMain {
    min-height: 40px;
  }
  .dshBrowserCtlHeader button[aria-label] {
    min-width: 40px;
  }
  [data-sidebar-scrollport] {
    -webkit-overflow-scrolling: touch;
    overscroll-behavior-y: contain;
  }
  [data-sidebar-scrollport] :has(> [data-sidebar-list-area]) {
    height: auto !important;
    max-height: none !important;
  }
  /* \u641C\u7D22\u5C55\u5F00\u4ECD\u81F3\u5C11\u5360\u4E00\u4E2A\u5916\u5C42\u89C6\u53E3\uFF1A\u96F6\u7ED3\u679C\u65F6\u4E0D\u7F29\u77ED\u5DE5\u4F5C\u533A\u3001\u4E0D\u8BA9\u5BFC\u822A\u8DF3\u52A8\uFF1B
     \u591A\u7ED3\u679C\u7531 height:auto \u7EE7\u7EED\u6491\u5F00\uFF0C\u7EDF\u4E00\u8D70\u5916\u5C42\u6EDA\u52A8\u3002 */
  [data-sidebar-scrollport] :has(> [data-sidebar-list-area]):has([data-sidebar-workspace-header] input[tabindex='0']) {
    min-height: 100cqh;
  }
  [data-sidebar-scrollport] [data-sidebar-list-area] {
    overflow: visible !important;
  }
}
/* \u5185\u5BB9\u5DE6\u5BF9\u9F50:\u539F\u8BED Button(mXdinW_md)\u4E0E\u5355\u7C7B\u9009\u62E9\u5668\u540C\u4F18\u5148\u7EA7\u4E14\u6CE8\u5165\u66F4\u665A,
   \u4F1A\u628A justify-content/padding \u76D6\u6210 center/0 14px\u3002\u63D0\u5347\u5230 \u5143\u7D20+\u7C7B
   \u4E24\u7EA7\u9009\u62E9\u5668\u7A33\u5B9A\u538B\u8FC7\u5B83,\u4E0E bridge-next \u53C2\u8003\u5B9E\u73B0(flex-start+0 10px 0 8px)
   \u4E00\u81F4;\u6298\u53E0\u6001([data-wide='false'] \u4E24\u7EA7\u7C7B)\u4F18\u5148\u7EA7\u66F4\u9AD8,\u5706\u94AE\u5C45\u4E2D\u4E0D\u53D7\u5F71\u54CD\u3002 */
button.dshBrowserCtlLauncher {
  justify-content: flex-start;
  padding: 0 10px 0 8px;
}
/* \u5934\u90E8\u5C0F\u6D6E\u5C42:\u5173\u4E8E / \u914D\u7F6E(\u590D\u7528\u4E3B\u6D6E\u5C42\u906E\u7F69\u4E0E\u9762\u677F,\u4EC5\u6536\u7A84\u5BBD\u5EA6) */
.dshBrowserCtlPanelNested { width: min(460px, 94vw); }
.dshBrowserCtlPanelCfg { width: min(520px, 94vw); }
/* \u5173\u4E8E\u9762\u677F */
.dshBrowserCtlAboutApp {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.dshBrowserCtlAboutAppName {
  font-size: 16px;
  font-weight: 700;
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlAboutAppVersion {
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlAboutDesc {
  margin: 0;
  font-size: 12.5px;
  line-height: 19px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
}
.dshBrowserCtlAboutLinks {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 2px;
}
.dshBrowserCtlAboutLink {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--dshb-div);
  border-radius: 10px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 13px;
  text-decoration: none;
  transition: background .15s ease;
}
.dshBrowserCtlAboutLink:hover {
  background: var(--dsw-alias-bg-layer-2, var(--dshb-seg-on));
}
.dshBrowserCtlAboutLink > span:first-child {
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
/* \u9876\u680F\u300C\u8D26\u53F7\u767B\u5F55\u300D\u6309\u94AE */
.dshBrowserCtlHeaderAcct {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 150px;
}
.dshBrowserCtlHeaderAcctLabel {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 96px;
}
/* \u672A\u767B\u5F55\u65F6\u542F\u52A8\u8FDC\u7A0B\u7684\u63D0\u793A\u5F39\u7A97 */
.dshBrowserCtlLoginPrompt .dshBrowserCtlPanel {
  width: min(380px, 94vw);
}
.dshBrowserCtlLoginPromptBody {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 4px 2px 2px;
}
.dshBrowserCtlLoginPromptText {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlLoginPromptActions {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
}
/* \u66F4\u65B0\u5F39\u7A97\u4E0D\u518D\u590D\u7528\u7A84\u767B\u5F55\u6846:\u4E3B\u6309\u94AE\u72EC\u5360\u5269\u4F59\u5BBD\u5EA6,\u4E09\u4E2A\u77ED\u6309\u94AE\u90FD\u4E0D\u88AB\u538B\u6210\u4E24\u884C\u3002 */
.dshBrowserCtlUpdPrompt .dshBrowserCtlPanel { width: min(480px, 94vw); }
.dshBrowserCtlUpdActions {
  align-items: flex-start;
  flex-wrap: wrap;
}
.dshBrowserCtlUpdActions > * { flex: 0 0 auto; }
/* ===== \u5E94\u7528\u5185\u5F39\u7A97\u516C\u544A + \u63D2\u4EF6\u5F3A\u66F4\u65B0\u7A97(2026-12-21,\u6279\u6B21\u4E8C) ===== */
/* \u516C\u544A\u5F39\u7A97\u590D\u7528 LoginPrompt \u9AA8\u67B6;\u6B63\u6587\u5141\u8BB8\u6362\u884C\u5C55\u793A,\u94FE\u63A5\u6309\u94AE\u7EB5\u5411\u6392 */
.dshBrowserCtlApPop .dshBrowserCtlPanel { width: min(440px, 94vw); }
/* \u957F\u6807\u9898\u4E0D\u518D\u628A\u53F3\u4E0A\u89D2\u5173\u95ED\u94AE\u6324\u5230\u4E0B\u4E00\u884C\uFF08\u7A84\u89C6\u53E3\u4E0B BaseModal \u9875\u5934\u4F1A\u6574\u884C\u585E\u6807\u9898\uFF09\uFF1B
   \u516C\u544A\u7684\u300C\u7A0D\u540E\u518D\u8BF4 / \u77E5\u9053\u4E86\u300D\u4E0E\u4E0A\u65B9\u94FE\u63A5\u6309\u94AE\u540C\u5BBD\uFF0C\u4E0D\u518D\u7F29\u5728\u53F3\u4E0B\u89D2\u3002 */
.dshBrowserCtlApPop .dshBrowserCtlHeader { flex-wrap: nowrap; align-items: flex-start; }
.dshBrowserCtlApPop .dshBrowserCtlHeader > div { flex: 1 1 0; min-width: 0; }
.dshBrowserCtlApPop .dshBrowserCtlUpdActions > button { flex: 1 1 0; }
.dshBrowserCtlApBody {
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 46vh;
  overflow-y: auto;
}
.dshBrowserCtlApLinks {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: stretch;
}
.dshBrowserCtlApErr {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--dsw-alias-status-danger-fg, #e5484d);
}
/* ack/block \u6863\u4E0E\u5F3A\u66F4\u7A97:\u4E0D\u7ED9\u4EFB\u4F55\u5173\u95ED\u5165\u53E3\u2014\u2014\u906E\u7F69\u70B9\u51FB\u65E0\u6548\u3001\u53F3\u4E0A X \u9690\u85CF
   (BaseModal \u7684\u5173\u95ED\u94AE\u5728 .dshBrowserCtlHeader \u91CC\u6392\u6700\u540E,\u501F\u7ED3\u6784\u9009\u62E9\u5668\u9690\u85CF);
   Esc \u8D70 onClose \u6052\u7A7A\u51FD\u6570,\u5929\u7136\u65E0\u6548\u3002 */
.dshBrowserCtlNoClose .dshBrowserCtlOverlayMask,
.dshBrowserCtlForceUpd .dshBrowserCtlOverlayMask { pointer-events: none; }
.dshBrowserCtlNoClose .dshBrowserCtlHeader > :last-child,
.dshBrowserCtlForceUpd .dshBrowserCtlHeader > :last-child { display: none; }
.dshBrowserCtlForceUpd .dshBrowserCtlPanel { width: min(480px, 94vw); }
.dshBrowserCtlApCmd {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  word-break: break-all;
  color: var(--dsw-alias-label-secondary, inherit);
}
.dshBrowserCtlApCmd code {
  display: block;
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-fill-tertiary, rgba(120, 120, 128, 0.16));
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  user-select: all;
}
.dshBrowserCtlUpdActions .dshBrowserCtlUpdateApplyWrap { flex: 1 1 auto; }
.dshBrowserCtlUpdActions button {
  min-width: 0;
  white-space: nowrap;
}
.dshBrowserCtlUpdActions .dshBrowserCtlUpdateApplyWrap > button { width: 100%; }
.dshBrowserCtlUpdateApplyWrap {
  display: inline-block;
  min-width: 0;
  text-align: center;
}
@media (max-width: 420px) {
  .dshBrowserCtlUpdActions .dshBrowserCtlUpdateApplyWrap {
    flex: 1 0 100%;
    order: -1;
  }
}
/* \u63D2\u4EF6\u65B0\u7248\u672C\u63D0\u793A\u5F39\u7A97\u91CC\u7684\u66F4\u65B0\u8BF4\u660E\u5217\u8868 */
.dshBrowserCtlUpdNotes {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
}
/* \u68C0\u67E5\u66F4\u65B0:42px \u4E09\u6001\u6309\u94AE + \u7248\u672C\u5BF9\u6BD4 + \u4E0B\u8F7D + \u66F4\u65B0\u8BF4\u660E */
.dshBrowserCtlAboutUpdate {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 2px;
}
.dshBrowserCtlAboutUpdateBtn {
  height: 42px !important;
  margin: 4px 0 !important;
}
.dshBrowserCtlAboutUpdateRow {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  line-height: 17px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
}
.dshBrowserCtlAboutUpdateVal {
  margin-left: auto;
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.dshBrowserCtlAboutUpdateFound {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--dsw-alias-state-success-primary, var(--dshb-ok));
}
.dshBrowserCtlAboutUpdateLatest {
  margin: 0;
  font-size: 12.5px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
}
.dshBrowserCtlAboutUpdateGuide {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  word-break: break-all;
}
.dshBrowserCtlAboutUpdateNotes {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  line-height: 17px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
}
/* \u66F4\u65B0\u533A\u5206\u9694\u7EBF:\u628A\u300C\u7248\u672C\u5BF9\u6BD4+\u6309\u94AE\u300D\u548C\u300C\u66F4\u65B0\u65B9\u6CD5/\u66F4\u65B0\u8BF4\u660E\u300D\u4E24\u644A\u4FE1\u606F\u9694\u5F00(2026-11-25) */
.dshBrowserCtlAboutUpdateSep {
  height: 1px;
  margin: 2px 0;
  background: var(--dsw-alias-border-l2, var(--dshb-border));
}
/* \u300C\u66F4\u65B0\u8BF4\u660E\u300D\u5C0F\u8282\u6807\u9898:\u6BD4\u6B63\u6587\u8BF4\u660E\u5B57\u91CD\u9AD8\u4E00\u7EA7,\u8BFB\u5F97\u51FA\u8FD9\u662F\u6807\u9898\u4E0D\u662F\u4ECB\u7ECD */
.dshBrowserCtlAboutUpdateLabel {
  margin: 0;
  font-size: 12px;
  line-height: 17px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlAboutUpdateErr {
  margin: 0;
  font-size: 12px;
  line-height: 17px;
  color: var(--dsw-alias-state-error-primary, var(--dshb-danger));
}
/* \u300C\u5173\u4E8E\u300D\u9762\u677F\u5E95\u90E8:\u7528\u6237\u534F\u8BAE / \u9690\u79C1\u653F\u7B56(\u4E0B\u5212\u7EBF\u6587\u5B57,\u70B9\u51FB\u5C55\u5F00) */
.dshBrowserCtlAboutLegal {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 2px;
  font-size: 12px;
  line-height: 17px;
}
.dshBrowserCtlAboutLegalLink {
  appearance: none;
  border: none;
  background: none;
  padding: 0;
  margin: 0;
  cursor: pointer;
  font: inherit;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-color: var(--dsw-alias-border-l3, rgba(255,255,255,0.25));
  transition: color .15s ease, text-decoration-color .15s ease;
}
.dshBrowserCtlAboutLegalLink:hover,
.dshBrowserCtlAboutLegalLink:focus-visible {
  color: var(--dsw-alias-label-primary, inherit);
  text-decoration-color: currentColor;
  outline: none;
}
.dshBrowserCtlAboutLegalSep {
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  user-select: none;
}
/* \u534F\u8BAE\u5F39\u7A97:\u6B63\u6587\u72EC\u7ACB\u6EDA\u52A8,\u4E0D\u6491\u7206\u9762\u677F */
.dshBrowserCtlLegalPanel { width: min(560px, 94vw); }
.dshBrowserCtlLegalBody {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding-right: 4px;
  font-size: 12.5px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
}
/* flex \u5217\u6EDA\u52A8\u5BB9\u5668\u5FC5\u987B\u7981\u5B50\u5143\u7D20\u6536\u7F29,\u5426\u5219\u5185\u5BB9\u4F1A\u88AB\u538B\u6241\u800C\u4E0D\u662F\u6EDA\u52A8 */
.dshBrowserCtlLegalBody > * { flex: 0 0 auto; }
.dshBrowserCtlLegalSubtitle {
  margin: 0;
  font-size: 12px;
  line-height: 19px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlLegalSection {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dshBrowserCtlLegalSection h3 {
  margin: 0;
  font-size: 13px;
  line-height: 19px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlLegalSection p {
  margin: 0;
}
.dshBrowserCtlLegalFooter {
  display: flex;
  justify-content: center;
}
.dshBrowserCtlLegalFooter .dshBrowserCtlAboutUpdateBtn {
  min-width: 160px;
}
/* \u914D\u7F6E\u9762\u677F */
.dshBrowserCtlCfgModes {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dshBrowserCtlCfgMode {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--dshb-div);
  border-radius: 10px;
  background: transparent;
  cursor: pointer;
  font-size: 12.5px;
}
.dshBrowserCtlCfgMode input {
  margin-top: 3px;
  flex: none;
  accent-color: var(--dshb-accent);
}
.dshBrowserCtlCfgModeTitle {
  display: block;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlCfgModeDesc {
  display: block;
  font-size: 11.5px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  margin-top: 2px;
}
.dshBrowserCtlCfgOfficialNote {
  margin: 0;
  padding: 10px 12px;
  font-size: 12px;
  line-height: 17px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  border: 1px dashed var(--dsw-alias-border-l2, var(--dshb-border));
  border-radius: 10px;
}
.dshBrowserCtlCfgFields {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dshBrowserCtlCfgField {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
}
.dshBrowserCtlCfgFieldRow {
  display: flex;
  gap: 10px;
}
.dshBrowserCtlCfgFieldRow .dshBrowserCtlCfgField {
  flex: 1;
  min-width: 0;
}
.dshBrowserCtlCfgField input {
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 13px;
  font-family: ui-monospace, Consolas, Menlo, monospace;
  box-sizing: border-box;
}
.dshBrowserCtlCfgField input:focus {
  outline: none;
  border-color: var(--dshb-accent);
}
/* \u6D88\u606F\u5185\u5BB9\u591A\u884C\u6846:\u4E0E CfgField input \u540C\u65CF,\u4F46\u7528\u6B63\u6587\u5B57\u4F53\u3001\u53EF\u6362\u884C */
.dshBrowserCtlCfgField textarea {
  min-height: 64px;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 13px;
  line-height: 18px;
  font-family: inherit;
  resize: none;
  box-sizing: border-box;
}
.dshBrowserCtlCfgField textarea:focus {
  outline: none;
  border-color: var(--dshb-accent);
}
.dshBrowserCtlCfgNote {
  margin: 0;
  font-size: 11.5px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlCfgErr {
  margin: 0;
  font-size: 12px;
  line-height: 17px;
  color: var(--dsw-alias-state-error-primary, var(--dshb-danger));
}
.dshBrowserCtlCfgOauthCode {
  font-size: 24px;
  font-weight: 700;
  letter-spacing: 2px;
  font-family: ui-monospace, Consolas, Menlo, monospace;
  text-align: center;
  padding: 12px 8px;
  border: 1px dashed var(--dsw-alias-border-l2, var(--dshb-border));
  border-radius: 10px;
  color: var(--dsw-alias-state-info-primary, var(--dshb-accent));
  background: transparent;
}
.dshBrowserCtlCfgActions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
/* \u4FDD\u5B58\u6309\u94AE\u4E09\u6001(idle/loading/done),42px \u9AD8 + \u4E0A\u4E0B 4px margin \u4E0E\u90BB\u5C45\u5BF9\u9F50 */
.dshBrowserCtlCfgSave {
  height: 42px !important;
  margin: 4px 0 !important;
  min-width: 96px;
}
/* \u63A8\u9001\u9875\u7B7E:\u5F00\u5173\u884C */
.dshBrowserCtlSwitchRow {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: none;
  border-radius: 10px;
  background: transparent;
}
.dshBrowserCtlSwitchLabel {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dshBrowserCtlSwitchTitle {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlSwitchHint {
  font-size: 11px;
  line-height: 15px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlSwitch {
  position: relative;
  flex: none;
  width: 42px;
  height: 24px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  background: var(--dsw-alias-bg-layer-2, var(--dshb-seg-on));
  cursor: pointer;
  padding: 0;
  transition: background .15s ease, border-color .15s ease;
}
.dshBrowserCtlSwitch[data-on='true'] {
  background: var(--dshb-accent);
  border-color: transparent;
}
.dshBrowserCtlSwitch:disabled { opacity: .65; cursor: not-allowed; }
.dshBrowserCtlSwitchKnob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dshb-contrast);
  box-shadow: 0 1px 3px rgba(0,0,0,.3);
  transition: transform .15s ease;
}
.dshBrowserCtlSwitch[data-on='true'] .dshBrowserCtlSwitchKnob { transform: translateX(18px); }
/* loading \u6001:\u9690\u85CF\u65CB\u94AE,\u8F68\u9053\u5185\u8F6C\u5708 */
.dshBrowserCtlSwitch[data-busy='true'] .dshBrowserCtlSwitchKnob { opacity: 0; }
.dshBrowserCtlSwitchBusy {
  position: absolute;
  top: 4px;
  left: 13px;
  width: 14px;
  height: 14px;
  border: 2px solid var(--dshb-toggle);
  border-top-color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  border-radius: 50%;
  animation: dshBrowserCtlSpin .7s linear infinite;
}
.dshBrowserCtlSwitch[data-on='true'] .dshBrowserCtlSwitchBusy {
  border-color: var(--dshb-contrast);
  border-top-color: transparent;
}
@keyframes dshBrowserCtlSpin { to { transform: rotate(360deg); } }
/* \u6D4B\u8BD5\u63A8\u9001\u6309\u94AE:42px \u4E09\u6001 */
.dshBrowserCtlPushBtn {
  height: 42px !important;
  margin: 4px 0 !important;
  min-width: 128px;
}
/* \u624B\u52A8\u63A8\u9001\u6D88\u606F\u7F16\u8F91\u5668(2026-11-27 \u5185\u6846\u56DE\u5F52:\u6298\u53E0\u5C55\u5F00\u533A\u4E0E\u8BBE\u5907\u9875\u5206\u533A\u540C\u6846) */
.dshBrowserCtlMsgCard {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--dshb-inset-border, var(--dshb-div));
  border-radius: 12px;
  background: var(--dshb-inset);
}
.dshBrowserCtlMsgHead {
  display: flex;
  flex-direction: column;
  gap: 2px;
  /* \u7F16\u8F91\u5668\u6807\u9898\u4E0E\u8F93\u5165\u533A\u4E4B\u95F4\u7684\u6D45\u7EC6\u5206\u5272\u7EBF(2026-11-27 \u7528\u6237\u53CD\u9988\u2461,\u540C InsetHead \u53E3\u5F84) */
  padding-bottom: 6px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, var(--dshb-div));
}
/* B1:\u539F .dshBrowserCtlMsgTitle \u4E0E\u901A\u77E5\u4E2D\u5FC3\u884C\u6807\u9898(L1869)\u540C\u540D\u53CC\u5B9A\u4E49\u3001\u89C4\u5219\u4E92\u76F8\u8986\u76D6\u2014\u2014
   \u63A8\u9001\u7F16\u8F91\u5668\u7684\u6807\u9898\u6539\u540D .dshBrowserCtlMsgCardTitle,\u901A\u77E5\u884C\u4FDD\u7559\u539F\u540D */
.dshBrowserCtlMsgCardTitle {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlMsgHint {
  font-size: 11px;
  line-height: 15px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlMsgFoot {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dshBrowserCtlMsgCount {
  flex: 1;
  text-align: right;
  font-size: 10.5px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlMsgSendBtn {
  height: 42px !important;
  min-width: 96px;
}
/* \u6700\u8FD1\u63A8\u9001\u5217\u8868 */
.dshBrowserCtlPushList {
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow-y: auto;
  max-height: 320px;
}
/* \u901A\u77E5\u5206\u7EC4\u6807\u9898(2026-11-16):\u5B98\u65B9\u6D88\u606F / \u5B89\u5168\u52A8\u6001 */
.dshBrowserCtlPushGroupHead {
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 600;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  padding: 4px 2px 0;
}
.dshBrowserCtlPushRow {
  display: flex;
  gap: 8px;
  padding: 6px 8px;
  border: none;
  border-radius: 8px;
  font-size: 12px;
  line-height: 16px;
  background: transparent;
}
.dshBrowserCtlPushAside {
  flex: none;
  width: 78px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}
.dshBrowserCtlPushType {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
}
.dshBrowserCtlPushTime {
  font-size: 10.5px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dshBrowserCtlPushMain {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dshBrowserCtlPushTitle {
  font-weight: 500;
  color: var(--dsw-alias-label-primary, inherit);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshBrowserCtlPushBody {
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  font-size: 11.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* \u5173\u4E8E\u6309\u94AE\u4E0A\u7684\u65B0\u7248\u672C\u5C0F\u7EA2\u70B9 */
.dshBrowserCtlAboutBtn { position: relative; display: inline-flex; }
.dshBrowserCtlBadgeDot {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--dshb-danger);
  border: 1.5px solid var(--dsw-panel-bg, var(--dshb-bg));
  pointer-events: none;
}
/* ---------- \u9876\u680F\u300C\u901A\u77E5\u4E2D\u5FC3\u300D\u4E0B\u62C9(\u94C3\u94DB) ----------
   2026-11-23 \u4E09\u5206\u6BB5\u6539\u7248:\u4E0E\u624B\u673A\u6D88\u606F\u4E2D\u5FC3(home.html msg-tabs)\u540C\u6784\u2014\u2014
   \u5B98\u65B9\u516C\u544A / \u53D1\u7ED9\u6211 / \u7535\u8111\u63A8\u9001 \u5404\u81EA\u5206\u6BB5,\u884C=\u5FBD\u6807+\u77ED\u65F6\u95F4+\u6807\u9898(\u4E24\u884C)+\u6B63\u6587\u4E00\u884C\u6458\u8981,
   \u70B9\u6574\u884C\u8FDB\u8BE6\u60C5 pane(\u8FD4\u56DE\u952E\u56DE\u5217\u8868)\u3002\u6B64\u524D\u5DE5\u4F5C\u533A\u526F\u672C\u6F0F\u5E26\u8FD9\u7EC4 CSS(\u6B63\u5F0F\u7248\u955C\u50CF\u6709),
   \u6D4B\u8BD5\u526F\u672C\u7684\u4E0B\u62C9\u4E00\u76F4\u88F8\u5954,\u8FD9\u6B21\u968F\u6539\u7248\u4E00\u5E76\u8865\u9F50\u3002 */
.dshBrowserCtlMsgMask {
  position: fixed;
  inset: 0;
  z-index: 40;
  border: none;
  background: transparent;
  padding: 0;
  cursor: default;
}
.dshBrowserCtlMsgPop {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 41;
  width: min(340px, 88vw);
  max-height: min(440px, 70vh);
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-layer-1, var(--dshb-bg));
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
  overflow: hidden;
}
.dshBrowserCtlMsgPopHead {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 10px 12px 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlMsgPopTitle { flex: 1 1 auto; min-width: 0; }
/* \u8FD4\u56DE\u5217\u8868\u6309\u94AE(\u8BE6\u60C5 pane \u5DE6\u4E0A\u89D2) */
.dshBrowserCtlMsgBack {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  width: 22px;
  height: 22px;
  padding: 0;
  margin-left: -4px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex: 0 0 auto;
  /* \u4F2A\u5143\u7D20\u5B9A\u4F4D\u951A(\u70ED\u533A\u6269\u70ED\u7528,2026-12-04) */
  position: relative;
}
/* \u89E6\u63A7\u70ED\u533A\u6269\u70ED(2026-12-04):\u89C6\u89C9 22\xD722 \u4E0D\u53D8,\u900F\u660E\u4F2A\u5143\u7D20\u628A\u547D\u4E2D\u533A\u6269\u5230 38\xD738;
   \u5DE6\u7F18\u8D85\u754C\u90E8\u5206\u88AB\u5F39\u7A97 overflow:hidden \u88C1\u6389,\u65E0\u788D\u3002 */
.dshBrowserCtlMsgBack::after {
  content: '';
  position: absolute;
  inset: -8px;
}
.dshBrowserCtlMsgBack:hover {
  color: var(--dsw-alias-label-primary, inherit);
  background: var(--dsw-alias-bg-layer-2, var(--dshb-seg-on));
}
/* \u4E09\u5206\u6BB5 tab:\u5B98\u65B9\u516C\u544A / \u53D1\u7ED9\u6211 / \u7535\u8111\u63A8\u9001(\u4E0E\u624B\u673A .msg-tabs \u540C\u6B3E) */
.dshBrowserCtlMsgTabs {
  flex: 0 0 auto;
  display: flex;
  gap: 4px;
  margin: 2px 8px 6px;
  padding: 3px;
  background: var(--dsw-alias-bg-layer-2, var(--dshb-seg-on));
  border-radius: 10px;
}
.dshBrowserCtlMsgTab {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  font: inherit;
  font-size: 11.5px;
  line-height: 16px;
  padding: 4px 6px;
  /* \u9009\u4E2D\u6001\u5706\u89D2 = MsgTabs \u5BB9\u5668 radius 10 \u2212 padding 3 = 7px(\u540C .dshBrowserCtlTab \u53E3\u5F84) */
  border-radius: 7px;
  cursor: pointer;
  flex: 1 1 0;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}
.dshBrowserCtlMsgTab:hover { color: var(--dsw-alias-label-primary, inherit); }
.dshBrowserCtlMsgTab[data-on='true'] {
  background: var(--dsw-alias-fill-control-active, rgba(255, 255, 255, 0.12));
  color: var(--dsw-alias-label-primary, var(--dshb-text));
  font-weight: 600;
}
.dshBrowserCtlMsgTabN {
  font-size: 10px;
  color: var(--dsw-alias-accent-primary, var(--dshb-accent));
  font-variant-numeric: tabular-nums;
}
.dshBrowserCtlMsgTab[data-on='true'] .dshBrowserCtlMsgTabN { color: inherit; opacity: 0.75; }
.dshBrowserCtlMsgTools {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 0 12px 6px;
}
.dshBrowserCtlMsgTools .dshBrowserCtlMsgTab {
  flex: 0 0 auto;
  padding: 4px 8px;
  border: 1px solid var(--dsw-alias-border-l2, var(--line));
}
.dshBrowserCtlMsgTools .dshBrowserCtlMsgTab:disabled { opacity: 0.45; cursor: default; }
.dshBrowserCtlMsgList {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  padding: 0 8px 8px;
}
/* flex \u5217\u6EDA\u52A8\u5BB9\u5668\u5FC5\u987B\u7981\u5B50\u5143\u7D20\u6536\u7F29,\u5426\u5219\u5185\u5BB9\u88AB\u538B\u6241\u800C\u4E0D\u662F\u6EDA\u52A8(kb/10) */
.dshBrowserCtlMsgList > * { flex: 0 0 auto; }
.dshBrowserCtlMsgItem {
  appearance: none;
  border: none;
  background: transparent;
  font: inherit;
  color: inherit;
  text-align: left;
  width: 100%;
  box-sizing: border-box;
  padding: 9px 10px 8px;
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  cursor: pointer;
}
.dshBrowserCtlMsgItem:hover { background: var(--dsw-alias-bg-layer-2, var(--dshb-seg-on)); }
/* \u884C1:\u5206\u7C7B\u5FBD\u6807 + \u77ED\u65F6\u95F4 */
.dshBrowserCtlMsgRow1 {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.dshBrowserCtlMsgKind {
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  display: flex;
  align-items: center;
  gap: 6px;
}
.dshBrowserCtlMsgKindTag {
  flex: 0 0 auto;
  max-width: 72%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 6px;
  border-radius: 6px;
  font-size: 10.5px;
  line-height: 17px;
  color: var(--dsw-alias-state-success-primary, var(--dshb-ok));
  background: var(--dshb-ok-soft);
}
.dshBrowserCtlMsgKindTag[data-personal='true'],
.dshBrowserCtlMsgKindTag[data-cat='mine'] {
  color: var(--dsw-alias-accent-primary, var(--dshb-accent));
  background: var(--dshb-accent-soft);
}
/* \u7535\u8111\u63A8\u9001\u5FBD\u6807:\u4E2D\u6027\u7070(\u672C\u673A\u95F8\u673A\u5386\u53F2,\u65E0\u5B98\u65B9/\u5B9A\u5411\u8BED\u4E49) */
.dshBrowserCtlMsgKindTag[data-cat='feed'] {
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  background: var(--dshb-chip);
}
/* \u516C\u544A\u6837\u5F0F\u7740\u8272:\u4E0E\u624B\u673A/\u5B98\u7F51\u4E2A\u4EBA\u4E2D\u5FC3\u540C\u8272\u7CFB(kb/16.8 \u5951\u7EA6:info\u7070/update\u84DD/warning\u6A59/event\u7EFF) */
.dshBrowserCtlMsgKindTag[data-style='update'] {
  color: var(--dsw-alias-accent-primary, var(--dshb-accent));
  background: var(--dshb-accent-soft);
}
.dshBrowserCtlMsgKindTag[data-style='warning'] {
  color: var(--dsw-alias-state-warning-primary, var(--dshb-warn));
  background: var(--dshb-warn-soft);
}
.dshBrowserCtlMsgKindTag[data-style='event'] {
  color: var(--dsw-alias-state-success-primary, var(--dshb-ok));
  background: var(--dshb-ok-soft);
}
.dshBrowserCtlMsgTime {
  margin-left: auto;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
/* \u6807\u9898:\u672A\u8BFB\u52A0\u7C97,\u6700\u591A\u4E24\u884C\u622A\u65AD(\u4E0E\u624B\u673A\u5217\u8868\u884C\u540C\u6B3E) */
.dshBrowserCtlMsgTitle {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  font-size: 13px;
  line-height: 19px;
  font-weight: 400;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
}
.dshBrowserCtlMsgTitleText {
  flex: 1 1 auto;
  min-width: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}
.dshBrowserCtlMsgItem[data-unread='true'] .dshBrowserCtlMsgTitle {
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dshBrowserCtlMsgUnreadDot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dshb-danger);
  transform: translateY(-1px);
}
/* \u6B63\u6587:\u5217\u8868\u91CC\u53EA\u7559\u4E00\u884C\u6458\u8981 */
.dshBrowserCtlMsgBody {
  display: block;
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.dshBrowserCtlMsgEmpty {
  padding: 26px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
.dshBrowserCtlMsgErr {
  margin: 0;
  padding: 0 12px 10px;
  font-size: 11.5px;
  line-height: 17px;
  color: var(--dsw-alias-state-error-primary, var(--dshb-danger));
}
.dshBrowserCtlMsgFoot {
  flex: 0 0 auto;
  padding: 8px 12px 10px;
  border-top: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
}
/* \u8BE6\u60C5 pane:\u5217\u8868\u884C\u70B9\u5F00\u540E\u7684\u5168\u6587\u89C6\u56FE(\u8FD4\u56DE\u6309\u94AE\u5728\u5F39\u7A97\u5934\u90E8) */
.dshBrowserCtlMsgDetail {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
  padding: 2px 12px 12px;
}
.dshBrowserCtlMsgDetail > * { flex: 0 0 auto; max-width: 100%; }
.dshBrowserCtlMsgDTitle {
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
  word-break: break-word;
}
.dshBrowserCtlMsgDMeta {
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  font-variant-numeric: tabular-nums;
}
.dshBrowserCtlMsgDBody {
  margin: 0;
  font-size: 12.5px;
  line-height: 19px;
  color: var(--dsw-alias-label-secondary, var(--dshb-muted));
  white-space: pre-wrap;
  word-break: break-word;
}
.dshBrowserCtlMsgDBtns {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.dshBrowserCtlMsgDBtn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-accent-primary, var(--dshb-accent));
  font-size: 12px;
  line-height: 17px;
  text-decoration: none;
  cursor: pointer;
  max-width: 100%;
  word-break: break-all;
}
.dshBrowserCtlMsgDBtn:hover {
  background: var(--dsw-alias-bg-layer-2, var(--dshb-seg-on));
  text-decoration: none;
}
/* ---------- \u5DE5\u5355\u53CD\u9988\u5F39\u7A97 ---------- */
.dshBrowserCtlPanelTicket { width: min(600px, 94vw); overflow: hidden; }
.dshBrowserCtlTicketBody {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding-right: 2px;
}
.dshBrowserCtlTicketBody > * { flex: 0 0 auto; }
.dshBrowserCtlTicketInput {
  width: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  font: inherit;
  font-size: 13px;
  line-height: 19px;
  color: var(--dsw-alias-label-primary, inherit);
  background: transparent;
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  border-radius: 9px;
  outline: none;
}
.dshBrowserCtlTicketInput:focus { border-color: var(--dshb-accent); }
.dshBrowserCtlTicketDest {
  display: flex; flex-direction: column; gap: 3px; width: 100%;
  margin: 0 0 8px; padding: 10px 12px; text-align: left;
  border-radius: 9px; border: none;
  /* B1 \u6536\u7F16:\u88F8 button \u539F\u4E3A\u900F\u660E\u5E95,\u5F52\u5165 soft(\u7070\u5E95)\u5BB6\u65CF,\u4E0E BtnSoft \u540C\u4E00\u53D8\u91CF\u6765\u6E90 */
  background: var(--dsw-alias-fill-control-secondary, var(--dshb-soft));
  color: inherit; font: inherit; cursor: pointer;
}
.dshBrowserCtlTicketDest:hover { background: var(--dsw-alias-bg-layer-2, var(--dshb-seg-on)); }
.dshBrowserCtlTicketDest:disabled { opacity: .5; cursor: default; }
.dshBrowserCtlTicketDestTitle { font-size: 13px; font-weight: 600; line-height: 18px; }
.dshBrowserCtlTicketDestDesc { font-size: 11.5px; line-height: 16px; color: var(--dsw-alias-label-tertiary, var(--dshb-faint)); }

/* ============================================================
   B3 \u89C6\u89C9\u7EDF\u4E00 \xB7 \u8FFD\u52A0\u533A(panel-b3,2026-11-26,B2 \u5E76\u884C\u671F\u53EA\u5141\u8BB8\u672C\u533A\u8FFD\u52A0)
   \u5BF9\u7167 docs/notes/panel-restructure-20261126/mockups P1-P7\u300C\u7B80\u6D01\u9AD8\u7EA7\u300D\u53E3\u5F84\u3002
   \u672C\u533A\u5185\u7684\u65E2\u6709\u7C7B\u96F6\u6539\u52A8;\u653E\u884C\u540E\u65E2\u6709\u7C7B\u6539\u5F15 token\u3001\u5361\u7247 JSX \u6536\u7F16\u4E5F\u4EE5\u672C\u533A\u4E3A\u951A\u3002
   ============================================================ */

/* ---------- B3.1 \u8272\u677F token(\u6563\u843D hex \u7684\u552F\u4E00\u5F52\u5BBF) ----------
   \u524D\u7F00 --dshb- \u907F\u514D\u4E0E\u5BBF\u4E3B --dsw-alias-* \u6DF7\u540D\u3002\u6DF1\u8272=\u9ED8\u8BA4(mockup \u5B9E\u6D4B\u503C);
   \u6D45\u8272\u5BBF\u4E3B\u6574\u7EC4\u7FFB\u8F6C(prefers-color-scheme: light)\u2014\u2014\u6B64\u524D\u53EA\u6709\u6DF1\u8272 fallback,
   \u6D45\u8272\u5BBF\u4E3B\u4E0B\u786C\u7F16\u7801\u8272\u5931\u6548(B3 \u8865\u5168)\u3002hex \u53EA\u5141\u8BB8\u51FA\u73B0\u5728\u672C\u533A\u3002 */
:root {
  /* \u552F\u4E00\u5B9E\u8272\u5E95=\u9762\u677F\u5E95;\u5361\u7247/\u5206\u533A\u4E00\u5F8B\u900F\u660E\u5E95,\u5C42\u6B21=\u63CF\u8FB9 + \u767D\u8272 alpha \u53E0\u52A0\u5C42
     (2026-11-26 \u7528\u6237\u5B9E\u6D4B\u62CD\u677F:\u5B9E\u8272\u504F\u84DD\u5361\u5E95 #232630 \u89C2\u611F\u53D1\u84DD,\u56DE\u5F52\u65E7\u7248\u900F\u660E\u5361+\u63CF\u8FB9) */
  --dshb-bg: #1b1d22;
  --dshb-border: #2a2c33;
  --dshb-inset: rgba(255, 255, 255, 0.03);
  /* \u5185\u6846\u5206\u533A\u63CF\u8FB9(2026-11-27 \u7528\u6237\u53CD\u9988\u300C\u5206\u533A\u5185\u6846\u56DE\u5F52\u300D):\u6DF1=7% \u767D alpha(5.5-8% \u5E26\u5185);
     \u6D45\u8272\u6863=#dcdfe4(--dshb-border \u6D45\u8272\u540C\u503C,\u6D45\u5E95\u4E0A\u767D alpha \u4E0D\u53EF\u89C1) */
  --dshb-inset-border: rgba(255, 255, 255, 0.07);
  /* \u5206\u5272\u7EBF:\u5F3A=\u5361\u5916\u63CF\u8FB9\u7EA7,\u5F31=\u884C\u5206\u9694 */
  --dshb-div: rgba(255, 255, 255, 0.055);
  --dshb-div-soft: rgba(255, 255, 255, 0.04);
  /* \u6587\u5B57\u4E09\u7EA7:\u6B63\u6587 / \u6B21\u8981 / \u5F31\u5316 */
  --dshb-text: #e8eaed;
  --dshb-muted: #9aa0a8;
  --dshb-faint: #8b8f98;
  /* \u8BED\u4E49\u8272 + \u4F4E\u9971\u548C\u5E95(\u5FBD\u6807/dsoft \u7EDF\u4E00 13-16% \u900F\u660E\u5EA6,\u5F3A\u8C03\u8272\u514B\u5236) */
  --dshb-accent: #3d7eff;
  --dshb-accent-soft: rgba(61, 126, 255, 0.15);
  --dshb-accent-text: #9db9ff;
  --dshb-ok: #34b371;
  --dshb-ok-soft: rgba(52, 179, 113, 0.13);
  --dshb-danger: #e5655c;
  --dshb-danger-soft: rgba(229, 101, 92, 0.13);
  --dshb-danger-soft-hover: rgba(229, 101, 92, 0.2);
  --dshb-danger-soft-active: rgba(229, 101, 92, 0.26);
  --dshb-warn: #e69138;
  --dshb-warn-soft: rgba(230, 145, 56, 0.15);
  /* \u63A7\u4EF6\u9762:\u6309\u94AE\u8F6F\u5E95 / chip / \u5206\u6BB5\u9009\u4E2D / \u5F00\u5173\u8F68(\u5168\u90E8\u767D\u8272 alpha,\u6D45\u8272\u5BBF\u4E3B\u7531\u6D45\u8272\u7EC4\u7FFB\u8F6C) */
  --dshb-soft: rgba(255, 255, 255, 0.08);
  --dshb-chip: rgba(255, 255, 255, 0.06);
  --dshb-seg-on: rgba(255, 255, 255, 0.12);
  --dshb-toggle: rgba(255, 255, 255, 0.18);
  --dshb-mask: rgba(8, 10, 14, 0.45);
  --dshb-contrast: #ffffff;
  --dshb-qr-bg: #ffffff;
}
@media (prefers-color-scheme: light) {
  :root {
    --dshb-bg: #f6f7f9;
    --dshb-border: #dcdfe4;
    --dshb-inset: rgba(0, 0, 0, 0.03);
    --dshb-inset-border: #dcdfe4;
    --dshb-div: rgba(16, 20, 28, 0.09);
    --dshb-div-soft: rgba(16, 20, 28, 0.06);
    --dshb-text: #22262c;
    --dshb-muted: #5f6570;
    --dshb-faint: #8a909b;
    --dshb-accent: #2f66e0;
    --dshb-accent-soft: rgba(47, 102, 224, 0.1);
    --dshb-accent-text: #2f66e0;
    --dshb-ok: #22945c;
    --dshb-ok-soft: rgba(34, 148, 92, 0.12);
    --dshb-danger: #cc4a42;
    --dshb-danger-soft: rgba(204, 74, 66, 0.1);
    --dshb-danger-soft-hover: rgba(204, 74, 66, 0.17);
    --dshb-danger-soft-active: rgba(204, 74, 66, 0.24);
    --dshb-warn: #b97a1f;
    --dshb-warn-soft: rgba(185, 122, 31, 0.12);
    --dshb-soft: rgba(0, 0, 0, 0.06);
    --dshb-chip: rgba(0, 0, 0, 0.05);
    --dshb-seg-on: rgba(0, 0, 0, 0.1);
    --dshb-toggle: rgba(0, 0, 0, 0.16);
    --dshb-mask: rgba(16, 20, 28, 0.28);
    --dshb-contrast: #ffffff;
    --dshb-qr-bg: #ffffff;
  }
}

/* ---------- B3.2 \u72B6\u6001\u8272\u8C03\u94A9\u5B50(\u5361\u7247\u5934\u90E8\u53F3\u4FA7\u72B6\u6001\u5B57/\u9519\u8BEF\u7EA2\u5B57/toast) ----------
   \u653E\u884C\u540E push \u7B49\u5361\u7684\u5185\u8054 style={{ color: ... }} \u6539\u6302 data-tone / \u4E13\u7C7B,\u4E0D\u518D\u5199\u8272\u503C\u3002 */
.dshBrowserCtlCardStat[data-tone='ok'] { color: var(--dshb-ok); }
.dshBrowserCtlCardStat[data-tone='muted'] { color: var(--dshb-faint); font-weight: 400; }
/* \u6298\u53E0\u884C(\u5361\u5185\u300C\u624B\u52A8\u53D1\u9001 / \u6D4B\u8BD5 \u25BC\u300D\u7B49):chevron+\u6807\u9898+\u53F3\u4FA7\u5F31\u5316\u63D0\u793A */
.dshBrowserCtlFoldChev {
  display: inline-flex;
  flex: none;
  color: var(--dsw-alias-label-tertiary, var(--dshb-faint));
  transition: transform .15s ease;
}
.dshBrowserCtlFoldChev[data-open='true'] { transform: rotate(90deg); }
.dshBrowserCtlFoldLabel { font-size: 13px; line-height: 18px; font-weight: 500; }
/* \u8D26\u53F7\u5361\u300C\u5DF2\u767B\u5F55 \xB7 \u90AE\u7BB1 \xB7 \u7AEF\u53E3\u300D\u884C(JSX \u5DF2\u5F15\u7528\u3001\u6B64\u524D\u6F0F\u5B9A\u4E49,\u968F B3 \u8865\u9F50) */
.dshBrowserCtlCfgAcctLine {
  font-size: 12px;
  line-height: 17px;
  color: var(--dsw-alias-label-primary, var(--dshb-text));
  word-break: break-all;
}
/* \u300C\u5FFD\u7565\u6B64\u7248\u672C\u300D\u884C\u5BB9\u5668(JSX \u5DF2\u5F15\u7528\u3001\u6B64\u524D\u6F0F\u5B9A\u4E49) */
.dshBrowserCtlAboutUpdateIgnoreRow { display: flex; margin-top: 2px; }
.dshBrowserCtlCardDescErr {
  margin: 0;
  font-size: 11.5px;
  line-height: 16px;
  color: var(--dshb-danger);
}
/* \u884C\u5185\u53CD\u9988:\u6210\u529F\u6CBF\u7528 PairedMsg \u7684\u7EFF;\u5931\u8D25\u7FFB\u7EA2(\u4E0D\u7834\u574F\u65E2\u6709\u9ED8\u8BA4\u8272) */
.dshBrowserCtlPairedMsg[data-ok='false'] { color: var(--dshb-danger); }

/* ---------- B3.3 \u5DE5\u5355\u5F39\u7A97:\u5185\u8054\u6837\u5F0F\u6536\u7F16\u76EE\u6807\u7C7B ----------
   \u5BF9\u5E94 ticket.jsx \u73B0\u5B58 10 \u5904\u5185\u8054 style(\u5BFC\u51FA\u6210\u529F\u6846/\u53BB\u5411\u6807\u9898/\u8DEF\u5F84\u8865\u8F93\u884C),\u653E\u884C\u540E\u66FF\u6362\u3002 */
.dshBrowserCtlTicketActions { justify-content: flex-start; }
.dshBrowserCtlTicketDone {
  margin: 12px 0 2px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--dshb-ok-soft);
}
.dshBrowserCtlTicketDoneTitle {
  font-size: 12.5px;
  line-height: 18px;
  font-weight: 500;
  color: var(--dshb-ok);
  margin-bottom: 4px;
}
.dshBrowserCtlTicketDonePath {
  font-size: 11.5px;
  line-height: 1.5;
  word-break: break-all;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: var(--dshb-muted);
}
.dshBrowserCtlTicketDoneBtns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.dshBrowserCtlTicketDestHead {
  margin: 14px 0 6px;
  font-size: 12.5px;
  line-height: 18px;
  font-weight: 600;
  color: var(--dshb-text);
}
.dshBrowserCtlTicketPickRow {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
  align-items: center;
}
.dshBrowserCtlTicketPickInput { flex: 1 1 220px; min-width: 0; }
.dshBrowserCtlTicketNoteEnd { margin-top: 12px; }

/* ---------- \u6211\u7684\u5DE5\u5355\uFF08\u53EA\u8BFB\uFF0C2026-12-24\uFF09 ---------- */
.dshBrowserCtlMyTickets {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 12px;
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  border-radius: 12px;
}
.dshBrowserCtlMyTicketsHead { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.dshBrowserCtlMyTicketsTitle { font-size: 13px; line-height: 18px; font-weight: 600; }
.dshBrowserCtlMyTicketsSub { margin-top: 2px; font-size: 11.5px; line-height: 16px; color: var(--dshb-faint); }
.dshBrowserCtlMyTicketsEmpty { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dshb-muted); }
.dshBrowserCtlMyTicketsTools { display: flex; align-items: center; gap: 8px; }
.dshBrowserCtlMyTicketsFilter {
  padding: 5px 8px; border-radius: 8px; font: inherit; font-size: 11.5px; cursor: pointer;
  color: var(--dshb-muted); background: transparent;
  border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
}
.dshBrowserCtlMyTicketsFilter[data-on='true'] { color: var(--dshb-accent-text); background: var(--dshb-accent-soft); border-color: transparent; }
.dshBrowserCtlMyTicketsItem {
  display: flex; flex-direction: column; gap: 4px; width: 100%;
  padding: 9px 10px; text-align: left; font: inherit; color: inherit; cursor: pointer;
  border-radius: 10px; border: 1px solid var(--dsw-alias-border-l2, var(--dshb-border));
  background: var(--dsw-alias-fill-control-secondary, var(--dshb-soft));
}
.dshBrowserCtlMyTicketsItem[data-unread='true'] { border-color: var(--dshb-accent); }
.dshBrowserCtlMyTicketsItemHead { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dshBrowserCtlMyTicketsStatus { font-size: 11.5px; line-height: 16px; font-weight: 600; color: var(--dshb-ok); }
.dshBrowserCtlMyTicketsId { font-size: 11px; line-height: 16px; color: var(--dshb-faint); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.dshBrowserCtlMyTicketsItemTitle { font-size: 13px; line-height: 19px; font-weight: 600; }
.dshBrowserCtlMyTicketsMeta { font-size: 11.5px; line-height: 16px; color: var(--dshb-faint); overflow-wrap: anywhere; }
.dshBrowserCtlMyTicketsUnread { font-size: 11px; line-height: 16px; font-weight: 600; color: var(--dshb-accent-text); }
.dshBrowserCtlMyTicketDetail { display: flex; flex-direction: column; gap: 8px; }
.dshBrowserCtlMyTicketsBack {
  align-self: flex-start; padding: 0; border: none; background: none; cursor: pointer;
  color: var(--dshb-accent-text); font: inherit; font-size: 12px; line-height: 18px;
}
.dshBrowserCtlMyTicketsTimelineTitle { margin-top: 2px; font-size: 12px; line-height: 18px; font-weight: 600; color: var(--dshb-muted); }
.dshBrowserCtlMyTicketsPost { display: flex; flex-direction: column; gap: 3px; padding-left: 8px; border-left: 2px solid var(--dsw-alias-border-l2, var(--dshb-border)); }
.dshBrowserCtlMyTicketsPostMeta { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; line-height: 16px; color: var(--dshb-faint); }
.dshBrowserCtlMyTicketsPostBody { font-size: 12.5px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }

/* ---------- \u8FDE\u63A5\u4F53\u68C0\uFF082026-12-24\uFF09 ---------- */
.dshBrowserCtlHealthOverall { font-size: 12px; font-weight: 600; color: var(--dshb-muted); }
.dshBrowserCtlHealthOverall[data-state='ok'] { color: var(--dshb-ok); }
.dshBrowserCtlHealthOverall[data-state='warn'] { color: var(--dshb-warn); }
.dshBrowserCtlHealthOverall[data-state='fail'] { color: var(--dshb-danger); }
.dshBrowserCtlHealthSub { margin: 0; font-size: 12px; line-height: 17px; color: var(--dshb-muted); }
.dshBrowserCtlHealthRow {
  display: grid;
  grid-template-columns: 46px minmax(112px, 0.8fr) minmax(0, 1.3fr);
  gap: 5px 8px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--dshb-div);
  font-size: 12px;
  line-height: 17px;
}
.dshBrowserCtlHealthState { font-weight: 600; color: var(--dshb-muted); }
.dshBrowserCtlHealthRow[data-state='ok'] .dshBrowserCtlHealthState { color: var(--dshb-ok); }
.dshBrowserCtlHealthRow[data-state='warn'] .dshBrowserCtlHealthState { color: var(--dshb-warn); }
.dshBrowserCtlHealthRow[data-state='fail'] .dshBrowserCtlHealthState { color: var(--dshb-danger); }
.dshBrowserCtlHealthLabel { font-weight: 600; }
.dshBrowserCtlHealthDetail { color: var(--dshb-muted); overflow-wrap: anywhere; }
@media (max-width: 520px) {
  .dshBrowserCtlHealthRow { grid-template-columns: 46px minmax(0, 1fr); }
  .dshBrowserCtlHealthDetail { grid-column: 2; }
}

/* ---------- B3.4 \u8D26\u53F7\u5361:\u5185\u8054\u6837\u5F0F\u6536\u7F16\u76EE\u6807\u7C7B ----------
   \u5BF9\u5E94 account.jsx \u73B0\u5B58 4 \u5904\u5185\u8054 style(\u6388\u6743\u94FE\u63A5 / \u300C\u6216\u300D\u5206\u9694\u884C / \u5BC6\u7801\u767B\u5F55\u8F93\u5165\u6846
   inputCss \u5BF9\u8C61),\u653E\u884C\u540E\u66FF\u6362;\u8F93\u5165\u6846\u5BF9\u9F50 CfgField input \u5BB6\u65CF(\u5D4C\u5165\u5E95+\u805A\u7126\u63CF\u8FB9)\u3002 */
.dshBrowserCtlAcctLink {
  color: var(--dshb-accent-text);
  word-break: break-all;
}
.dshBrowserCtlAcctOr {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  margin: 10px 0 4px;
  font-size: 11px;
  color: var(--dshb-faint);
}
.dshBrowserCtlAcctOrLine {
  flex: 1 1 auto;
  height: 1px;
  background: var(--dshb-chip);
}
.dshBrowserCtlAcctInput {
  width: 100%;
  box-sizing: border-box;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--dshb-div);
  border-radius: 8px;
  background: transparent;
  color: var(--dshb-text);
  font-size: 13px;
  font-family: inherit;
  outline: none;
}
.dshBrowserCtlAcctInput:focus { border-color: var(--dshb-accent); }

/* ---------- B3.5 \u4E00\u952E\u81EA\u66F4\u65B0:\u9519\u8BEF\u6001\u5305\u88F9(\u5185\u8054 style \u6536\u7F16) ---------- */
.dshBrowserCtlUpdateErrWrap {
  display: inline-flex;
  flex-direction: column;
  gap: 4px;
  align-items: flex-start;
  max-width: 100%;
}
.dshBrowserCtlUpdateErrWrap .dshBrowserCtlAboutUpdateErr { overflow-wrap: anywhere; }

/* ---------- B3.6 \u5185\u6846\u5206\u533A\u9AA8\u67B6(devices.jsx Inset \u5F15\u7528) ----------
   \u53E3\u5F84\u6CBF\u9769:\u2460\u5B9E\u8272\u6DF1\u5E95 #1e2128 \u88AB\u6BD9(\u7B2C\u4E09\u79CD\u6DF1\u5E95\u8272);\u2461\u5B9E\u8272\u5361\u5E95 #232630 \u88AB\u6BD9(\u53D1\u84DD),
   HEAD=\u5361\u300C\u900F\u660E\u5E95+\u63CF\u8FB9\u300D+\u5206\u533A\u65E0\u6846;\u24622026-11-27 \u7528\u6237\u53CD\u9988\u300C\u5206\u533A\u5185\u6846\u56DE\u5F52\u300D\u2014\u2014
   \u7ED3\u5408\u524D\u4E24\u8F6E\u53E3\u5F84,\u6846\u4E0D\u8BB8\u5B9E\u8272\u6DF1\u5E95:\u7EC6\u63CF\u8FB9(1px --dshb-inset-border,\u6DF1=7% \u767D alpha/
   \u6D45=#dcdfe4)+ \u6781\u4F4E\u900F\u660E\u5EA6\u5E95(--dshb-inset,\u6DF1 3% \u767D alpha/\u6D45 3% \u9ED1 alpha)\u3002
   \u4E25\u7981\u5B9E\u8272\u504F\u84DD\u7070(#1e2128/#232630)\u56DE\u6F6E\u3002\u5206\u533A\u6807\u9898(12px/600)\u8FDB\u6846\u5185\u9996\u884C(InsetHead)\u3002
   \u540C\u8BED\u4E49\u5206\u533A(\u5B89\u5168\u5361\u51ED\u8BC1\u5C55\u5F00\u533A SigDevs/\u63A8\u9001\u5361\u7F16\u8F91\u5668 MsgCard/\u6700\u8FD1\u63A8\u9001 PairedList)\u540C\u6846\u3002 */
.dshBrowserCtlInsetBox {
  margin: 0 0 8px;
  padding: 2px 12px 4px;
  border: 1px solid var(--dshb-inset-border, var(--dshb-div));
  border-radius: 12px;
  background: var(--dshb-inset);
}
/* \u5206\u533A\u6807\u9898\u884C:\u6846\u5185\u9996\u884C(devices.jsx Inset \u539F\u5185\u8054\u6536\u7F16;\u4E0A 8px+\u6846 2px=10px \u4E0E\u65E7\u7248\u4E00\u81F4)\u3002
   2026-11-27 \u7528\u6237\u53CD\u9988\u2461:\u6807\u9898\u4E0E\u5185\u5BB9\u4E4B\u95F4\u52A0\u4E00\u9053\u6D45\u7EC6\u5206\u5272\u7EBF,\u53E3\u5F84\u590D\u7528\u8BBE\u5907\u9875 InRow \u7684
   \u884C\u5206\u9694\u7EBF(dsw-alias-border-l1),\u4E0D\u53D1\u660E\u7B2C\u4E8C\u79CD\u7EBF\u3002 */
.dshBrowserCtlInsetHead {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0 6px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, var(--dshb-div));
  font-size: 12px;
  font-weight: 600;
  color: var(--dsw-alias-label-tertiary, #8b8f98);
}
`;

// src/client/install-styles.js
function installStyles() {
  let style = document.querySelector(`style[data-plugin="${STYLE_ID}"]`);
  if (style === null) {
    style = document.createElement("style");
    style.dataset.plugin = STYLE_ID;
    document.head.append(style);
  }
  if (style.textContent !== css) style.textContent = css;
  return () => {
  };
}

// src/client/icons.jsx
var import_jsx_runtime = require("react/jsx-runtime");
var svgProps = {
  width: 14,
  height: 14,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  style: { verticalAlign: "-2px", marginRight: 3, flex: "none" }
};
var Svg = {
  phone: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "5.5", y: "2.5", width: "13", height: "19", rx: "2.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M10.5 18.5h3" })
  ] }),
  iphone: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "6", y: "2.5", width: "12", height: "19", rx: "2.8" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M9.8 4.8h4.4" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M10.8 18.6h2.4" })
  ] }),
  desk: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "2.5", y: "3.5", width: "19", height: "13", rx: "2" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8.5 20.5h7M12 16.5v4" })
  ] }),
  lap: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "4", y: "4.5", width: "16", height: "11", rx: "1.8" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M2 19.5h20" })
  ] }),
  robot: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "4", y: "7", width: "16", height: "12", rx: "3" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 3v4" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "9", cy: "12.5", r: "1.2", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "15", cy: "12.5", r: "1.2", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M9.5 16h5" })
  ] }),
  peng: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ellipse", { cx: "12", cy: "13", rx: "7", ry: "8.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 4.5v3" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "9.2", cy: "10.5", r: "1.1", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "14.8", cy: "10.5", r: "1.1", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M9.8 16.5q2.2 1.8 4.4 0" })
  ] }),
  wrench: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M14.5 6.5a4 4 0 1 0 4.9 4.9l-2.6-2.6 2-2z" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M11.8 9.2 3.5 17.5a2 2 0 0 0 2.8 2.8l8.3-8.3" })
  ] }),
  globe: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "12", r: "9" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3 12h18" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 3a14 14 0 0 1 3.6 9A14 14 0 0 1 12 21a14 14 0 0 1-3.6-9A14 14 0 0 1 12 3z" })
  ] }),
  shield: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 2.5 19.5 6v5.5c0 4.4-3.2 8.3-7.5 9.5-4.3-1.2-7.5-5.1-7.5-9.5V6z" }) }),
  check: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "m4.5 12.5 5 5 10-11" }) }),
  ban: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "12", r: "9" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "m5.7 5.7 12.6 12.6" })
  ] }),
  lock: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "4.5", y: "10.5", width: "15", height: "10.5", rx: "2.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8 10.5V7a4 4 0 0 1 8 0v3.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "15.5", r: "1.3", fill: "currentColor", stroke: "none" })
  ] }),
  clip: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "8", y: "2.5", width: "8", height: "4", rx: "1.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M16 4.5h1.5A2.5 2.5 0 0 1 20 7v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 20V7a2.5 2.5 0 0 1 2.5-2.5H8" })
  ] }),
  link: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M10 13a5 5 0 0 0 7.5.5l2.5-2.5a5 5 0 0 0-7-7L11.5 5.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M14 11a5 5 0 0 0-7.5-.5L4 13a5 5 0 0 0 7 7l1.5-1.5" })
  ] }),
  bell: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M10 20a2.2 2.2 0 0 0 4 0" })
  ] }),
  // 头部「通知中心」铃铛:去掉通用图标外边距,与 info/gear 等头部小图标对齐
  bellHead: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, style: { ...svgProps.style, marginRight: 0 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M10 20a2.2 2.2 0 0 0 4 0" })
  ] }),
  // 头部小图标按钮专用:去掉通用图标的外边距,保持按钮内居中对齐
  info: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, style: { ...svgProps.style, marginRight: 0 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "12", r: "9" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 11v5.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 7.5h.01" })
  ] }),
  gear: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, style: { ...svgProps.style, marginRight: 0 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "12", r: "3" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.2 5.2l2.1 2.1M16.7 16.7l2.1 2.1M18.8 5.2l-2.1 2.1M7.3 16.7l-2.1 2.1" })
  ] }),
  download: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("polyline", { points: "7 10 12 15 17 10" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("line", { x1: "12", y1: "15", x2: "12", y2: "3" })
  ] }),
  person: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, style: { ...svgProps.style, marginRight: 0 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "7.5", r: "3.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M4.5 20a7.5 7.5 0 0 1 15 0" })
  ] }),
  ticket: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, style: { ...svgProps.style, marginRight: 0 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M21 12a8 8 0 0 1-8 8H4.5l2.4-2.4A8 8 0 1 1 21 12z" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8.5 10.5h7M8.5 13.5h4.5" })
  ] }),
  group: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { ...svgProps, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "9", cy: "8.5", r: "3.2" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3.5 19.5a5.5 5.5 0 0 1 11 0" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "16.5", cy: "9.5", r: "2.6" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M15.5 14.6a4.8 4.8 0 0 1 5 4.9" })
  ] }),
  // GitHub 品牌标记(实心,头部/爱心卡共用):不用外链图标,一眼能认出是去哪。
  // viewBox 24 不变,但路径本身占满 2..22,视觉比描边图标更"满",头部 13px 渲染刚好
  github: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps, style: { ...svgProps.style, marginRight: 0 }, fill: "currentColor", stroke: "none", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49 0-.24-.01-1.03-.01-1.87-2.78.62-3.37-1.2-3.37-1.2-.45-1.19-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.05 1.53 1.05.89 1.57 2.34 1.12 2.91.86.09-.66.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05a9.4 9.4 0 0 1 2.5-.34c.85 0 1.71.12 2.5.34 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .27.18.59.69.49A10.23 10.23 0 0 0 22 12.23C22 6.58 17.52 2 12 2z" }) }),
  // 星标(求 star 条装饰):实心五角星,跟当前文字色(黄)走(替代 emoji「⭐」,各端渲染一致)
  star: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { ...svgProps, style: { ...svgProps.style, marginRight: 0 }, fill: "currentColor", stroke: "none", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 2.7 14.9 8.6 21.4 9.5 16.7 14.1 17.8 20.5 12 17.5 6.2 20.5 7.3 14.1 2.6 9.5 9.1 8.6z" }) })
};
function CtlIcon({ size = 16 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "svg",
    {
      "data-icon": "browserctl",
      width: size,
      height: size,
      viewBox: "0 0 16 16",
      fill: "none",
      xmlns: "http://www.w3.org/2000/svg",
      "aria-hidden": "true",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "1.5", y: "2.5", width: "13", height: "9", rx: "1.5", stroke: "currentColor", strokeWidth: "1.25" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M5 14h6M8 11.5V14", stroke: "currentColor", strokeWidth: "1.25", strokeLinecap: "round" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M4.5 6.5 6.5 8.5 4.5 10.5", stroke: "currentColor", strokeWidth: "1.25", strokeLinecap: "round", strokeLinejoin: "round" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8.5 10.5h3", stroke: "currentColor", strokeWidth: "1.25", strokeLinecap: "round" })
      ]
    }
  );
}

// src/client/ui.jsx
var import_react = require("react");
var import_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
var import_jsx_runtime2 = require("react/jsx-runtime");
var BTN_SOFT_SKIP = /^dshBrowserCtl(Header|Launcher)/;
var BTN_DANGER_RE = /dshBrowserCtlBtnDanger/;
var Button = (0, import_react.forwardRef)(function Button2({ variant = "ghost", className, children, ...rest }, ref) {
  const soft = children != null && (variant === "ghost" || variant === "secondary") && !(typeof className === "string" && (BTN_SOFT_SKIP.test(className) || BTN_DANGER_RE.test(className)));
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    import_dsh_client_ui_primitives.Button,
    {
      ref,
      ...rest,
      variant: variant === "secondary" ? "ghost" : variant,
      className: soft ? "dshBrowserCtlBtnSoft" + (className ? " " + className : "") : className,
      children
    }
  );
});
var MODAL_Z_BASE = 1e3;
var MODAL_Z_PROMPT = 1020;
var MODAL_STACK = [];
function modalFocusables(root) {
  if (!root || typeof root.querySelectorAll !== "function") return [];
  try {
    return Array.prototype.slice.call(root.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((el) => el && el.getAttribute && el.getAttribute("aria-hidden") !== "true");
  } catch {
    return [];
  }
}
function BaseModal({ t, title, subtitle, onClose, className, overlayClassName, z, children }) {
  const closeRef = (0, import_react.useRef)(onClose);
  closeRef.current = onClose;
  const panelRef = (0, import_react.useRef)(null);
  (0, import_react.useEffect)(() => {
    const entry = { close: () => closeRef.current() };
    MODAL_STACK.push(entry);
    let prevFocus = null;
    try {
      prevFocus = document.activeElement;
    } catch {
    }
    const focusFirst = () => {
      const nodes = modalFocusables(panelRef.current);
      const target = nodes[0] || panelRef.current;
      try {
        target && target.focus && target.focus({ preventScroll: true });
      } catch {
      }
    };
    focusFirst();
    const onKeyDown = (event) => {
      if (MODAL_STACK[MODAL_STACK.length - 1] !== entry) return;
      if (event.key === "Escape") {
        event.preventDefault();
        entry.close();
        return;
      }
      if (event.key !== "Tab") return;
      const nodes = modalFocusables(panelRef.current);
      if (!nodes.length) {
        event.preventDefault();
        try {
          panelRef.current && panelRef.current.focus && panelRef.current.focus();
        } catch {
        }
        return;
      }
      const active = document.activeElement;
      const idx = nodes.indexOf(active);
      if (event.shiftKey) {
        if (idx <= 0) {
          event.preventDefault();
          try {
            nodes[nodes.length - 1].focus();
          } catch {
          }
        }
      } else if (idx === -1 || idx === nodes.length - 1) {
        event.preventDefault();
        try {
          nodes[0].focus();
        } catch {
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const i = MODAL_STACK.indexOf(entry);
      if (i >= 0) MODAL_STACK.splice(i, 1);
      try {
        prevFocus && prevFocus.focus && prevFocus.focus();
      } catch {
      }
    };
  }, []);
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "div",
    {
      className: "dshBrowserCtlOverlay" + (overlayClassName ? " " + overlayClassName : ""),
      style: z && z !== MODAL_Z_BASE ? { zIndex: z } : void 0,
      role: "dialog",
      "aria-modal": "true",
      "aria-label": title,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { className: "dshBrowserCtlOverlayMask", type: "button", "aria-label": t("close"), onClick: onClose }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { ref: panelRef, tabIndex: -1, className: "dshBrowserCtlPanel" + (className ? " " + className : ""), children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("header", { className: "dshBrowserCtlHeader", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h1", { children: title }),
              subtitle ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: subtitle }) : null
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_dsh_client_ui_primitives.Tooltip, { label: t("close"), children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Button, { variant: "ghost", size: "sm", "aria-label": t("close"), icon: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_dsh_client_ui_primitives.IconCloseOutlineRegular, {}), onClick: onClose }) })
          ] }),
          children
        ] })
      ]
    }
  );
}

// src/client/overlay.jsx
var import_react22 = require("react");

// src/client/hooks.js
var import_react2 = require("react");

// src/client/poll.js
function startPoll(intervalMs, task) {
  let stopped = false;
  let next = null;
  let deadline = null;
  let current = null;
  function cancel() {
    clearTimeout(next);
    clearTimeout(deadline);
    current?.abort();
    current = null;
  }
  function stop() {
    stopped = true;
    cancel();
  }
  async function refresh() {
    if (stopped) return;
    cancel();
    const req = new AbortController();
    current = req;
    deadline = setTimeout(() => req.abort(), 2e4);
    let keep = true;
    try {
      keep = await task(req.signal) !== false;
    } catch {
    }
    if (current !== req) return;
    clearTimeout(deadline);
    current = null;
    if (!keep) {
      stop();
      return;
    }
    next = setTimeout(refresh, intervalMs);
  }
  refresh();
  return { refresh, stop };
}

// src/client/hooks.js
function useToast(ms) {
  const [toast, setToast] = (0, import_react2.useState)(null);
  const ttl = ms || 2200;
  (0, import_react2.useEffect)(() => {
    if (toast === null || toast === false || toast === "") return;
    const id = setTimeout(() => setToast(null), ttl);
    return () => clearTimeout(id);
  }, [toast, ttl]);
  return [toast, setToast];
}
function watchGrant(grant, onStatus) {
  return startPoll(1500, async (signal) => {
    const r = await fetch(API_P + "/browserctl/api/pair-status?g=" + encodeURIComponent(grant), { cache: "no-store", signal });
    const j = await r.json();
    if (signal.aborted || !j?.ok) return;
    const remaining = j.exists ? j.remaining | 0 : 0;
    onStatus(remaining, j.uses);
    return remaining > 0;
  }).stop;
}
function useQr(open, reloadToken, uses, t, port) {
  const [data, setData] = (0, import_react2.useState)(null);
  const [error, setError] = (0, import_react2.useState)(null);
  const [expiresAt, setExpiresAt] = (0, import_react2.useState)(0);
  const [status, setStatus] = (0, import_react2.useState)(null);
  const [retrying, setRetrying] = (0, import_react2.useState)(false);
  const [refreshTick, setRefreshTick] = (0, import_react2.useState)(0);
  const usesRef = (0, import_react2.useRef)(uses);
  usesRef.current = uses || 1;
  (0, import_react2.useEffect)(() => {
    setData(null);
    setStatus(null);
    setExpiresAt(0);
    setError(null);
    setRetrying(false);
    if (!open) return;
    let alive = true;
    let timer = null;
    let stopWatching = null;
    const req = new AbortController();
    let tries = 0;
    const MAX_TRIES = 30;
    async function load() {
      try {
        const r = await fetch(API_P + "/browserctl/api/pair?uses=" + usesRef.current, { method: "POST", cache: "no-store", signal: req.signal });
        const tx = await r.text();
        let j;
        try {
          j = JSON.parse(tx);
        } catch {
          return { ok: false, retryable: false, error: r.status === 404 ? t("pairRouteGone").replace("{code}", r.status) : t("pairFetchFailed") };
        }
        if (!alive) return { ok: false, retryable: false };
        if (!r.ok || j?.error || !j?.url || !j?.svg) {
          return { ok: false, retryable: !!(j?.tunnel && j.tunnel.ok === false && j.tunnel.pending !== false), error: j?.error || t("pairLongIncomplete") };
        }
        setError(null);
        setData({ ...j, port, reloadToken, selectedUses: uses });
        setStatus({ uses: j.uses || 1, remaining: j.remaining ?? 1 });
        setExpiresAt(Date.now() + (j.ttl || 60) * 1e3);
        if (j.grant) stopWatching = watchGrant(j.grant, (remaining, total) => {
          const n = total || j.uses || 1;
          setStatus((prev) => prev?.uses === n && prev.remaining === remaining ? prev : { uses: n, remaining });
          if (remaining <= 0) setRefreshTick((x) => x + 1);
        });
        return { ok: true };
      } catch (e1) {
        if (!alive) return { ok: false, retryable: false };
        return { ok: false, retryable: false, error: t("pairFetchFailed") };
      }
    }
    async function loop() {
      const res = await load();
      if (!alive) return;
      if (res.ok) {
        setRetrying(false);
        return;
      }
      setData(null);
      setError(res.error || null);
      const longHeal = !!(res.error && /服务端已回收|密钥失效/.test(res.error));
      if (!res.retryable || tries >= (longHeal ? 100 : MAX_TRIES)) {
        if (res.retryable) {
          setError((res.error || "") + "\n" + t("pairHealTimeout"));
        }
        setRetrying(false);
        return;
      }
      tries += 1;
      setRetrying(true);
      timer = setTimeout(loop, 1500);
    }
    loop();
    return () => {
      alive = false;
      req.abort();
      stopWatching?.();
      clearTimeout(timer);
    };
  }, [open, reloadToken, refreshTick, uses, port]);
  const current = open && data?.port === port && data?.reloadToken === reloadToken && data?.selectedUses === uses ? data : null;
  return { data: current, error, expiresAt, status, retrying, refresh: () => setRefreshTick((x) => x + 1) };
}
function useCountdown(expiresAt) {
  const [left, setLeft] = (0, import_react2.useState)(0);
  (0, import_react2.useEffect)(() => {
    if (!expiresAt) {
      setLeft(0);
      return;
    }
    const tick = () => setLeft(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1e3)));
    tick();
    const id = setInterval(tick, 1e3);
    return () => clearInterval(id);
  }, [expiresAt]);
  return left;
}
function useCtlStatus(open, reloadToken) {
  const [ctl, setCtl] = (0, import_react2.useState)(null);
  const pendingSince = (0, import_react2.useRef)(0);
  (0, import_react2.useEffect)(() => {
    if (!open) {
      setCtl(null);
      pendingSince.current = 0;
      return;
    }
    let active = true;
    const poll = startPoll(5e3, async (signal) => {
      try {
        const r = await fetch(API_P + "/browserctl/api/status", { cache: "no-store", signal });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || typeof j?.forwarder !== "boolean" || j.forwarder && typeof j.tunnel?.ok !== "boolean") {
          throw new Error("status unavailable");
        }
        if (!signal.aborted) {
          const waiting = j.forwarder && !j.tunnel.ok && j.tunnel.pending;
          if (!waiting) pendingSince.current = 0;
          else if (!pendingSince.current) pendingSince.current = Date.now();
          const next = {
            forwarder: !!j.forwarder,
            port: Number(j.tunnel?.port) || 0,
            tunnelOk: j.tunnel?.ok === true,
            tunnelPending: !!waiting && Date.now() - pendingSince.current < 15e4,
            tunnelError: j.tunnel && j.tunnel.error || "",
            // 重启门(kb/34.7):host 半自 1.1.21 起上报自己的内存版本
            hostVersion: String(j.host && j.host.version || ""),
            // 2026-12-20:进程身份(识破「关窗口到托盘」的假重启)与能力/热重载结果
            hostPid: Number(j.host && j.host.pid) || 0,
            hostStartedAt: Number(j.host && j.host.startedAt) || 0,
            hostFeatures: j.host && j.host.features || null,
            hotReload: j.host && j.host.hotReload || null
          };
          setCtl((prev) => prev && prev.forwarder === next.forwarder && prev.tunnelOk === next.tunnelOk && prev.tunnelPending === next.tunnelPending && prev.tunnelError === next.tunnelError && prev.port === next.port && prev.hostVersion === next.hostVersion && prev.hostPid === next.hostPid && prev.hostStartedAt === next.hostStartedAt && JSON.stringify(prev.hostFeatures) === JSON.stringify(next.hostFeatures) && JSON.stringify(prev.hotReload) === JSON.stringify(next.hotReload) ? prev : next);
        }
      } catch {
        if (active) setCtl((prev) => prev?.unavailable ? prev : {
          unavailable: true,
          hostVersion: prev?.hostVersion,
          hostPid: prev?.hostPid,
          hostStartedAt: prev?.hostStartedAt,
          hostFeatures: prev?.hostFeatures,
          hotReload: prev?.hotReload
        });
      }
    });
    return () => {
      active = false;
      poll.stop();
    };
  }, [open, reloadToken]);
  return ctl;
}
function fmtPlatform(ua, t) {
  const u = (ua || "").toLowerCase();
  if (!u) return "unknown";
  if (/iphone|ipad|ios/.test(u)) return "iOS";
  if (/android/.test(u)) return "Android";
  if (/windows|win64|win32/.test(u)) return "Windows";
  if (/macintosh|mac os/.test(u)) return "macOS";
  if (/linux/.test(u)) return "Linux";
  if (/curl|wget|python|httpclient|okhttp/.test(u)) return t("platScript");
  return t("platBrowser");
}

// src/client/overlay.jsx
var import_dsh_client_ui_primitives5 = require("@deepseek-ai/dsh-client-ui-primitives");

// src/client/cards/devices.jsx
var import_react3 = require("react");

// src/client/fmt.js
function fmtRelative(ts, t) {
  const num = Number(ts) || 0;
  if (!num) return "";
  const ms = num < 1e12 ? num * 1e3 : num;
  const mins = Math.max(0, Math.round((Date.now() - ms) / 6e4));
  if (mins < 1) return t("relNow");
  if (mins < 60) return t("relMin").replace("{n}", mins);
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return t("relHour").replace("{n}", hrs);
  return t("relDay").replace("{n}", Math.round(hrs / 24));
}
function fmtAbsolute(ts, style) {
  const t = Number(ts) || 0;
  if (!t) return "";
  const ms = t < 1e12 ? t * 1e3 : t;
  const d = new Date(ms);
  const now = /* @__PURE__ */ new Date();
  const p = (n) => (n < 10 ? "0" : "") + n;
  if (style === "short") {
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate())
      return p(d.getHours()) + ":" + p(d.getMinutes());
    if (d.getFullYear() === now.getFullYear()) return p(d.getMonth() + 1) + "-" + p(d.getDate());
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  if (style === "clock") return p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  if (style === "date") return p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}
function kindOf(s) {
  if (s && s.kind) return s.kind;
  const n = s && s.name || "";
  return n.indexOf("DSH Remote") === 0 || n === "\u624B\u673A App" ? "app" : "web";
}
var PUSH_KIND = { test: "Test", verify: "Verify", kick: "Kick", ban: "Ban", totp: "Totp", pair: "Pair", join: "Join", dev: "Dev", msg: "Msg" };
function pushKindLabel(t, kind) {
  const key = PUSH_KIND[kind];
  return key ? t("pushKind" + key) : kind || "";
}
var PUSH_CAT_OF_KIND = { announce: "official" };
function pushCatOf(it) {
  const c = it && it.cat;
  if (c === "official" || c === "security") return c;
  return PUSH_CAT_OF_KIND[it && it.kind] || "security";
}
var MSG_STYLE_MAP = {
  info: { label: "", style: "" },
  update: { label: "msgStyleUpdate", style: "update" },
  warning: { label: "msgStyleWarning", style: "warning" },
  event: { label: "msgStyleEvent", style: "event" }
};
function msgStyleOf(s) {
  return MSG_STYLE_MAP[s] ? s : "info";
}
function msgLinksOf(m) {
  const out = [];
  if (m && Array.isArray(m.links)) {
    for (const x of m.links) {
      if (out.length >= 5) break;
      const url = String(x && x.url || "");
      if (!/^https?:\/\//.test(url)) continue;
      out.push({ label: String(x && x.label || "").slice(0, 24), url });
    }
  }
  if (!out.length && m && /^https?:\/\//.test(String(m.link || ""))) out.push({ label: "", url: String(m.link) });
  return out;
}
function buildMsgEntries(msgs, feedItems, ignoreLocalSeen) {
  const list = [];
  for (const m of msgs || []) {
    const mine = m && m.kind === "personal";
    list.push({
      id: m && m.id || "",
      cat: mine ? "mine" : "official",
      ts: Number(m && m.createdAt) || 0,
      kindKey: mine ? "msgPersonal" : "msgOfficial",
      style: msgStyleOf(m && m.style),
      title: String(m && m.title || ""),
      body: String(m && m.body || ""),
      links: msgLinksOf(m),
      unread: !(m && m.read) && (ignoreLocalSeen || !msgIsSeen(m))
    });
  }
  for (const it of feedItems || []) {
    const link = /^https?:\/\//.test(String(it && it.link || "")) ? String(it.link) : "";
    list.push({
      id: it && it.id || "",
      cat: "feed",
      ts: (Number(it && it.t) || 0) * 1e3,
      kindKey: "msgTabFeed",
      style: "info",
      title: String(it && it.title || ""),
      body: String(it && it.body || ""),
      links: link ? [{ label: "", url: link }] : [],
      unread: false
    });
  }
  list.sort((a, b) => b.ts - a.ts);
  return list;
}

// src/client/actions.js
async function kickViaGate({ dev, purge, onKicked, alive, timeoutMs = 8e3 }) {
  const payload = {};
  if (dev) payload.dev = dev;
  if (purge) payload.purge = 1;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  let r = null;
  try {
    r = await fetch(API_P + "/browserctl-gate/kick" + (dev ? "" : "-all"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: ac.signal
    });
  } catch (e) {
    r = null;
  }
  clearTimeout(timer);
  if (!(r && r.ok)) {
    const q = dev ? "?dev=" + encodeURIComponent(dev) : "";
    r = await fetch(API_P + "/browserctl/api/totp-kick" + q, { cache: "no-store" }).catch(() => null);
  }
  if (r && r.ok && onKicked) {
    setTimeout(() => {
      if (!alive || alive()) onKicked();
    }, 1200);
    setTimeout(() => {
      if (!alive || alive()) onKicked();
    }, 2500);
  }
  return r;
}
async function banViaGate({ dev, ip, name, reason }) {
  let r = await fetch(API_P + "/browserctl-gate/blacklist", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ dev, ip, name: name || "unknown", reason: reason || "unknown" })
  }).catch(() => null);
  if (r && r.ok) return r;
  const q = new URLSearchParams({ dev: dev || "", ip: ip || "", name: name || "unknown", reason: reason || "unknown" }).toString();
  return await fetch(API_P + "/browserctl/api/blacklist-add?" + q, { cache: "no-store" }).catch(() => null);
}

// src/client/cards/devices.jsx
var import_jsx_runtime3 = require("react/jsx-runtime");
function uiZh(t) {
  return /[\u4e00-\u9fa5]/.test(String(t && t("cancel") || ""));
}
function retryText(t) {
  return uiZh(t) ? "\u91CD\u8BD5" : "Retry";
}
function devBanOkText(t, name) {
  return uiZh(t) ? "\u5DF2\u89E3\u7981\u8BBE\u5907\u300C" + name + "\u300D" : 'Device "' + name + '" unbanned';
}
function Inset({ title, meta, action, children }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlInsetBox", children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlInsetHead", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: title }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: { flex: 1 } }),
      meta ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: { fontWeight: 400 }, children: meta }) : null,
      action || null
    ] }),
    children
  ] });
}
function InRow({ first, hint, children }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 0",
    flexWrap: hint ? "wrap" : "nowrap",
    borderTop: first ? "none" : "1px solid var(--dsw-alias-border-l1, rgba(255,255,255,0.05))"
  }, children: [
    hint ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlConfirmHint", role: "alert", children: hint }) : null,
    children
  ] });
}
function DevicesSection({ t, reloadToken, onRefresh, disabled }) {
  const [data, setData] = (0, import_react3.useState)(null);
  const [busy, setBusy] = (0, import_react3.useState)(false);
  const [kicking, setKicking] = (0, import_react3.useState)(null);
  const [kickMsg, setKickMsg] = useToast();
  const [banning, setBanning] = (0, import_react3.useState)(null);
  const [banMsg, setBanMsg] = useToast();
  const [banOk, setBanOk] = (0, import_react3.useState)(true);
  const [kickConfirm, setKickConfirm] = (0, import_react3.useState)("");
  const [banConfirm, setBanConfirm] = (0, import_react3.useState)("");
  const [blackData, setBlackData] = (0, import_react3.useState)(null);
  const [banAddOpen, setBanAddOpen] = (0, import_react3.useState)(false);
  const [banIp, setBanIp] = (0, import_react3.useState)("");
  const [loadErr, setLoadErr] = (0, import_react3.useState)("");
  const [retryTick, setRetryTick] = (0, import_react3.useState)(0);
  const anyBusy = disabled || busy;
  const loadTotp = () => fetch(API_P + "/browserctl/api/totp", { cache: "no-store" }).then((r) => r.text().then((tx) => {
    let j = null;
    try {
      j = JSON.parse(tx);
    } catch {
      j = { error: "HTTP " + r.status };
    }
    if (!j || typeof j !== "object") j = { error: "HTTP " + r.status };
    if (!r.ok && !j.error) j.error = "HTTP " + r.status;
    return j;
  }));
  const loadBlacklist = () => fetch(API_P + "/browserctl-gate/blacklist", { cache: "no-store" }).then((r) => r.ok ? r.json() : Promise.reject());
  (0, import_react3.useEffect)(() => {
    let alive = true;
    setLoadErr("");
    loadTotp().then((j) => {
      if (!alive) return;
      setData(j);
      if (j && j.error) setLoadErr(String(j.error));
    }).catch(() => {
      if (alive) setLoadErr(t("sdLoadFail"));
    });
    return () => {
      alive = false;
    };
  }, [reloadToken, retryTick]);
  (0, import_react3.useEffect)(() => {
    let alive = true;
    loadBlacklist().then((j) => {
      if (alive) setBlackData(Array.isArray(j.blacklist) ? j.blacklist : []);
    }).catch(() => {
      if (alive) setBlackData([]);
    });
    return () => {
      alive = false;
    };
  }, [reloadToken]);
  (0, import_react3.useEffect)(() => {
    const h = setInterval(() => {
      loadTotp().then((j) => {
        setData(j);
        setLoadErr(j && j.error ? String(j.error) : "");
      }).catch(() => setLoadErr(t("sdLoadFail")));
      loadBlacklist().then((j) => setBlackData(Array.isArray(j.blacklist) ? j.blacklist : [])).catch(() => setBlackData([]));
    }, 45e3);
    return () => clearInterval(h);
  }, []);
  const [, setLocalTick] = (0, import_react3.useState)(0);
  (0, import_react3.useEffect)(() => {
    const h = setInterval(() => setLocalTick((x) => x + 1), 6e4);
    return () => clearInterval(h);
  }, []);
  const sessions = Array.isArray(data?.sessions) ? data.sessions : [];
  const devices = Array.isArray(data?.devices) ? data.devices : [];
  const blacklist = blackData || [];
  const pairedPhones = sessions.filter((s) => kindOf(s) === "app");
  const webCount = sessions.filter((s) => kindOf(s) === "web").length;
  const nowSec = Date.now() / 1e3;
  const isFresh = (ts) => !!ts && nowSec - ts < 600;
  const groupKey = (ip, name) => (ip || "") + "\0" + (name || "");
  const devByKey = new Map(devices.map((d) => [d.key, d]));
  const onlineSessions = sessions.filter((s) => isFresh(s.ts || s.since));
  const onlineGroups = new Set(onlineSessions.map((s) => groupKey(s.ip, s.name)));
  const dedupeRows = (rows) => {
    const counts = /* @__PURE__ */ new Map();
    const devs = /* @__PURE__ */ new Map();
    for (const s of rows) {
      const k = groupKey(s.ip, s.name);
      counts.set(k, (counts.get(k) || 0) + 1);
      const arr = devs.get(k) || [];
      arr.push(s.dev);
      devs.set(k, arr);
    }
    const seen = /* @__PURE__ */ new Set();
    return rows.filter((s) => {
      const k = groupKey(s.ip, s.name);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).map((s) => ({ ...s, _dupN: counts.get(groupKey(s.ip, s.name)), _dupDevs: devs.get(groupKey(s.ip, s.name)) }));
  };
  const onlineRows = dedupeRows(onlineSessions);
  const pairedRows = dedupeRows(pairedPhones);
  const onlineSince = (s) => {
    const d = devByKey.get(s.devid || s.dev);
    const since = d && d.online_since || 0;
    return since > 0 ? since : s.since;
  };
  const histMap = /* @__PURE__ */ new Map();
  for (const d of devices) {
    const g = groupKey(d.ip, d.name);
    if (onlineGroups.has(g)) continue;
    const prev = histMap.get(g);
    if (!prev || (d.last_seen || 0) > (prev.last_seen || 0)) histMap.set(g, d);
  }
  const historical = [...histMap.values()].sort((a, b) => (b.last_seen || 0) - (a.last_seen || 0));
  function fmtOnline(since) {
    if (!since) return "";
    const mins = Math.max(0, Math.round((Date.now() - since * 1e3) / 6e4));
    if (mins < 1) return t("durLess1Min");
    if (mins < 60) return t("durMin").replace("{n}", mins);
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return t("durHour").replace("{n}", hrs);
    return t("durDay").replace("{n}", Math.round(hrs / 24));
  }
  function fmtDuration(ms) {
    if (!ms || ms < 0) return "";
    const totalSec = Math.round(ms / 1e3);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (mins < 1) return t("durSec").replace("{n}", secs);
    const hrs = Math.floor(mins / 60);
    const remainMins = mins % 60;
    if (hrs < 1) return t("durMin").replace("{n}", mins);
    if (hrs < 24) return t("durHourMin").replace("{h}", hrs).replace("{m}", remainMins);
    const days = Math.floor(hrs / 24);
    return t("durDayHour").replace("{d}", days).replace("{h}", hrs % 24);
  }
  (0, import_react3.useEffect)(() => {
    if (!kickConfirm) return;
    const id = setTimeout(() => setKickConfirm(""), 2600);
    return () => clearTimeout(id);
  }, [kickConfirm]);
  (0, import_react3.useEffect)(() => {
    if (!banConfirm) return;
    const id = setTimeout(() => setBanConfirm(""), 2600);
    return () => clearTimeout(id);
  }, [banConfirm]);
  const mountedRef = (0, import_react3.useRef)(true);
  (0, import_react3.useEffect)(() => () => {
    mountedRef.current = false;
  }, []);
  const isMounted = () => mountedRef.current;
  const kickTargetOf = (dev) => {
    const devs = Array.isArray(dev) ? dev : dev ? [dev] : null;
    return devs ? devs.join("|") : "all";
  };
  async function kick(dev) {
    const devs = Array.isArray(dev) ? dev : dev ? [dev] : null;
    const target = kickTargetOf(dev);
    if (kickConfirm !== target) {
      setBanConfirm("");
      setKickConfirm(target);
      return;
    }
    setKickConfirm("");
    setBusy(true);
    setKicking(target);
    setKickMsg("");
    try {
      let ok = true;
      if (!devs) {
        const r = await kickViaGate({ onKicked: onRefresh, alive: isMounted });
        ok = !!(r && r.ok);
      } else {
        for (const d of devs) {
          const r = await kickViaGate({ dev: d, purge: 1, onKicked: devs.length === 1 ? onRefresh : void 0, alive: isMounted });
          if (!(r && r.ok)) ok = false;
        }
        if (devs.length > 1) onRefresh();
      }
      if (ok) {
        const face = devs ? sessions.find((x) => x.dev === devs[0]) : null;
        const isApp = !!(devs && devs.length === 1 && kindOf(face || {}) === "app");
        setKickMsg(devs ? isApp ? t("pairedUnpaired") : t("kickedOne") : t("kickedAll"));
        setData((d) => {
          if (!d) return d;
          const list = Array.isArray(d.sessions) ? d.sessions : [];
          return { ...d, sessions: devs ? list.filter((x) => !devs.includes(x.dev)) : [] };
        });
      } else {
        setKickMsg(t("kickFail"));
      }
    } catch {
      setKickMsg(t("netError"));
    } finally {
      setBusy(false);
      setKicking(null);
    }
  }
  async function ban(dev, ip, name) {
    if (!dev && !ip) return;
    const target = dev || ip || "";
    if (banConfirm !== target) {
      setKickConfirm("");
      setBanConfirm(target);
      return;
    }
    setBanConfirm("");
    setBusy(true);
    setBanning(dev || ip || "");
    setBanMsg("");
    try {
      const r = await banViaGate({ dev, ip, name: name || t("devUnknown"), reason: t("banReasonAdmin") });
      const ok = !!(r && r.ok);
      setBanOk(ok);
      setBanMsg({ text: ok ? t("bannedOk").replace("{n}", name || ip || "") : t("banAddFail"), ok });
      onRefresh();
    } catch {
      setBanOk(false);
      setBanMsg({ text: t("netError"), ok: false });
    } finally {
      setBusy(false);
      setBanning(null);
    }
  }
  async function addBan() {
    const ip = banIp.trim();
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    const valid = !!m && m.slice(1).every((x) => Number(x) <= 255);
    if (!valid) {
      setBanOk(false);
      setBanMsg({ text: t("banAddInvalid"), ok: false });
      return;
    }
    setBusy(true);
    setBanMsg("");
    try {
      const r = await banViaGate({ ip, name: ip, reason: t("banAddReason") });
      const ok = !!(r && r.ok);
      setBanOk(ok);
      setBanMsg({ text: ok ? t("banAddOk").replace("{ip}", ip) : t("banAddFail"), ok });
      if (ok) {
        setBanIp("");
        setBanAddOpen(false);
      }
    } catch {
      setBanOk(false);
      setBanMsg({ text: t("netError"), ok: false });
    } finally {
      setBusy(false);
    }
  }
  const banNameDisplay = (n) => n === "\u672A\u77E5" ? t("devUnknown") : n || "unknown";
  const banReasonDisplay = (reason) => reason === "\u7BA1\u7406\u5458\u5C01\u7981" ? t("banReasonAdmin") : reason || "";
  async function unban(row) {
    const ip = String(row && row.ip || "").trim();
    const dev = String(row && row.dev || "").trim();
    const name = String(row && row.name || dev || ip || "");
    const devOnly = !ip && !!dev;
    if (!ip && !dev) {
      setBanOk(false);
      setBanMsg({ text: t("banUnbanFail"), ok: false });
      return;
    }
    setBusy(true);
    setBanMsg("");
    try {
      let r = await fetch(API_P + "/browserctl-gate/blacklist/remove", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(devOnly ? { dev } : { ip, dev })
      }).catch(() => null);
      if (!r || !r.ok) {
        const qs = (ip ? "ip=" + encodeURIComponent(ip) : "") + (dev ? (ip ? "&" : "") + "dev=" + encodeURIComponent(dev) : "");
        r = await fetch(API_P + "/browserctl/api/blacklist-remove?" + qs, { cache: "no-store" }).catch(() => null);
      }
      let j = {};
      try {
        j = r ? await r.json() : {};
      } catch {
        j = {};
      }
      if (r && r.ok && (!j || j.ok !== false)) {
        setBlackData((d) => (d || []).filter((x) => devOnly ? !(!String(x.ip || "").trim() && String(x.dev || "").trim() === dev) : x.ip !== ip));
        setBanOk(true);
        setBanMsg({ text: devOnly ? devBanOkText(t, name) : t("banUnbanOk").replace("{ip}", ip), ok: true });
      } else {
        setBanOk(false);
        setBanMsg({ text: t("banUnbanFail") + (r ? " (HTTP " + r.status + ")" : ""), ok: false });
      }
    } catch {
      setBanOk(false);
      setBanMsg({ text: t("banUnbanFail"), ok: false });
    } finally {
      setBusy(false);
    }
  }
  if (!data) {
    return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlCard", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlCardHead", style: { cursor: "default" }, children: [
        Svg.desk,
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: t("devCardTitle") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlCardBody dshBrowserCtlCardBodyTall", "data-open": "true", style: { paddingTop: 12 }, children: [
        loadErr ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { role: "alert", style: {
          margin: 0,
          fontSize: 12,
          lineHeight: "17px",
          color: "var(--dsw-alias-state-error-primary,#e5655c)"
        }, children: loadErr }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("p", { className: "dshBrowserCtlDevEmpty", style: { display: "inline-flex", alignItems: "center", gap: 6 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
          t("ticketLoading")
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlActions", style: { marginTop: 8 }, children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Button, { variant: "secondary", size: "sm", disabled: anyBusy, onClick: () => {
          setData(null);
          setLoadErr("");
          setRetryTick((x) => x + 1);
        }, children: retryText(t) }) })
      ] })
    ] });
  }
  const kickBtn = (dev) => {
    const target = kickTargetOf(dev);
    const armed = kickConfirm === target;
    return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Button, { variant: "ghost", size: "sm", className: "dshBrowserCtlBtnDangerSoft", disabled: anyBusy, onClick: () => kick(dev), children: kicking === target ? t("kickBusy") : armed ? dev ? t("kickOneConfirm") : t("kickAllConfirm") : t("deviceKick") });
  };
  const kickHint = (dev) => kickConfirm === kickTargetOf(dev) ? t("kickWarnDesc") : "";
  const banKey = (dev, ip) => dev || ip || "";
  const banHint = (dev, ip) => banConfirm && banConfirm === banKey(dev, ip) ? t("banWarnDesc") : "";
  const banBtn = (dev, ip, name) => {
    const key = banKey(dev, ip);
    const armed = !!banConfirm && banConfirm === key;
    return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Button, { variant: "ghost", size: "sm", className: "dshBrowserCtlBtnDangerSoft", disabled: anyBusy, onClick: () => ban(dev, ip, name), children: banning === key ? t("banBusy") : armed ? t("banOneConfirm") : /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_jsx_runtime3.Fragment, { children: [
      Svg.shield,
      " ",
      t("banAddConfirm")
    ] }) });
  };
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlCard", "data-busy": anyBusy ? "true" : "false", children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlCardHead", style: { cursor: "default" }, children: [
      Svg.desk,
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: t("devCardTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlCardStat", style: { color: "var(--dsw-alias-label-tertiary,#8b8f98)", fontWeight: 400 }, children: t("devCardMeta") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlCardBody dshBrowserCtlCardBodyTall", "data-open": "true", children: [
      loadErr && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8, margin: "0 0 8px", flexWrap: "wrap" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { role: "alert", style: {
          margin: 0,
          flex: "1 1 140px",
          fontSize: 11.5,
          lineHeight: "16px",
          color: "var(--dsw-alias-state-error-primary,#e5655c)"
        }, children: loadErr }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Button, { variant: "ghost", size: "sm", disabled: anyBusy, onClick: () => {
          setData(null);
          setLoadErr("");
          setRetryTick((x) => x + 1);
        }, children: retryText(t) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
        Inset,
        {
          title: t("devSecOnlineN").replace("{n}", onlineRows.length),
          action: sessions.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Button, { variant: "ghost", size: "sm", className: "dshBrowserCtlBtnDangerSoft", disabled: anyBusy, onClick: () => kick(null), children: kicking === "all" ? t("kickBusy") : kickConfirm === "all" ? t("kickAllConfirm") : t("totpKick") }) : null,
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { className: "dshBrowserCtlCardDesc", children: t("noDevicesHint") }),
            onlineRows.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlDevEmpty", children: t("noOnlineDevices") }) : onlineRows.map((s, i) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(InRow, { first: i === 0, hint: kickHint(s._dupDevs) || banHint(s.dev, s.ip), children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlDevInfo", children: [
                /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlDevTop", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlDevPlatform", title: s.ua || "", children: s.name || fmtPlatform(s.ua, t) }),
                  /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(KindTag, { item: s, t }),
                  (s._dupN || 1) > 1 && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlDupBadge", children: t("dupBadge").replace("{n}", String(s._dupN)) }),
                  /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlDevSeen", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "dshBrowserCtlHistDot", "data-on": "true", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("i", {}),
                    t("onlineFor").replace("{d}", fmtOnline(onlineSince(s)))
                  ] }) })
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlDevIp", children: [
                  s.ip || "unknown",
                  s.loc ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: { marginLeft: 6, opacity: 0.6, fontSize: 10 }, children: s.loc }) : null
                ] })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlDevActions", children: [
                kickBtn(s._dupDevs),
                banBtn(s.dev, s.ip, s.name)
              ] })
            ] }, s.dev)),
            kickMsg && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { style: { textAlign: "center", fontSize: 12, color: "var(--dsw-alias-state-success-primary,#34b371)", padding: "4px 0 0" }, children: kickMsg })
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Inset, { title: t("devSecHistory"), meta: t("histByDevice"), children: historical.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlDevEmpty", children: t("histEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlDevBody", style: { maxHeight: 180 }, children: historical.map((d, i) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(InRow, { first: i === 0, hint: banHint(d.key, d.ip), children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlDevInfo", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlDevTop", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlDevPlatform", title: d.ua || "", children: d.name || t("devUnknown") }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(KindTag, { item: d, t }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlDevSeen", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "dshBrowserCtlHistDot", "data-on": "false", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("i", {}),
              t("lastSeenOnline").replace("{d}", fmtRelative(d.last_seen, t))
            ] }) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlDevIp", children: [
            d.ip || "unknown",
            d.loc ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: { marginLeft: 6, opacity: 0.6, fontSize: 10 }, children: d.loc }) : null,
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { style: { color: "var(--dsw-alias-label-tertiary,#8b8f98)", fontSize: 10 }, children: [
              " \xB7 " + t("devConnTimes").replace("{n}", d.times || 1),
              (d.total_online || 0) > 0 ? " \xB7 " + t("devTotalOnline").replace("{d}", fmtDuration(d.total_online * 1e3)) : ""
            ] })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlDevActions", children: banBtn(d.dev || "", d.ip, d.name) })
      ] }, d.key)) }) }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
        Inset,
        {
          title: t("devSecBanned"),
          meta: t("histCount").replace("{n}", blacklist.length),
          action: !banAddOpen ? /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(Button, { variant: "ghost", size: "sm", disabled: anyBusy, onClick: () => {
            setBanAddOpen(true);
            setBanMsg("");
          }, children: [
            "+ ",
            t("banAdd")
          ] }) : null,
          children: [
            banAddOpen && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(InRow, { first: true, children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "input",
                {
                  value: banIp,
                  onChange: (e) => setBanIp(e.target.value),
                  onKeyDown: (e) => {
                    if (e.key === "Enter" && banIp.trim()) addBan();
                  },
                  placeholder: t("banAddPh"),
                  spellCheck: false,
                  disabled: anyBusy,
                  style: { flex: 1, minWidth: 0, boxSizing: "border-box", height: 30, padding: "0 10px", border: "1px solid var(--dsw-alias-border-l2,#2a2c33)", borderRadius: 8, background: "var(--dsw-alias-bg-layer-1,rgba(255,255,255,0.04))", color: "inherit", fontSize: 12, outline: "none" }
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Button, { variant: "primary", size: "sm", disabled: anyBusy || !banIp.trim(), onClick: addBan, children: t("banAddConfirm") }),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Button, { variant: "ghost", size: "sm", disabled: anyBusy, onClick: () => {
                setBanAddOpen(false);
                setBanIp("");
              }, children: t("banCancel") })
            ] }),
            blacklist.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlDevEmpty", children: t("banEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlBanBody", style: { maxHeight: 180 }, children: blacklist.map((r, i) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(InRow, { first: i === 0 && !banAddOpen, children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "dshBrowserCtlBanInfo", title: r.ip || r.dev, children: [
                /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: { color: "var(--dsw-alias-label-primary,inherit)", fontWeight: 500 }, children: banNameDisplay(r.name) }),
                " ",
                /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: { color: "var(--dsw-alias-label-secondary,#a6aab2)" }, children: r.ip || (r.dev ? "dev:" + String(r.dev).slice(0, 12) : "") }),
                /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlBanReason", children: r.reason ? " \xB7 " + banReasonDisplay(r.reason) : "" })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Button, { variant: "ghost", size: "sm", disabled: anyBusy, onClick: () => unban(r), children: t("banUnban") })
            ] }, i)) }),
            banMsg && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { style: { textAlign: "center", fontSize: 12, color: banMsg.ok ? "var(--dsw-alias-state-success-primary,#34b371)" : "var(--dsw-alias-state-error-primary,#e5655c)", padding: "2px 0 0" }, children: banMsg.text })
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(Inset, { title: t("devSecPaired"), meta: t("pairedLongTag"), children: [
        pairedRows.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlDevEmpty", children: t("pairedEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlDevBody", style: { maxHeight: 180 }, children: pairedRows.map((s, i) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(InRow, { first: i === 0, hint: kickHint(s._dupDevs), children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlDevInfo", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlDevTop", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlDevPlatform", children: s.name || t("pairedTitle") }),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(KindTag, { item: s, t }),
              (s._dupN || 1) > 1 && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlDupBadge", children: t("dupBadge").replace("{n}", String(s._dupN)) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dshBrowserCtlDevIp", children: [
              s.ip || "unknown",
              s.ts ? " \xB7 " + fmtRelative(s.ts, t) : ""
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlDevActions", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Button, { variant: "ghost", size: "sm", className: "dshBrowserCtlBtnDangerSoft", disabled: anyBusy, onClick: () => kick(s._dupDevs), children: kicking === kickTargetOf(s._dupDevs) ? t("pairedUnpairing") : kickConfirm === kickTargetOf(s._dupDevs) ? t("kickOneConfirm") : t("pairedUnpair") }) })
        ] }, s.dev)) }),
        webCount > 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dshBrowserCtlDevEmpty", style: { paddingTop: 2 }, children: t("pairedWebNote").replace("{n}", webCount) })
      ] })
    ] })
  ] });
}
function KindTag({ item, t }) {
  const k = kindOf(item);
  const label = t ? t(k === "app" ? "kindApp" : "kindWeb") : k === "app" ? "App" : "\u7F51\u9875";
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dshBrowserCtlKindTag", "data-kind": k, children: label });
}

// src/client/cards/log.jsx
var import_react4 = require("react");
var import_jsx_runtime4 = require("react/jsx-runtime");
var LogIcon = ({ typ }) => {
  const props = { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", style: { flex: "none" } };
  const color = "currentColor";
  switch (typ) {
    case "verify":
      return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("svg", { ...props, children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx: "8", cy: "8", r: "7", stroke: color, strokeWidth: "1.2" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M5 8.5l2 2 4-4.5", stroke: color, strokeWidth: "1.3", strokeLinecap: "round", strokeLinejoin: "round" })
      ] });
    case "kick":
      return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("svg", { ...props, children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx: "8", cy: "8", r: "7", stroke: color, strokeWidth: "1.2" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M5.5 5.5l5 5M10.5 5.5l-5 5", stroke: color, strokeWidth: "1.3", strokeLinecap: "round" })
      ] });
    case "totp":
      return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("svg", { ...props, children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("rect", { x: "4.5", y: "7", width: "7", height: "6", rx: "1.5", stroke: color, strokeWidth: "1.2" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M5.5 7V4.5a2.5 2.5 0 015 0V7", stroke: color, strokeWidth: "1.2", strokeLinecap: "round" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx: "8", cy: "9.5", r: "1", fill: color })
      ] });
    case "ban":
      return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("svg", { ...props, children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M3 5.5V8c0 2.8 2 5.2 5 6 3-.8 5-3.2 5-6V5.5L8 3l-5 2.5z", stroke: color, strokeWidth: "1.2", strokeLinejoin: "round" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M6 8.5l1.5 1.5 3-3", stroke: color, strokeWidth: "1.3", strokeLinecap: "round", strokeLinejoin: "round" })
      ] });
    default:
      return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { style: { width: 14, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: "\xB7" });
  }
};
var LOG_CAT_OF = {
  verify: "login",
  pair: "pair",
  kick: "kick",
  ban: "ban",
  totp: "totp",
  devbind: "totp",
  settings: "settings",
  devsig: "devsig",
  devsig_sum: "devsig",
  file_dl: "sys",
  error: "sys"
};
var LOG_TABS = [
  { id: "all", labelKey: "logTabAll" },
  { id: "login", labelKey: "logTabLogin" },
  { id: "pair", labelKey: "logTabPair" },
  { id: "kick", labelKey: "logTabKick" },
  { id: "ban", labelKey: "logTabBan" },
  { id: "totp", labelKey: "logTabTotp" },
  { id: "devsig", labelKey: "logTabUnsigned" },
  { id: "settings", labelKey: "logTabSettings" },
  { id: "sys", labelKey: "logTabSys" }
];
function LogCard({ t, reloadToken }) {
  const [open, setOpen] = (0, import_react4.useState)(true);
  const [events, setEvents] = (0, import_react4.useState)(null);
  const [cat, setCat] = (0, import_react4.useState)("all");
  (0, import_react4.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl-gate/events", { cache: "no-store" }).then((r) => r.ok ? r.json() : Promise.reject()).then((j) => {
      if (alive) setEvents(Array.isArray(j.events) ? j.events : []);
    }).catch(() => fetch(API_P + "/browserctl/api/totp", { cache: "no-store" }).then((r) => r.json()).then((j) => {
      if (alive) setEvents(Array.isArray(j.events) ? j.events : []);
    }).catch(() => {
      if (alive) setEvents([]);
    }));
    return () => {
      alive = false;
    };
  }, [reloadToken]);
  const catOf = (e) => e && e.cat || LOG_CAT_OF[e && e.typ] || "other";
  const counts = {};
  for (const e of events || []) {
    const c = catOf(e);
    counts[c] = (counts[c] || 0) + 1;
  }
  const list = (events || []).filter((e) => cat === "all" || catOf(e) === cat).slice().reverse();
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dshBrowserCtlCard", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
      "button",
      {
        type: "button",
        className: "dshBrowserCtlCardHead",
        "data-open": open ? "true" : "false",
        onClick: () => setOpen((o) => !o),
        children: [
          Svg.clip,
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { children: t("logTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { style: { fontWeight: 500, fontSize: 12, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: (events || []).length ? t("logCount").replace("{n}", String((events || []).length)) : t("logNone") }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dshBrowserCtlCardArrow", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("svg", { width: "12", height: "12", viewBox: "0 0 12 12", fill: "none", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M4 2.5 7.5 6 4 9.5", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) }) })
        ]
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dshBrowserCtlCardBody", "data-open": open, children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dshBrowserCtlLogTabs", role: "tablist", children: LOG_TABS.map((tab) => {
        const n = tab.id === "all" ? (events || []).length : counts[tab.id] || 0;
        if (tab.id !== "all" && !n) return null;
        return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": cat === tab.id,
            className: "dshBrowserCtlLogTab",
            "data-on": cat === tab.id ? "true" : "false",
            onClick: () => setCat(tab.id),
            children: [
              t(tab.labelKey),
              n ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dshBrowserCtlLogTabN", children: n > 99 ? "99+" : n }) : null
            ]
          },
          tab.id
        );
      }) }),
      list.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dshBrowserCtlDevEmpty", children: t("logEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dshBrowserCtlLogBody", "data-cat": cat, children: list.map((e, i) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dshBrowserCtlLogRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dshBrowserCtlLogType", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(LogIcon, { typ: e.typ }) }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dshBrowserCtlLogMsg", title: e.msg || "", children: e.msg || "" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dshBrowserCtlLogTime", children: fmtAbsolute(e.t, "clock") })
      ] }, i)) })
    ] })
  ] });
}

// src/client/cards/health.jsx
var import_react5 = require("react");

// src/client/clipboard.js
async function copyText(text) {
  const value = String(text == null ? "" : text);
  if (!value) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(ta);
    const active = document.activeElement;
    ta.select();
    const ok = document.execCommand("copy");
    try {
      ta.remove();
    } catch {
    }
    try {
      if (active && active.focus) active.focus();
    } catch {
    }
    return !!ok;
  } catch {
    return false;
  }
}

// src/client/health-report.js
function fill(text, vars) {
  let s = String(text == null ? "" : text);
  for (const k of Object.keys(vars || {})) s = s.split("{" + k + "}").join(String(vars[k]));
  return s;
}
function msg(t, key) {
  return typeof t === "function" ? t(key) : key;
}
function buildHealthReport(sources, t) {
  const status = sources && sources.status || { http: 0, j: {}, error: "" };
  const sysinfo = sources && sources.sysinfo || { http: 0, j: {}, error: "" };
  const health = sources && sources.health || { http: 0, j: {}, error: "" };
  const account = sources && sources.account || { http: 0, j: {}, error: "" };
  const s = status.j || {};
  const h = health.j || {};
  const a = account.j || {};
  const sysHost = sysinfo.j && sysinfo.j.ok === true && sysinfo.j.sysinfo ? sysinfo.j.sysinfo : null;
  const link = sysHost && sysHost.link && typeof sysHost.link === "object" ? sysHost.link : {};
  const checks = [];
  const hostOk = status.http === 200 && status.j && typeof status.j.forwarder === "boolean";
  checks.push({
    key: "host",
    state: hostOk ? "ok" : "fail",
    label: msg(t, "healthCheckHost"),
    detail: hostOk ? fill(msg(t, "healthHostDetail"), { v: s.host && s.host.version || "?" }) : status.error || msg(t, "healthHostFail")
  });
  const gateReachable = s.forwarder === true;
  let gateState = "fail";
  let gateDetail = s.startError || msg(t, "healthGateFail");
  if (gateReachable) {
    if (health.http === 200 && h.ok === true) {
      gateState = "ok";
      gateDetail = fill(msg(t, "healthGateDetail"), {
        pid: h.pid == null ? "?" : h.pid,
        sessions: h.sessions == null ? "?" : h.sessions
      });
    } else {
      gateState = "warn";
      gateDetail = health.error || h.error || msg(t, "healthGateWarn");
    }
  }
  checks.push({ key: "gate", state: gateState, label: msg(t, "healthCheckGate"), detail: gateDetail });
  const tun = s.tunnel || {};
  let tunnelState = tun.ok === true ? "ok" : tun.pending ? "warn" : "fail";
  let tunnelDetail = fill(msg(t, "healthTunnelDetail"), {
    port: tun.port || link.remotePort || "?"
  });
  if (tun.ok !== true) tunnelDetail = (tun.pending ? msg(t, "healthTunnelPending") : tun.error || msg(t, "healthTunnelFail")) + " \xB7 " + tunnelDetail;
  checks.push({ key: "tunnel", state: tunnelState, label: msg(t, "healthCheckTunnel"), detail: tunnelDetail });
  let dshState = "warn";
  let dshDetail = sysinfo.error || msg(t, "healthDshUnknown");
  if (sysHost) {
    dshState = link.dshOk === true ? "ok" : "fail";
    dshDetail = link.dshOk === true ? msg(t, "healthDshDetail") : msg(t, "healthDshFail");
  }
  checks.push({ key: "dsh", state: dshState, label: msg(t, "healthCheckDsh"), detail: dshDetail });
  const accountReachable = account.http === 200 && a.ok === true;
  const accountState = accountReachable ? a.loggedIn ? "ok" : "warn" : "fail";
  const accountDetail = accountReachable ? a.loggedIn ? msg(t, "healthAccountLogged") : msg(t, "healthAccountGuest") : a.error || account.error || msg(t, "healthAccountFail");
  checks.push({ key: "account", state: accountState, label: msg(t, "healthCheckAccount"), detail: accountDetail });
  const startup = h.startupDiag && typeof h.startupDiag === "object" ? h.startupDiag : null;
  if (startup) {
    for (const source of Object.keys(startup)) {
      const item = startup[source];
      if (!item || !item.code) continue;
      checks.push({
        key: "startup-" + source,
        state: "warn",
        label: msg(t, "healthCheckStartup") + " (" + source + ")",
        detail: [item.message, item.hint].filter(Boolean).join(" \xB7 ") || String(item.code)
      });
    }
  }
  const overall = checks.some((c) => c.state === "fail") ? "fail" : checks.some((c) => c.state === "warn") ? "warn" : "ok";
  const at = Number(sources && sources.at) || Date.now();
  const lines = [
    "DSH Remote " + msg(t, "healthTitle") + " " + new Date(at).toISOString(),
    msg(t, overall === "ok" ? "healthOverallOk" : overall === "warn" ? "healthOverallWarn" : "healthOverallFail"),
    "",
    ...checks.map((c) => "[" + c.state + "] " + c.label + ": " + c.detail)
  ];
  return { at, checks, overall, text: lines.join("\n") };
}

// src/client/cards/health.jsx
var import_jsx_runtime5 = require("react/jsx-runtime");
async function readHealthJson(path) {
  try {
    const r = await fetch(API_P + path, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    return { http: r.status, j, error: "" };
  } catch (e) {
    return { http: 0, j: {}, error: String(e && e.message || e) };
  }
}
function HealthCheckCard({ t, onOpenConnect }) {
  const [report, setReport] = (0, import_react5.useState)(null);
  const [busy, setBusy] = (0, import_react5.useState)(false);
  const [copyState, setCopyState] = (0, import_react5.useState)("");
  async function run() {
    if (busy) return;
    setBusy(true);
    setCopyState("");
    const [status, sysinfo, health, account] = await Promise.all([
      readHealthJson("/browserctl/api/status"),
      readHealthJson("/browserctl/api/sysinfo"),
      readHealthJson("/browserctl/api/sig-health"),
      readHealthJson("/browserctl/api/server/me")
    ]);
    setReport(buildHealthReport({ status, sysinfo, health, account, at: Date.now() }, t));
    setBusy(false);
  }
  (0, import_react5.useEffect)(() => {
    run();
  }, []);
  async function copyDiagnostics() {
    if (!report) return;
    const ok = await copyText(report.text);
    setCopyState(ok ? t("healthCopied") : t("healthCopyFail"));
  }
  const overallText = report ? t(report.overall === "ok" ? "healthOverallOk" : report.overall === "warn" ? "healthOverallWarn" : "healthOverallFail") : "";
  const stateText = (s) => s === "ok" ? t("healthStateOk") : s === "warn" ? t("healthStateWarn") : t("healthStateFail");
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dshBrowserCtlCard", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dshBrowserCtlCardHead", "data-open": "true", style: { cursor: "default" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: t("healthTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dshBrowserCtlHealthOverall", "data-state": report ? report.overall : "", children: overallText })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dshBrowserCtlCardBody", "data-open": "true", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dshBrowserCtlHealthSub", children: t("healthSub") }),
      !report ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dshBrowserCtlHealthSub", children: t("healthRunning") }) : report.checks.map((c) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dshBrowserCtlHealthRow", "data-state": c.state, children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dshBrowserCtlHealthState", children: stateText(c.state) }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dshBrowserCtlHealthLabel", children: c.label }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dshBrowserCtlHealthDetail", children: c.detail })
      ] }, c.key)),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dshBrowserCtlActions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Button, { variant: "secondary", size: "sm", disabled: busy, onClick: run, children: busy ? t("healthRunning") : t("healthRun") }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Button, { variant: "secondary", size: "sm", disabled: !report, onClick: copyDiagnostics, children: t("healthCopy") }),
        report && report.overall !== "ok" && onOpenConnect ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Button, { variant: "secondary", size: "sm", onClick: onOpenConnect, children: t("healthOpenConnect") }) : null
      ] }),
      copyState ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dshBrowserCtlHealthSub", children: copyState }) : null
    ] })
  ] });
}

// src/client/cards/app-pair.jsx
var import_react6 = require("react");
var import_jsx_runtime6 = require("react/jsx-runtime");
function PairLongSegment({ t, reloadToken }) {
  const [data, setData] = (0, import_react6.useState)(null);
  const [loading, setLoading] = (0, import_react6.useState)(false);
  const [copied, setCopied] = useToast(1600);
  const loadingRef = (0, import_react6.useRef)(null);
  async function load() {
    if (loadingRef.current) return;
    const req = new AbortController();
    loadingRef.current = req;
    setData(null);
    setLoading(true);
    try {
      const r = await fetch(API_P + "/browserctl/api/pair-long", { cache: "no-store", signal: req.signal });
      const j = await r.json().catch(() => ({}));
      if (req.signal.aborted) return;
      if (!r.ok) {
        setData({ error: j && j.error || "HTTP " + r.status });
        return;
      }
      if (!j.url || !j.svg) {
        setData({ error: j && j.error || t("pairLongIncomplete") });
        return;
      }
      setData(j);
    } catch (e) {
      if (!req.signal.aborted) setData({ error: t("pairFetchFailed") });
    } finally {
      if (loadingRef.current === req) {
        loadingRef.current = null;
        setLoading(false);
      }
    }
  }
  (0, import_react6.useEffect)(() => {
    if (loading || !data?.grant) return;
    return watchGrant(data.grant, (remaining) => {
      if (remaining <= 0 && !loadingRef.current) load();
    });
  }, [data, loading]);
  (0, import_react6.useEffect)(() => {
    load();
    return () => {
      loadingRef.current?.abort();
      loadingRef.current = null;
    };
  }, [reloadToken]);
  const ok = !!(data && data.url && !data.error);
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(import_jsx_runtime6.Fragment, { children: [
    ok ? /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(import_jsx_runtime6.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "dshBrowserCtlQrBox", children: data.svg ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("img", { alt: t("appQrAlt"), src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(data.svg) }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { style: { color: "#666", fontSize: 12 }, children: t("appNoQr") }) }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "dshBrowserCtlCardDesc", style: { textAlign: "center" }, children: t("appOnceHint") }),
      data.inst > 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "dshBrowserCtlCardDesc", style: { textAlign: "center", fontSize: 11, opacity: 0.8 }, children: t("appInstHint").replace("{inst}", String(data.inst)) }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "dshBrowserCtlUrlRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "dshBrowserCtlUrl", title: data.url, children: data.url }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Button, { variant: "ghost", size: "sm", onClick: () => {
          copyText(data.url).then((ok2) => {
            if (ok2) setCopied(true);
          });
        }, children: copied ? t("copied") : t("appCopyLink") })
      ] })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "dshBrowserCtlQrBox", style: { height: 120 }, children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { style: { color: "#666", fontSize: 12, padding: "0 14px", textAlign: "center" }, children: loading ? t("appLoading") : data && data.error || t("appNoQr") }) }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "dshBrowserCtlActions", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Button, { variant: "secondary", size: "sm", disabled: loading, onClick: load, children: loading ? "\u2026" : t("appRefresh") }) })
  ] });
}

// src/client/cards/ios-guide.jsx
var import_react7 = require("react");
var import_jsx_runtime7 = require("react/jsx-runtime");
function IosGuideCard({ t }) {
  const [open, setOpen] = (0, import_react7.useState)(false);
  const [copied, setCopied] = useToast(1600);
  const site = ABOUT_LINKS.website;
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "dshBrowserCtlCard", children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
      "button",
      {
        type: "button",
        className: "dshBrowserCtlCardHead",
        "data-open": open ? "true" : "false",
        onClick: () => setOpen((o) => !o),
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { "aria-hidden": "true", style: { display: "inline-flex", flex: "none", color: "var(--dsw-alias-label-tertiary,#8b8f98)", transform: open ? "rotate(90deg)" : "none", transition: "transform .15s ease" }, children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("svg", { width: "12", height: "12", viewBox: "0 0 12 12", fill: "none", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("path", { d: "M4 2.5 7.5 6 4 9.5", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) }) }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: t("linkTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "dshBrowserCtlCardStat", style: { fontWeight: 400, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("linkWebTag") })
        ]
      }
    ),
    open && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "dshBrowserCtlCardBody", "data-open": "true", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "dshBrowserCtlCardDesc", children: t("linkSubtitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "dshBrowserCtlUrlRow", style: { gap: 8 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "dshBrowserCtlUrl", title: site, children: site }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Button, { variant: "ghost", size: "sm", onClick: () => {
          navigator.clipboard?.writeText(site).then(() => setCopied(true)).catch(() => {
          });
        }, children: copied ? t("linkCopied") : t("linkCopy") }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => window.open(site, "_blank", "noopener"), children: t("linkOpenSite") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "dshBrowserCtlCardDesc", style: { fontWeight: 500, color: "var(--dsw-alias-label-secondary,#a6aab2)" }, children: t("linkStepsTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("ol", { style: { margin: 0, paddingLeft: 18, fontSize: 11.5, lineHeight: "18px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("li", { children: t("linkStep1") }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("li", { children: t("linkStep2") }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("li", { children: t("linkStep3") }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("li", { children: t("linkStep4") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "dshBrowserCtlCardDesc", children: t("linkNote") })
    ] })
  ] });
}

// src/client/cards/totp.jsx
var import_react9 = require("react");

// src/client/cards/webpair.jsx
var import_react8 = require("react");
var import_jsx_runtime8 = require("react/jsx-runtime");
function localOnlyNotice(t) {
  const zh = /[\u4e00-\u9fa5]/.test(String(t && t("wpLoadFail") || ""));
  return zh ? "\u4EC5\u9650\u672C\u673A\u64CD\u4F5C:\u8FDC\u7A0B\u9762\u677F\u65E0\u6CD5\u6267\u884C\u6B64\u64CD\u4F5C" : "Local panel only: this action cannot be performed remotely";
}
function WebpairBody({ t, data, busy, err, disabled, onAct }) {
  const [confirmUid, setConfirmUid] = (0, import_react8.useState)("");
  const enabled = !!(data && data.enabled);
  const ready = !!data && !data.remoteDenied;
  const pending = data && Array.isArray(data.pending) ? data.pending : [];
  const bindings = data && Array.isArray(data.bindings) ? data.bindings : [];
  const act = (body, tag) => Promise.resolve(onAct(body, tag)).then((ok) => {
    if (ok !== false) setConfirmUid("");
    return ok;
  });
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 8 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { style: { display: "inline-flex", color: "var(--dsw-alias-label-secondary,#b6bac2)" }, "aria-hidden": "true", children: Svg.lock }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { style: { fontSize: 12.5, fontWeight: 600, color: "var(--dsw-alias-label-primary,#e7e9ee)" }, children: t("wpTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { style: {
        fontWeight: 500,
        fontSize: 12,
        color: enabled ? "var(--dsw-alias-label-secondary,#b6bac2)" : "var(--dsw-alias-label-tertiary,#8b8f98)"
      }, children: data === null ? err ? t("wpLoadFail") : t("wpLoading") : data.remoteDenied ? t("wpLoadFail") : enabled ? t("wpOn") : t("wpOff") }),
      pending.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { style: {
        marginLeft: "auto",
        fontSize: 11,
        fontWeight: 600,
        lineHeight: "16px",
        padding: "1px 7px",
        borderRadius: 8,
        background: "var(--dsw-alias-state-warning-primary,#e0a33e)",
        color: "#1b1d22"
      }, children: t("wpPendingTag").replace("{n}", pending.length) })
    ] }),
    ready && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "dshBrowserCtlActions", children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
      Button,
      {
        variant: enabled ? "secondary" : "primary",
        size: "sm",
        disabled: disabled || busy === "toggle",
        onClick: () => act({ action: "toggle", enabled: !enabled }, "toggle"),
        children: busy === "toggle" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
          " ",
          t("wpSaving")
        ] }) : enabled ? t("wpDisable") : t("wpEnable")
      }
    ) }),
    ready && pending.map((p) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: {
      display: "flex",
      alignItems: "center",
      gap: 8,
      flexWrap: "wrap",
      padding: "8px 0",
      borderTop: "1px solid var(--dsw-alias-border-l2,#2a2c33)"
    }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { style: {
        flex: "1 1 140px",
        minWidth: 0,
        fontSize: 12,
        lineHeight: "17px",
        color: "var(--dsw-alias-label-primary,#e7e9ee)",
        wordBreak: "break-all"
      }, children: p.email || p.uid.slice(0, 12) }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
        Button,
        {
          variant: "primary",
          size: "sm",
          disabled: disabled || !!busy,
          onClick: () => act({ action: "approve", uid: p.uid }, p.uid),
          children: busy === p.uid ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
            " ",
            t("wpWorking")
          ] }) : t("wpApprove")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
        Button,
        {
          variant: "secondary",
          size: "sm",
          disabled: disabled || !!busy,
          onClick: () => act({ action: "deny", uid: p.uid }, p.uid),
          children: busy === p.uid ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
            " ",
            t("wpWorking")
          ] }) : t("wpDeny")
        }
      )
    ] }, p.uid)),
    ready && pending.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("p", { style: {
      margin: "6px 0 0",
      fontSize: 12,
      lineHeight: "17px",
      color: "var(--dsw-alias-label-tertiary,#8b8f98)"
    }, children: t("wpNone") }),
    ready && bindings.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { borderTop: "1px solid var(--dsw-alias-border-l2,#2a2c33)", paddingTop: 8 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("p", { style: {
        margin: "0 0 4px",
        fontSize: 11,
        lineHeight: "16px",
        color: "var(--dsw-alias-label-tertiary,#8b8f98)"
      }, children: t("wpBoundHint").replace("{n}", bindings.length) }),
      bindings.map((b) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { style: {
          flex: 1,
          minWidth: 0,
          fontSize: 12,
          lineHeight: "17px",
          color: "var(--dsw-alias-label-secondary,#b6bac2)",
          wordBreak: "break-all"
        }, children: b.email || b.uid.slice(0, 12) }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          Button,
          {
            variant: "secondary",
            size: "sm",
            disabled: disabled || !!busy,
            onClick: () => {
              if (confirmUid !== b.uid) {
                setConfirmUid(b.uid);
                return;
              }
              act({ action: "revoke", uid: b.uid }, b.uid);
            },
            children: busy === b.uid ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
              " ",
              t("wpWorking")
            ] }) : confirmUid === b.uid ? t("wpRevokeConfirm") : t("wpRevoke")
          }
        )
      ] }, b.uid))
    ] }),
    err && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("p", { role: "alert", style: {
      margin: "6px 0 0",
      fontSize: 12,
      lineHeight: "17px",
      color: "var(--dsw-alias-state-error-primary,#e5655c)"
    }, children: err }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("p", { style: {
      margin: "6px 0 0",
      fontSize: 12,
      lineHeight: "17px",
      color: "var(--dsw-alias-label-tertiary,#8b8f98)"
    }, children: t("wpHint") })
  ] });
}

// src/client/cards/totp.jsx
var import_jsx_runtime9 = require("react/jsx-runtime");
function TotpCard({ t, reloadToken, onRefresh, disabled }) {
  const [data, setData] = (0, import_react9.useState)(null);
  const [busy, setBusy] = (0, import_react9.useState)(false);
  const [open, setOpen] = (0, import_react9.useState)(true);
  const [err, setErr] = (0, import_react9.useState)("");
  const [remoteDenied, setRemoteDenied] = (0, import_react9.useState)(false);
  const [retryTick, setRetryTick] = (0, import_react9.useState)(0);
  const [recoveryCodes, setRecoveryCodes] = (0, import_react9.useState)([]);
  const anyBusy = disabled || busy || remoteDenied;
  (0, import_react9.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl/api/totp", { cache: "no-store" }).then((r) => r.text().then((tx) => {
      let j = null;
      try {
        j = JSON.parse(tx);
      } catch {
        j = { error: "HTTP " + r.status };
      }
      return { r, j };
    })).then(({ r, j }) => {
      if (!alive) return;
      setData(j);
      if (r && r.status === 403) {
        setRemoteDenied(true);
        setErr(localOnlyNotice(t));
      } else if (j && j.local === false) {
        setRemoteDenied(true);
        setErr(localOnlyNotice(t));
      } else if (j && j.error) {
        setErr(String(j.error));
      } else {
        setRemoteDenied(false);
        setErr("");
      }
    }).catch(() => {
      if (alive) setErr(t("sdLoadFail"));
    });
    return () => {
      alive = false;
    };
  }, [reloadToken, retryTick]);
  async function toggle(enable, reset) {
    if (remoteDenied) {
      setErr(localOnlyNotice(t));
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const q = new URLSearchParams({ enabled: enable ? "1" : "0", reset: reset ? "1" : "0" }).toString();
      const r = await fetch(API_P + "/browserctl/api/totp-toggle?" + q, { cache: "no-store" });
      let j = {};
      try {
        j = await r.json();
      } catch {
        j = { ok: false, error: "HTTP " + r.status };
      }
      if (r.status === 403) {
        setRemoteDenied(true);
        setErr(localOnlyNotice(t));
      } else if (j && j.ok) {
        setErr("");
        if (Array.isArray(j.recoveryCodes) && j.recoveryCodes.length) setRecoveryCodes(j.recoveryCodes);
        else if (!enable) setRecoveryCodes([]);
        onRefresh();
      } else {
        setErr(j && j.error || "HTTP " + r.status);
        if (j && j.error) setData((d) => ({ ...d || {}, error: j.error }));
      }
    } catch (e) {
      setErr(String(e && e.message || e));
    } finally {
      setBusy(false);
    }
  }
  const errText = err || data && data.error || "";
  const sessions = Array.isArray(data?.sessions) ? data.sessions : [];
  const status = data ? data.enabled ? sessions.length > 0 ? t("totpOn") + " \xB7 " + t("devicesOnline").replace("{n}", sessions.length) : t("totpOn") : t("totpOff") : "\u2026";
  const [copiedSecret, setCopiedSecret] = useToast(1600);
  const [copiedRecovery, setCopiedRecovery] = useToast(1600);
  const [disableConfirm, setDisableConfirm] = (0, import_react9.useState)(false);
  (0, import_react9.useEffect)(() => {
    if (!disableConfirm) return;
    const id = setTimeout(() => setDisableConfirm(false), 2600);
    return () => clearTimeout(id);
  }, [disableConfirm]);
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dshBrowserCtlCard", children: [
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
      "button",
      {
        type: "button",
        className: "dshBrowserCtlCardHead",
        "data-open": open ? "true" : "false",
        onClick: () => setOpen((o) => !o),
        children: [
          Svg.lock,
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: t("totpTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { style: {
            fontWeight: 500,
            fontSize: 12,
            color: data?.enabled ? "var(--dsw-alias-state-success-primary,#34b371)" : "var(--dsw-alias-label-tertiary,#8b8f98)"
          }, children: status }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "dshBrowserCtlCardArrow", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("svg", { width: "12", height: "12", viewBox: "0 0 12 12", fill: "none", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("path", { d: "M4 2.5 7.5 6 4 9.5", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) }) })
        ]
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dshBrowserCtlCardBody", "data-open": open, children: [
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("totpHintShort") }),
      /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: [
        t("totpAppHint"),
        " ",
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("a", { href: MS_AUTHENTICATOR_URL, target: "_blank", rel: "noopener noreferrer", style: { color: "var(--dsw-alias-accent-strong,#4da3ff)" }, children: t("totpAppLink") })
      ] }),
      data?.enabled && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("totpRecoveryRemaining").replace("{n}", String(data.recoveryRemaining == null ? 0 : data.recoveryRemaining)).replace("{total}", String(data.recoveryTotal || 8)) }),
      data?.enabled && data?.svg && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "dshBrowserCtlTotpQr", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("img", { alt: t("totpBind"), src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(data.svg) }) }),
      data?.secret && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dshBrowserCtlSecretRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dshBrowserCtlSecret", title: data.secret, children: [
          t("totpSecretLabel"),
          ": ",
          data.secret
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: "ghost", size: "sm", onClick: () => {
          copyText(data.secret).then((ok) => {
            if (ok) setCopiedSecret(true);
          });
        }, children: copiedSecret ? t("copied") : t("copySecret") })
      ] }),
      disableConfirm && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-state-warning-primary,#c78d33)" }, children: t("totpDisableWarn") }),
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "dshBrowserCtlActions", children: data?.enabled ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(import_jsx_runtime9.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
          Button,
          {
            variant: "secondary",
            size: "sm",
            className: "dshBrowserCtlBtnDangerSoft",
            disabled: anyBusy,
            onClick: () => {
              if (!disableConfirm) {
                setDisableConfirm(true);
                return;
              }
              setDisableConfirm(false);
              toggle(false);
            },
            children: disableConfirm ? t("totpDisableConfirm") : t("totpDisable")
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: "secondary", size: "sm", disabled: anyBusy, onClick: () => {
          setDisableConfirm(false);
          toggle(true, true);
        }, children: t("totpReset") })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: "primary", size: "sm", disabled: anyBusy || !data, onClick: () => toggle(true), children: t("totpEnable") }) }),
      recoveryCodes.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dshBrowserCtlRecoveryBox", role: "note", children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { style: { fontSize: 13, fontWeight: 600 }, children: t("totpRecoveryTitle") }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "18px", color: "var(--dsw-alias-state-warning-primary,#c78d33)" }, children: t("totpRecoveryOnce") }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "dshBrowserCtlRecoveryCodes", children: recoveryCodes.map((c) => /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("code", { children: c }, c)) }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dshBrowserCtlActions", children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => {
            copyText(recoveryCodes.join("\n")).then((ok) => {
              if (ok) setCopiedRecovery(true);
            });
          }, children: copiedRecovery ? t("totpRecoveryCopied") : t("totpRecoveryCopy") }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => setRecoveryCodes([]), children: t("totpRecoverySaved") })
        ] })
      ] }),
      errText && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("p", { role: "alert", style: {
          margin: 0,
          flex: "1 1 140px",
          fontSize: 12,
          lineHeight: "17px",
          color: "var(--dsw-alias-state-error-primary,#e5655c)"
        }, children: errText }),
        !remoteDenied && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: "secondary", size: "sm", disabled: busy, onClick: () => {
          setErr("");
          setRetryTick((x) => x + 1);
        }, children: t("refresh") })
      ] })
    ] })
  ] });
}

// src/client/cards/session.jsx
var import_react10 = require("react");
var import_jsx_runtime10 = require("react/jsx-runtime");
function SessionDaysCard({ t, disabled }) {
  const [days, setDays] = (0, import_react10.useState)(null);
  const [busy, setBusy] = (0, import_react10.useState)(false);
  const [err, setErr] = (0, import_react10.useState)("");
  (0, import_react10.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl/api/session-days", { cache: "no-store" }).then((r) => r.json().catch(() => ({}))).then((j) => {
      if (!alive) return;
      if (j && j.ok) setDays(j.session_days);
      else setErr(j && j.error || t("sdLoadFail"));
    }).catch(() => {
      if (alive) setErr(t("sdLoadFail"));
    });
    return () => {
      alive = false;
    };
  }, []);
  async function pick(n) {
    if (disabled || busy || n === days) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch(API_P + "/browserctl/api/session-days?days=" + n, { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j && j.ok) setDays(j.session_days);
      else setErr(j && j.error || t("sdSaveFail"));
    } catch (e) {
      setErr(t("sdSaveFail"));
    } finally {
      setBusy(false);
    }
  }
  const opts = [1, 7, 30];
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "dshBrowserCtlCard", children: [
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "dshBrowserCtlCardHead", "data-open": "true", style: { cursor: "default" }, children: [
      Svg.lock,
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { children: t("sdTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { style: {
        fontWeight: 500,
        fontSize: 12,
        color: "var(--dsw-alias-label-tertiary,#8b8f98)"
      }, children: days ? t("sdCurrent").replace("{n}", days) : t("sdLoading") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "dshBrowserCtlCardBody", "data-open": "true", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "dshBrowserCtlActions", children: opts.map((n) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
        Button,
        {
          variant: days === n ? "primary" : "secondary",
          size: "sm",
          disabled: disabled || busy,
          onClick: () => pick(n),
          children: n === 1 ? t("sdDay1") : n === 7 ? t("sdDay7") : t("sdDay30")
        },
        n
      )) }),
      err && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-state-error-primary,#e5655c)" }, children: err }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("sdHint") })
    ] })
  ] });
}

// src/client/cards/computer-name.jsx
var import_react11 = require("react");
var import_jsx_runtime11 = require("react/jsx-runtime");
function ComputerNameCard({ t, disabled }) {
  const [name, setName] = (0, import_react11.useState)("");
  const [effName, setEffName] = (0, import_react11.useState)("");
  const [loaded, setLoaded] = (0, import_react11.useState)(false);
  const [busy, setBusy] = (0, import_react11.useState)(false);
  const [err, setErr] = (0, import_react11.useState)("");
  const [saved, setSaved] = (0, import_react11.useState)(false);
  (0, import_react11.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl/api/computer-name", { cache: "no-store" }).then((r) => r.json().catch(() => ({}))).then((j) => {
      if (!alive) return;
      if (j && j.ok) {
        setName(j.computer_name || "");
        setEffName(j.name || "");
        setLoaded(true);
      } else {
        setErr(j && j.error || t("cnFail"));
      }
    }).catch(() => {
      if (alive) setErr(t("cnFail"));
    });
    return () => {
      alive = false;
    };
  }, []);
  async function save() {
    if (disabled || busy) return;
    setBusy(true);
    setErr("");
    setSaved(false);
    try {
      const r = await fetch(API_P + "/browserctl/api/computer-name?name=" + encodeURIComponent(name.trim()), { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j && j.ok) {
        setName(j.computer_name || "");
        setEffName(j.name || "");
        setSaved(true);
        setTimeout(() => setSaved(false), 2e3);
      } else {
        setErr(j && j.error || t("cnFail"));
      }
    } catch (e) {
      setErr(t("cnFail"));
    } finally {
      setBusy(false);
    }
  }
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dshBrowserCtlCard", children: [
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dshBrowserCtlCardHead", "data-open": "true", style: { cursor: "default" }, children: [
      Svg.lock,
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { children: t("cnTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { style: {
        fontWeight: 500,
        fontSize: 12,
        color: "var(--dsw-alias-label-tertiary,#8b8f98)"
      }, children: loaded && effName ? t("cnCurrent").replace("{n}", effName) : t("sdLoading") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dshBrowserCtlCardBody", "data-open": "true", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dshBrowserCtlActions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
          "input",
          {
            value: name,
            onChange: (e) => setName(e.target.value),
            placeholder: t("cnPlaceholder"),
            maxLength: 40,
            disabled: disabled || busy,
            onKeyDown: (e) => {
              if (e.key === "Enter") save();
            },
            style: {
              flex: 1,
              minWidth: 0,
              padding: "7px 10px",
              fontSize: 13,
              borderRadius: 8,
              border: "1px solid var(--dsw-alias-border-secondary,#3a3f4b)",
              background: "transparent",
              color: "inherit"
            }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Button, { variant: "primary", size: "sm", disabled: disabled || busy, onClick: save, children: busy ? t("cnSaving") : saved ? t("cnSaved") : t("cnSave") })
      ] }),
      err && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-state-error-primary,#e5655c)" }, children: err }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("cnHint") })
    ] })
  ] });
}

// src/client/cards/sig-enforce.jsx
var import_react12 = require("react");
var import_jsx_runtime12 = require("react/jsx-runtime");
function SigEnforceCard({ t, reloadToken }) {
  const [data, setData] = (0, import_react12.useState)(null);
  const [busy, setBusy] = (0, import_react12.useState)(false);
  const [confirming, setConfirming] = (0, import_react12.useState)(false);
  const [err, setErr] = (0, import_react12.useState)("");
  const [devsOpen, setDevsOpen] = (0, import_react12.useState)(false);
  const [acting, setActing] = (0, import_react12.useState)("");
  const [msg2, setMsg] = useToast();
  const [dedupeConfirm, setDedupeConfirm] = (0, import_react12.useState)(false);
  const [health, setHealth] = (0, import_react12.useState)(null);
  const [allConfirm, setAllConfirm] = (0, import_react12.useState)(false);
  const [allMsg, setAllMsg] = useToast();
  const [advOpen, setAdvOpen] = (0, import_react12.useState)(false);
  const [forceOpen, setForceOpen] = (0, import_react12.useState)(false);
  (0, import_react12.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl/api/sig", { cache: "no-store" }).then((r) => r.json().catch(() => ({}))).then((j) => {
      if (alive && j && j.ok) setData(j);
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, [reloadToken]);
  async function toggle(next, force) {
    if (busy) return;
    if (next && !force && !confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    setErr("");
    setConfirming(false);
    setForceOpen(false);
    try {
      const r = await fetch(API_P + "/browserctl/api/sig-toggle?enforce=" + (next ? "1" : "0") + (force ? "&force=1" : ""), { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j && j.ok) setData((d) => ({ ...d || {}, enforce: !!next }));
      else {
        setErr(j && j.error || t("sigFail"));
        setForceOpen(!!(j && j.readiness && j.readiness.ready === false && next));
      }
    } catch (e) {
      setErr(t("sigFail"));
    } finally {
      setBusy(false);
    }
  }
  async function refetch() {
    try {
      const r = await fetch(API_P + "/browserctl/api/sig", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j && j.ok) setData(j);
    } catch (e) {
    }
  }
  async function loadHealth() {
    try {
      const r = await fetch(API_P + "/browserctl/api/sig-health", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      setHealth(j && j.ok ? j : { ok: false });
    } catch (e) {
      setHealth({ ok: false });
    }
  }
  const [restarting, setRestarting] = (0, import_react12.useState)(false);
  (0, import_react12.useEffect)(() => {
    loadHealth();
  }, [reloadToken]);
  (0, import_react12.useEffect)(() => {
    const timer = setInterval(() => {
      refetch();
      loadHealth();
    }, 5e3);
    const onVis = () => {
      if (!document.hidden) {
        refetch();
        loadHealth();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  const restartTimerRef = (0, import_react12.useRef)(null);
  const mountedRef = (0, import_react12.useRef)(true);
  (0, import_react12.useEffect)(() => () => {
    mountedRef.current = false;
    if (restartTimerRef.current) clearInterval(restartTimerRef.current);
  }, []);
  const isMounted = () => mountedRef.current;
  async function restartGate() {
    if (restarting) return;
    setRestarting(true);
    try {
      await fetch(API_P + "/browserctl-gate/gate-restart", { method: "POST", cache: "no-store" });
    } catch (e) {
    }
    let n = 0;
    const timer = setInterval(async () => {
      n += 1;
      await loadHealth();
      if (n >= 5) {
        clearInterval(timer);
        setRestarting(false);
      }
    }, 2e3);
    restartTimerRef.current = timer;
  }
  async function revokeAll() {
    if (acting) return;
    setActing("all");
    setAllMsg("");
    try {
      const r = await fetch(API_P + "/browserctl-gate/revoke-all", { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j && j.ok) {
        setAllMsg(t("sigCleared").replace("{s}", String(j.sessions || 0)).replace("{d}", String(j.devices || 0)).replace("{g}", String(j.grants || 0)) + (j.records ? t("sigClearedRecords").replace("{n}", String(j.records)) : ""));
        await refetch();
        await loadHealth();
      } else setAllMsg(j && j.error || t("sigFail2"));
    } catch (e) {
      setAllMsg(t("sigFail2"));
    } finally {
      setActing("");
      setAllConfirm(false);
    }
  }
  async function revoke(dev) {
    if (acting) return;
    setActing(dev);
    setMsg("");
    try {
      const r = await kickViaGate({ dev, purge: 1, onKicked: refetch, alive: isMounted });
      const j = r && r.ok ? await r.json().catch(() => ({})) : null;
      if (r && r.ok) {
        if (j && j.purged) {
          setData((d) => d ? { ...d, device_list: (d.device_list || []).filter((x) => x.dev !== dev) } : d);
          setMsg(t("sigRevokedPurged"));
        } else {
          setMsg(t("sigRevokedKeep"));
        }
        await refetch();
      } else setMsg(t("sigFail2"));
    } catch (e) {
      setMsg(t("sigFail2"));
    } finally {
      setActing("");
    }
  }
  const dedupePlan = (() => {
    const list = data && data.device_list || [];
    const byFace = (a, b) => (b.has_pubkey ? 1 : 0) - (a.has_pubkey ? 1 : 0) || (b.last_seen || 0) - (a.last_seen || 0);
    const isHusk = (d) => !d.has_pubkey && !d.has_key && !d.online;
    const ipGroups = /* @__PURE__ */ new Map();
    for (const d of list) {
      const k = (d.name || "") + "|" + (d.ip || "");
      if (!ipGroups.has(k)) ipGroups.set(k, []);
      ipGroups.get(k).push(d);
    }
    const faces = [];
    for (const g of ipGroups.values()) {
      const face = g.slice().sort(byFace)[0];
      faces.push({ ...face, _dupN: g.length, _members: g });
    }
    const nameGroups = /* @__PURE__ */ new Map();
    for (const f of faces) {
      const k = f.name || "";
      if (!nameGroups.has(k)) nameGroups.set(k, []);
      nameGroups.get(k).push(f);
    }
    const absorbed = /* @__PURE__ */ new Set();
    const huskPurge = [];
    for (const g of nameGroups.values()) {
      if (g.length < 2) continue;
      const realFaces = g.filter((f) => f._members.some((m) => !isHusk(m)));
      if (realFaces.length > 1) continue;
      const face = realFaces.length === 1 ? realFaces[0] : g.slice().sort(byFace)[0];
      for (const f of g) {
        if (f.dev === face.dev) continue;
        if (f._members.some((m) => !isHusk(m))) continue;
        absorbed.add(f.dev);
        f._members.forEach((m) => {
          if (m.dev !== face.dev) huskPurge.push(m.dev);
        });
        face._dupN += f._dupN;
      }
    }
    const mergedDevs = faces.filter((f) => !absorbed.has(f.dev));
    const dups = [];
    for (const g of ipGroups.values()) {
      if (g.length < 2) continue;
      const face = g.slice().sort(byFace)[0];
      g.forEach((d) => {
        if (d.dev !== face.dev) dups.push(d.dev);
      });
    }
    const purgeDevs = [.../* @__PURE__ */ new Set([...dups, ...huskPurge])];
    return { mergedDevs, purgeDevs };
  })();
  async function dedupe() {
    if (acting || !dedupePlan.purgeDevs.length) return;
    setActing("dedupe");
    setMsg("");
    setDedupeConfirm(false);
    let delN = 0;
    try {
      for (const dev of dedupePlan.purgeDevs) {
        const r = await kickViaGate({ dev, purge: 1 });
        const j = r && r.ok ? await r.json().catch(() => ({})) : null;
        if (j && j.ok && j.purged) delN += 1;
      }
      setMsg(delN === dedupePlan.purgeDevs.length ? t("sigDedupeDone").replace("{n}", String(delN)) : t("sigDedupePart").replace("{ok}", String(delN)).replace("{n}", String(dedupePlan.purgeDevs.length)));
      await refetch();
    } catch (e) {
      setMsg(t("sigFail2"));
    } finally {
      setActing("");
    }
  }
  const enforce = !!(data && data.enforce);
  const rd = health && health.sig_readiness || null;
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dshBrowserCtlCard", children: [
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dshBrowserCtlCardHead", "data-open": "true", style: { cursor: "default" }, children: [
      Svg.shield,
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: t("sigTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { style: {
        fontWeight: 500,
        fontSize: 12,
        color: data ? enforce ? "var(--dsw-alias-state-success-primary,#34b371)" : "var(--dsw-alias-label-tertiary,#8b8f98)" : "inherit"
      }, children: data ? enforce ? t("sigOn") : t("sigOff") : t("sigLoading") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dshBrowserCtlCardBody dshBrowserCtlCardBodyTall", "data-open": "true", children: [
      data && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("sigCounts").replace("{d}", String(data.devices ?? 0)).replace("{k}", String(data.devices_with_key ?? 0)).replace("{p}", String(data.devices_with_pubkey ?? 0)) }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dshBrowserCtlSwitchRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { className: "dshBrowserCtlSwitchLabel", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dshBrowserCtlSwitchTitle", children: t("sigSwitchLabel") }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dshBrowserCtlSwitchHint", children: t("sigSwitchHint") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(
          "button",
          {
            type: "button",
            role: "switch",
            "aria-checked": enforce,
            "aria-label": t("sigSwitchLabel"),
            className: "dshBrowserCtlSwitch",
            "data-on": enforce ? "true" : "false",
            "data-busy": busy ? "true" : "false",
            disabled: busy || !data,
            onClick: () => toggle(!enforce),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dshBrowserCtlSwitchKnob", "aria-hidden": "true" }),
              busy && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dshBrowserCtlSwitchBusy", "aria-hidden": "true" })
            ]
          }
        )
      ] }),
      rd && !rd.ready && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-state-warning-primary,#c78d33)" }, children: t("sigRdLock").replace("{w}", String(rd.recent_with_key)).replace("{t}", String(rd.recent_total)).replace("{n}", String(rd.remaining)) }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dshBrowserCtlDevInfo", style: { flex: 1, minWidth: 0 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "dshBrowserCtlDevTop", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { style: { fontSize: 12, fontWeight: 500, color: "var(--dsw-alias-label-primary,inherit)" }, children: t("sigRdTitle") }) }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "dshBrowserCtlDevIp", children: rd && rd.ready ? t("sigRdReady") : t("sigRdNotReady") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dshBrowserCtlKindTag", "data-kind": data && (enforce || rd && rd.ready) ? "app" : "web", style: { margin: 0 }, children: data ? enforce ? t("sigOn") : rd && rd.ready ? t("sigRdCanOn") : t("sigOff") : t("sigLoading") })
      ] }),
      confirming && /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dshBrowserCtlActions", role: "alertdialog", "aria-label": t("sigYes"), children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-state-warning-primary,#c78d33)" }, children: t("sigConfirm") }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "primary", size: "sm", disabled: busy, onClick: () => toggle(true), children: t("sigYes") }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "secondary", size: "sm", disabled: busy, onClick: () => setConfirming(false), children: t("sigCancel") })
      ] }),
      data && Array.isArray(data.device_list) && data.device_list.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { style: { marginTop: 4 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("button", { type: "button", className: "dshBrowserCtlCardHead dshBrowserCtlFoldBtn", "data-open": devsOpen ? "true" : "false", onClick: () => setDevsOpen((o) => !o), children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { "aria-hidden": "true", style: { display: "inline-flex", flex: "none", color: "var(--dsw-alias-label-tertiary,#8b8f98)", transform: devsOpen ? "rotate(90deg)" : "none", transition: "transform .15s ease" }, children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("svg", { width: "12", height: "12", viewBox: "0 0 12 12", fill: "none", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("path", { d: "M4 2.5 7.5 6 4 9.5", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) }) }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { style: { fontSize: 13, fontWeight: 500 }, children: [
            t("sigDevs"),
            " (",
            data.device_list.length,
            ")"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dshBrowserCtlCardStat", style: { fontWeight: 400, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("sigDevsHint") })
        ] }),
        devsOpen && /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dshBrowserCtlSigDevs", children: [
          dedupePlan.mergedDevs.map((d) => /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", border: "1px solid var(--dsw-alias-separator,#2a2c33)", borderRadius: 8 }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { style: { flex: 1, minWidth: 0 }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 }, children: [
                /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { style: { fontSize: 12, color: "var(--dsw-alias-label-primary,#e7e9ee)", flex: "0 1 auto", minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }, children: [
                  d.name || d.dev || t("sigUnnamed"),
                  d.online ? " " + t("sigOnlineTag") : ""
                ] }),
                (d._dupN || 1) > 1 && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dshBrowserCtlDupBadge", children: t("dupBadge").replace("{n}", String(d._dupN)) })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { style: { fontSize: 11, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: [
                d.kind || "?",
                " \xB7 ",
                d.ip || "?",
                " \xB7 ",
                d.last_seen ? new Date(d.last_seen * 1e3).toLocaleString() : "\u2014"
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { style: { fontSize: 10, padding: "1px 6px", borderRadius: 999, flexShrink: 0, background: d.has_pubkey ? "rgba(52,179,113,.16)" : d.has_key ? "rgba(61,126,255,.14)" : "rgba(229,101,92,.14)", color: d.has_pubkey ? "#34b371" : d.has_key ? "#3d7eff" : "#e5655c" }, children: d.has_pubkey ? t("sigHasPub") : d.has_key ? t("sigHasKeyB") : t("sigRevokedBadge") }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "ghost", size: "sm", className: "dshBrowserCtlBtnDangerSoft", disabled: !!acting, onClick: () => revoke(d.dev), children: acting === d.dev ? t("sigRevoking") : t("sigRevoke") })
          ] }, d.dev)),
          dedupePlan.purgeDevs.length > 0 && (dedupeConfirm ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dshBrowserCtlActions", role: "alertdialog", "aria-label": t("sigDedupeYes"), children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-state-warning-primary,#c78d33)" }, children: t("sigDedupeHint").replace("{n}", String(dedupePlan.purgeDevs.length)) }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "primary", size: "sm", disabled: !!acting, onClick: dedupe, children: t("sigDedupeYes") }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "secondary", size: "sm", disabled: !!acting, onClick: () => setDedupeConfirm(false), children: t("sigCancel") })
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { style: { display: "flex", justifyContent: "center", paddingTop: 2 }, children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "secondary", size: "sm", disabled: !!acting, onClick: () => setDedupeConfirm(true), children: t("sigDedupe").replace("{n}", String(dedupePlan.purgeDevs.length)) }) })),
          msg2 && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { style: { margin: 0, fontSize: 12, textAlign: "center", color: "var(--dsw-alias-state-success-primary,#34b371)" }, children: msg2 })
        ] })
      ] }),
      err && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-state-error-primary,#e5655c)" }, children: err }),
      err && forceOpen && /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dshBrowserCtlActions", role: "alertdialog", "aria-label": t("sigForceYes"), children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "primary", size: "sm", disabled: busy, onClick: () => toggle(true, true), children: t("sigForceYes") }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "secondary", size: "sm", disabled: busy, onClick: () => {
          setErr("");
          setForceOpen(false);
        }, children: t("sigCancel") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(
        "button",
        {
          type: "button",
          className: "dshBrowserCtlCardHead dshBrowserCtlFoldBtn",
          "data-open": advOpen ? "true" : "false",
          onClick: () => setAdvOpen((o) => !o),
          style: { marginTop: 4 },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { "aria-hidden": "true", style: { display: "inline-flex", flex: "none", color: "var(--dsw-alias-label-tertiary,#8b8f98)", transform: advOpen ? "rotate(90deg)" : "none", transition: "transform .15s ease" }, children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("svg", { width: "12", height: "12", viewBox: "0 0 12 12", fill: "none", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("path", { d: "M4 2.5 7.5 6 4 9.5", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) }) }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { style: { fontSize: 13, fontWeight: 500 }, children: t("sigAdvanced") }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dshBrowserCtlCardStat", style: { fontWeight: 400, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("sigAdvancedHint") })
          ]
        }
      ),
      advOpen && /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(import_jsx_runtime12.Fragment, { children: [
        health && /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { "aria-hidden": "true", style: { width: 7, height: 7, borderRadius: 999, flexShrink: 0, background: health.ok ? "#34b371" : "#e5655c" } }),
          health.ok ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: t("sigHealthOk").replace("{e}", health.enforce ? t("sigHealthOn") : t("sigHealthOff")).replace("{n}", String(health.devices_with_pubkey)).replace("{s}", String(health.sessions)) }) : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { style: { color: "#e5655c" }, children: t("sigHealthBad") }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { style: { flex: 1 } }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "button", className: "dshBrowserCtlMiniBtn", onClick: loadHealth, children: t("pushRefresh") }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "button", className: "dshBrowserCtlMiniBtn dshBrowserCtlMiniBtnDanger", onClick: restartGate, children: restarting ? t("sigRestarting") : t("sigRestart") })
        ] }),
        allConfirm ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dshBrowserCtlActions", role: "alertdialog", "aria-label": t("sigRevokeAll"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-state-error-primary,#e5655c)" }, children: t("sigRevokeAllText") }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "primary", size: "sm", disabled: !!acting, onClick: revokeAll, children: acting === "all" ? t("sigClearing") : t("sigRevokeAllDo") }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "secondary", size: "sm", disabled: !!acting, onClick: () => setAllConfirm(false), children: t("sigCancel") })
        ] }) : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { style: { display: "flex", justifyContent: "flex-end" }, children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "ghost", size: "sm", className: "dshBrowserCtlBtnDangerSoft", disabled: !!acting, onClick: () => {
          setAllConfirm(true);
          setAllMsg("");
        }, children: t("sigRevokeAll") }) }),
        allMsg && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-label-secondary,#c9ccd4)" }, children: allMsg }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("sigHint") })
      ] })
    ] })
  ] });
}

// src/client/cards/sysinfo.jsx
var import_react13 = require("react");
var import_jsx_runtime13 = require("react/jsx-runtime");
function SysinfoCard({ t }) {
  const [d, setD] = (0, import_react13.useState)(null);
  const [busy, setBusy] = (0, import_react13.useState)(false);
  (0, import_react13.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl/api/sysinfo", { cache: "no-store" }).then((r) => r.json().catch(() => ({}))).then((j) => {
      if (!alive) return;
      setD(j && j.sysinfo ? j.sysinfo : { ok: false, error: j && j.error });
    }).catch(() => {
      if (alive) setD({ ok: false });
    });
    return () => {
      alive = false;
    };
  }, []);
  function load() {
    setBusy(true);
    fetch(API_P + "/browserctl/api/sysinfo", { cache: "no-store" }).then((r) => r.json().catch(() => ({}))).then((j) => {
      setD(j && j.sysinfo ? j.sysinfo : { ok: false, error: j && j.error });
      setBusy(false);
    }).catch(() => {
      setD({ ok: false });
      setBusy(false);
    });
  }
  function fmtGB(bytes) {
    const g = (Number(bytes) || 0) / 1073741824;
    return g >= 10 ? g.toFixed(0) + " GB" : g.toFixed(1) + " GB";
  }
  function bar(label, pct, txt) {
    return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { style: { flex: "0 0 40px", fontSize: 12, fontWeight: 600, color: "var(--dsw-alias-label-secondary,#6b7078)" }, children: label }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { style: { flex: "1 1 auto", minWidth: 40, height: 6, borderRadius: 3, background: "var(--dsw-alias-fill-tertiary,rgba(127,127,127,.2))", overflow: "hidden", display: "block" }, children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { style: { display: "block", height: "100%", width: pct + "%", borderRadius: 3, background: "var(--dsw-alias-brand-primary,#5b8cff)" } }) }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { style: { flex: "0 0 auto", fontSize: 11.5, color: "var(--dsw-alias-label-tertiary,#8b8f98)", whiteSpace: "nowrap" }, children: txt })
    ] });
  }
  const ok = !!(d && d.ok);
  const memPct = ok && Number(d.memTotal) > 0 ? Math.max(0, Math.min(100, Math.round((1 - Number(d.memFree) / Number(d.memTotal)) * 100))) : 0;
  const disks = ok && Array.isArray(d.disks) ? d.disks : [];
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "dshBrowserCtlCard", children: [
    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "dshBrowserCtlCardHead", "data-open": "true", style: { cursor: "default" }, children: [
      Svg.desk,
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { children: t("sysTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { style: { fontWeight: 500, fontSize: 12, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: ok ? (Number(d.cpu) || 0) + "% CPU" : t("sysFail") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "dshBrowserCtlCardBody", "data-open": "true", children: [
      !ok ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-state-error-primary,#e5655c)" }, children: d && d.error || t("sysFail") }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 7 }, children: [
        bar("CPU", Math.max(0, Math.min(100, Number(d.cpu) || 0)), (Number(d.cpu) || 0) + "%"),
        bar(t("sysMem"), memPct, memPct + "% \xB7 " + t("sysFree") + " " + fmtGB(Number(d.memFree) * 1024)),
        disks.slice(0, 4).map((dk) => {
          const total = Number(dk && dk.size) || 0;
          const free = Number(dk && dk.free) || 0;
          if (total <= 0) return null;
          const p = Math.max(0, Math.min(100, Math.round((1 - free / total) * 100)));
          return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { children: bar(String(dk.drive || "?"), p, t("sysFree") + " " + fmtGB(free)) }, dk.drive);
        })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "dshBrowserCtlActions", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { variant: "secondary", size: "sm", disabled: busy, onClick: load, children: busy ? t("pushRefreshing") : t("pushRefresh") }) }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("p", { style: { margin: 0, fontSize: 12, lineHeight: "17px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("sysHint") })
    ] })
  ] });
}

// src/client/cards/push.jsx
var import_react14 = require("react");
var import_jsx_runtime14 = require("react/jsx-runtime");
function PushGroupedList({ t, items }) {
  const merged = [];
  for (const it of items) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === it.kind && (prev.title || "") === (it.title || "") && (prev.body || "") === (it.body || "")) {
      prev._dupN = (prev._dupN || 1) + 1;
      continue;
    }
    merged.push({ ...it });
  }
  const groups = { official: [], security: [] };
  for (const it of merged) groups[pushCatOf(it)].push(it);
  const groupHead = (key) => /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "dshBrowserCtlPushGroupHead", children: t(key === "official" ? "pushGroupOfficial" : "pushGroupSecurity") }, "g-" + key);
  const rows = [];
  if (groups.official.length) {
    rows.push(groupHead("official"));
    rows.push(...groups.official.map((it) => /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(PushRow, { t, it }, "o" + (it.id || it.t))));
  }
  if (groups.security.length) {
    rows.push(groupHead("security"));
    rows.push(...groups.security.map((it) => /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(PushRow, { t, it }, "s" + (it.id || it.t))));
  }
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "dshBrowserCtlPushList", children: rows });
}
function PushRow({ t, it }) {
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dshBrowserCtlPushRow", children: [
    /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("span", { className: "dshBrowserCtlPushAside", children: [
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlPushType", children: pushKindLabel(t, it.kind) }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlPushTime", children: fmtAbsolute(it.t, "date") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("span", { className: "dshBrowserCtlPushMain", children: [
      /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("span", { style: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlPushTitle", title: it.title || "", style: { minWidth: 0 }, children: it.title || "" }),
        (it._dupN || 1) > 1 ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlDupBadge", children: t("dupBadge").replace("{n}", String(it._dupN)) }) : null
      ] }),
      it.body ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlPushBody", title: it.body, children: it.body }) : null
    ] })
  ] });
}
function PushCard({ t, reloadToken }) {
  const [cfg, setCfg] = (0, import_react14.useState)(null);
  const [cfgErr, setCfgErr] = (0, import_react14.useState)("");
  const [busy, setBusy] = (0, import_react14.useState)("");
  const [testState, setTestState] = (0, import_react14.useState)("idle");
  const [msgTitle, setMsgTitle] = (0, import_react14.useState)("");
  const [msgBody, setMsgBody] = (0, import_react14.useState)("");
  const [msgState, setMsgState] = (0, import_react14.useState)("idle");
  const [toast, setToast] = useToast();
  const [items, setItems] = (0, import_react14.useState)(null);
  const [polling, setPolling] = (0, import_react14.useState)(false);
  const [open, setOpen] = (0, import_react14.useState)(true);
  const [manualOpen, setManualOpen] = (0, import_react14.useState)(false);
  const enabled = !!(cfg && cfg.enabled);
  const system = !!(cfg && cfg.system);
  (0, import_react14.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl-gate/push-config", { cache: "no-store" }).then((r) => r.text().then((tx) => {
      try {
        return JSON.parse(tx);
      } catch {
        return { error: "HTTP " + r.status };
      }
    })).then((j) => {
      if (!alive) return;
      if (j && j.ok) setCfg({ enabled: !!j.enabled, system: !!j.system, since: j.since || 0 });
      else setCfgErr(j && j.error || t("pushPollFailed"));
    }).catch(() => {
      if (alive) setCfgErr(t("pushPollFailed"));
    });
    return () => {
      alive = false;
    };
  }, [reloadToken]);
  async function toggle(which) {
    if (busy || !cfg) return;
    setBusy(which);
    setToast(null);
    const next = which === "enabled" ? !enabled : !system;
    try {
      const q = new URLSearchParams({
        enabled: which === "enabled" ? next ? "1" : "0" : enabled ? "1" : "0",
        system: which === "system" ? next ? "1" : "0" : system ? "1" : "0"
      }).toString();
      const r = await fetch(API_P + "/browserctl-gate/push-config?" + q, { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        setCfg((c) => ({ ...c || {}, enabled: !!j.enabled, system: !!j.system, since: j.since || c && c.since || 0 }));
      } else {
        setToast({ text: j && j.error || t("pushSaveFailed"), ok: false });
      }
    } catch {
      setToast({ text: t("pushSaveFailed"), ok: false });
    } finally {
      setBusy("");
    }
  }
  async function sendTest() {
    if (testState === "loading" || !enabled || busy) return;
    setTestState("loading");
    setToast(null);
    try {
      const q = new URLSearchParams({ kind: "test", title: t("pushTestTitle"), body: t("pushTestBody") }).toString();
      const r = await fetch(API_P + "/browserctl-gate/notify?" + q, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      const ok = !!(r.ok && j && j.ok);
      setToast({ text: ok ? t("pushTestOk") : j && j.error || t("pushTestFail"), ok });
      if (ok) loadPoll();
    } catch {
      setToast({ text: t("pushTestFail"), ok: false });
    } finally {
      setTestState("idle");
    }
  }
  async function sendMessage() {
    if (msgState === "loading") return;
    const body = msgBody.trim();
    if (!body) return;
    setMsgState("loading");
    setToast(null);
    try {
      if (!enabled) {
        setToast({ text: t("pushSendOff"), ok: false });
        return;
      }
      const q = new URLSearchParams({ kind: "msg", title: msgTitle.trim().slice(0, 120), body: body.slice(0, 500) }).toString();
      const r = await fetch(API_P + "/browserctl-gate/notify?" + q, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      const ok = !!(r.ok && j && j.ok && j.pushed !== false);
      if (ok) {
        setMsgTitle("");
        setMsgBody("");
        loadPoll();
      }
      setToast({ text: ok ? t("pushSendOk") : j && j.pushed === false ? t("pushSendOff") : j && j.error || t("pushSendFail"), ok });
    } catch {
      setToast({ text: t("pushSendFail"), ok: false });
    } finally {
      setMsgState("idle");
    }
  }
  async function loadPoll() {
    if (polling) return;
    setPolling(true);
    try {
      const r = await fetch(API_P + "/browserctl-gate/push-poll?last=0", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        setItems(Array.isArray(j.items) ? j.items.slice(0, 20) : []);
        setCfg((c) => ({ ...c || {}, enabled: !!j.enabled, since: j.since || c && c.since || 0 }));
        setCfgErr("");
      }
    } catch {
    } finally {
      setPolling(false);
    }
  }
  (0, import_react14.useEffect)(() => {
    loadPoll();
  }, [reloadToken]);
  const list = items || [];
  const switchDisabled = !!busy || !cfg;
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dshBrowserCtlCard", children: [
    /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("button", { type: "button", className: "dshBrowserCtlCardHead", "data-open": open ? "true" : "false", onClick: () => setOpen((o) => !o), children: [
      Svg.bell,
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { children: t("pushTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlCardStat", "data-tone": enabled ? "ok" : "muted", children: cfg ? enabled ? t("pushOn") : t("pushOff") : "\u2026" }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlCardArrow", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("svg", { width: "12", height: "12", viewBox: "0 0 12 12", fill: "none", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("path", { d: "M4 2.5 7.5 6 4 9.5", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) }) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dshBrowserCtlCardBody dshBrowserCtlCardBodyTall", "data-open": open, children: [
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("p", { className: "dshBrowserCtlCardDesc", children: t("pushDesc") }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dshBrowserCtlSwitchRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("span", { className: "dshBrowserCtlSwitchLabel", children: [
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlSwitchTitle", children: t("pushEnabledLabel") }),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlSwitchHint", children: t("pushEnabledHint") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(
          "button",
          {
            type: "button",
            role: "switch",
            "aria-checked": enabled,
            "aria-label": t("pushEnabledLabel"),
            className: "dshBrowserCtlSwitch",
            "data-on": enabled ? "true" : "false",
            "data-busy": busy === "enabled" ? "true" : "false",
            disabled: switchDisabled,
            onClick: () => toggle("enabled"),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlSwitchKnob", "aria-hidden": "true" }),
              busy === "enabled" && /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlSwitchBusy", "aria-hidden": "true" })
            ]
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dshBrowserCtlSwitchRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("span", { className: "dshBrowserCtlSwitchLabel", children: [
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlSwitchTitle", children: t("pushSystemLabel") }),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlSwitchHint", children: t("pushSystemHint") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(
          "button",
          {
            type: "button",
            role: "switch",
            "aria-checked": system,
            "aria-label": t("pushSystemLabel"),
            className: "dshBrowserCtlSwitch",
            "data-on": system ? "true" : "false",
            "data-busy": busy === "system" ? "true" : "false",
            disabled: switchDisabled,
            onClick: () => toggle("system"),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlSwitchKnob", "aria-hidden": "true" }),
              busy === "system" && /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlSwitchBusy", "aria-hidden": "true" })
            ]
          }
        )
      ] }),
      cfgErr && /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("p", { className: "dshBrowserCtlCardDescErr", children: cfgErr }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(
        "button",
        {
          type: "button",
          className: "dshBrowserCtlCardHead dshBrowserCtlFoldBtn",
          "data-open": manualOpen ? "true" : "false",
          onClick: () => setManualOpen((o) => !o),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlFoldChev", "data-open": manualOpen ? "true" : "false", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("svg", { width: "12", height: "12", viewBox: "0 0 12 12", fill: "none", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("path", { d: "M4 2.5 7.5 6 4 9.5", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) }) }),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlFoldLabel", children: t("pushManualFold") }),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlCardStat", "data-tone": "muted", children: t("pushComposerHint") })
          ]
        }
      ),
      manualOpen && /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(import_jsx_runtime14.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dshBrowserCtlMsgCard", children: [
          /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dshBrowserCtlMsgHead", children: [
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlMsgCardTitle", children: t("pushComposerTitle") }),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dshBrowserCtlMsgHint", children: t("pushComposerHint") })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { children: t("pushMsgTitleLabel") }),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
              "input",
              {
                value: msgTitle,
                onChange: (e) => setMsgTitle(e.target.value),
                placeholder: t("pushMsgTitlePh"),
                maxLength: 120,
                spellCheck: false,
                disabled: msgState === "loading"
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { children: t("pushMsgBodyLabel") }),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
              "textarea",
              {
                value: msgBody,
                onChange: (e) => setMsgBody(e.target.value),
                placeholder: t("pushMsgBodyPh"),
                maxLength: 500,
                rows: 3,
                disabled: msgState === "loading"
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dshBrowserCtlMsgFoot", children: [
            /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("span", { className: "dshBrowserCtlMsgCount", children: [
              msgBody.length,
              "/500"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
              Button,
              {
                variant: "primary",
                size: "sm",
                className: "dshBrowserCtlMsgSendBtn",
                disabled: msgState === "loading" || !msgBody.trim(),
                onClick: sendMessage,
                children: msgState === "loading" ? t("pushSending") : t("pushSend")
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "dshBrowserCtlActions", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
          Button,
          {
            variant: "secondary",
            size: "sm",
            className: "dshBrowserCtlPushBtn",
            disabled: testState === "loading" || !enabled || !!busy,
            onClick: sendTest,
            children: testState === "loading" ? t("pushTesting") : t("pushTest")
          }
        ) })
      ] }),
      toast && /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "dshBrowserCtlPairedMsg", "data-ok": toast.ok ? "true" : "false", children: toast.text }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dshBrowserCtlPairedList", children: [
        /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dshBrowserCtlPairedHead", children: [
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { children: t("pushRecent") }),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Button, { variant: "ghost", size: "sm", disabled: polling, onClick: loadPoll, children: polling ? t("pushRefreshing") : t("pushRefresh") })
        ] }),
        list.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "dshBrowserCtlPairedEmpty", children: t("pushEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(PushGroupedList, { t, items: list })
      ] })
    ] })
  ] });
}

// src/client/cards/update.jsx
var import_react15 = require("react");
var import_dsh_client_ui_primitives2 = require("@deepseek-ai/dsh-client-ui-primitives");
var import_jsx_runtime15 = require("react/jsx-runtime");
var PHASE_KEY = {
  stopping: "updPhaseStop",
  downloading: "updPhaseDownload",
  unpacking: "updPhaseVerify",
  copying: "updPhaseCopy",
  // 导入更新路由(共用 host 半 applyProgress)多出的阶段
  validating: "updPhaseValidate"
};
function UpdateApplyButton({ t, latest, variant, onApplied, className }) {
  const [state, setState] = (0, import_react15.useState)("idle");
  const [errMsg, setErrMsg] = (0, import_react15.useState)("");
  const [prog, setProg] = (0, import_react15.useState)(null);
  const pollRef = (0, import_react15.useRef)(null);
  const stopPoll = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };
  (0, import_react15.useEffect)(() => () => stopPoll(), []);
  async function pollTick() {
    try {
      const r = await fetch(API_P + "/browserctl/api/update-apply/status", { cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (j && j.ok) setProg({ phase: j.phase || "", pct: typeof j.pct === "number" ? j.pct : -1 });
    } catch (e) {
    }
  }
  (0, import_react15.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl/api/update-apply/status", { cache: "no-store" }).then((r) => r.json().catch(() => null)).then((j) => {
      if (!alive || !j || !j.ok || !j.applying) return;
      setState("loading");
      setProg({ phase: j.phase || "downloading", pct: typeof j.pct === "number" ? j.pct : -1 });
      if (!pollRef.current) pollRef.current = setInterval(pollTick, 600);
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, []);
  async function apply2() {
    if (state === "loading") return;
    setState("loading");
    setErrMsg("");
    setProg({ phase: "stopping", pct: 2 });
    stopPoll();
    pollRef.current = setInterval(pollTick, 600);
    try {
      const r = await fetch(API_P + "/browserctl/api/update-apply", { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      stopPoll();
      setProg(null);
      if (j && j.ok) {
        setState("done");
        if (onApplied) onApplied(j);
      } else {
        setState("error");
        setErrMsg(j && j.error || "HTTP " + r.status);
      }
    } catch (e) {
      stopPoll();
      setProg(null);
      setState("error");
      setErrMsg(String(e && e.message || e));
    }
  }
  const pctText = prog && typeof prog.pct === "number" && prog.pct >= 0 ? prog.pct + "%" : "";
  const phaseText = prog ? t(PHASE_KEY[prog.phase] || "updPhaseDownload") : "";
  const btn = /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(import_dsh_client_ui_primitives2.Tooltip, { label: state === "done" ? t("updateApplyDone").replace("{v}", latest) : t("updateApplyTip"), children: /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
    Button,
    {
      variant: variant || "primary",
      size: "sm",
      className,
      disabled: state === "loading" || state === "done",
      onClick: apply2,
      children: state === "loading" ? /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)(import_jsx_runtime15.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
        " ",
        phaseText || t("updateApplying"),
        pctText ? " " + pctText : ""
      ] }) : state === "done" ? t("updateApplyDone").replace("{v}", latest) : t("updateApplyBtn").replace("{v}", latest)
    }
  ) });
  const bar = state === "loading" && prog ? /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { style: { marginTop: 6, width: "100%" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { style: { height: 6, borderRadius: 3, background: "var(--dsw-alias-fill-secondary,#2a2d33)", overflow: "hidden" }, children: /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { style: {
      height: "100%",
      borderRadius: 3,
      width: (prog.pct >= 0 ? Math.max(2, Math.min(100, prog.pct)) : 34) + "%",
      background: "var(--dsw-alias-accent-primary,var(--dshb-accent,#4c8bf5))",
      transition: "width .25s linear"
    } }) }),
    /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { style: { marginTop: 4, fontSize: 11, color: "var(--dsw-alias-label-tertiary,#8b8f98)", textAlign: "center" }, children: [
      phaseText,
      pctText ? " \xB7 " + pctText : ""
    ] })
  ] }) : null;
  return /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("span", { className: "dshBrowserCtlUpdateApplyWrap" + (state === "error" && errMsg ? " dshBrowserCtlUpdateErrWrap" : ""), children: [
    btn,
    bar,
    state === "error" && errMsg ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "dshBrowserCtlAboutUpdateErr", children: errMsg }) : null
  ] });
}
var IMPORT_MAX_BYTES = 64 * 1024 * 1024;
function readAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    try {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(new Error("\u8BFB\u53D6\u6587\u4EF6\u5931\u8D25"));
      fr.readAsArrayBuffer(file);
    } catch (e) {
      reject(e);
    }
  });
}
function UpdateImportButton({ t }) {
  const [state, setState] = (0, import_react15.useState)("idle");
  const [errMsg, setErrMsg] = (0, import_react15.useState)("");
  const [doneVer, setDoneVer] = (0, import_react15.useState)("");
  const [prog, setProg] = (0, import_react15.useState)(null);
  const inputRef = (0, import_react15.useRef)(null);
  const pollRef = (0, import_react15.useRef)(null);
  const stopPoll = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };
  (0, import_react15.useEffect)(() => () => stopPoll(), []);
  async function pollTick() {
    try {
      const r = await fetch(API_P + "/browserctl/api/update-apply/status", { cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (j && j.ok) setProg({ phase: j.phase || "", pct: typeof j.pct === "number" ? j.pct : -1 });
    } catch (e) {
    }
  }
  async function onPick(ev) {
    const file = ev && ev.target && ev.target.files && ev.target.files[0];
    try {
      ev.target.value = "";
    } catch (e) {
    }
    if (state === "loading" || !file) return;
    if (!/\.zip$/i.test(String(file.name || ""))) {
      setState("error");
      setErrMsg(t("updateImportNotZip"));
      return;
    }
    if (file.size > IMPORT_MAX_BYTES) {
      setState("error");
      setErrMsg(t("updateImportTooBig"));
      return;
    }
    setState("loading");
    setErrMsg("");
    setDoneVer("");
    setProg({ phase: "validating", pct: -1 });
    stopPoll();
    pollRef.current = setInterval(pollTick, 600);
    try {
      const buf = await readAsArrayBuffer(file);
      const r = await fetch(API_P + "/browserctl/api/update-import", {
        method: "POST",
        cache: "no-store",
        headers: { "content-type": "application/octet-stream" },
        body: buf
      });
      const j = await r.json().catch(() => ({}));
      stopPoll();
      setProg(null);
      if (j && j.ok) {
        setDoneVer(String(j.updatedVersion || ""));
        setState("done");
      } else {
        setState("error");
        setErrMsg(j && j.error || "HTTP " + r.status);
      }
    } catch (e) {
      stopPoll();
      setProg(null);
      setState("error");
      setErrMsg(String(e && e.message || e));
    }
  }
  const pctText = prog && typeof prog.pct === "number" && prog.pct >= 0 ? prog.pct + "%" : "";
  const phaseText = prog ? t(PHASE_KEY[prog.phase] || "updPhaseValidate") : "";
  const bar = state === "loading" && prog ? /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { style: { marginTop: 6, width: "100%" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { style: { height: 6, borderRadius: 3, background: "var(--dsw-alias-fill-secondary,#2a2d33)", overflow: "hidden" }, children: /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("div", { style: {
      height: "100%",
      borderRadius: 3,
      width: (prog.pct >= 0 ? Math.max(2, Math.min(100, prog.pct)) : 34) + "%",
      background: "var(--dsw-alias-accent-primary,var(--dshb-accent,#4c8bf5))",
      transition: "width .25s linear"
    } }) }),
    /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { style: { marginTop: 4, fontSize: 11, color: "var(--dsw-alias-label-tertiary,#8b8f98)", textAlign: "center" }, children: [
      phaseText,
      pctText ? " \xB7 " + pctText : ""
    ] })
  ] }) : null;
  return /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("span", { className: "dshBrowserCtlUpdateApplyWrap" + (state === "error" && errMsg ? " dshBrowserCtlUpdateErrWrap" : ""), children: [
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(import_dsh_client_ui_primitives2.Tooltip, { label: t("updateImportTip"), children: /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
      Button,
      {
        variant: "secondary",
        size: "sm",
        disabled: state === "loading" || state === "done",
        onClick: () => {
          if (inputRef.current) inputRef.current.click();
        },
        children: state === "loading" ? /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)(import_jsx_runtime15.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
          " ",
          phaseText || t("updateImportBtn"),
          pctText ? " " + pctText : ""
        ] }) : state === "done" ? t("updateImportDone").replace("{v}", doneVer) : t("updateImportBtn")
      }
    ) }),
    bar,
    state === "error" && errMsg ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "dshBrowserCtlAboutUpdateErr", children: errMsg }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
      "input",
      {
        ref: inputRef,
        type: "file",
        accept: ".zip,application/zip,application/x-zip-compressed",
        style: { display: "none" },
        onChange: onPick
      }
    )
  ] });
}

// src/client/cards/about.jsx
var import_react16 = require("react");
var import_dsh_client_ui_primitives3 = require("@deepseek-ai/dsh-client-ui-primitives");
var import_jsx_runtime16 = require("react/jsx-runtime");
function AboutPanel({ t, onClose, initialResult, onDismissUpdate, onCheckResult }) {
  const [checkState, setCheckState] = (0, import_react16.useState)(initialResult ? "done" : "idle");
  const [checkResult, setCheckResult] = (0, import_react16.useState)(initialResult || null);
  const [hostEnv, setHostEnv] = (0, import_react16.useState)(null);
  (0, import_react16.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl/api/config", { cache: "no-store" }).then((r) => r.json()).then((j) => {
      if (alive && j && j.hostEnv) setHostEnv(j.hostEnv);
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, []);
  const hostEnvText = hostEnv ? t("hostEnvLine").replace("{host}", (hostEnv.editionLabel || "") + (hostEnv.hostAppVersion ? " " + hostEnv.hostAppVersion : "")).replace("{dsh}", hostEnv.dsh || "?") : null;
  const links = [
    { key: "website", href: ABOUT_LINKS.website, icon: "globe", label: t("aboutWebsite") },
    { key: "github", href: ABOUT_LINKS.github, icon: "link", label: t("aboutGithub") },
    { key: "app", href: ABOUT_LINKS.app, icon: "phone", label: t("aboutApp") },
    { key: "qq", href: ABOUT_LINKS.qq, icon: "group", label: t("aboutQq") }
  ];
  async function checkUpdate() {
    if (checkState === "loading") return;
    setCheckState("loading");
    setCheckResult(null);
    try {
      const r = await fetch(API_P + "/browserctl/api/update-check", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      setCheckResult(j);
      if (onCheckResult && j && j.ok) onCheckResult(j);
    } catch (e) {
      setCheckResult({ ok: false, error: String(e && e.message || e) });
    } finally {
      setCheckState("done");
    }
  }
  const err = checkResult && !checkResult.ok ? checkResult.error || t("updateFailed") : "";
  const hasUpdate = !!(checkResult && checkResult.ok && checkResult.hasUpdate);
  const upToDate = !!(checkResult && checkResult.ok && !checkResult.hasUpdate);
  const notes = hasUpdate && Array.isArray(checkResult.notes) ? checkResult.notes : [];
  const downloadUrl = hasUpdate ? checkResult.downloadUrl || ABOUT_LINKS.app : ABOUT_LINKS.app;
  const canApplyOneClick = !!(hasUpdate && checkResult.install && checkResult.install.form === "local" && !IS_TEST);
  const profileSuffix = checkResult && checkResult.profile ? " --profile " + checkResult.profile : "";
  return /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(BaseModal, { t, title: t("about"), onClose, className: "dshBrowserCtlPanelNested", children: [
    /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dshBrowserCtlAboutApp", children: [
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "dshBrowserCtlAboutAppName", children: t("tab") }),
      /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("span", { className: "dshBrowserCtlAboutAppVersion", children: [
        "v",
        VERSION
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { style: { margin: "4px 0 0", fontSize: 11, lineHeight: "16px", color: "var(--dsw-alias-label-tertiary,#8b8f98)", textAlign: "center" }, children: t("aboutPluginId").replace("{id}", NS) }),
    hostEnvText && /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { style: { margin: "2px 0 0", fontSize: 11, lineHeight: "16px", color: "var(--dsw-alias-label-tertiary,#8b8f98)", textAlign: "center" }, children: hostEnvText }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dshBrowserCtlAboutDesc", children: t("aboutDesc") }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "dshBrowserCtlAboutLinks", children: links.map((l) => /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("a", { className: "dshBrowserCtlAboutLink", href: l.href, target: "_blank", rel: "noopener noreferrer", children: [
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { "aria-hidden": "true", children: Svg[l.icon] }),
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { children: l.label })
    ] }, l.key)) }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dshBrowserCtlAboutLegal", children: [
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("a", { className: "dshBrowserCtlAboutLegalLink", href: LEGAL_LINKS.terms, target: "_blank", rel: "noopener noreferrer", children: t("legalTerms") }),
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "dshBrowserCtlAboutLegalSep", "aria-hidden": "true", children: "\xB7" }),
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("a", { className: "dshBrowserCtlAboutLegalLink", href: LEGAL_LINKS.privacy, target: "_blank", rel: "noopener noreferrer", children: t("legalPrivacy") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dshBrowserCtlAboutUpdate", children: [
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(import_dsh_client_ui_primitives3.Tooltip, { label: t("updateRecheckTip"), children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
        Button,
        {
          variant: "secondary",
          size: "sm",
          className: "dshBrowserCtlAboutUpdateBtn",
          disabled: checkState === "loading",
          onClick: checkUpdate,
          children: checkState === "loading" ? t("updateChecking") : checkState === "done" ? t("updateRecheck") : t("updateCheck")
        }
      ) }),
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "dshBrowserCtlAboutUpdateSep", "aria-hidden": "true" }),
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dshBrowserCtlAboutUpdateLabel", children: t("updateImportLabel") }),
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(UpdateImportButton, { t }),
      checkState === "done" && /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(import_jsx_runtime16.Fragment, { children: [
        (hasUpdate || upToDate) && /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(import_jsx_runtime16.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dshBrowserCtlAboutUpdateRow", children: [
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { children: t("updateCur") }),
            /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("span", { className: "dshBrowserCtlAboutUpdateVal", children: [
              "v",
              checkResult.current
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dshBrowserCtlAboutUpdateRow", children: [
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { children: t("updateLst") }),
            /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("span", { className: "dshBrowserCtlAboutUpdateVal", children: [
              "v",
              checkResult.latest
            ] })
          ] })
        ] }),
        hasUpdate && /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(import_jsx_runtime16.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dshBrowserCtlAboutUpdateFound", children: t("updateFound").replace("{v}", checkResult.latest) }),
          canApplyOneClick && /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(UpdateApplyButton, { t, latest: String(checkResult.latest) }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dshBrowserCtlUrlRow", children: [
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "dshBrowserCtlUrl", title: downloadUrl, children: downloadUrl }),
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(import_dsh_client_ui_primitives3.Tooltip, { label: t("updateDownloadTip"), children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Button, { variant: canApplyOneClick ? "secondary" : "primary", size: "sm", onClick: () => window.open(downloadUrl, "_blank"), children: t("updateDownload") }) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "dshBrowserCtlAboutUpdateSep", "aria-hidden": "true" }),
          checkResult.install && checkResult.install.form === "local" && /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("p", { className: "dshBrowserCtlAboutUpdateGuide", children: [
            t("updateGuideLocal").replace("{dir}", checkResult.install && checkResult.install.dir || ""),
            IS_TEST ? t("updateGuideTestNote") : ""
          ] }),
          checkResult.install && checkResult.install.form === "package" && /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(import_jsx_runtime16.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dshBrowserCtlAboutUpdateGuide", children: t("updateGuidePackage").replace("{cmd}", PLUGIN_ADD_CMD + profileSuffix) }),
            !profileSuffix && /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dshBrowserCtlAboutUpdateGuide", children: t("updateGuideProfileHint") })
          ] }),
          notes.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(import_jsx_runtime16.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dshBrowserCtlAboutUpdateLabel", children: t("updateNotesTitle") }),
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("ul", { className: "dshBrowserCtlAboutUpdateNotes", children: notes.map((n, i) => /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("li", { children: n }, i)) })
          ] }),
          onDismissUpdate && /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "dshBrowserCtlAboutUpdateIgnoreRow", children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(import_dsh_client_ui_primitives3.Tooltip, { label: t("updateIgnoreTip"), children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Button, { variant: "secondary", size: "sm", onClick: onDismissUpdate, children: t("updateIgnore") }) }) })
        ] }),
        upToDate && /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dshBrowserCtlAboutUpdateLatest", children: t("updateUpToDate") }),
        err && /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dshBrowserCtlAboutUpdateErr", children: err })
      ] })
    ] })
  ] });
}

// src/client/cards/config.jsx
var import_react17 = require("react");
var import_jsx_runtime17 = require("react/jsx-runtime");
function ConfigPanel({ t, onClose, onSaved }) {
  const [cfg, setCfg] = (0, import_react17.useState)(null);
  const [mode, setMode] = (0, import_react17.useState)("official");
  const [host, setHost] = (0, import_react17.useState)("");
  const [port, setPort] = (0, import_react17.useState)("17000");
  const [remotePort, setRemotePort] = (0, import_react17.useState)("");
  const [token, setToken] = (0, import_react17.useState)("");
  const [saving, setSaving] = (0, import_react17.useState)("");
  const [err, setErr] = (0, import_react17.useState)("");
  const saveTimerRef = (0, import_react17.useRef)(null);
  (0, import_react17.useEffect)(() => () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
  }, []);
  (0, import_react17.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl/api/config", { cache: "no-store" }).then((r) => r.text().then((tx) => {
      try {
        return JSON.parse(tx);
      } catch {
        return { error: "HTTP " + r.status };
      }
    })).then((j) => {
      if (!alive) return;
      if (j.error) {
        setErr(j.error);
        return;
      }
      setCfg(j);
      setMode(j.mode === "selfhost" ? "selfhost" : "official");
      if (j.mode === "selfhost") {
        setHost(j.host || "");
        setPort(String(j.port || 17e3));
        setRemotePort(j.remotePort ? String(j.remotePort) : "");
      }
    }).catch(() => {
      if (alive) setErr(t("configLoadFailed"));
    });
    return () => {
      alive = false;
    };
  }, []);
  const save = async () => {
    if (saving === "loading") return;
    setErr("");
    const params = new URLSearchParams();
    if (mode === "selfhost") {
      const h = host.trim();
      if (!h) {
        setErr(t("configHostRequired"));
        return;
      }
      params.set("mode", "selfhost");
      params.set("host", h);
      const p = port.trim() || "17000";
      const rp = remotePort.trim();
      const valid = (s) => /^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= 65535;
      if (!valid(p) || rp && (!valid(rp) || Number(p) === Number(rp))) {
        setErr(t("configInvalidPort"));
        return;
      }
      params.set("port", p);
      if (rp) params.set("remotePort", rp);
    } else {
      params.set("mode", "official");
    }
    setSaving("loading");
    try {
      const r = await fetch(API_P + "/browserctl/api/config?" + params.toString(), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(token ? { frp_token: token } : {}),
        cache: "no-store"
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) {
        setErr(j.error || "HTTP " + r.status);
        setSaving("");
        return;
      }
      setSaving("done");
      setToken("");
      onSaved();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => setSaving(""), 2200);
    } catch (e) {
      setErr(String(e && e.message || e));
      setSaving("");
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(BaseModal, { t, title: t("config"), subtitle: t("configSubtitle"), onClose, className: "dshBrowserCtlPanelNested dshBrowserCtlPanelCfg", children: [
    /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dshBrowserCtlCfgModes", children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("label", { className: "dshBrowserCtlCfgMode", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("input", { type: "radio", name: "browserctl-mode", checked: mode === "official", onChange: () => setMode("official") }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dshBrowserCtlCfgModeTitle", children: t("configOfficial") }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dshBrowserCtlCfgModeDesc", children: t("configOfficialHint") })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("label", { className: "dshBrowserCtlCfgMode", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("input", { type: "radio", name: "browserctl-mode", checked: mode === "selfhost", onChange: () => setMode("selfhost") }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dshBrowserCtlCfgModeTitle", children: t("configSelfhost") }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dshBrowserCtlCfgModeDesc", children: t("configSelfhostHint") })
        ] })
      ] })
    ] }),
    mode === "official" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("p", { className: "dshBrowserCtlCfgOfficialNote", children: t("configOfficialNote") }) : /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dshBrowserCtlCfgFields", children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { children: t("configHost") }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("input", { value: host, onChange: (e) => setHost(e.target.value), placeholder: t("configHostPh"), spellCheck: false })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dshBrowserCtlCfgFieldRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { children: t("configPort") }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("input", { value: port, onChange: (e) => setPort(e.target.value), inputMode: "numeric" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { children: t("configRemotePort") }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("input", { value: remotePort, onChange: (e) => setRemotePort(e.target.value), inputMode: "numeric" })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { children: t("configToken") }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          "input",
          {
            type: "password",
            value: token,
            onChange: (e) => setToken(e.target.value),
            placeholder: cfg?.hasToken && cfg.host === host.trim() ? t("configTokenKeep") : t("configTokenPh"),
            autoComplete: "new-password",
            spellCheck: false
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("p", { className: "dshBrowserCtlCfgNote", children: t("configTokenNote") })
    ] }),
    err && /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("p", { className: "dshBrowserCtlCfgErr", children: err }),
    /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dshBrowserCtlCfgActions", children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Button, { variant: "secondary", size: "sm", className: "dshBrowserCtlCfgSave", disabled: saving === "loading", onClick: onClose, children: t("cancel") }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Button, { variant: "primary", size: "sm", className: "dshBrowserCtlCfgSave", disabled: !cfg || saving === "loading", onClick: save, children: saving === "loading" ? t("saving") : saving === "done" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(import_jsx_runtime17.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { "aria-hidden": "true", children: Svg.check }),
        t("saved")
      ] }) : t("save") })
    ] })
  ] });
}

// src/client/cards/account.jsx
var import_react18 = require("react");
var import_jsx_runtime18 = require("react/jsx-runtime");
function OfficialAccountCard({ t, onSaved }) {
  const [acct, setAcct] = (0, import_react18.useState)(null);
  const [busy, setBusy] = (0, import_react18.useState)("");
  const [err, setErr] = (0, import_react18.useState)("");
  const [msg2, setMsg] = (0, import_react18.useState)("");
  const [pending, setPending] = (0, import_react18.useState)(null);
  const pollTimer = (0, import_react18.useRef)(null);
  const pendingRef = (0, import_react18.useRef)(null);
  const [copiedOauth, setCopiedOauth] = useToast(1600);
  const [pwdEmail, setPwdEmail] = (0, import_react18.useState)("");
  const [pwdPass, setPwdPass] = (0, import_react18.useState)("");
  const [busyLogin, setBusyLogin] = (0, import_react18.useState)(false);
  const pwdLogin = async () => {
    if (busyLogin || !pwdEmail.trim() || !pwdPass) return;
    setBusyLogin(true);
    setErr("");
    setMsg("");
    try {
      const r = await fetch(API_P + "/browserctl/api/server/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: pwdEmail.trim(), password: pwdPass }),
        cache: "no-store"
      });
      const j = await r.json().catch(() => ({}));
      if (j && j.ok) {
        setMsg(t("configAcctOauthDone"));
        setPwdEmail("");
        setPwdPass("");
        onSaved();
        const okRestart = await restartTunnel();
        if (!okRestart) {
          setErr(t("configAcctRestartFail"));
          setMsg("");
        }
      } else {
        setErr(j && j.error || "HTTP " + r.status);
      }
    } catch (e) {
      setErr(String(e && e.message || e));
    }
    setBusyLogin(false);
  };
  const loadAcct = async () => {
    try {
      const r = await fetch(API_P + "/browserctl/api/server/me", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j && j.loggedIn) {
        setAcct({ email: j.email, remotePort: j.remotePort, status: j.status });
      } else if (j && j.ok === false && j.error) {
        setErr(t("configAcctLoadFail"));
      } else {
        setAcct(null);
      }
    } catch (e) {
      setErr(t("configAcctLoadFail"));
    }
  };
  (0, import_react18.useEffect)(() => {
    loadAcct();
  }, []);
  const clearPoll = () => {
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
    pendingRef.current = null;
  };
  (0, import_react18.useEffect)(() => () => clearPoll(), []);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const readStatus = async () => {
    const r = await fetch(API_P + "/browserctl/api/status", { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json().catch(() => ({}));
    if (!j || typeof j.forwarder !== "boolean") throw new Error("bad status payload");
    return j;
  };
  const waitStatus = async (predicate, timeoutMs, failOnStartError) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const j = await readStatus();
        if (predicate(j)) return true;
        if (failOnStartError && j.startError) return false;
      } catch (e) {
      }
      await sleep(400);
    }
    return false;
  };
  const postJson = async (path) => {
    const r = await fetch(API_P + "/browserctl/api" + path, { method: "POST", cache: "no-store" });
    let j = {};
    try {
      j = await r.json();
    } catch {
      j = {};
    }
    return { r, j };
  };
  const restartTunnel = async () => {
    try {
      const stop = await postJson("/stop");
      if (!stop.r.ok || !stop.j || stop.j.ok === false) return false;
      if (!await waitStatus((j) => j.forwarder === false, 15e3)) return false;
      const ens = await postJson("/ensure");
      const pending2 = !!(ens.j && (ens.j.pending || ens.j.tunnel && ens.j.tunnel.pending));
      if (!ens.r.ok && !pending2) return false;
      if (ens.j && ens.j.ok === false && !pending2) return false;
      return await waitStatus((j) => j.forwarder === true && !(j.tunnel && j.tunnel.ok === false), 9e4, true);
    } catch (e) {
      return false;
    }
  };
  const openAuthPage = async (url) => {
    if (!url) return false;
    try {
      const r = await fetch(API_P + "/browserctl/api/server/oauth/open?url=" + encodeURIComponent(url), { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        setErr(j && j.error || t("configAcctOauthOpenFail"));
        return false;
      }
      setErr("");
      return true;
    } catch (e) {
      setErr(t("configAcctOauthOpenFail"));
      return false;
    }
  };
  const copyOauthUrl = (url) => {
    if (!url) return;
    copyText(url).then((ok) => {
      if (ok) setCopiedOauth(true);
    });
  };
  const poll = async () => {
    const pd = pendingRef.current;
    if (!pd) return;
    try {
      const r = await fetch(API_P + "/browserctl/api/server/oauth/poll?device_code=" + encodeURIComponent(pd.deviceCode), { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j && j.ok) {
        clearPoll();
        setPending(null);
        pendingRef.current = null;
        setAcct({ email: j.email, remotePort: j.remotePort });
        setMsg(t("configAcctOauthDone"));
        onSaved();
        const okRestart = await restartTunnel();
        if (!okRestart) {
          setErr(t("configAcctRestartFail"));
          setMsg("");
        }
        setBusy("");
        return;
      }
      if (j && j.pending) {
        const interval = Math.max(3, Number(j.interval) || 5) * 1e3;
        pollTimer.current = setTimeout(poll, interval);
        return;
      }
      clearPoll();
      setPending(null);
      setBusy("");
      setErr(j && j.error ? t("configAcctOauthFail") + " " + j.error : t("configAcctOauthExpired"));
    } catch (e) {
      clearPoll();
      setPending(null);
      setBusy("");
      setErr(t("configAcctOauthNetwork"));
    }
  };
  const startOAuth = async () => {
    if (busy) return;
    setErr("");
    setMsg("");
    setBusy("begin");
    try {
      const r = await fetch(API_P + "/browserctl/api/server/oauth/begin", { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        setErr(j.error || "HTTP " + r.status);
        setBusy("");
        return;
      }
      setPending({
        deviceCode: j.deviceCode,
        userCode: j.userCode,
        verificationUri: j.verificationUri,
        interval: Math.max(3, Number(j.interval) || 5)
      });
      pendingRef.current = { deviceCode: j.deviceCode, userCode: j.userCode, verificationUri: j.verificationUri };
      setBusy("polling");
      await openAuthPage(j.verificationUri);
      pollTimer.current = setTimeout(poll, 1500);
    } catch (e) {
      setErr(t("configAcctOauthNetwork"));
      setBusy("");
    }
  };
  const cancelOAuth = () => {
    clearPoll();
    setPending(null);
    pendingRef.current = null;
    setBusy("");
  };
  const logout = async () => {
    if (busy) return;
    setErr("");
    setMsg("");
    setBusy("logout");
    try {
      const r = await fetch(API_P + "/browserctl/api/server/logout", { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j || j.ok === false) {
        setErr(j && j.error || "HTTP " + r.status);
        setBusy("");
        return;
      }
      setAcct(null);
      setMsg(t("configAcctLoggedOut"));
      onSaved();
    } catch (e) {
      setErr(String(e && e.message || e));
    }
    setBusy("");
  };
  const working = busy !== "";
  if (acct) {
    return /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dshBrowserCtlCfgFields", children: [
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "dshBrowserCtlCfgFieldRow", children: /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
        /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("configAcctTitle") }),
        /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("span", { className: "dshBrowserCtlCfgAcctLine", children: [
          t("configAcctLoggedIn"),
          " \xB7 ",
          acct.email,
          Number(acct.remotePort) > 0 ? " \xB7 " + t("configAcctPort") + " " + acct.remotePort : ""
        ] })
      ] }) }),
      msg2 && /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dshBrowserCtlCfgNote", children: msg2 }),
      err && /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dshBrowserCtlCfgErr", children: err }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { variant: "secondary", size: "sm", disabled: working, onClick: logout, children: busy === "logout" ? t("configAcctLoggingOut") : t("configAcctLogout") })
    ] });
  }
  if (pending) {
    return /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dshBrowserCtlCfgFields", children: [
      /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
        /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("configAcctTitle") }),
        /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dshBrowserCtlCfgAcctLine", children: t("configAcctOauthWait") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dshBrowserCtlCfgNote", children: t("configAcctOauthOpenBrowser") }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "dshBrowserCtlCfgOauthCode", children: pending.userCode }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dshBrowserCtlCfgNote", children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("a", { href: pending.verificationUri, target: "_blank", rel: "noopener noreferrer", className: "dshBrowserCtlAcctLink", children: pending.verificationUri }) }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dshBrowserCtlCfgFieldRow", children: [
        /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => openAuthPage(pending.verificationUri), children: t("configAcctOauthOpenAgain") }),
        /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => copyOauthUrl(pending.verificationUri), children: copiedOauth ? t("configAcctCopied") : t("configAcctCopy") }),
        /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { variant: "secondary", size: "sm", onClick: cancelOAuth, children: t("configAcctOauthCancel") })
      ] }),
      msg2 && /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dshBrowserCtlCfgNote", children: msg2 }),
      err && /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dshBrowserCtlCfgErr", children: err })
    ] });
  }
  const busyPwd = busyLogin || pwdEmail.trim() === "" || pwdPass === "";
  return /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dshBrowserCtlCfgFields", children: [
    /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("configAcctTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dshBrowserCtlCfgAcctLine", children: t("configAcctOauthHint") })
    ] }),
    msg2 && /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dshBrowserCtlCfgNote", children: msg2 }),
    err && /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dshBrowserCtlCfgErr", children: err }),
    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "dshBrowserCtlCfgFieldRow", children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { variant: "primary", size: "sm", disabled: working, onClick: startOAuth, children: busy === "begin" ? t("configAcctOauthOpening") : t("configAcctOauthBtn") }) }),
    /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dshBrowserCtlAcctOr", children: [
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dshBrowserCtlAcctOrLine", "aria-hidden": "true" }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("loginOr") }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dshBrowserCtlAcctOrLine", "aria-hidden": "true" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("loginPwdTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
        "input",
        {
          type: "email",
          autoComplete: "username",
          placeholder: t("loginEmail"),
          className: "dshBrowserCtlAcctInput",
          value: pwdEmail,
          onChange: (e) => setPwdEmail(e.target.value),
          disabled: !!busy || busyLogin
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("label", { className: "dshBrowserCtlCfgField", children: [
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: t("loginPassword") }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
        "input",
        {
          type: "password",
          autoComplete: "current-password",
          placeholder: t("loginPassword"),
          className: "dshBrowserCtlAcctInput",
          value: pwdPass,
          onChange: (e) => setPwdPass(e.target.value),
          disabled: !!busy || busyLogin
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "dshBrowserCtlCfgFieldRow", children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { variant: "secondary", size: "sm", disabled: !!busy || busyPwd, onClick: pwdLogin, children: busyLogin ? t("loginLoggingIn") : t("loginBtn") }) })
  ] });
}
function AccountLoginModal({ t, onClose, onSaved }) {
  return /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(BaseModal, { t, title: t("configAcctTitle"), subtitle: t("configOfficialHint"), onClose, className: "dshBrowserCtlPanelNested dshBrowserCtlPanelCfg", children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(OfficialAccountCard, { t, onSaved }) });
}

// src/client/cards/msg.jsx
var import_react19 = require("react");
var import_dsh_client_ui_primitives4 = require("@deepseek-ai/dsh-client-ui-primitives");
var import_jsx_runtime19 = require("react/jsx-runtime");
function MsgCenter({ t, loggedInHint, onClose, anchorRef }) {
  const [msgs, setMsgs] = (0, import_react19.useState)(null);
  const [feed, setFeed] = (0, import_react19.useState)(null);
  const [err, setErr] = (0, import_react19.useState)("");
  const [loggedIn, setLoggedIn] = (0, import_react19.useState)(false);
  const [tab, setTab] = (0, import_react19.useState)("official");
  const [detail, setDetail] = (0, import_react19.useState)(null);
  const [onlyUnread, setOnlyUnread] = (0, import_react19.useState)(false);
  const [localReadIds, setLocalReadIds] = (0, import_react19.useState)(() => msgLocalReadIds());
  const [readBusy, setReadBusy] = (0, import_react19.useState)(false);
  const [actionErr, setActionErr] = (0, import_react19.useState)("");
  const popRef = (0, import_react19.useRef)(null);
  const [popStyle, setPopStyle] = (0, import_react19.useState)(null);
  const closeRef = (0, import_react19.useRef)(onClose);
  closeRef.current = onClose;
  (0, import_react19.useEffect)(() => {
    const entry = { close: () => closeRef.current() };
    MODAL_STACK.push(entry);
    return () => {
      const i = MODAL_STACK.indexOf(entry);
      if (i >= 0) MODAL_STACK.splice(i, 1);
    };
  }, []);
  (0, import_react19.useLayoutEffect)(() => {
    const anchor = anchorRef && anchorRef.current;
    if (!anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const vw = window.innerWidth, vh = window.innerHeight;
      if (!r || !r.width && !r.height || !vw || !vh) return;
      let z = 1;
      try {
        z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
      } catch (e) {
      }
      const w = Math.min(340, vw - 16) / z;
      const desiredRight = Math.max(8, vw - r.right) / z;
      const maxRight = Math.max(8, (vw - 8) / z - w);
      const right = Math.min(desiredRight, maxRight);
      const below = (vh - r.bottom - 12) / z;
      const above = (r.top - 12) / z;
      const up = below < 220 && above > below;
      const maxH = Math.max(180, Math.min(480, up ? above : below));
      setPopStyle(up ? { position: "fixed", right, bottom: (vh - r.top + 6) / z, maxHeight: maxH, width: w } : { position: "fixed", right, top: (r.bottom + 6) / z, maxHeight: maxH, width: w });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchorRef]);
  (0, import_react19.useEffect)(() => {
    const onScroll = (e) => {
      const node = popRef.current;
      if (node && e.target && e.target.nodeType === 1 && node.contains(e.target)) return;
      onClose();
    };
    window.addEventListener("scroll", onScroll, true);
    return () => window.removeEventListener("scroll", onScroll, true);
  }, [onClose]);
  (0, import_react19.useEffect)(() => {
    let alive = true;
    fetch(API_P + "/browserctl/api/server/messages", { cache: "no-store" }).then((r) => r.json().catch(() => ({ ok: false, error: "HTTP " + r.status }))).then((j) => {
      if (!alive) return;
      if (!j || j.ok === false) {
        setErr(j && j.error || t("msgLoadFail"));
        setMsgs([]);
        return;
      }
      setErr("");
      setLoggedIn(!!j.loggedIn);
      setMsgs(Array.isArray(j.messages) ? j.messages : []);
    }).catch((e) => {
      if (alive) {
        setErr(String(e && e.message || e));
        setMsgs([]);
      }
    });
    fetch(API_P + "/browserctl-gate/push-poll?last=0", { cache: "no-store" }).then((r) => r.json().catch(() => ({}))).then((j) => {
      if (alive) setFeed(j && j.ok && Array.isArray(j.items) ? j.items : []);
    }).catch(() => {
      if (alive) setFeed([]);
    });
    return () => {
      alive = false;
    };
  }, []);
  const listForEntries = loggedIn ? msgs || [] : (msgs || []).map((m) => localReadIds.has(m.id) ? { ...m, read: true } : m);
  const entries = buildMsgEntries(listForEntries, feed || [], loggedIn);
  const counts = { official: 0, mine: 0, feed: 0 };
  for (const e of entries) counts[e.cat]++;
  const unreadTotal = entries.reduce((n, e) => n + (e.unread ? 1 : 0), 0);
  const visible = entries.filter((e) => e.cat === tab && (!onlyUnread || e.unread));
  const emptyText = onlyUnread ? t("msgNoUnread") : tab === "official" ? t("msgEmptyOfficial") : tab === "feed" ? feed === null ? t("ticketLoading") : t("msgEmptyFeed") : t("msgEmptyMine");
  const switchTab = (next) => {
    if (tab !== next) {
      setTab(next);
      setDetail(null);
      if (next === "feed") setOnlyUnread(false);
    }
  };
  const markOneRead = async (e) => {
    if (!e || !e.id || !e.unread) return;
    if (!loggedIn) {
      const next = new Set(localReadIds);
      next.add(e.id);
      setLocalReadIds(next);
      msgSaveLocalReadIds(next);
      setDetail((prev) => prev && prev.id === e.id ? { ...prev, unread: false } : prev);
      return;
    }
    try {
      const r = await fetch(API_P + "/browserctl/api/server/messages/read-one?id=" + encodeURIComponent(e.id), { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!j || !j.ok) {
        setActionErr(j && j.error || t("msgActionFail"));
        return;
      }
      setMsgs((prev) => (prev || []).map((m) => m.id === e.id ? { ...m, read: true } : m));
      setDetail((prev) => prev && prev.id === e.id ? { ...prev, unread: false } : prev);
      setActionErr("");
    } catch (err2) {
      setActionErr(String(err2 && err2.message || err2));
    }
  };
  const markAllRead = async () => {
    if (readBusy || !unreadTotal) return;
    if (!loggedIn) {
      const next = new Set(localReadIds);
      for (const m of msgs || []) if (m.id) next.add(m.id);
      setLocalReadIds(next);
      msgSaveLocalReadIds(next);
      if (detail) setDetail({ ...detail, unread: false });
      return;
    }
    setReadBusy(true);
    setActionErr("");
    try {
      const r = await fetch(API_P + "/browserctl/api/server/messages/read", { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!j || !j.ok) {
        setActionErr(j && j.error || t("msgActionFail"));
        return;
      }
      setMsgs((prev) => (prev || []).map((m) => ({ ...m, read: true })));
      if (detail) setDetail({ ...detail, unread: false });
    } catch (err2) {
      setActionErr(String(err2 && err2.message || err2));
    } finally {
      setReadBusy(false);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)(import_jsx_runtime19.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("button", { className: "dshBrowserCtlMsgMask", type: "button", "aria-label": t("close"), onClick: onClose }),
    /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { ref: popRef, className: "dshBrowserCtlMsgPop", style: popStyle || void 0, role: "dialog", "aria-label": t("msgCenter"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "dshBrowserCtlMsgPopHead", children: [
        detail ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("button", { type: "button", className: "dshBrowserCtlMsgBack", "aria-label": t("msgBack"), onClick: () => setDetail(null), children: /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("svg", { width: "14", height: "14", viewBox: "0 0 14 14", fill: "none", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("path", { d: "M9 2.5 4.5 7 9 11.5", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) }) }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dshBrowserCtlMsgPopTitle", children: t("msgCenter") }),
        /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(Button, { variant: "ghost", size: "sm", "aria-label": t("close"), icon: /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(import_dsh_client_ui_primitives4.IconCloseOutlineRegular, {}), onClick: onClose })
      ] }),
      detail ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(MsgDetail, { t, e: detail }) : /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)(import_jsx_runtime19.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "dshBrowserCtlMsgTabs", role: "tablist", "aria-label": t("msgCenter"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)(
            "button",
            {
              type: "button",
              role: "tab",
              "aria-selected": tab === "official",
              className: "dshBrowserCtlMsgTab",
              "data-on": tab === "official" ? "true" : "false",
              onClick: () => switchTab("official"),
              children: [
                t("msgOfficial"),
                counts.official ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dshBrowserCtlMsgTabN", children: counts.official }) : null
              ]
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)(
            "button",
            {
              type: "button",
              role: "tab",
              "aria-selected": tab === "mine",
              className: "dshBrowserCtlMsgTab",
              "data-on": tab === "mine" ? "true" : "false",
              onClick: () => switchTab("mine"),
              children: [
                t("msgPersonal"),
                counts.mine ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dshBrowserCtlMsgTabN", children: counts.mine }) : null
              ]
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)(
            "button",
            {
              type: "button",
              role: "tab",
              "aria-selected": tab === "feed",
              className: "dshBrowserCtlMsgTab",
              "data-on": tab === "feed" ? "true" : "false",
              onClick: () => switchTab("feed"),
              children: [
                t("msgTabFeed"),
                counts.feed ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dshBrowserCtlMsgTabN", children: counts.feed }) : null
              ]
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "dshBrowserCtlMsgTools", children: [
          tab !== "feed" ? /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)(
            "button",
            {
              type: "button",
              className: "dshBrowserCtlMsgTab",
              "data-on": onlyUnread ? "true" : "false",
              "aria-pressed": onlyUnread,
              onClick: () => setOnlyUnread((v) => !v),
              children: [
                onlyUnread ? t("msgShowAll") : t("msgOnlyUnread"),
                unreadTotal ? " " + unreadTotal : ""
              ]
            }
          ) : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", {}),
          /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("button", { type: "button", className: "dshBrowserCtlMsgTab", disabled: !unreadTotal || readBusy, onClick: markAllRead, children: readBusy ? t("msgMarkingRead") : t("msgMarkAllRead") })
        ] }),
        actionErr ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("p", { className: "dshBrowserCtlMsgErr", children: actionErr }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "dshBrowserCtlMsgList", children: msgs === null || tab === "feed" && feed === null ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "dshBrowserCtlMsgEmpty", children: t("ticketLoading") }) : !visible.length ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "dshBrowserCtlMsgEmpty", children: emptyText }) : visible.map((e) => /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
          MsgRow,
          {
            t,
            e,
            onOpen: () => {
              setDetail(e);
              if (e.unread) markOneRead(e);
            }
          },
          e.id || e.cat + "-" + e.ts + "-" + (e.title || "")
        )) }),
        err ? /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("p", { className: "dshBrowserCtlMsgErr", children: [
          t("msgLoadFail"),
          ": ",
          err
        ] }) : null,
        !loggedIn && !err ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "dshBrowserCtlMsgFoot", children: loggedInHint }) : null
      ] })
    ] })
  ] });
}
function MsgRow({ t, e, onOpen }) {
  return /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("button", { type: "button", className: "dshBrowserCtlMsgItem", "data-unread": e.unread ? "true" : "false", onClick: onOpen, children: [
    /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("span", { className: "dshBrowserCtlMsgRow1", children: [
      /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dshBrowserCtlMsgKindTag", "data-cat": e.cat, "data-style": e.style, children: t(e.kindKey) }),
      /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dshBrowserCtlMsgTime", children: fmtAbsolute(e.ts, "short") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("span", { className: "dshBrowserCtlMsgTitle", children: [
      e.unread ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dshBrowserCtlMsgUnreadDot", "aria-hidden": "true" }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dshBrowserCtlMsgTitleText", children: e.title || t("msgNoTitle") })
    ] }),
    e.body ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dshBrowserCtlMsgBody", children: e.body }) : null
  ] });
}
function MsgDetail({ t, e }) {
  const st = MSG_STYLE_MAP[e.style] || MSG_STYLE_MAP.info;
  const head = t(e.kindKey) + (st.label ? " \xB7 " + t(st.label) : "");
  return /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "dshBrowserCtlMsgDetail", children: [
    /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dshBrowserCtlMsgKindTag", "data-cat": e.cat, "data-style": e.style, children: head }),
    /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "dshBrowserCtlMsgDTitle", children: e.title || t("msgNoTitle") }),
    /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "dshBrowserCtlMsgDMeta", children: fmtAbsolute(e.ts) }),
    e.body ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("p", { className: "dshBrowserCtlMsgDBody", children: e.body }) : null,
    e.links.length ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "dshBrowserCtlMsgDBtns", children: e.links.map((l, i) => /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("a", { className: "dshBrowserCtlMsgDBtn", href: l.url, target: "_blank", rel: "noopener noreferrer", children: l.label || t("msgOpenLink") }, i)) }) : null
  ] });
}

// src/client/cards/ticket.jsx
var import_react20 = require("react");
var import_jsx_runtime20 = require("react/jsx-runtime");
var TICKET_PAGE_URL = "https://remote.ymzcc.com/dsh-remote/app.html#tickets";
async function ticketCopyText(s) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(s);
      return true;
    }
  } catch (e) {
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = s;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch (e) {
    return false;
  }
}
function TicketModal({ t, onClose }) {
  const [busy, setBusy] = (0, import_react20.useState)("");
  const [err, setErr] = (0, import_react20.useState)("");
  const [info, setInfo] = (0, import_react20.useState)("");
  const [exported, setExported] = (0, import_react20.useState)(null);
  const [pickMode, setPickMode] = (0, import_react20.useState)(false);
  const [pickPath, setPickPath] = (0, import_react20.useState)("");
  const [myTickets, setMyTickets] = (0, import_react20.useState)(null);
  const [myErr, setMyErr] = (0, import_react20.useState)("");
  const [myLoggedIn, setMyLoggedIn] = (0, import_react20.useState)(true);
  const [myOnlyUnread, setMyOnlyUnread] = (0, import_react20.useState)(false);
  const [myPage, setMyPage] = (0, import_react20.useState)(1);
  const [myHasMore, setMyHasMore] = (0, import_react20.useState)(false);
  const [myMoreBusy, setMyMoreBusy] = (0, import_react20.useState)(false);
  const [myDetail, setMyDetail] = (0, import_react20.useState)(null);
  const [myDetailLoading, setMyDetailLoading] = (0, import_react20.useState)(false);
  const [myDetailErr, setMyDetailErr] = (0, import_react20.useState)("");
  const doExport = async (dir, tag) => {
    if (busy) return;
    setBusy(tag || "export");
    setErr("");
    setInfo("");
    try {
      const q = "?withText=1" + (dir ? "&dir=" + encodeURIComponent(dir) : "");
      const r = await fetch(API_P + "/browserctl/api/ticket/export-diag" + q, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        setErr(r.status === 404 ? t("ticketExportHostOld") : j && j.error || "HTTP " + r.status);
        return;
      }
      setExported(j);
      setPickMode(false);
      if (dir) setInfo(t("ticketSaveOk") + (j.path || ""));
    } catch (e) {
      setErr(String(e && e.message || e));
    } finally {
      setBusy("");
    }
  };
  const openWeb = () => {
    try {
      window.open(TICKET_PAGE_URL, "_blank", "noopener");
    } catch (e) {
    }
  };
  const loadMyTickets = async (page = 1) => {
    const p = Math.max(1, Number(page) || 1);
    if (p === 1) {
      setMyErr("");
      setMyTickets(null);
    } else {
      if (myMoreBusy) return;
      setMyMoreBusy(true);
    }
    try {
      const r = await fetch(API_P + "/browserctl/api/server/tickets?page=" + p, { cache: "no-store" });
      let j = {};
      try {
        j = await r.json();
      } catch (e) {
      }
      if (!j || !j.ok) {
        setMyLoggedIn(j && j.loggedIn !== false);
        setMyErr(j && j.error || (r.status === 404 ? t("ticketExportHostOld") : "HTTP " + r.status));
        if (p === 1) setMyTickets([]);
        return;
      }
      setMyLoggedIn(true);
      const list = Array.isArray(j.tickets) ? j.tickets : [];
      setMyTickets((prev) => p === 1 ? list : (prev || []).concat(list));
      setMyPage(Number(j.page) || p);
      setMyHasMore(j.hasMore === true);
      setMyErr("");
    } catch (e) {
      if (p === 1) setMyTickets([]);
      setMyErr(String(e && e.message || e));
    } finally {
      if (p === 1) setMyDetail(null);
      else setMyMoreBusy(false);
    }
  };
  const openMyTicket = async (id) => {
    if (!id) return;
    setMyDetail(null);
    setMyDetailErr("");
    setMyDetailLoading(true);
    try {
      const r = await fetch(API_P + "/browserctl/api/server/ticket?id=" + encodeURIComponent(id), { cache: "no-store" });
      let j = {};
      try {
        j = await r.json();
      } catch (e) {
      }
      if (!j || !j.ok || !j.ticket) {
        setMyDetailErr(j && j.error || (r.status === 404 ? t("ticketExportHostOld") : "HTTP " + r.status));
        return;
      }
      setMyDetail(j.ticket);
      setMyTickets((prev) => (prev || []).map((x) => x.id === id ? { ...x, unread: false } : x));
    } catch (e) {
      setMyDetailErr(String(e && e.message || e));
    } finally {
      setMyDetailLoading(false);
    }
  };
  (0, import_react20.useEffect)(() => {
    loadMyTickets(1);
  }, []);
  const revealFolder = async () => {
    if (!exported || busy) return;
    setBusy("reveal");
    setErr("");
    setInfo("");
    try {
      const r = await fetch(API_P + "/browserctl/api/ticket/reveal?path=" + encodeURIComponent(exported.path || ""), { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) setErr(j && j.error || "HTTP " + r.status);
    } catch (e) {
      setErr(String(e && e.message || e));
    } finally {
      setBusy("");
    }
  };
  const copyContent = async () => {
    if (!exported) return;
    if (!exported.content) {
      setErr(t("ticketNoContent"));
      return;
    }
    const ok = await ticketCopyText(exported.content);
    setErr("");
    setInfo(ok ? t("ticketCopyOk") : t("ticketCopyFail"));
  };
  const copyPath = async () => {
    if (!exported) return;
    const ok = await ticketCopyText(exported.path || "");
    if (ok) {
      setErr("");
      setInfo(t("ticketCopyPathOk"));
    }
  };
  const saveToFolder = async () => {
    if (!exported || busy) return;
    if (!exported.content) {
      setErr(t("ticketNoContent"));
      return;
    }
    if (typeof window.showDirectoryPicker === "function") {
      try {
        const dir = await window.showDirectoryPicker();
        const fh = await dir.getFileHandle(exported.name, { create: true });
        const w = await fh.createWritable();
        await w.write(exported.content || "");
        await w.close();
        setErr("");
        setInfo(t("ticketSaveOk") + exported.name);
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    setPickMode(true);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(BaseModal, { t, title: t("tickets"), subtitle: t("ticketExportSubtitle"), onClose, className: "dshBrowserCtlPanelNested dshBrowserCtlPanelTicket", children: /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dshBrowserCtlTicketBody", children: [
    err ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dshBrowserCtlCfgErr", children: err }) : null,
    info ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dshBrowserCtlCfgNote", children: info }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("section", { className: "dshBrowserCtlMyTickets", "aria-label": t("ticketMineTitle"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dshBrowserCtlMyTicketsHead", children: [
        /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dshBrowserCtlMyTicketsTitle", children: t("ticketMineTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dshBrowserCtlMyTicketsSub", children: t("ticketMineHint") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => loadMyTickets(1), children: t("ticketMineRefresh") })
      ] }),
      myErr ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dshBrowserCtlCfgErr", children: myErr }) : null,
      myDetailLoading ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dshBrowserCtlMyTicketsEmpty", children: t("ticketLoading") }) : null,
      myDetailErr ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dshBrowserCtlCfgErr", children: myDetailErr }) : null,
      !myLoggedIn ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dshBrowserCtlMyTicketsEmpty", children: t("ticketMineLoginHint") }) : null,
      myLoggedIn && myDetail ? /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dshBrowserCtlMyTicketDetail", children: [
        /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("button", { type: "button", className: "dshBrowserCtlMyTicketsBack", onClick: () => {
          setMyDetail(null);
          setMyDetailErr("");
        }, children: [
          "\u2190 ",
          t("ticketMineBack")
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dshBrowserCtlMyTicketsItemHead", children: [
          /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlMyTicketsStatus", children: myDetail.statusLabel || myDetail.status }),
          /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("span", { className: "dshBrowserCtlMyTicketsId", children: [
            "#",
            myDetail.id
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dshBrowserCtlMyTicketsItemTitle", children: myDetail.title }),
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dshBrowserCtlMyTicketsMeta", children: fmtAbsolute(myDetail.updatedAt || myDetail.createdAt, "date") }),
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dshBrowserCtlMyTicketsTimelineTitle", children: t("ticketMineTimeline") }),
        (Array.isArray(myDetail.posts) ? myDetail.posts : []).map((p, i) => /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dshBrowserCtlMyTicketsPost", children: [
          /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dshBrowserCtlMyTicketsPostMeta", children: [
            /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { children: p.role === "admin" ? t("ticketRoleAdmin") : t("ticketRoleMe") }),
            /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { children: fmtAbsolute(p.at, "date") })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dshBrowserCtlMyTicketsPostBody", children: p.body || "" }),
          Array.isArray(p.attachments) && p.attachments.length ? /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dshBrowserCtlMyTicketsMeta", children: [
            t("ticketMineAttachments"),
            ": ",
            p.attachments.map((a) => a.name || a.fileId || "").join("\u3001")
          ] }) : null
        ] }, p.id || i))
      ] }) : null,
      myLoggedIn && !myDetail && !myDetailLoading ? myTickets === null ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dshBrowserCtlMyTicketsEmpty", children: t("ticketLoading") }) : /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)(import_jsx_runtime20.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dshBrowserCtlMyTicketsTools", children: /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)(
          "button",
          {
            type: "button",
            className: "dshBrowserCtlMyTicketsFilter",
            "data-on": myOnlyUnread ? "true" : "false",
            "aria-pressed": myOnlyUnread,
            onClick: () => setMyOnlyUnread((v) => !v),
            children: [
              t("ticketMineUnreadOnly"),
              " ",
              myTickets.filter((x) => x.unread).length || ""
            ]
          }
        ) }),
        !myTickets.filter((x) => !myOnlyUnread || x.unread).length ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dshBrowserCtlMyTicketsEmpty", children: myOnlyUnread ? t("ticketMineNoUnread") : t("ticketMineEmpty") }) : myTickets.filter((x) => !myOnlyUnread || x.unread).map((tk) => /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)(
          "button",
          {
            type: "button",
            className: "dshBrowserCtlMyTicketsItem",
            "data-unread": tk.unread ? "true" : "false",
            onClick: () => openMyTicket(tk.id),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("span", { className: "dshBrowserCtlMyTicketsItemHead", children: [
                /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlMyTicketsStatus", children: tk.statusLabel || tk.status }),
                /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("span", { className: "dshBrowserCtlMyTicketsId", children: [
                  "#",
                  tk.id
                ] })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlMyTicketsItemTitle", children: tk.title }),
              tk.unread ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlMyTicketsUnread", children: t("ticketMineUnread") }) : null,
              tk.lastReply ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlMyTicketsMeta", children: tk.lastReply }) : null
            ]
          },
          tk.id
        )),
        myHasMore ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "secondary", size: "sm", disabled: myMoreBusy, onClick: () => loadMyTickets(myPage + 1), children: myMoreBusy ? t("ticketLoading") : t("ticketMineMore") }) : null
      ] }) : null
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dshBrowserCtlActions dshBrowserCtlTicketActions", children: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "primary", size: "sm", disabled: !!busy, onClick: () => doExport("", "export"), children: busy === "export" ? /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)(import_jsx_runtime20.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
      " ",
      t("ticketExporting")
    ] }) : exported ? t("ticketExportAgain") : t("ticketExportDo") }) }),
    exported ? /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dshBrowserCtlTicketDone", children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dshBrowserCtlTicketDoneTitle", children: t("ticketExportDone") }),
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dshBrowserCtlTicketDonePath", children: exported.path }),
      /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dshBrowserCtlTicketDoneBtns", children: [
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "secondary", size: "sm", disabled: !!busy, onClick: revealFolder, children: busy === "reveal" ? /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)(import_jsx_runtime20.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
          " ",
          t("ticketOpening")
        ] }) : t("ticketOpenFolder") }),
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "secondary", size: "sm", onClick: copyPath, children: t("ticketCopyPath") })
      ] })
    ] }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dshBrowserCtlTicketDestHead", children: t("ticketDestTitle") }),
    /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("button", { type: "button", className: "dshBrowserCtlTicketDest", onClick: openWeb, children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlTicketDestTitle", children: t("ticketOpenWeb") }),
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlTicketDestDesc", children: t("ticketOpenWebDesc") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("button", { type: "button", className: "dshBrowserCtlTicketDest", disabled: !exported, onClick: saveToFolder, children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlTicketDestTitle", children: t("ticketSaveOther") }),
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlTicketDestDesc", children: t("ticketSaveOtherDesc") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("button", { type: "button", className: "dshBrowserCtlTicketDest", disabled: !exported, onClick: copyContent, children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlTicketDestTitle", children: t("ticketCopyContent") }),
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlTicketDestDesc", children: t("ticketCopyContentDesc") })
    ] }),
    pickMode ? /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dshBrowserCtlTicketPickRow", children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
        "input",
        {
          className: "dshBrowserCtlTicketInput dshBrowserCtlTicketPickInput",
          placeholder: t("ticketSavePathPh"),
          value: pickPath,
          onChange: (e) => setPickPath(e.target.value),
          onKeyDown: (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (pickPath.trim()) doExport(pickPath.trim(), "save");
            }
          }
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "secondary", size: "sm", disabled: !!busy || !pickPath.trim(), onClick: () => doExport(pickPath.trim(), "save"), children: busy === "save" ? /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)(import_jsx_runtime20.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
        " ",
        t("ticketSaving")
      ] }) : t("ticketSaveGo") })
    ] }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dshBrowserCtlCfgNote dshBrowserCtlTicketNoteEnd", children: t("ticketExportNote") })
  ] }) });
}

// src/client/cards/first-run-guide.jsx
var import_react21 = require("react");
var import_qrcode = __toESM(require_browser(), 1);
var import_jsx_runtime21 = require("react/jsx-runtime");
function FirstRunGuide({ t, onSkip }) {
  const [qr, setQr] = (0, import_react21.useState)("");
  (0, import_react21.useEffect)(() => {
    let alive = true;
    import_qrcode.default.toDataURL(ABOUT_LINKS.website + "#download", { margin: 1, width: 220 }).then((u) => {
      if (alive) setQr(u);
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, []);
  return /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("div", { style: { display: "flex", gap: 14, alignItems: "flex-start", padding: "10px 2px 2px" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("div", { style: { flex: "1 1 auto", minWidth: 0 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("p", { style: { margin: "0 0 6px", fontSize: 12.5, fontWeight: 600 }, children: t("guideTitle") }),
      /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("ol", { style: { margin: 0, paddingLeft: 18, fontSize: 11.5, lineHeight: "18px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("li", { children: t("guideStep1").replace("{v}", VERSION) }),
        /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("li", { children: t("guideStep2") }),
        /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("li", { children: t("guideStep3") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("div", { style: { marginTop: 10 }, children: /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Button, { variant: "primary", size: "sm", onClick: onSkip, children: t("guideSkip") }) })
    ] }),
    qr ? /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("div", { style: { flex: "none", width: 128, height: 128, padding: 6, borderRadius: 8, background: "#fff" }, children: /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("img", { alt: t("guideQrAlt"), src: qr, style: { width: "100%", height: "100%", display: "block" } }) }) : null
  ] });
}

// src/client/overlay.jsx
var import_jsx_runtime22 = require("react/jsx-runtime");
function BrowserCtlOverlay({ useStore, actions, t, initialTab }) {
  const open = useStore((state) => state.open);
  const [reloadToken, setReloadToken] = (0, import_react22.useState)(0);
  const [deviceToken, setDeviceToken] = (0, import_react22.useState)(0);
  const [copied, setCopied] = (0, import_react22.useState)(false);
  const [busy, setBusy] = (0, import_react22.useState)("");
  const busyRef = (0, import_react22.useRef)(false);
  const [tab, setTab] = (0, import_react22.useState)(initialTab || "connect");
  const [uses, setUses] = (0, import_react22.useState)(1);
  const [aboutOpen, setAboutOpen] = (0, import_react22.useState)(false);
  const [configOpen, setConfigOpen] = (0, import_react22.useState)(false);
  const [accountOpen, setAccountOpen] = (0, import_react22.useState)(false);
  const [loginPrompt, setLoginPrompt] = (0, import_react22.useState)(false);
  const [ticketOpen, setTicketOpen] = (0, import_react22.useState)(false);
  const [startErr, setStartErr] = (0, import_react22.useState)("");
  const [canElevate, setCanElevate] = (0, import_react22.useState)(false);
  const [elevNeed, setElevNeed] = (0, import_react22.useState)("");
  const [canFixAv, setCanFixAv] = (0, import_react22.useState)(false);
  const [acctMe, setAcctMe] = (0, import_react22.useState)(null);
  const [msgData, setMsgData] = (0, import_react22.useState)({ messages: [], loggedIn: false, unread: 0 });
  const [msgPopOpen, setMsgPopOpen] = (0, import_react22.useState)(false);
  const [cfgMode, setCfgMode] = (0, import_react22.useState)("official");
  const [updateInfo, setUpdateInfo] = (0, import_react22.useState)(null);
  const [updTick, setUpdTick] = (0, import_react22.useState)(0);
  const pluginUpdatePending = !!(updateInfo && updateInfo.hasUpdate && updateInfo.latest && lsGet("dsh_plugin_upd_dismiss_" + updateInfo.latest) !== "1");
  const [updPromptClosed, setUpdPromptClosed] = (0, import_react22.useState)("");
  const [pairSeg, setPairSeg] = (0, import_react22.useState)("temp");
  const [stopConfirm, setStopConfirm] = (0, import_react22.useState)(false);
  const [settingsOpen, setSettingsOpen] = (0, import_react22.useState)(false);
  const [starAskClosed, setStarAskClosed] = (0, import_react22.useState)(() => lsGet(STAR_ASK_KEY) === "1");
  const [guideHidden, setGuideHidden] = (0, import_react22.useState)(false);
  const [hasPaired, setHasPaired] = (0, import_react22.useState)(true);
  const [pairedKnown, setPairedKnown] = (0, import_react22.useState)(false);
  const [hotReloading, setHotReloading] = (0, import_react22.useState)(false);
  const [hotReloadMsg, setHotReloadMsg] = (0, import_react22.useState)("");
  const [dshRestarting, setDshRestarting] = (0, import_react22.useState)(false);
  const [unlagAvailable, setUnlagAvailable] = (0, import_react22.useState)(false);
  const restartBaselineRef = (0, import_react22.useRef)(null);
  const guideVisible = !guideHidden && pairedKnown && !hasPaired && !(cfgMode === "official" && !acctMe);
  const pluginForceUpd = !!(open && !IS_TEST && updateInfo && Number(updateInfo.minSupportedCode) > 0 && versionCodeOf(VERSION) > 0 && versionCodeOf(VERSION) < Number(updateInfo.minSupportedCode));
  const pluginUpdPrompt = !!(pluginUpdatePending && open && !IS_TEST && !pluginForceUpd && (!updateInfo || updPromptClosed !== String(updateInfo.latest)));
  const pluginUpdNotes = (updateInfo && Array.isArray(updateInfo.notes) ? updateInfo.notes : []).slice(0, 3);
  const pluginUpdUrl = updateInfo && updateInfo.downloadUrl || "";
  const dismissPluginUpdate = () => {
    if (updateInfo && updateInfo.latest) {
      lsSet("dsh_plugin_upd_dismiss_" + updateInfo.latest, "1");
      setUpdTick((x) => x + 1);
    }
  };
  const panel = (0, import_react22.useRef)(null);
  const bellRef = (0, import_react22.useRef)(null);
  const ctl = useCtlStatus(open, reloadToken);
  const [accountState, setAccountState] = (0, import_react22.useState)("loading");
  const needsAccount = cfgMode === "official" && !acctMe;
  const ctlFwd = !!ctl?.forwarder;
  const ctlReady = ctlFwd && ctl.tunnelOk;
  const ctlBuilding = ctlFwd && !ctl.tunnelOk;
  const ctlDown = ctl?.forwarder === false;
  const changing = ["start", "rebuild", "stop", "elevate"].includes(busy);
  const qrLive = ctlReady && !changing && !needsAccount && !hostVersionMismatch(VERSION, ctl.hostVersion);
  const requestTemp = open && tab === "connect" && pairSeg === "temp" && qrLive && !guideVisible;
  const { data, error, expiresAt, status, retrying } = useQr(requestTemp, reloadToken, uses, t, ctl?.port);
  const left = useCountdown(expiresAt);
  const run = async (label, fn) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(label);
    try {
      return await fn();
    } finally {
      busyRef.current = false;
      setBusy("");
    }
  };
  const refreshAll = () => run("refresh", async () => {
    await new Promise((r) => setTimeout(r, 60));
    setReloadToken((x) => x + 1);
  });
  (0, import_react22.useEffect)(() => {
    if (!open) {
      setAcctMe(null);
      setAccountState("loading");
      return;
    }
    const req = new AbortController();
    fetch(API_P + "/browserctl/api/server/me", { cache: "no-store", signal: req.signal }).then(async (r) => {
      const j = await r.json();
      if (req.signal.aborted) return;
      if (!r.ok || typeof j?.loggedIn !== "boolean") throw new Error("status unavailable");
      setAcctMe(j.loggedIn ? j : null);
      setAccountState("known");
    }).catch(() => {
      if (!req.signal.aborted) {
        setAcctMe(null);
        setAccountState("unavailable");
      }
    });
    return () => req.abort();
  }, [open, reloadToken]);
  (0, import_react22.useEffect)(() => {
    if (!open) return;
    const req = new AbortController();
    fetch(API_P + "/browserctl/api/totp", { cache: "no-store", signal: req.signal }).then((r) => r.ok ? r.json() : null).then((j) => {
      if (req.signal.aborted) return;
      if (!Array.isArray(j?.sessions)) {
        setPairedKnown(false);
        return;
      }
      setHasPaired(j.sessions.some((s) => kindOf(s) === "app"));
      setPairedKnown(true);
    }).catch(() => {
      if (!req.signal.aborted) setPairedKnown(false);
    });
    return () => req.abort();
  }, [open, reloadToken]);
  const loadMsgs = async () => {
    try {
      const r = await fetch(API_P + "/browserctl/api/server/messages", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j && j.ok) {
        const list = Array.isArray(j.messages) ? j.messages : [];
        const loggedIn = !!j.loggedIn;
        setMsgData({ messages: list, loggedIn, unread: Number(j.unread) || 0 });
        apAnnounceCheck(list, loggedIn);
      }
    } catch {
    }
  };
  (0, import_react22.useEffect)(() => {
    if (open) loadMsgs();
  }, [open, reloadToken]);
  (0, import_react22.useEffect)(() => {
    if (!open) return;
    const h = setInterval(loadMsgs, 6e4);
    return () => clearInterval(h);
  }, [open]);
  const closeMsgPop = () => {
    setMsgPopOpen(false);
    loadMsgs();
  };
  const msgUnreadCount = msgData.loggedIn ? msgData.unread || 0 : (() => {
    const read = msgLocalReadIds();
    return (msgData.messages || []).filter((m) => !msgIsSeen(m) && !read.has(m.id)).length;
  })();
  const msgShowDot = !msgPopOpen && msgUnreadCount > 0;
  (0, import_react22.useEffect)(() => {
    let cancelled = false;
    fetch(API_P + "/browserctl/api/update-check", { cache: "no-store" }).then((r) => r.json()).then((j) => {
      if (!cancelled && j) setUpdateInfo(j);
    }).catch(() => {
    });
    return () => {
      cancelled = true;
    };
  }, []);
  (0, import_react22.useEffect)(() => {
    if (!open) return;
    let cancelled = false;
    fetch(API_P + "/browserctl/api/update-check", { cache: "no-store" }).then((r) => r.json()).then((j) => {
      if (!cancelled && j) setUpdateInfo(j);
    }).catch(() => {
    });
    return () => {
      cancelled = true;
    };
  }, [open]);
  (0, import_react22.useEffect)(() => {
    if (!open) return;
    const req = new AbortController();
    fetch(API_P + "/browserctl/api/config", { cache: "no-store", signal: req.signal }).then((r) => r.json()).then((j) => {
      if (req.signal.aborted) return;
      if (j?.mode) setCfgMode(j.mode);
      if (typeof j?.canElevate === "boolean") setCanElevate(j.canElevate);
      if (typeof j?.canFixAv === "boolean") setCanFixAv(j.canFixAv);
    }).catch(() => {
    });
    return () => req.abort();
  }, [open, reloadToken]);
  const startChain = () => run("start", rebuildTunnel);
  const stopChain = () => run("stop", async () => {
    setStartErr("");
    setElevNeed("");
    try {
      await stopAndConfirm();
    } catch (e) {
      setStartErr(e.message || t("netError"));
      if (e.stillRunning) setElevNeed("stop");
    } finally {
      setReloadToken((x) => x + 1);
    }
  });
  const stopAndConfirm = async () => {
    const r = await fetch(API_P + "/browserctl/api/stop", { method: "POST", cache: "no-store" });
    const j = await r.json().catch(() => null);
    if (!r.ok || j?.ok !== true || j.stopped === false) throw new Error(j?.error || t("stopUnknown"));
    const deadline = Date.now() + 12e3;
    let stillRunning = false;
    do {
      try {
        const res = await fetch(API_P + "/browserctl/api/status", { cache: "no-store" });
        const status2 = await res.json();
        if (res.ok && status2?.forwarder === false) return;
        stillRunning = res.ok && status2?.forwarder === true;
      } catch {
        stillRunning = false;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    } while (Date.now() < deadline);
    throw Object.assign(new Error(stillRunning ? t("elevateStopHint") : t("stopUnknown")), { stillRunning });
  };
  const rebuildTunnel = async () => {
    setStartErr("");
    setElevNeed("");
    let stage = "config";
    try {
      const configRes = await fetch(API_P + "/browserctl/api/config", { cache: "no-store" });
      const cfg = await configRes.json().catch(() => null);
      if (!configRes.ok || !["official", "selfhost"].includes(cfg?.mode)) throw new Error(t("configLoadFailed"));
      if (cfg.mode === "official") {
        stage = "account";
        const me = await fetch(API_P + "/browserctl/api/server/me", { cache: "no-store" });
        const account = await me.json().catch(() => null);
        if (!me.ok || typeof account?.loggedIn !== "boolean") throw new Error(t("configAcctLoadFail"));
        if (!account.loggedIn) {
          setLoginPrompt(true);
          return;
        }
      }
      stage = "repair";
      const post = (path) => fetch(API_P + "/browserctl/api/" + path, { method: "POST", cache: "no-store" });
      let r = await post("repair-tunnel");
      let result = await r.json().catch(() => null);
      if (r.status === 404 && /^unknown( route)?$/i.test(result?.error || "")) {
        stage = "stop";
        await stopAndConfirm();
        stage = "ensure";
        r = await post("ensure");
        result = await r.json().catch(() => null);
      }
      if (r.ok && result?.ok === true) return;
      const message = result?.error || "HTTP " + r.status;
      setStartErr(message);
      if (!result?.pending && !result?.tunnel?.pending && r.status !== 409 && (r.status === 200 || /WinError|权限|拒绝访问|Access is denied/i.test(message))) setElevNeed("start");
    } catch (e) {
      if (e.stillRunning) setElevNeed("stop");
      setStartErr(stage === "account" ? t("configAcctLoadFail") : e.message || t("netError"));
    } finally {
      setReloadToken((x) => x + 1);
    }
  };
  const rebuildChain = () => run("rebuild", rebuildTunnel);
  const fixAvChain = () => run("avfix", async () => {
    let msg2 = "";
    try {
      const r = await fetch(API_P + "/browserctl/api/fix-av", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!j || !j.ok) msg2 = j && j.error || "HTTP " + r.status;
    } catch (e) {
      msg2 = String(e && e.message || e);
    }
    if (msg2) {
      setStartErr(msg2);
      await new Promise((r2) => setTimeout(r2, 300));
      setReloadToken((x) => x + 1);
      return false;
    }
    setStartErr("");
    return true;
  });
  const fixAvThenRebuild = async () => {
    const fixed = await fixAvChain();
    if (fixed) await rebuildChain();
  };
  const openPanelChain = () => run("open", async () => {
    const w = window.open("", "_blank");
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const fail = (msg2) => {
      try {
        if (w && !w.closed) {
          w.document.title = t("openFailed");
          w.document.body.style.cssText = "margin:0;background:#141519;color:#d8dade;font-family:system-ui,'Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh";
          w.document.body.innerHTML = '<div style="max-width:460px;padding:0 24px;text-align:center"><div style="font-size:15px;margin-bottom:10px">' + esc(t("openFailed")) + '</div><div style="font-size:12px;line-height:1.7;opacity:.75;white-space:pre-wrap;text-align:left">' + esc(msg2) + "</div></div>";
        }
      } catch {
      }
    };
    try {
      const r = await fetch(API_P + "/browserctl/api/link?ttl=600&uses=1", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.url) {
        fail(j && j.error || "HTTP " + r.status);
        return;
      }
      if (w && !w.closed) w.location.href = j.url;
      else window.open(j.url, "_blank");
    } catch (e) {
      fail(String(e && e.message || e));
    }
  });
  const elevateChain = (requested) => run("elevate", async () => {
    const act = requested === "stop" ? "stop" : "start";
    let lastErr = "";
    try {
      const r = await fetch(API_P + "/browserctl/api/elevate?action=" + act, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) lastErr = j?.error || "HTTP " + r.status;
    } catch (e) {
      lastErr = String(e && e.message || e);
    }
    if (!lastErr) {
      const wantUp = act === "start";
      const deadline = Date.now() + 45e3;
      let confirmed = false;
      while (Date.now() < deadline) {
        try {
          const res = await fetch(API_P + "/browserctl/api/status", { cache: "no-store" });
          const j = await res.json();
          confirmed = res.ok && (wantUp ? j.forwarder === true && j.tunnel?.ok === true : j.forwarder === false);
          if (confirmed) break;
        } catch {
        }
        await new Promise((r) => setTimeout(r, 400));
      }
      if (!confirmed) lastErr = t(wantUp ? "elevateStartTimeout" : "stopUnknown");
    }
    setStartErr(lastErr);
    setElevNeed(lastErr ? act : "");
    await new Promise((r) => setTimeout(r, 400));
    setReloadToken((x) => x + 1);
  });
  (0, import_react22.useEffect)(() => {
    if (!open) return;
    panel.current?.querySelector("button")?.focus();
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      if (MODAL_STACK.length) {
        MODAL_STACK[MODAL_STACK.length - 1].close();
        return;
      }
      if (msgPopOpen) {
        closeMsgPop();
        return;
      }
      if (document.querySelectorAll('[role="dialog"]').length > 1) return;
      actions.close();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [actions, open, aboutOpen, configOpen, accountOpen, loginPrompt, ticketOpen, msgPopOpen, settingsOpen]);
  (0, import_react22.useEffect)(() => {
    if (!open) return;
    let first = true;
    let deviceRefresh = null;
    const hb = startPoll(12e4, async (signal) => {
      const r = await fetch(API_P + "/browserctl-gate/heartbeat", { cache: "no-store", signal });
      if (!first || !r.ok || signal.aborted) return;
      first = false;
      deviceRefresh = setTimeout(() => setDeviceToken((x) => x + 1), 400);
    });
    return () => {
      hb.stop();
      clearTimeout(deviceRefresh);
    };
  }, [open]);
  (0, import_react22.useEffect)(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(id);
  }, [copied]);
  (0, import_react22.useEffect)(() => {
    if (!stopConfirm) return;
    const id = setTimeout(() => setStopConfirm(false), 2600);
    return () => clearTimeout(id);
  }, [stopConfirm]);
  const hostVersion = ctl ? String(ctl.hostVersion || "") : "";
  const hostSupportsHotReload = !!(ctl && (ctl.hostFeatures && ctl.hostFeatures.hotReload === true || hostVersion !== "" && cmpVer3(hostVersion, HOT_RELOAD_SINCE) >= 0));
  const hostSupportsDshRestart = !!(ctl && ctl.hostFeatures && ctl.hostFeatures.dshRestart === true);
  const gateVisible = !!(open && ctl && (!ctl.unavailable || ctl.hostVersion) && hostVersionMismatch(VERSION, ctl.hostVersion));
  (0, import_react22.useEffect)(() => {
    if (!gateVisible) {
      setUnlagAvailable(false);
      return;
    }
    if (API_P !== "") {
      setUnlagAvailable(false);
      return;
    }
    let alive = true;
    fetch("/dsh-unlag/state", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((j) => {
      if (alive) setUnlagAvailable(!!j && typeof j.version === "string");
    }).catch(() => {
      if (alive) setUnlagAvailable(false);
    });
    return () => {
      alive = false;
    };
  }, [gateVisible, hostVersion, ctl && ctl.hostPid]);
  (0, import_react22.useEffect)(() => {
    if (gateVisible && ctl && !restartBaselineRef.current) {
      restartBaselineRef.current = { pid: ctl.hostPid || 0, startedAt: ctl.hostStartedAt || 0 };
    }
    if (!gateVisible) restartBaselineRef.current = null;
  }, [gateVisible, ctl && ctl.hostPid, ctl && ctl.hostStartedAt]);
  const waitForHostVersion = async (timeoutMs) => {
    const deadline = Date.now() + (timeoutMs || 2e4);
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        const rr = await fetch(API_P + "/browserctl/api/status", { cache: "no-store" });
        if (!rr.ok) continue;
        const jj = await rr.json().catch(() => ({}));
        const hv = String(jj.host && jj.host.version || "");
        const hr = jj.host && jj.host.hotReload || null;
        if (hr && hr.status === "failed") return { ok: false, error: String(hr.error || t("hotReloadFail")) };
        if (hr && hr.restartReason) return { ok: false, error: t("hotReloadRestartNeeded").replace("{reason}", hr.restartReason) };
        if (hv && hv === VERSION) return { ok: true };
      } catch {
      }
    }
    return { ok: false, timeout: true };
  };
  const hotReloadNow = async () => {
    if (hotReloading) return;
    setHotReloading(true);
    setHotReloadMsg("");
    try {
      const r = await fetch(API_P + "/browserctl/api/hot-reload", { method: "POST", cache: "no-store" });
      if (r.status === 404) {
        setHotReloadMsg(hostSupportsHotReload ? t("hotReloadRouteMissing") : t("hotReloadFail404").replace("{hv}", hostVersion ? "v" + hostVersion : t("restartGateHostOld")));
        setHotReloading(false);
        return;
      }
      const j = await r.json().catch(() => ({}));
      if (!j || !j.ok) {
        setHotReloadMsg(j && j.error || t("hotReloadFail"));
        setHotReloading(false);
        return;
      }
      const got = await waitForHostVersion(2e4);
      if (got.ok) {
        try {
          location.reload();
        } catch (_) {
        }
        return;
      }
      setHotReloadMsg(got.timeout ? t("hotReloadTimeout") : got.error || t("hotReloadFail"));
      setHotReloading(false);
    } catch (e) {
      setHotReloadMsg(t("hotReloadFail") + " " + String(e && e.message || e));
      setHotReloading(false);
    }
  };
  const dshRestartNow = async () => {
    if (dshRestarting || hotReloading) return;
    let confirmed = true;
    try {
      confirmed = typeof window === "undefined" || typeof window.confirm !== "function" ? true : window.confirm(t("dshRestartConfirm"));
    } catch {
      confirmed = false;
    }
    if (!confirmed) return;
    setDshRestarting(true);
    setHotReloadMsg("");
    const oldPid = Number(ctl && ctl.hostPid) || 0;
    try {
      const r = await fetch(API_P + "/browserctl/api/dsh-restart", { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j || !j.ok) {
        setHotReloadMsg(j && j.error || t("dshRestartFail"));
        setDshRestarting(false);
        return;
      }
      setHotReloadMsg(t("dshRestartWaiting"));
      const deadline = Date.now() + 9e4;
      while (Date.now() < deadline) {
        await new Promise((r2) => setTimeout(r2, 2e3));
        try {
          const rr = await fetch(API_P + "/browserctl/api/status", { cache: "no-store" });
          if (!rr.ok) continue;
          const jj = await rr.json().catch(() => ({}));
          const pid = Number(jj.host && jj.host.pid) || 0;
          const hv = String(jj.host && jj.host.version || "");
          if (hv && hv === VERSION && (!oldPid || !pid || pid !== oldPid)) {
            try {
              location.reload();
            } catch (_) {
            }
            return;
          }
        } catch {
        }
      }
      setHotReloadMsg(t("dshRestartTimeout"));
      setDshRestarting(false);
    } catch (e) {
      setHotReloadMsg(t("dshRestartFail") + " " + String(e && e.message || e));
      setDshRestarting(false);
    }
  };
  const unlagReloadNow = async () => {
    if (hotReloading) return;
    setHotReloading(true);
    setHotReloadMsg("");
    try {
      const r = await fetch("/dsh-unlag/reload", {
        method: "POST",
        cache: "no-store",
        headers: { "x-dsh-unlag": "browserctl" }
      });
      if (!r.ok) {
        setHotReloadMsg(t("unlagReloadFail"));
        setHotReloading(false);
        return;
      }
      const got = await waitForHostVersion(2e4);
      if (got.ok) {
        try {
          location.reload();
        } catch (_) {
        }
        return;
      }
      setHotReloadMsg(got.timeout ? t("hotReloadTimeout") : got.error || t("hotReloadFail"));
      setHotReloading(false);
    } catch (e) {
      setHotReloadMsg(t("unlagReloadFail") + " " + String(e && e.message || e));
      setHotReloading(false);
    }
  };
  const recheckAfterRestart = () => {
    const pid = Number(ctl && ctl.hostPid) || 0;
    const startedAt = Number(ctl && ctl.hostStartedAt) || 0;
    const base = restartBaselineRef.current;
    if (base && pid && base.pid === pid && base.startedAt === startedAt) {
      setHotReloadMsg(t("restartGateNotRestarted"));
      return;
    }
    restartBaselineRef.current = pid ? { pid, startedAt } : null;
    setHotReloadMsg("");
    setReloadToken((x) => x + 1);
  };
  const tempLive = requestTemp && data && (!data.once || expiresAt > Date.now() && status?.remaining !== 0);
  const showStart = !startErr && ctlDown;
  const showStop = ctlFwd;
  const showRebuild = !!(ctl && ctlFwd && !ctlReady || startErr && !busy && ctlDown);
  const lastErrText = String(ctl?.tunnelError || startErr || "");
  const avLikely = !!(ctlDown && canFixAv && elevNeed !== "stop" && /杀软|杀毒|Defender|PUA/i.test(lastErrText));
  const actionErr = startErr || "";
  (0, import_react22.useEffect)(() => {
    if (ctlReady) {
      setStartErr("");
      setElevNeed("");
    }
  }, [ctlReady]);
  const [wpData, setWpData] = (0, import_react22.useState)(null);
  const [wpBusy, setWpBusy] = (0, import_react22.useState)("");
  const [wpErr, setWpErr] = (0, import_react22.useState)("");
  const wpPoll = (0, import_react22.useRef)(null);
  const denyWebpair = () => {
    setWpErr(localOnlyNotice(t));
    setWpData({ remoteDenied: true, enabled: false, pending: [], bindings: [] });
  };
  (0, import_react22.useEffect)(() => {
    if (!open) return;
    const poll = startPoll(3e3, async (signal) => {
      try {
        const r = await fetch(API_P + "/browserctl/api/webpair", { cache: "no-store", signal });
        if (signal.aborted) return;
        if (r.status === 403) {
          denyWebpair();
          return false;
        }
        const j = await r.json();
        if (signal.aborted) return;
        if (j?.ok) {
          setWpData(j);
          setWpErr("");
        } else setWpErr(String(j?.error || t("wpLoadFail")));
      } catch {
        if (!signal.aborted) setWpErr(t("wpLoadFail"));
      }
    });
    wpPoll.current = poll;
    return () => {
      poll.stop();
      wpPoll.current = null;
    };
  }, [open, reloadToken]);
  (0, import_react22.useEffect)(() => {
    if (typeof window === "undefined") return;
    const onPanel = (e) => {
      if (e && e.detail && e.detail.open === true) actions.open();
    };
    window.addEventListener(PANEL_EVT, onPanel);
    return () => window.removeEventListener(PANEL_EVT, onPanel);
  }, [actions]);
  (0, import_react22.useEffect)(() => {
    if (open) return;
    if (typeof window === "undefined") return;
    try {
      window.dispatchEvent(new CustomEvent(PANEL_EVT, { detail: { open: false } }));
    } catch (_) {
    }
  }, [open]);
  const [apMsg, setApMsg] = (0, import_react22.useState)(null);
  const [apAckErr, setApAckErr] = (0, import_react22.useState)("");
  const [apAcking, setApAcking] = (0, import_react22.useState)(false);
  const apShownRef = (0, import_react22.useRef)({});
  (0, import_react22.useEffect)(() => {
    if (!open) return;
    const keep = apMsg && apMsg.id;
    apShownRef.current = {};
    if (keep) apShownRef.current[keep] = 1;
  }, [open]);
  const apSeenLocal = (m) => lsGet("dsh_popup_seen_" + NS + "_" + (m && m.id || "")) === "1";
  const apCandidateOf = (list, loggedIn) => {
    let best = null;
    let bestTs = 0;
    const now = Date.now();
    for (const m of list || []) {
      if (!m || !m.popup || m.popup === "off" || m.acked) continue;
      if (!loggedIn && m.popup !== "normal") continue;
      if (apShownRef.current[m.id]) continue;
      if (!loggedIn && apSeenLocal(m)) continue;
      if (m.publishAt && Number(m.publishAt) > now) continue;
      if (m.expiresAt && Number(m.expiresAt) <= now) continue;
      const ts = Number(m.publishAt) || Number(m.createdAt) || 0;
      if (!best || ts > bestTs) {
        best = m;
        bestTs = ts;
      }
    }
    return best;
  };
  const apShowNext = (list, loggedIn) => {
    const m = apCandidateOf(list, loggedIn);
    if (m) {
      apShownRef.current[m.id] = 1;
      setApMsg(m);
      setApAckErr("");
    }
    return !!m;
  };
  const apAnnounceCheck = (list, loggedIn) => {
    if (pluginForceUpd) return;
    apShowNext(list, loggedIn);
  };
  const apDismiss = (m) => {
    if (m && !msgData.loggedIn) lsSet("dsh_popup_seen_" + NS + "_" + (m.id || ""), "1");
    setApMsg(null);
  };
  const apAck = async () => {
    const m = apMsg;
    if (!m || apAcking) return;
    if (!msgData.loggedIn) {
      apDismiss(m);
      return;
    }
    setApAcking(true);
    setApAckErr("");
    try {
      const r = await fetch(API_P + "/browserctl/api/server/messages/ack?id=" + encodeURIComponent(m.id), { method: "POST", cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j && j.ok) {
        m.acked = true;
        setApMsg(null);
        apShowNext(msgData.messages, msgData.loggedIn);
        loadMsgs();
      } else {
        setApAckErr(j && j.error || t("apAckFail"));
      }
    } catch (e) {
      setApAckErr(t("apAckFailNet"));
    } finally {
      setApAcking(false);
    }
  };
  const gating = !!busy;
  const wpPending = wpData && Array.isArray(wpData.pending) ? wpData.pending : [];
  const webpairAct = async (body, tag) => {
    if (gating || wpBusy) return false;
    setWpBusy(tag);
    setWpErr("");
    try {
      const r = await fetch(API_P + "/browserctl/api/webpair", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store"
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 403) {
        wpPoll.current?.stop();
        denyWebpair();
        return false;
      }
      if (!j || !j.ok) {
        setWpErr(j && j.error || t("wpActionFail"));
        return false;
      }
      if (body.action === "toggle") setWpData((d) => ({ ...d || {}, enabled: !!body.enabled }));
      wpPoll.current?.refresh();
      return true;
    } catch (e) {
      setWpErr(t("wpActionFail"));
      return false;
    } finally {
      setWpBusy("");
    }
  };
  const TABS = [
    { id: "connect", icon: "link", label: t("tabConnect") },
    { id: "devices", icon: "desk", label: t("tabDevices") },
    { id: "security", icon: "lock", label: t("tabSecurity") },
    { id: "push", icon: "bell", label: t("tabPush") },
    { id: "log", icon: "clip", label: t("tabLog") }
  ];
  if (!open) return null;
  if (ctl && (!ctl.unavailable || ctl.hostVersion) && hostVersionMismatch(VERSION, ctl.hostVersion)) {
    const hv = ctl.hostVersion ? "v" + ctl.hostVersion : t("restartGateHostOld");
    return /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlOverlay", role: "dialog", "aria-modal": "true", "aria-label": t("tab"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("button", { className: "dshBrowserCtlOverlayMask", type: "button", "aria-label": t("close"), onClick: () => actions.close() }),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("section", { className: "dshBrowserCtlPanel", style: { maxWidth: 430 }, children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { style: { padding: "22px 18px 20px", textAlign: "center" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { style: { margin: "0 0 8px", fontSize: 15, fontWeight: 600 }, children: t("restartGateTitle") }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { style: { margin: "0 0 6px", fontSize: 12.5, lineHeight: "19px", color: "var(--dsw-alias-label-secondary,#a0a4ad)" }, children: t("restartGateBody").replace("{cv}", VERSION).replace("{hv}", hv) }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { style: { margin: "0 0 16px", fontSize: 11, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("restartGateHint") }),
        !hostSupportsHotReload && !unlagAvailable && !hostSupportsDshRestart && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { style: { margin: "0 0 14px", fontSize: 11, lineHeight: "17px", color: "var(--dsw-alias-label-secondary,#a0a4ad)" }, children: t("restartGateOldHostHint") }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { style: { display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", alignItems: "center" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "ghost", size: "sm", onClick: () => actions.close(), children: t("restartGateLater") }),
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "ghost", size: "sm", onClick: recheckAfterRestart, children: t("restartGateRecheck") }),
          hostSupportsHotReload ? /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "primary", size: "sm", disabled: hotReloading, onClick: hotReloadNow, children: hotReloading ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
            " ",
            t("hotReloadDoing")
          ] }) : t("hotReloadBtn") }) : unlagAvailable ? /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "primary", size: "sm", disabled: hotReloading, onClick: unlagReloadNow, children: hotReloading ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
            " ",
            t("unlagReloadDoing")
          ] }) : t("unlagReloadBtn") }) : null,
          hostSupportsDshRestart && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
            Button,
            {
              variant: hostSupportsHotReload || unlagAvailable ? "ghost" : "primary",
              size: "sm",
              disabled: dshRestarting || hotReloading,
              onClick: dshRestartNow,
              children: dshRestarting ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
                /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                " ",
                t("dshRestartDoing")
              ] }) : t("dshRestartBtn")
            }
          )
        ] }),
        hotReloadMsg && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { style: { margin: "10px 0 0", fontSize: 11, lineHeight: "17px", color: "var(--dsw-alias-status-danger,#e5484d)" }, children: hotReloadMsg })
      ] }) })
    ] });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlOverlay", role: "dialog", "aria-modal": "true", "aria-label": t("tab"), children: [
    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("button", { className: "dshBrowserCtlOverlayMask", type: "button", "aria-label": t("close"), onClick: () => actions.close() }),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("section", { ref: panel, className: "dshBrowserCtlPanel", children: [
      /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("header", { className: "dshBrowserCtlHeader", children: [
        /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("h1", { children: t("tab") }),
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { children: t("subtitle") })
        ] }),
        busy && /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { style: { fontSize: 11.5, color: "var(--dsw-alias-label-tertiary,#8b8f98)", whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 5 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
          busy === "start" ? t("starting") : busy === "rebuild" ? t("tunnelRebuilding") : busy === "stop" ? t("stopping") : busy === "avfix" ? t("avFixing") : busy === "elevate" ? t("elevating") : busy === "open" ? t("opening") : t("refresh") + "\u2026"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(import_dsh_client_ui_primitives5.Tooltip, { label: acctMe ? acctMe.email || t("configAcctTitle") : t("aboutAccount"), children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(
          Button,
          {
            variant: "ghost",
            size: "sm",
            className: "dshBrowserCtlHeaderAcct",
            "aria-label": t("configAcctTitle"),
            "data-logged-in": acctMe ? "true" : "false",
            onClick: () => setAccountOpen(true),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { "aria-hidden": "true", children: Svg.person }),
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlHeaderAcctLabel", children: acctMe ? acctMe.email || t("aboutAccountLogged") : t("aboutAccount") })
            ]
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(import_dsh_client_ui_primitives5.Tooltip, { label: t("githubRepo"), children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
          Button,
          {
            variant: "ghost",
            size: "sm",
            className: "dshBrowserCtlHeaderGh",
            "aria-label": t("githubRepo"),
            icon: Svg.github,
            onClick: () => window.open(ABOUT_LINKS.github, "_blank", "noopener")
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(import_dsh_client_ui_primitives5.Tooltip, { label: t("tickets"), children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
          Button,
          {
            variant: "ghost",
            size: "sm",
            "aria-label": t("tickets"),
            icon: Svg.ticket,
            onClick: () => setTicketOpen(true)
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(import_dsh_client_ui_primitives5.Tooltip, { label: t("msgCenter"), children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { ref: bellRef, className: "dshBrowserCtlAboutBtn", children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
            Button,
            {
              variant: "ghost",
              size: "sm",
              "aria-label": t("msgCenter"),
              "aria-haspopup": "dialog",
              "aria-expanded": msgPopOpen,
              icon: Svg.bellHead,
              onClick: () => msgPopOpen ? closeMsgPop() : setMsgPopOpen(true)
            }
          ),
          msgShowDot && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlBadgeDot" })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(import_dsh_client_ui_primitives5.Tooltip, { label: t("settingsTitle"), children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { className: "dshBrowserCtlAboutBtn", children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "ghost", size: "sm", "aria-label": t("settingsTitle"), icon: Svg.gear, onClick: () => setSettingsOpen(true) }),
          pluginUpdatePending && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlBadgeDot" })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(import_dsh_client_ui_primitives5.Tooltip, { label: t("close"), children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
          Button,
          {
            variant: "ghost",
            size: "sm",
            "aria-label": t("close"),
            icon: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(import_dsh_client_ui_primitives5.IconCloseOutlineRegular, {}),
            onClick: () => actions.close()
          }
        ) })
      ] }),
      msgPopOpen && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(MsgCenter, { t, loggedInHint: t("msgGuestHint"), onClose: closeMsgPop, anchorRef: bellRef }),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(
        "div",
        {
          className: "dshBrowserCtlStatus",
          "data-ok": !ctl || changing || retrying && !ctlDown || ctlBuilding && ctl.tunnelPending ? "wait" : (ctl ? ctlReady : !!data) ? "true" : "false",
          children: [
            busy === "stop" ? t("stopping") : busy === "elevate" ? t("elevating") : busy === "start" ? t("starting") : busy === "rebuild" ? t("tunnelRebuilding") : ctl?.unavailable ? t("statusUnknown") : ctl ? ctlReady ? t("statusReady") : ctlBuilding ? ctl.tunnelPending ? t("statusTunnelStartingNow") : t("statusTunnelStuck") : t("statusNoSecret") : t("statusChecking"),
            (ctl ? ctlBuilding && !ctl.tunnelPending ? ctl.tunnelError || "" : "" : error && busy !== "start" && !retrying ? error : "") ? /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { title: ctl ? ctl.tunnelError || "" : error, style: { opacity: 0.8, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: ctl ? ctl.tunnelError || "" : error }) : null
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { className: "dshBrowserCtlTabs", role: "tablist", "aria-label": t("tab"), children: TABS.map((tb) => /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(
        "button",
        {
          type: "button",
          id: "dshbc-tab-" + NS + "-" + tb.id,
          role: "tab",
          "aria-selected": tab === tb.id,
          "aria-controls": "dshbc-tabpanel-" + NS,
          tabIndex: tab === tb.id ? 0 : -1,
          className: "dshBrowserCtlTab",
          "data-active": tab === tb.id ? "true" : "false",
          onClick: () => setTab(tb.id),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { "aria-hidden": "true", children: Svg[tb.icon] }),
            /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { children: tb.label }),
            tb.id === "connect" && wpPending.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: {
              minWidth: 14,
              height: 14,
              padding: "0 4px",
              borderRadius: 7,
              background: "var(--dsw-alias-state-warning-primary,#e0a33e)",
              color: "#1b1d22",
              fontSize: 10,
              fontWeight: 700,
              lineHeight: "14px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center"
            }, children: wpPending.length })
          ]
        },
        tb.id
      )) }),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(
        "div",
        {
          className: "dshBrowserCtlTabBody",
          id: "dshbc-tabpanel-" + NS,
          role: "tabpanel",
          "aria-labelledby": "dshbc-tab-" + NS + "-" + tab,
          children: [
            tab === "connect" && /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { className: "dshBrowserCtlCard", children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlCardBody dshBrowserCtlCardBodyTall", "data-open": "true", style: { paddingTop: 12 }, children: [
                /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { style: { display: "flex", background: "var(--dsw-alias-bg-layer-1,rgba(255,255,255,0.05))", borderRadius: 9, padding: 3, gap: 3 }, children: [
                  ["temp", t("pairSegTemp"), 0],
                  ["long", t("pairSegLong"), 0],
                  ["web", t("pairSegWeb"), wpPending.length]
                ].map(([id, label, n]) => /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(
                  "button",
                  {
                    type: "button",
                    onClick: () => setPairSeg(id),
                    style: {
                      flex: 1,
                      border: "none",
                      /* 选中态圆角 = 容器 radius 9 − padding 3 = 6px(styles.js .dshBrowserCtlTab 同口径) */
                      borderRadius: 6,
                      padding: "6px 0",
                      fontSize: 12,
                      minHeight: 36,
                      fontWeight: pairSeg === id ? 600 : 500,
                      cursor: "pointer",
                      background: pairSeg === id ? "var(--dsw-alias-bg-layer-3,#333947)" : "transparent",
                      color: pairSeg === id ? "var(--dsw-alias-label-primary,inherit)" : "var(--dsw-alias-label-tertiary,#8b8f98)",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 5
                    },
                    children: [
                      label,
                      n > 0 && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: {
                        minWidth: 14,
                        height: 14,
                        padding: "0 4px",
                        borderRadius: 7,
                        background: "var(--dsw-alias-state-warning-primary,#e0a33e)",
                        color: "#1b1d22",
                        fontSize: 10,
                        fontWeight: 700,
                        lineHeight: "14px",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center"
                      }, children: n })
                    ]
                  },
                  id
                )) }),
                /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { style: { display: "flex", alignItems: "flex-start", justifyContent: "center", gap: 4, flexWrap: "wrap", margin: "8px 0 0", fontSize: 11, lineHeight: "16px", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: { textAlign: "center" }, children: t("officialAppNotice") }),
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
                    "button",
                    {
                      type: "button",
                      onClick: () => window.open(ABOUT_LINKS.website + "#download", "_blank", "noopener"),
                      style: {
                        border: "none",
                        background: "transparent",
                        padding: 0,
                        cursor: "pointer",
                        fontSize: 11,
                        lineHeight: "16px",
                        whiteSpace: "nowrap",
                        flex: "none",
                        color: "var(--dsw-alias-accent-primary,var(--dshb-accent))",
                        textDecoration: "underline"
                      },
                      children: t("officialAppDownload")
                    }
                  )
                ] }),
                pairSeg !== "web" && needsAccount && ctlReady ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlQrBox", style: { height: 128, flexDirection: "column", gap: 10 }, children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: { fontSize: 12, padding: "0 14px", textAlign: "center" }, children: accountState === "unavailable" ? t("configAcctLoadFail") : accountState === "loading" ? t("checkingAccount") : t("loginRequiredDesc") }),
                  accountState === "known" && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "primary", size: "sm", onClick: () => setAccountOpen(true), children: t("loginOfficialAccount") })
                ] }) : pairSeg !== "web" && guideVisible ? (
                  /* A2:零配对设备先给三步引导(含官方下载码),点按钮或配对成功后出码 */
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { style: { paddingTop: 12 }, children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(FirstRunGuide, { t, onSkip: () => setGuideHidden(true) }) })
                ) : pairSeg === "long" && qrLive ? /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(PairLongSegment, { t, reloadToken }, String(ctl.port) + ":" + reloadToken) : pairSeg !== "web" ? tempLive && data.svg ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { className: "dshBrowserCtlQrBox", children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("img", { alt: t("qrAlt"), src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(data.svg) }) }),
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { style: {
                    margin: "4px 0 0",
                    fontSize: 12,
                    textAlign: "center",
                    color: left > 0 ? "var(--dsw-alias-label-tertiary,#8b8f98)" : "var(--dsw-alias-state-error-primary,#e5655c)"
                  }, children: left > 0 ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { children: [
                    status && status.uses > 1 ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { style: { color: "var(--dsw-alias-label-secondary,#666)" }, children: [
                      t("pairUses"),
                      " ",
                      status.remaining,
                      "/",
                      status.uses,
                      " \xB7 "
                    ] }) : /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { children: [
                      t("pairOnce"),
                      " \xB7 "
                    ] }),
                    /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { style: { color: left <= 10 ? "var(--dsw-alias-state-error-primary,#e5655c)" : "inherit" }, children: [
                      t("pairLeft"),
                      " ",
                      left,
                      "s"
                    ] })
                  ] }) : data.once ? /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { children: t("pairExpired") }) : /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: { color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("pairStatic") }) }),
                  data.once ? /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { style: { margin: "4px 0 0", fontSize: 11, textAlign: "center", color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("pairAppTempNote") }) : null
                ] }) : /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { className: "dshBrowserCtlQrBox", style: { height: 128 }, children: changing ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { className: "dshBrowserCtlQrLoading", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                  busy === "stop" ? t("stopping") : busy === "elevate" ? t("elevating") : busy === "rebuild" ? t("tunnelRebuilding") : t("starting")
                ] }) : retrying ? (
                  // 隧道正在自愈:自动轮询中,二维码一就绪就会出现,不需要用户再点一次
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { className: "dshBrowserCtlQrLoading", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                    t("statusTunnelStartingNow")
                  ] })
                ) : !ctl || ctl.unavailable ? /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { role: "status", children: t(ctl ? "statusUnknown" : "statusChecking") }) : !qrLive ? (
                  // 实时状态说闸机不在/隧道断:如实说原因,不再「加载中…」装没事
                  !ctlDown && ctl.tunnelPending ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { className: "dshBrowserCtlQrLoading", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                    t("statusTunnelStartingNow")
                  ] }) : /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: {
                    color: "var(--dsw-alias-state-error-primary,#e5655c)",
                    fontSize: 11,
                    padding: "0 12px",
                    textAlign: "left",
                    whiteSpace: "pre-wrap",
                    overflowY: "auto",
                    maxHeight: 120,
                    lineHeight: 1.5,
                    display: "block"
                  }, children: ctlDown ? t("qrGateDown") : ctl.tunnelError || t("statusTunnelStuck") })
                ) : startErr ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { style: {
                  color: "var(--dsw-alias-state-error-primary,#e5655c)",
                  fontSize: 11,
                  padding: "0 12px",
                  textAlign: "left",
                  whiteSpace: "pre-wrap",
                  overflowY: "auto",
                  maxHeight: 120,
                  lineHeight: 1.5,
                  display: "block"
                }, children: [
                  t("startFailed"),
                  "\n",
                  startErr
                ] }) : error ? (
                  // 二维码/配对接口失败(最常见:frp 隧道未连通,host 半直接回 503)时
                  // 把原因原文显示在二维码位置,而不是只显示一句"没有可用链接"让用户猜。
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: {
                    color: "var(--dsw-alias-state-error-primary,#e5655c)",
                    fontSize: 11,
                    padding: "0 12px",
                    textAlign: "left",
                    whiteSpace: "pre-wrap",
                    overflowY: "auto",
                    maxHeight: 120,
                    lineHeight: 1.5,
                    display: "block"
                  }, children: error })
                ) : /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: { color: "var(--dsw-alias-label-secondary,#666)", fontSize: 12, padding: "0 14px", textAlign: "center" }, children: data?.once && !tempLive ? t("pairExpired") : t("statusLoading") }) }) : (
                  /* 第三分段「网页配对」：审批入口（总开关 + 待同意申请 + 已授权账号）。
                     数据/动作在 overlay（wpData/webpairAct），这里只呈现。 */
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { style: { paddingTop: 12 }, children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
                    WebpairBody,
                    {
                      t,
                      data: wpData,
                      busy: wpBusy,
                      err: wpErr,
                      disabled: gating,
                      onAct: webpairAct
                    }
                  ) })
                ),
                tempLive && /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlUrlRow", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { className: "dshBrowserCtlUrl", title: data.url, children: data.url }),
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "ghost", size: "sm", onClick: () => {
                    copyText(data.url).then((ok) => {
                      if (ok) setCopied(true);
                    });
                  }, children: copied ? t("copied") : t("copyLink") })
                ] })
              ] }) }),
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { className: "dshBrowserCtlCard", style: { padding: 12 }, children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlActions", children: [
                ctlBuilding && ctl.tunnelPending && /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { className: "dshBrowserCtlActionWait", role: "status", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                  t("starting")
                ] }),
                showStart && !avLikely && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "primary", size: "sm", disabled: gating, onClick: startChain, children: busy === "start" ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                  " ",
                  t("starting")
                ] }) : t("startCtl") }),
                showRebuild && (!ctlBuilding || !ctl.tunnelPending) && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: avLikely ? "secondary" : "primary", size: "sm", disabled: gating, onClick: rebuildChain, children: busy === "rebuild" ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                  " ",
                  t("tunnelRebuilding")
                ] }) : t("tunnelRebuild") }),
                avLikely && !ctlBuilding && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "primary", size: "sm", disabled: gating, onClick: fixAvThenRebuild, children: busy === "avfix" ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                  " ",
                  t("avFixing")
                ] }) : t("avFix") }),
                elevNeed === "start" && canElevate && !(avLikely && canFixAv) && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "secondary", size: "sm", disabled: gating, onClick: () => elevateChain("start"), children: busy === "elevate" ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                  " ",
                  t("elevating")
                ] }) : t("elevateStart") }),
                elevNeed === "stop" && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "secondary", size: "sm", disabled: gating, onClick: () => elevateChain("stop"), children: busy === "elevate" ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                  " ",
                  t("elevating")
                ] }) : t("elevateStop") }),
                (pairSeg === "temp" || needsAccount || !ctlReady) && /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(Button, { variant: "secondary", size: "sm", disabled: gating, onClick: refreshAll, children: [
                  pairSeg === "temp" && qrLive && !guideVisible ? t("refresh") : t("refreshStatus"),
                  busy === "refresh" ? "\u2026" : ""
                ] }),
                tempLive && data.grant && /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: { fontSize: 12, color: "var(--dsw-alias-label-tertiary,#8b8f98)", whiteSpace: "nowrap", alignSelf: "center" }, children: t("pairUsesLabel") }),
                  /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
                    "select",
                    {
                      value: uses,
                      disabled: gating,
                      onChange: (e) => setUses(parseInt(e.target.value, 10) || 1),
                      style: {
                        fontSize: 12,
                        padding: "2px 4px",
                        borderRadius: 6,
                        border: "1px solid rgba(128,128,128,.35)",
                        background: "transparent",
                        color: "inherit",
                        flex: "none",
                        alignSelf: "center"
                      },
                      children: [1, 2, 3, 5, 10].map((n) => /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("option", { value: n, children: n === 1 ? t("pairUsesOne") : n + " " + t("pairUsesTimes") }, n))
                    }
                  )
                ] }),
                qrLive && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
                  Button,
                  {
                    variant: startErr || ctl && !ctlReady || avLikely ? "secondary" : "primary",
                    size: "sm",
                    disabled: gating,
                    onClick: openPanelChain,
                    children: busy === "open" ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
                      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                      " ",
                      t("opening")
                    ] }) : t("openPanel")
                  }
                ),
                showStop && stopConfirm && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlConfirmHint", role: "alert", style: { textAlign: "center" }, children: t("stopCtlWarn") }),
                showStop && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
                  Button,
                  {
                    variant: "secondary",
                    size: "sm",
                    className: "dshBrowserCtlBtnDanger",
                    disabled: gating,
                    onClick: () => {
                      if (!stopConfirm) {
                        setStopConfirm(true);
                        return;
                      }
                      setStopConfirm(false);
                      stopChain();
                    },
                    children: busy === "stop" ? /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
                      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlSpinner", "aria-hidden": "true" }),
                      " ",
                      t("stopping")
                    ] }) : stopConfirm ? t("stopCtlConfirm") : t("stopCtl")
                  }
                ),
                (avLikely && canFixAv || elevNeed === "stop" || elevNeed === "start" && canElevate && !(avLikely && canFixAv)) && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: {
                  flexBasis: "100%",
                  fontSize: 11,
                  lineHeight: 1.5,
                  textAlign: "center",
                  color: "var(--dsw-alias-state-error-primary,#e5655c)"
                }, children: avLikely && canFixAv ? t("avFixHint") : elevNeed === "stop" ? t("elevateStopHint") : t("elevateHint") }),
                actionErr && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlActionErr", role: "alert", title: actionErr, children: actionErr })
              ] }) }),
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(IosGuideCard, { t })
            ] }),
            tab === "devices" && // B2 单卡分区版:在线/历史/已封禁 IP(+添加)/已配对手机 全并入 DevicesSection
            /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(DevicesSection, { t, reloadToken: deviceToken, onRefresh: () => setDeviceToken((x) => x + 1), disabled: gating }),
            tab === "security" && /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(TotpCard, { t, reloadToken, onRefresh: () => setReloadToken((x) => x + 1), disabled: gating }),
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(SessionDaysCard, { t, disabled: gating }),
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(ComputerNameCard, { t, disabled: gating }),
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(SigEnforceCard, { t, reloadToken })
            ] }),
            tab === "push" && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(PushCard, { t, reloadToken }),
            tab === "log" && /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(import_jsx_runtime22.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(HealthCheckCard, { t, onOpenConnect: () => setTab("connect") }),
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(SysinfoCard, { t }),
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(LogCard, { t, reloadToken })
            ] })
          ]
        }
      ),
      !starAskClosed && /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlStarAsk", role: "note", children: [
        /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(
          "button",
          {
            type: "button",
            className: "dshBrowserCtlStarAskMain",
            title: t("githubRepo"),
            onClick: () => window.open(ABOUT_LINKS.github, "_blank", "noopener"),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlStarAskIcon", "aria-hidden": "true", children: Svg.star }),
              /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlStarAskText", children: t("starAsk") })
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
          "button",
          {
            type: "button",
            className: "dshBrowserCtlStarAskClose",
            "aria-label": t("starAskClose"),
            title: t("starAskClose"),
            onClick: () => {
              lsSet(STAR_ASK_KEY, "1");
              setStarAskClosed(true);
            },
            children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(import_dsh_client_ui_primitives5.IconCloseOutlineRegular, { size: 13 })
          }
        )
      ] })
    ] }),
    settingsOpen && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(BaseModal, { t, title: t("settingsTitle"), onClose: () => setSettingsOpen(false), className: "dshBrowserCtlPanelNested", children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { style: { display: "flex", flexDirection: "column" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { style: { padding: "6px 0 2px", fontSize: 12, fontWeight: 600, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("settingsGeneral") }),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8, padding: "10px 0", borderTop: "1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.05))" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { style: { flex: 1, minWidth: 0 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { style: { fontSize: 13, fontWeight: 500 }, children: t("settingsCfgRow") }),
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { style: { fontSize: 12, color: "var(--dsw-alias-label-tertiary,#8b8f98)", marginTop: 3 }, children: cfgMode === "official" ? t("configOfficial") : t("configSelfhost") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => setConfigOpen(true), children: t("config") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { style: { padding: "8px 0 2px", fontSize: 12, fontWeight: 600, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("settingsAboutSec") }),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8, padding: "10px 0", borderTop: "1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.05))" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { style: { flex: 1, minWidth: 0 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { style: { fontSize: 13, fontWeight: 500 }, children: t("updateCur") }),
          /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { style: { fontSize: 12, color: "var(--dsw-alias-label-tertiary,#8b8f98)", marginTop: 3 }, children: [
            "v",
            typeof VERSION === "string" ? VERSION : ""
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("span", { className: "dshBrowserCtlAboutBtn", children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => setAboutOpen(true), children: t("about") }),
          pluginUpdatePending && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dshBrowserCtlBadgeDot" })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { style: { padding: "8px 0 2px", fontSize: 12, fontWeight: 600, color: "var(--dsw-alias-label-tertiary,#8b8f98)" }, children: t("settingsLegalSec") }),
      [
        { key: "terms", title: t("legalTerms"), href: LEGAL_LINKS.terms },
        { key: "privacy", title: t("legalPrivacy"), href: LEGAL_LINKS.privacy }
      ].map((doc) => /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(
        "a",
        {
          href: doc.href,
          target: "_blank",
          rel: "noopener noreferrer",
          style: { display: "flex", alignItems: "center", gap: 8, width: "100%", boxSizing: "border-box", padding: "10px 0", borderTop: "1px solid var(--dsw-alias-border-l1,rgba(255,255,255,0.05))", color: "inherit", textDecoration: "none", fontSize: 13, fontWeight: 500, textAlign: "left" },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { style: { flex: 1 }, children: doc.title }),
            /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { "aria-hidden": "true", style: { color: "var(--dsw-alias-label-tertiary,#8b8f98)", display: "inline-flex" }, children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("svg", { width: "12", height: "12", viewBox: "0 0 12 12", fill: "none", children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("path", { d: "M4.5 2.5 8 6l-3.5 3.5", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" }) }) })
          ]
        },
        doc.key
      ))
    ] }) }),
    aboutOpen && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(AboutPanel, { t, onClose: () => setAboutOpen(false), initialResult: updateInfo, onDismissUpdate: dismissPluginUpdate, onCheckResult: setUpdateInfo }),
    configOpen && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(ConfigPanel, { t, onClose: () => setConfigOpen(false), onSaved: refreshAll }),
    accountOpen && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(AccountLoginModal, { t, onClose: () => setAccountOpen(false), onSaved: refreshAll }),
    ticketOpen && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(TicketModal, { t, onClose: () => setTicketOpen(false) }),
    loginPrompt && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(BaseModal, { t, title: t("loginRequired"), onClose: () => setLoginPrompt(false), overlayClassName: "dshBrowserCtlLoginPrompt", z: MODAL_Z_PROMPT, children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlLoginPromptBody", children: [
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { className: "dshBrowserCtlLoginPromptText", children: t("loginRequiredDesc") }),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlLoginPromptActions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => setLoginPrompt(false), children: t("cancel") }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "primary", size: "sm", onClick: () => {
          setLoginPrompt(false);
          setAccountOpen(true);
        }, children: t("aboutAccount") })
      ] })
    ] }) }),
    pluginUpdPrompt && updateInfo && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
      BaseModal,
      {
        t,
        title: t("pluginUpdTitle").replace("{v}", String(updateInfo.latest)),
        onClose: () => setUpdPromptClosed(String(updateInfo.latest)),
        overlayClassName: "dshBrowserCtlUpdPrompt",
        z: MODAL_Z_PROMPT,
        children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlLoginPromptBody", children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { className: "dshBrowserCtlLoginPromptText", children: t("pluginUpdDesc").replace("{cur}", String(updateInfo.current || "")).replace("{v}", String(updateInfo.latest)) }),
          pluginUpdNotes.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("ul", { className: "dshBrowserCtlUpdNotes", children: pluginUpdNotes.map((n, i) => /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("li", { children: n }, i)) }),
          /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlLoginPromptActions dshBrowserCtlUpdActions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(import_dsh_client_ui_primitives5.Tooltip, { label: t("updateIgnoreTip"), children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
              Button,
              {
                variant: "secondary",
                size: "sm",
                onClick: () => {
                  dismissPluginUpdate();
                  setUpdPromptClosed(String(updateInfo.latest));
                },
                children: t("updateIgnore")
              }
            ) }),
            updateInfo.install && updateInfo.install.form === "local" && !IS_TEST && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(UpdateApplyButton, { t, latest: String(updateInfo.latest), variant: "primary", onApplied: dismissPluginUpdate }),
            pluginUpdUrl && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(import_dsh_client_ui_primitives5.Tooltip, { label: t("updateDownloadTip"), children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
              Button,
              {
                variant: "secondary",
                size: "sm",
                onClick: () => {
                  setUpdPromptClosed(String(updateInfo.latest));
                  window.open(pluginUpdUrl, "_blank");
                },
                children: t("updateDownload")
              }
            ) })
          ] })
        ] })
      }
    ),
    apMsg && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
      BaseModal,
      {
        t,
        title: apMsg.title || t("apTitle"),
        onClose: apMsg.popup === "normal" ? () => apDismiss(apMsg) : () => {
        },
        overlayClassName: apMsg.popup === "normal" ? "dshBrowserCtlApPop" : "dshBrowserCtlApPop dshBrowserCtlNoClose",
        z: MODAL_Z_PROMPT,
        children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlLoginPromptBody", children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { className: "dshBrowserCtlLoginPromptText dshBrowserCtlApBody", children: apMsg.body || "" }),
          Array.isArray(apMsg.links) && apMsg.links.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("div", { className: "dshBrowserCtlApLinks", children: apMsg.links.map((l, i) => /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => {
            try {
              window.open(l.url, "_blank");
            } catch (_) {
            }
          }, children: l && l.label || t("apViewLink") }, i)) }),
          apAckErr && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { className: "dshBrowserCtlApErr", children: apAckErr }),
          /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlLoginPromptActions dshBrowserCtlUpdActions", children: [
            apMsg.popup === "normal" && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => apDismiss(apMsg), children: t("apLater") }),
            /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "primary", size: "sm", disabled: apAcking, onClick: apAck, children: t("apAck") })
          ] })
        ] })
      }
    ),
    pluginForceUpd && updateInfo && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
      BaseModal,
      {
        t,
        title: t("forceUpdTitle"),
        onClose: () => {
        },
        overlayClassName: "dshBrowserCtlForceUpd",
        z: MODAL_Z_PROMPT,
        children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlLoginPromptBody", children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { className: "dshBrowserCtlLoginPromptText", children: t("forceUpdDesc").replace("{cur}", String(updateInfo.current || VERSION)).replace("{min}", String(updateInfo.minSupportedCode)) }),
          pluginUpdNotes.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("ul", { className: "dshBrowserCtlUpdNotes", children: pluginUpdNotes.map((n, i) => /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("li", { children: n }, i)) }),
          updateInfo.install && updateInfo.install.form !== "local" && /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("p", { className: "dshBrowserCtlApCmd", children: [
            t("forceUpdCopy"),
            "\uFF1A",
            /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("code", { children: [
              PLUGIN_ADD_CMD,
              updateInfo.profile ? " --profile " + updateInfo.profile : ""
            ] })
          ] }),
          hotReloading && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { className: "dshBrowserCtlLoginPromptText", children: t("hotReloadDoing") }),
          hotReloadMsg && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { className: "dshBrowserCtlApErr", children: hotReloadMsg }),
          /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dshBrowserCtlLoginPromptActions dshBrowserCtlUpdActions", children: [
            updateInfo.install && updateInfo.install.form === "local" && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(UpdateApplyButton, { t, latest: String(updateInfo.latest), variant: "primary", onApplied: () => {
              hotReloadNow();
            } }),
            pluginUpdUrl && /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Button, { variant: "secondary", size: "sm", onClick: () => {
              try {
                window.open(pluginUpdUrl, "_blank");
              } catch (_) {
              }
            }, children: t("updateDownload") })
          ] })
        ] })
      }
    )
  ] });
}

// src/client/swipe-sidebars.js
var IGNORE_SELECTOR = [
  "input",
  "textarea",
  "select",
  "button",
  "a",
  "summary",
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]',
  '[role="slider"]',
  '[role="menu"]',
  '[role="dialog"]',
  "[data-shell-overlay]",
  "[data-swipe-sidebars-ignore]"
].join(",");
var PANEL_IGNORE_SELECTOR = [
  "input",
  "textarea",
  "select",
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]',
  '[role="slider"]',
  '[role="menu"]',
  "[data-shell-overlay]",
  "[data-swipe-sidebars-ignore]"
].join(",");
function service(ctx, name) {
  const fromGetter = typeof ctx.get === "function" ? ctx.get(name) : void 0;
  return fromGetter || ctx[name];
}
var HANDLED_TOUCH_EVENTS = "__dshBrowserctlSwipeHandledEvents";
function claimTouchEvent(event) {
  const handled = window[HANDLED_TOUCH_EVENTS] || (window[HANDLED_TOUCH_EVENTS] = /* @__PURE__ */ new WeakSet());
  if (handled.has(event)) return false;
  handled.add(event);
  return true;
}
function asElement(target) {
  if (typeof Element === "undefined") return null;
  if (target instanceof Element) return target;
  return target && target.parentElement instanceof Element ? target.parentElement : null;
}
function frameElement() {
  const rightColumn = document.querySelector("[data-rightbar-col]");
  return rightColumn === null ? null : rightColumn.parentElement;
}
function conversationElement() {
  const rightColumn = document.querySelector("[data-rightbar-col]");
  return rightColumn === null ? null : rightColumn.previousElementSibling;
}
function sidebarColumnElement() {
  const conversation = conversationElement();
  return conversation === null ? null : conversation.previousElementSibling;
}
function gestureRegion(target) {
  const rightColumn = document.querySelector("[data-rightbar-col]");
  if (rightColumn !== null && rightColumn.contains(target)) return "rightbar";
  const sidebar = sidebarColumnElement();
  if (sidebar !== null && sidebar.contains(target)) return "sidebar";
  if (target.closest("[data-sidebar-mask]") !== null) return "sidebar-mask";
  const conversation = conversationElement();
  if (conversation !== null && conversation.contains(target)) return "conversation";
  return null;
}
function sidebarIsOpen() {
  const frame = frameElement();
  return frame !== null && !frame.hasAttribute("data-sidebar-collapsed");
}
function hasHorizontalScroller(start) {
  for (let element = start; element !== null; element = element.parentElement) {
    if (element.scrollWidth <= element.clientWidth + 2) continue;
    const overflowX = getComputedStyle(element).overflowX;
    if (overflowX === "auto" || overflowX === "scroll") return true;
  }
  return false;
}
function installSwipeSidebars(ctx) {
  if (typeof document === "undefined" || typeof document.addEventListener !== "function") return () => {
  };
  let gesture = null;
  let suppressClick = null;
  const reset = () => {
    gesture = null;
  };
  const onTouchStart = (event) => {
    if (event.touches.length !== 1 || gesture !== null) return;
    const layout = service(ctx, "layout");
    if (!layout || layout.panelInfo.getSnapshot().activePanelId !== null) return;
    const target = asElement(event.target);
    if (target === null) return;
    const region = gestureRegion(target);
    if (region === null) return;
    const ignored = region === "conversation" ? IGNORE_SELECTOR : PANEL_IGNORE_SELECTOR;
    if (target.closest(ignored) !== null || hasHorizontalScroller(target)) return;
    const touch = event.changedTouches[0];
    gesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY, region, startedAt: performance.now() };
  };
  const onTouchMove = (event) => {
    if (gesture === null) return;
    if (event.touches.length !== 1) {
      reset();
      return;
    }
    const touch = Array.from(event.touches).find((item) => item.identifier === gesture.id);
    if (!touch) return;
    const dx = touch.clientX - gesture.x;
    const dy = touch.clientY - gesture.y;
    if (Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx) * 1.2) reset();
  };
  const onTouchEnd = (event) => {
    if (gesture === null) return;
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === gesture.id);
    if (!touch) return;
    const current = gesture;
    reset();
    const dx = touch.clientX - current.x;
    const dy = touch.clientY - current.y;
    const elapsed = performance.now() - current.startedAt;
    const threshold = Math.min(80, Math.max(56, window.innerWidth * 0.16));
    if (elapsed > 1200 || Math.abs(dx) < threshold) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.5 || Math.abs(dy) > 72) return;
    if (!claimTouchEvent(event)) return;
    let changed = false;
    const layout = service(ctx, "layout");
    const sidebarRight = service(ctx, "sidebarRight");
    const rightReady = sidebarRight && sidebarRight.mounted.getSnapshot() !== void 0;
    if (dx > 0) {
      if (rightReady && sidebarRight.isExpanded()) {
        sidebarRight.toggleExpanded();
        changed = true;
      } else if (current.region === "conversation" && layout && !sidebarIsOpen()) {
        layout.toggleSidebar();
        changed = true;
      }
    } else {
      if (layout && sidebarIsOpen()) {
        layout.toggleSidebar();
        changed = true;
      } else if (current.region === "conversation" && rightReady && !sidebarRight.isExpanded()) {
        sidebarRight.toggleExpanded();
        changed = true;
      }
    }
    if (changed) {
      suppressClick = { until: performance.now() + 400, x: touch.clientX, y: touch.clientY };
    }
  };
  const onClick = (event) => {
    if (suppressClick === null) return;
    if (performance.now() > suppressClick.until) {
      suppressClick = null;
      return;
    }
    if (Math.hypot(event.clientX - suppressClick.x, event.clientY - suppressClick.y) > 24) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick = null;
  };
  const options = { capture: true, passive: true };
  document.addEventListener("touchstart", onTouchStart, options);
  document.addEventListener("touchmove", onTouchMove, options);
  document.addEventListener("touchend", onTouchEnd, options);
  document.addEventListener("touchcancel", reset, options);
  document.addEventListener("click", onClick, true);
  return () => {
    document.removeEventListener("touchstart", onTouchStart, options);
    document.removeEventListener("touchmove", onTouchMove, options);
    document.removeEventListener("touchend", onTouchEnd, options);
    document.removeEventListener("touchcancel", reset, options);
    document.removeEventListener("click", onClick, true);
    gesture = null;
    suppressClick = null;
  };
}

// src/client/local-preview-tab.jsx
var import_react23 = require("react");
var import_jsx_runtime23 = require("react/jsx-runtime");
function LocalPreviewTab({ useTabInfo }) {
  const { tab } = useTabInfo();
  const url = String(tab.navigation && tab.navigation.params && tab.navigation.params.url || "");
  const frame = (0, import_react23.useRef)(null);
  (0, import_react23.useEffect)(() => {
    if (frame.current && url && frame.current.src !== url) frame.current.src = url;
  }, [url]);
  return /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("div", { style: { position: "absolute", inset: 0, display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0, background: "var(--dsw-alias-bg-primary,#151517)" }, children: /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
    "iframe",
    {
      ref: frame,
      src: url,
      title: "\u672C\u673A\u9884\u89C8",
      sandbox: "allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox",
      style: { display: "block", width: "100%", height: "100%", flex: "1 1 auto", minHeight: 0, border: 0, background: "transparent" }
    }
  ) });
}

// src/client/path-prefix.js
var ABSOLUTE_URL_RE = /^(?:https?|wss?):\/\//i;
var SKIP_URL_RE = /^(?:data|blob|javascript|mailto|tel|about):/i;
var SRC_TAGS = /* @__PURE__ */ new Set(["iframe", "frame", "img", "script", "source", "video", "audio", "input", "embed", "track"]);
var HREF_TAGS = /* @__PURE__ */ new Set(["a", "link", "area"]);
var POSTER_TAGS = /* @__PURE__ */ new Set(["video"]);
var DATA_TAGS = /* @__PURE__ */ new Set(["object"]);
var ACTION_TAGS = /* @__PURE__ */ new Set(["form"]);
var FORMACTION_TAGS = /* @__PURE__ */ new Set(["button", "input"]);
var ATTR_TAGS = {
  src: SRC_TAGS,
  href: HREF_TAGS,
  poster: POSTER_TAGS,
  data: DATA_TAGS,
  action: ACTION_TAGS,
  formaction: FORMACTION_TAGS
};
var ELEMENT_URL_PROPS = {
  HTMLIFrameElement: "src",
  HTMLImageElement: "src",
  HTMLScriptElement: "src",
  HTMLSourceElement: "src",
  HTMLLinkElement: "href",
  HTMLAnchorElement: "href",
  HTMLVideoElement: "poster",
  HTMLObjectElement: "data",
  HTMLInputElement: "src"
};
var SCAN_SELECTOR = '[src^="/"],[href^="/"],[poster^="/"],[data^="/"],[action^="/"],[formaction^="/"]';
var installed = false;
var prefix = "";
var activeCleanup = null;
var OWNER_KEY = "__bcPathPrefixOwner";
function noop() {
}
function tagNameOf(el) {
  try {
    return el && el.tagName ? String(el.tagName).toLowerCase() : "";
  } catch {
    return "";
  }
}
function shouldRewriteAttribute(el, name) {
  const tags = ATTR_TAGS[name];
  if (!tags) return false;
  return tags.has(tagNameOf(el));
}
function rewritePanelUrl(value) {
  const base = prefix || panelPathPrefix();
  if (!base) return value;
  if (typeof value === "string") return rewriteString(value, base);
  if (typeof URL !== "undefined" && value instanceof URL) return rewriteUrlValue(value, base);
  if (typeof Request !== "undefined" && value instanceof Request) return rewriteRequestValue(value, base);
  return value;
}
function sameOrigin(url) {
  try {
    if (url.protocol === "http:" || url.protocol === "https:") return url.origin === location.origin;
    if (url.protocol === "ws:" || url.protocol === "wss:") return url.host === location.host;
  } catch {
  }
  return false;
}
function prefixPath(pathname, base) {
  if (!pathname || pathname.charAt(0) !== "/" || pathname.charAt(1) === "/") return pathname;
  if (pathname === base || pathname === base.slice(0, -1)) return pathname;
  if (pathname.indexOf(base) === 0) return pathname;
  if (pathname === "/dsh-remote" || pathname.indexOf("/dsh-remote/") === 0) return pathname;
  if (panelPathPrefix(pathname)) return pathname;
  return base + pathname.slice(1);
}
function rewriteUrlInPlace(url, base) {
  if (!sameOrigin(url)) return false;
  const next = prefixPath(url.pathname, base);
  if (next === url.pathname) return false;
  url.pathname = next;
  return true;
}
function rewriteString(raw, base) {
  if (!raw || SKIP_URL_RE.test(raw)) return raw;
  if (raw.charAt(0) === "/") {
    if (raw.charAt(1) === "/") return raw;
    const cut = raw.search(/[?#]/);
    const path = cut === -1 ? raw : raw.slice(0, cut);
    const tail = cut === -1 ? "" : raw.slice(cut);
    const next = prefixPath(path, base);
    return next === path ? raw : next + tail;
  }
  if (!ABSOLUTE_URL_RE.test(raw)) return raw;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  return rewriteUrlInPlace(url, base) ? url.href : raw;
}
function rewriteUrlValue(input, base) {
  try {
    const copy = new URL(input.href);
    return rewriteUrlInPlace(copy, base) ? copy : input;
  } catch {
    return input;
  }
}
function rewriteRequestValue(input, base) {
  try {
    const next = rewriteString(input.url, base);
    if (next === input.url) return input;
    return new Request(next, input);
  } catch {
    return input;
  }
}
function patchSetAttribute(restores) {
  const proto = window.Element && window.Element.prototype;
  if (!proto || typeof proto.setAttribute !== "function") return;
  const nativeSet = proto.setAttribute;
  if (nativeSet.__bcPathPrefix) return;
  const wrapped = function(name, value) {
    const key = String(name || "").toLowerCase();
    if (ATTR_TAGS[key] && shouldRewriteAttribute(this, key)) value = rewritePanelUrl(value);
    return nativeSet.call(this, name, value);
  };
  wrapped.__bcPathPrefix = true;
  proto.setAttribute = wrapped;
  restores.push(() => {
    if (proto.setAttribute !== wrapped) return;
    try {
      proto.setAttribute = nativeSet;
    } catch {
      try {
        Object.defineProperty(proto, "setAttribute", { value: nativeSet, writable: true, configurable: true });
      } catch {
      }
    }
  });
  const nativeSetNS = proto.setAttributeNS;
  if (typeof nativeSetNS !== "function" || nativeSetNS.__bcPathPrefix) return;
  const wrappedNS = function(ns, name, value) {
    const key = String(name || "").toLowerCase();
    if (ATTR_TAGS[key] && shouldRewriteAttribute(this, key)) value = rewritePanelUrl(value);
    return nativeSetNS.call(this, ns, name, value);
  };
  wrappedNS.__bcPathPrefix = true;
  proto.setAttributeNS = wrappedNS;
  restores.push(() => {
    if (proto.setAttributeNS !== wrappedNS) return;
    try {
      proto.setAttributeNS = nativeSetNS;
    } catch {
      try {
        Object.defineProperty(proto, "setAttributeNS", { value: nativeSetNS, writable: true, configurable: true });
      } catch {
      }
    }
  });
}
function patchAccessor(Ctor, prop, restores) {
  if (!Ctor || !Ctor.prototype) return;
  let owner = Ctor.prototype;
  let desc = null;
  while (owner && owner !== Object.prototype) {
    const d = Object.getOwnPropertyDescriptor(owner, prop);
    if (d) {
      desc = d;
      break;
    }
    owner = Object.getPrototypeOf(owner);
  }
  if (!desc || typeof desc.set !== "function" || desc.set.__bcPathPrefix || desc.configurable === false) return;
  const setter = desc.set;
  const wrapped = function(value) {
    return setter.call(this, rewritePanelUrl(value));
  };
  wrapped.__bcPathPrefix = true;
  Object.defineProperty(owner, prop, Object.assign({}, desc, { set: wrapped }));
  restores.push(() => {
    const cur = Object.getOwnPropertyDescriptor(owner, prop);
    if (cur && cur.set === wrapped) {
      try {
        Object.defineProperty(owner, prop, desc);
      } catch {
      }
    }
  });
}
function patchMethod(target, key, makeWrapper, restores) {
  if (!target) return;
  const original = target[key];
  if (typeof original !== "function" || original.__bcPathPrefix) return;
  const wrapper = makeWrapper(original);
  wrapper.__bcPathPrefix = true;
  target[key] = wrapper;
  restores.push(() => {
    if (target[key] !== wrapper) return;
    try {
      target[key] = original;
    } catch {
      try {
        Object.defineProperty(target, key, { value: original, writable: true, configurable: true });
      } catch {
      }
    }
  });
}
function patchConstructor(name, restores) {
  const Native = window[name];
  if (typeof Native !== "function" || Native.__bcPathPrefix) return;
  const Wrapped = function(url) {
    const args = Array.prototype.slice.call(arguments);
    if (args.length > 0) args[0] = rewritePanelUrl(args[0]);
    return new (Function.prototype.bind.apply(Native, [null].concat(args)))();
  };
  Wrapped.prototype = Native.prototype;
  for (const key of Object.getOwnPropertyNames(Native)) {
    if (key === "prototype" || key === "length" || key === "name" || key === "arguments" || key === "caller") continue;
    try {
      Object.defineProperty(Wrapped, key, Object.getOwnPropertyDescriptor(Native, key));
    } catch {
    }
  }
  Wrapped.__bcPathPrefix = true;
  window[name] = Wrapped;
  restores.push(() => {
    if (window[name] === Wrapped) window[name] = Native;
  });
}
function patchSendBeacon(restores) {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  if (!nav || typeof nav.sendBeacon !== "function" || nav.sendBeacon.__bcPathPrefix) return;
  const nativeBeacon = nav.sendBeacon;
  const wrapped = function(url, data) {
    return nativeBeacon.call(nav, rewritePanelUrl(url), data);
  };
  wrapped.__bcPathPrefix = true;
  nav.sendBeacon = wrapped;
  restores.push(() => {
    if (nav.sendBeacon === wrapped) nav.sendBeacon = nativeBeacon;
  });
}
function scanElement(el) {
  try {
    const attrs = el && el.attributes;
    if (!attrs) return;
    const names = [];
    for (let i = 0; i < attrs.length; i += 1) {
      const name = String(attrs[i] && attrs[i].name || "").toLowerCase();
      if (ATTR_TAGS[name] && names.indexOf(name) === -1) names.push(name);
    }
    for (const name of names) {
      if (!shouldRewriteAttribute(el, name)) continue;
      const before = el.getAttribute(name);
      if (before == null) continue;
      const after = rewritePanelUrl(before);
      if (after !== before) el.setAttribute(name, after);
    }
  } catch {
  }
}
function scanRoot(root) {
  if (!root) return;
  if (root.nodeType === 1) scanElement(root);
  if (typeof root.querySelectorAll !== "function") return;
  try {
    const list = root.querySelectorAll(SCAN_SELECTOR);
    for (let i = 0; i < list.length; i += 1) scanElement(list[i]);
  } catch {
  }
}
function scanDocument() {
  if (typeof document === "undefined" || !document) return;
  scanRoot(document.documentElement || document);
}
function onMutations(records) {
  for (const record of records) {
    const nodes = record && record.addedNodes;
    if (!nodes) continue;
    for (let i = 0; i < nodes.length; i += 1) scanRoot(nodes[i]);
  }
}
function observeRoot(root, observers) {
  if (!root || typeof MutationObserver !== "function") return;
  const observer = new MutationObserver(onMutations);
  observer.observe(root, { childList: true, subtree: true });
  observers.push(observer);
}
function installPathPrefixAdapter() {
  if (typeof window === "undefined") return noop;
  if (installed) return activeCleanup || noop;
  if (window.__bcRemoteUrlV1) {
    try {
      if (window[OWNER_KEY] && window[OWNER_KEY].cleanup) window[OWNER_KEY].cleanup();
    } catch {
    }
    return noop;
  }
  try {
    if (window[OWNER_KEY] && window[OWNER_KEY].cleanup) window[OWNER_KEY].cleanup();
  } catch {
  }
  const base = panelPathPrefix();
  if (!base) return noop;
  const restores = [];
  const observers = [];
  prefix = base;
  try {
    patchSetAttribute(restores);
    for (const name of Object.keys(ELEMENT_URL_PROPS)) {
      const Ctor = window[name];
      if (Ctor) patchAccessor(Ctor, ELEMENT_URL_PROPS[name], restores);
    }
    patchMethod(window, "fetch", (orig) => function(input, init) {
      return orig.call(this, rewritePanelUrl(input), init);
    }, restores);
    patchMethod(
      window.XMLHttpRequest && window.XMLHttpRequest.prototype,
      "open",
      (orig) => function(method, url) {
        const args = Array.prototype.slice.call(arguments);
        if (args.length > 1) args[1] = rewritePanelUrl(args[1]);
        return orig.apply(this, args);
      },
      restores
    );
    patchConstructor("EventSource", restores);
    patchConstructor("WebSocket", restores);
    patchConstructor("Worker", restores);
    patchConstructor("SharedWorker", restores);
    patchSendBeacon(restores);
    patchMethod(window, "open", (orig) => function(url) {
      const args = Array.prototype.slice.call(arguments);
      if (args.length > 0 && (typeof args[0] === "string" || typeof URL !== "undefined" && args[0] instanceof URL)) {
        args[0] = rewritePanelUrl(args[0]);
      }
      return orig.apply(this, args);
    }, restores);
    const elementProto = window.Element && window.Element.prototype;
    if (elementProto && typeof elementProto.attachShadow === "function" && !elementProto.attachShadow.__bcPathPrefix) {
      const nativeAttach = elementProto.attachShadow;
      const wrappedAttach = function(init) {
        const root = nativeAttach.call(this, init);
        try {
          observeRoot(root, observers);
        } catch {
        }
        return root;
      };
      wrappedAttach.__bcPathPrefix = true;
      elementProto.attachShadow = wrappedAttach;
      restores.push(() => {
        if (elementProto.attachShadow === wrappedAttach) elementProto.attachShadow = nativeAttach;
      });
    }
    if (typeof document !== "undefined" && document) {
      observeRoot(document.documentElement || document, observers);
      scanDocument();
      if (document.readyState !== "complete" && typeof document.addEventListener === "function") {
        const onReady = () => {
          scanDocument();
        };
        document.addEventListener("DOMContentLoaded", onReady, { once: true });
        restores.push(() => {
          if (typeof document.removeEventListener === "function") document.removeEventListener("DOMContentLoaded", onReady);
        });
      }
    }
  } catch {
    for (let i = restores.length - 1; i >= 0; i -= 1) {
      try {
        restores[i]();
      } catch {
      }
    }
    for (const observer of observers) {
      try {
        observer.disconnect();
      } catch {
      }
    }
    prefix = "";
    return noop;
  }
  installed = true;
  const owner = { cleanup: null };
  const cleanup = function() {
    if (typeof window !== "undefined" && window[OWNER_KEY] && window[OWNER_KEY] !== owner) return;
    if (!installed) return;
    installed = false;
    prefix = "";
    for (let i = restores.length - 1; i >= 0; i -= 1) {
      try {
        restores[i]();
      } catch {
      }
    }
    for (const observer of observers) {
      try {
        observer.disconnect();
      } catch {
      }
    }
    restores.length = 0;
    observers.length = 0;
    if (activeCleanup === cleanup) activeCleanup = null;
    try {
      if (window[OWNER_KEY] === owner) delete window[OWNER_KEY];
    } catch {
    }
  };
  owner.cleanup = cleanup;
  try {
    window[OWNER_KEY] = owner;
  } catch {
  }
  activeCleanup = cleanup;
  return cleanup;
}

// locale/zh.json
var zh_default = {
  meta: {
    description: "\u628A\u672C\u673A DeepSeek \u52A9\u624B Web \u9762\u677F\u5B89\u5168\u7A7F\u900F\u5230\u624B\u673A\u4E0E\u5916\u7F51, \u4FA7\u8FB9\u680F\u4E00\u952E\u5F00\u542F",
    title: "DSH \u8FDC\u7A0B\u52A9\u624B"
  },
  panel: {
    about: "\u5173\u4E8E",
    aboutAccount: "\u8D26\u53F7\u767B\u5F55",
    aboutAccountLogged: "\u5DF2\u767B\u5F55",
    aboutApp: "App \u4E0B\u8F7D",
    aboutDesc: "\u628A\u672C\u673A DeepSeek \u52A9\u624B Web \u9762\u677F\u5B89\u5168\u7A7F\u900F\u5230\u624B\u673A\u6216\u5916\u7F51\u6D4F\u89C8\u5668,\u968F\u65F6\u968F\u5730\u8FDC\u7A0B\u63A7\u5236\u3002",
    aboutGithub: "GitHub",
    aboutPluginId: "\u63D2\u4EF6 ID:{id}(\u8BA4\u51C6\u5B98\u65B9 ID,\u8C28\u9632\u540C\u540D\u4EFF\u5192)",
    aboutQq: "\u52A0\u5165QQ\u7FA4",
    aboutWebsite: "\u5B98\u7F51",
    appCopyLink: "\u590D\u5236\u914D\u5BF9\u94FE\u63A5",
    appLoading: "\u6B63\u5728\u751F\u6210\u957F\u671F\u914D\u5BF9\u7801\u2026",
    appNoQr: "\u957F\u671F\u914D\u5BF9\u7801\u4E0D\u53EF\u7528",
    appOnceHint: "\u8FD9\u662F\u957F\u671F\u914D\u5BF9\u7801:\u624B\u673A App \u626B\u7801\u540E\u767B\u8BB0\u8BBE\u5907\u5E76\u4FDD\u5B58\u767B\u5F55\u72B6\u6001,\u4E4B\u540E\u6253\u5F00\u514D\u626B\u7801\u76F4\u8FDE\u3002\u82E5\u626B\u300C\u8FDE\u63A5\u300D\u9875\u7684\u4E00\u6B21\u6027\u4E8C\u7EF4\u7801,\u53EA\u4F1A\u83B7\u5F97 1 \u5C0F\u65F6\u4E34\u65F6\u4F1A\u8BDD,\u4E0D\u4F1A\u957F\u671F\u7ED1\u5B9A\u3002",
    appInstHint: "\u672C\u673A\u5B9E\u4F8B\u7AEF\u53E3 {inst}\u3002\u624B\u673A\u82E5\u63D0\u793A\u300C\u4E0D\u662F\u8FD9\u53F0\u7535\u8111\u7684\u914D\u5BF9\u7801\u300D,\u4E0E\u6B64\u5BF9\u7167\u2014\u2014\u540C\u8D26\u53F7\u591A\u95F8\u673A\u526F\u672C\u4F1A\u628A\u626B\u7801\u8BF7\u6C42\u8DEF\u7531\u5230\u522B\u7684\u5B9E\u4F8B\u3002",
    appQrAlt: "\u624B\u673A App \u957F\u671F\u914D\u5BF9\u4E8C\u7EF4\u7801",
    appReady: "\u957F\u671F\u914D\u5BF9\u7801\u5DF2\u751F\u6210",
    appRefresh: "\u5237\u65B0\u914D\u5BF9\u7801",
    appSubtitle: "\u624B\u673A App \u626B\u4E00\u6B21,\u4E4B\u540E\u6253\u5F00\u514D\u626B\u7801\u76F4\u8FDE",
    banAdd: "\u6DFB\u52A0",
    banAddConfirm: "\u62C9\u9ED1",
    banAddFail: "\u6DFB\u52A0\u5931\u8D25",
    banAddInvalid: "IP \u683C\u5F0F\u4E0D\u6B63\u786E",
    banAddOk: "\u5DF2\u62C9\u9ED1 {ip}",
    banAddPh: "\u8F93\u5165\u8981\u62C9\u9ED1\u7684 IP",
    banAddReason: "\u624B\u52A8\u6DFB\u52A0",
    banCancel: "\u53D6\u6D88",
    banEmpty: "\u6682\u65E0\u88AB\u5C01\u7981\u7684 IP \u5730\u5740\u3002\u5728\u8BBE\u5907\u5217\u8868\u70B9\u201C\u62C9\u9ED1\u201D\u53EF\u6DFB\u52A0\u3002",
    banTitle: "IP \u9ED1\u540D\u5355",
    bannedOk: "\u5DF2\u62C9\u9ED1 {n}",
    banBusy: "\u62C9\u9ED1\u4E2D\u2026",
    banOneConfirm: "\u786E\u8BA4\u62C9\u9ED1\uFF1F",
    banUnban: "\u89E3\u7981",
    banUnbanFail: "\u89E3\u7981\u5931\u8D25",
    banUnbanOk: "\u5DF2\u89E3\u7981 {ip}",
    banWarnDesc: "\u5C01\u7981\u7684\u662F IP,\u540C\u4E00\u7F51\u7EDC\u4E0B\u7684\u5176\u4ED6\u8BBE\u5907\u4E5F\u4F1A\u88AB\u6321\u4F4F\u3002",
    cancel: "\u53D6\u6D88",
    close: "\u5173\u95ED",
    config: "\u914D\u7F6E",
    configAcctCopied: "\u5DF2\u590D\u5236",
    configAcctCopy: "\u590D\u5236\u94FE\u63A5",
    configAcctLoadFail: "\u5B98\u65B9\u670D\u52A1\u5668\u6682\u65F6\u4E0D\u53EF\u8FBE,\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002",
    configAcctLoggedIn: "\u5DF2\u767B\u5F55",
    configAcctLoggedOut: "\u5DF2\u9000\u51FA(\u96A7\u9053\u5C06\u65AD\u5F00,\u91CD\u65B0\u767B\u5F55\u53EF\u6062\u590D)",
    configAcctLoggingOut: "\u9000\u51FA\u4E2D\u2026",
    configAcctLogout: "\u9000\u51FA\u767B\u5F55",
    configAcctOauthBtn: "\u767B\u5F55 / \u6CE8\u518C\u5B98\u65B9\u8D26\u53F7",
    configAcctOauthCancel: "\u53D6\u6D88",
    configAcctOauthDone: "\u6388\u6743\u6210\u529F,\u6B63\u5728\u5E94\u7528\u8D26\u53F7\u4E0E\u4E13\u5C5E\u7AEF\u53E3\u2026",
    configAcctOauthExpired: "\u6388\u6743\u5DF2\u8FC7\u671F,\u8BF7\u91CD\u65B0\u53D1\u8D77\u3002",
    configAcctOauthFail: "\u6388\u6743\u5931\u8D25:",
    configAcctOauthHint: "\u5C06\u6253\u5F00\u6D4F\u89C8\u5668\u8DF3\u8F6C\u5B98\u7F51,\u5728\u7F51\u9875\u5B8C\u6210\u767B\u5F55/\u6CE8\u518C\u540E\u81EA\u52A8\u56DE\u8C03",
    configAcctOauthNetwork: "\u5B98\u65B9\u670D\u52A1\u5668\u6682\u65F6\u4E0D\u53EF\u8FBE,\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002",
    configAcctOauthOpenAgain: "\u91CD\u65B0\u6253\u5F00\u6388\u6743\u9875",
    configAcctOauthOpenBrowser: "\u5DF2\u6253\u5F00\u6D4F\u89C8\u5668:\u8BF7\u5728\u5B98\u7F51\u9875\u9762\u767B\u5F55\u8D26\u53F7\u5E76\u70B9\u300C\u786E\u8BA4\u6388\u6743\u300D\u3002\u82E5\u672A\u81EA\u52A8\u6253\u5F00,\u8BF7\u70B9\u4E0B\u65B9\u6309\u94AE\u91CD\u8BD5\u3002",
    configAcctOauthOpenFail: "\u81EA\u52A8\u6253\u5F00\u6D4F\u89C8\u5668\u5931\u8D25:\u8BF7\u70B9\u4E0B\u65B9\u94FE\u63A5\u624B\u52A8\u6253\u5F00\u6388\u6743\u9875\u3002",
    configAcctOauthOpening: "\u6B63\u5728\u6253\u5F00\u6D4F\u89C8\u5668\u2026",
    configAcctOauthWait: "\u7B49\u5F85\u6388\u6743\u2026",
    configAcctPort: "\u4E13\u5C5E\u7AEF\u53E3",
    configAcctRestartFail: "\u767B\u5F55\u6210\u529F,\u4F46\u96A7\u9053\u91CD\u542F\u5931\u8D25:\u8BF7\u70B9\u300C\u5F00\u59CB\u63A7\u5236\u300D\u624B\u52A8\u542F\u52A8\u3002",
    configAcctTitle: "\u5B98\u65B9\u8D26\u53F7",
    configHost: "\u670D\u52A1\u5668\u5730\u5740 (host)",
    configHostPh: "\u4F8B\u5982 frps.example.com",
    configHostRequired: "\u8BF7\u586B\u5199\u670D\u52A1\u5668\u5730\u5740",
    configLoadFailed: "\u8BFB\u53D6\u7EBF\u8DEF\u914D\u7F6E\u5931\u8D25\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u914D\u7F6E\u3002",
    configInvalidPort: "\u8BF7\u8F93\u5165 1 \u5230 65535 \u7684\u6574\u6570\u3002\u8FDC\u7A0B\u7AEF\u53E3\u53EF\u4EE5\u7559\u7A7A\uFF0C\u4F46\u4E0D\u80FD\u4E0E frps \u7AEF\u53E3\u76F8\u540C\u3002",
    configOfficial: "\u5B98\u65B9\u670D\u52A1\u5668",
    configOfficialHint: "\u6CE8\u518C / \u767B\u5F55\u5B98\u65B9\u8D26\u53F7,\u5F00\u7BB1\u5373\u7528",
    configOfficialNote: "\u4F7F\u7528\u5B98\u65B9\u670D\u52A1\u5668:\u767B\u5F55(\u6216\u6CE8\u518C)\u8D26\u53F7\u540E\u81EA\u52A8\u5206\u914D\u4E13\u5C5E\u5165\u53E3,\u65E0\u9700\u624B\u5DE5\u586B\u5199\u4EFB\u4F55\u670D\u52A1\u5668\u4FE1\u606F\u3002",
    configPort: "frps \u7AEF\u53E3",
    configRemotePort: "\u8FDC\u7A0B\u7AEF\u53E3 (\u53EF\u9009)",
    configSelfhost: "\u81EA\u5EFA\u670D\u52A1\u5668",
    configSelfhostHint: "\u4F7F\u7528\u4F60\u81EA\u5DF1\u7684 frps \u670D\u52A1\u5668",
    configSubtitle: "\u9009\u62E9\u8FDE\u63A5\u5B98\u65B9\u670D\u52A1\u5668\u6216\u4F60\u81EA\u5DF1\u7684 frps \u670D\u52A1\u5668",
    configToken: "FRP token",
    configTokenKeep: "\u5DF2\u4FDD\u5B58(\u7559\u7A7A\u4FDD\u6301\u4E0D\u53D8)",
    configTokenNote: "Token \u4EC5\u4FDD\u5B58\u5728\u672C\u673A browserctl_secrets.json(\u5DF2\u88AB gitignore \u6392\u9664,\u4E0D\u4F1A\u63D0\u4EA4\u6216\u4E0A\u4F20)\u3002",
    configTokenPh: "\u8F93\u5165 frps \u8BA4\u8BC1 token",
    copied: "\u5DF2\u590D\u5236",
    copyLink: "\u590D\u5236\u94FE\u63A5",
    copySecret: "\u590D\u5236\u5BC6\u94A5",
    devCardMeta: "\u8C01\u5728\u8FDE / \u8FDE\u8FC7 / \u5C01\u4E86 / \u7ED1\u4E86",
    devCardTitle: "\u8BBE\u5907\u4E0E\u8BBF\u95EE",
    devConnTimes: "\u5DF2\u8FDE {n} \u6B21",
    devSecBanned: "\u5DF2\u5C01\u7981 IP",
    devSecHistory: "\u5386\u53F2 \xB7 \u805A\u5408",
    devSecOnlineN: "\u5728\u7EBF \xB7 {n} \u53F0",
    devSecPaired: "\u5DF2\u914D\u5BF9\u624B\u673A",
    devTotalOnline: "\u7D2F\u8BA1 {d}",
    devUnknown: "\u672A\u77E5\u8BBE\u5907",
    deviceKick: "\u8E22\u4E0B\u7EBF",
    devicesOnline: "\u5728\u7EBF {n} \u53F0",
    dupBadge: "\u91CD\u590D {n} \u6761",
    durDay: "{n} \u5929",
    durDayHour: "{d} \u5929 {h} \u5C0F\u65F6",
    durHour: "{n} \u5C0F\u65F6",
    durHourMin: "{h} \u5C0F\u65F6 {m} \u5206\u949F",
    durLess1Min: "\u4E0D\u5230 1 \u5206\u949F",
    durMin: "{n} \u5206\u949F",
    durSec: "{n} \u79D2",
    githubRepo: "GitHub \u4ED3\u5E93",
    guideQrAlt: "\u5B98\u65B9 App \u4E0B\u8F7D\u9875\u4E8C\u7EF4\u7801",
    guideSkip: "\u6211\u5DF2\u88C5\u597D App,\u76F4\u63A5\u51FA\u7801",
    guideStep1: "\u7535\u8111\u7AEF\u5DF2\u5C31\u7EEA:\u4F60\u73B0\u5728\u770B\u5230\u7684\u5C31\u662F\u5B98\u65B9\u63D2\u4EF6\u9762\u677F v{v}\u3002",
    guideStep2: "\u7528\u624B\u673A\u300C\u7CFB\u7EDF\u76F8\u673A\u300D\u626B\u53F3\u4FA7\u4E8C\u7EF4\u7801,\u6253\u5F00\u5B98\u7F51\u4E0B\u8F7D\u9875\u5B89\u88C5\u5B98\u65B9 App DshRemote;\u5E94\u7528\u5546\u5E97\u4E0E\u4E0B\u8F7D\u7AD9\u7684\u540C\u540D\u5E94\u7528\u4E0D\u662F\u6211\u4EEC\u7684\u3002",
    guideStep3: "\u88C5\u597D\u540E\u70B9\u4E0B\u9762\u6309\u94AE,\u7528 App \u626B\u672C\u9875\u914D\u5BF9\u7801\u5B8C\u6210\u8FDE\u63A5\u3002",
    guideTitle: "\u7B2C\u4E00\u6B21\u4F7F\u7528\uFF1F\u5148\u88C5\u5B98\u65B9 App",
    histByDevice: "\u6309\u8BBE\u5907",
    histCount: "\u5171 {n} \u53F0",
    histEmpty: "\u6682\u65E0\u5386\u53F2\u8BBE\u5907",
    hostEnvEmpty: "\u5BBF\u4E3B\u73AF\u5883\u672A\u8BC6\u522B",
    hostEnvLine: "\u5BBF\u4E3B\u73AF\u5883\uFF1A{host}\u3000\xB7\u3000DSH\uFF1A{dsh}",
    kickAllConfirm: "\u786E\u8BA4\u5168\u90E8\u8E22\u4E0B\u7EBF\uFF1F",
    kickBusy: "\u8E22\u51FA\u4E2D\u2026",
    kickFail: "\u8E22\u51FA\u5931\u8D25",
    kickOneConfirm: "\u786E\u8BA4\u8E22\u51FA\uFF1F",
    kickWarnDesc: "\u5C06\u65AD\u5F00\u8BE5\u8BBE\u5907,\u9700\u8981\u91CD\u65B0\u626B\u7801\u6216\u8F93\u52A8\u6001\u7801\u3002",
    kickedAll: "\u5168\u90E8\u8E22\u4E0B\u7EBF\u6210\u529F",
    kickedOne: "\u5DF2\u8E22\u51FA\u8BBE\u5907",
    kindApp: "App",
    kindWeb: "\u7F51\u9875",
    lastSeenOnline: "{d}\u5728\u7EBF",
    netError: "\u7F51\u7EDC\u9519\u8BEF",
    onlineFor: "\u5728\u7EBF {d}",
    elevateHint: "\u82E5\u5931\u8D25\u539F\u56E0\u662F\u6740\u8F6F\u62E6\u4E86 frpc.exe \u6216\u88AB\u6743\u9650\u6321\u4F4F,\u70B9\u4E0B\u9762\u6309\u94AE\u7528\u7BA1\u7406\u5458\u6743\u9650\u91CD\u8BD5(Windows \u4F1A\u5F39 UAC \u786E\u8BA4\u6846)\u3002",
    elevateStart: "\u4EE5\u7BA1\u7406\u5458\u8EAB\u4EFD\u542F\u52A8",
    elevateStop: "\u4EE5\u7BA1\u7406\u5458\u8EAB\u4EFD\u505C\u6B62",
    elevateStopHint: "\u505C\u6B62\u6CA1\u751F\u6548:\u8FD9\u5957\u8FDB\u7A0B\u53EF\u80FD\u4EE5\u7BA1\u7406\u5458\u8EAB\u4EFD\u5728\u8DD1,\u666E\u901A\u6743\u9650\u6740\u4E0D\u6389\u3002",
    elevateStartTimeout: "\u7B49\u5F85 45 \u79D2\u540E\u4ECD\u672A\u786E\u8BA4\u8FDE\u63A5\u5C31\u7EEA\uFF0C\u8BF7\u5237\u65B0\u72B6\u6001\u6216\u67E5\u770B\u542F\u52A8\u65E5\u5FD7\u3002",
    elevateStopTimeout: "\u672A\u80FD\u786E\u8BA4\u95F8\u673A\u5DF2\u7ECF\u505C\u6B62\uFF0C\u8BF7\u5237\u65B0\u72B6\u6001\u540E\u518D\u8BD5\u3002",
    elevating: "\u7B49\u5F85\u63D0\u6743\u786E\u8BA4\u2026",
    avFix: "\u4FEE\u590D\u6740\u8F6F\u62E6\u622A(\u9700\u7BA1\u7406\u5458)",
    avFixing: "\u6B63\u5728\u4FEE\u590D\u6740\u8F6F\u62E6\u622A\u2026",
    avFixHint: "\u542F\u52A8\u5931\u8D25\u50CF\u662F\u88AB\u6740\u8F6F\u62E6\u4E86(Defender/\u7BA1\u5BB6\u4F1A\u628A frpc.exe \u5224\u4E3A PUA \u5E76\u62D2\u7EDD\u6267\u884C)\u3002\u70B9\u4E0B\u9762\u6309\u94AE:\u4F1A\u5F39 UAC,\u4EE5\u7BA1\u7406\u5458\u8EAB\u4EFD\u89E3\u9664\u6587\u4EF6\u9501\u5B9A\u3001\u7ED9\u672C\u76EE\u5F55\u52A0\u6392\u9664\u9879\u5E76\u9A8C\u8BC1 frpc.exe,\u5B8C\u6210\u540E\u81EA\u52A8\u91CD\u5EFA\u96A7\u9053\u3002",
    settingsTitle: "\u8BBE\u7F6E",
    settingsGeneral: "\u901A\u7528\u914D\u7F6E",
    settingsAboutSec: "\u5173\u4E8E\u4E0E\u66F4\u65B0",
    settingsLegalSec: "\u534F\u8BAE\u4E0E\u9690\u79C1",
    settingsCfgRow: "\u670D\u52A1\u5668\u4E0E\u8FDE\u63A5\u6A21\u5F0F",
    legalAck: "\u6211\u77E5\u9053\u4E86",
    legalMeta: "\u751F\u6548 {d} \xB7 \u7248\u672C {v}",
    legalPrivacy: "\u9690\u79C1\u653F\u7B56",
    legalTerms: "\u7528\u6237\u534F\u8BAE",
    linkCopied: "\u5DF2\u590D\u5236",
    linkCopy: "\u590D\u5236\u94FE\u63A5",
    linkNote: "\u626B\u7801\u7ED1\u5B9A\u7684\u8BBE\u5907\u4F1A\u51FA\u73B0\u5728\u300C\u8BBE\u5907\u300D\u9875\u7B7E\u300C\u5DF2\u914D\u5BF9\u624B\u673A\u300D\u5206\u533A,\u53EF\u968F\u65F6\u89E3\u9664;\u914D\u5BF9\u7801\u522B\u622A\u56FE\u53D1\u7ED9\u522B\u4EBA\u3002",
    linkOpenSite: "\u6253\u5F00\u5B98\u7F51",
    linkStep1: "\u624B\u673A\u6D4F\u89C8\u5668\u6253\u5F00\u4E0A\u9762\u7684\u5B98\u7F51\u5730\u5740(\u53EF\u767B\u5F55\u8D26\u53F7\u770B\u8BBE\u5907\u4E0E\u65F6\u957F;\u8FD9\u4E2A\u5165\u53E3\u957F\u671F\u4E0D\u53D8,\u7AEF\u53E3\u600E\u4E48\u53D8\u90FD\u4E0D\u53D7\u5F71\u54CD)",
    linkStep2: "\u7535\u8111\u7AEF\u5207\u5230\u672C\u9762\u677F\u7684\u300C\u8FDE\u63A5\u300D\u9875\u7B7E,\u5206\u6BB5\u5207\u5230\u300C\u957F\u671F\u7801\u300D\u51FA\u793A\u914D\u5BF9\u7801(\u626B\u5B8C\u4F1A\u81EA\u52A8\u6362\u65B0\u7801)",
    linkStep3: "\u7528 iPhone \u76F8\u673A\u626B\u8FD9\u4E2A\u7801(\u522B\u7528\u5FAE\u4FE1\u626B):\u6D4F\u89C8\u5668\u6253\u5F00\u5373\u81EA\u52A8\u767B\u8BB0\u8BBE\u5907\u5E76\u7ED1\u5B9A,30 \u5929\u514D\u9A8C\u8BC1\u76F4\u8FBE\u9762\u677F",
    linkStep4: "\u5728\u9762\u677F\u9875\u9762\u70B9\u6D4F\u89C8\u5668\u300C\u5206\u4EAB \u2192 \u6DFB\u52A0\u5230\u4E3B\u5C4F\u5E55\u300D,\u628A\u5165\u53E3\u6C38\u4E45\u4FDD\u5B58;\u514D\u9A8C\u8BC1\u671F\u8FC7\u540E\u518D\u626B\u4E00\u6B21\u7801\u5373\u53EF\u6062\u590D",
    linkStepsTitle: "\u7ED1\u5B9A\u6B65\u9AA4",
    linkSubtitle: "\u6CA1\u6709 App \u7684\u8BBE\u5907(iPhone / iPad)\u7528\u300C\u957F\u671F\u914D\u5BF9\u7801\u300D\u7ED1\u5B9A\u7F51\u9875\u7248:\u626B\u4E00\u6B21\u7801\u767B\u8BB0\u8BBE\u5907,30 \u5929\u514D\u9A8C\u8BC1,\u518D\u300C\u6DFB\u52A0\u5230\u4E3B\u5C4F\u5E55\u300D\u5F53 App \u7528,\u4E0D\u518D\u9700\u8981 PWA \u5F15\u5BFC\u94FE\u63A5\u3002",
    linkTitle: "iOS / \u65E0 App \u8BBE\u5907",
    linkWebTag: "\u7F51\u9875\u7ED1\u5B9A",
    logEmpty: "\u6682\u65E0\u65E5\u5FD7\u3002\u8BBE\u5907\u9A8C\u8BC1\u3001\u8E22\u4E0B\u7EBF\u30012FA \u5F00\u5173\u90FD\u4F1A\u8BB0\u5F55\u5728\u8FD9\u91CC\u3002",
    logCount: "{n} \u6761",
    logNone: "\u6682\u65E0",
    logTabAll: "\u5168\u90E8",
    logTabBan: "\u9ED1\u540D\u5355",
    logTabKick: "\u8E22\u51FA",
    logTabLogin: "\u767B\u5F55",
    logTabPair: "\u914D\u5BF9",
    logTabSettings: "\u8BBE\u7F6E",
    logTabSys: "\u7CFB\u7EDF",
    logTabTotp: "2FA",
    logTabUnsigned: "\u65E0\u7B7E\u540D",
    logTitle: "\u8FD0\u884C\u65E5\u5FD7",
    loginBtn: "\u767B\u5F55",
    loginEmail: "\u90AE\u7BB1",
    loginLoggingIn: "\u767B\u5F55\u4E2D\u2026",
    loginOfficialAccount: "\u767B\u5F55\u5B98\u65B9\u8D26\u53F7",
    loginOr: "\u6216",
    loginPassword: "\u5BC6\u7801",
    loginPwdTitle: "\u8D26\u53F7\u5BC6\u7801\u767B\u5F55",
    loginRequired: "\u9700\u8981\u5148\u767B\u5F55",
    loginRequiredDesc: "\u4F7F\u7528\u5B98\u65B9\u670D\u52A1\u5668\u9700\u8981\u5148\u767B\u5F55\u8D26\u53F7,\u767B\u5F55\u540E\u624D\u4F1A\u5206\u914D\u4E13\u5C5E\u5165\u53E3\u3002\u70B9\u51FB\u4E0B\u65B9\u6309\u94AE\u524D\u5F80\u767B\u5F55\u3002",
    msgBack: "\u8FD4\u56DE\u5217\u8868",
    msgCenter: "\u901A\u77E5\u4E2D\u5FC3",
    msgEmptyFeed: "\u6682\u65E0\u7535\u8111\u63A8\u9001;\u7535\u8111\u7AEF\u5F00\u542F\u63A8\u9001\u540E,\u5386\u53F2\u901A\u77E5\u4F1A\u6C47\u603B\u5728\u8FD9\u91CC\u3002",
    msgEmptyMine: "\u6682\u65E0\u6D88\u606F",
    msgEmptyOfficial: "\u6682\u65E0\u516C\u544A",
    msgGuestHint: "\u5F53\u524D\u663E\u793A\u5168\u5458\u516C\u544A;\u767B\u5F55\u5B98\u65B9\u8D26\u53F7\u540E\u53EF\u63A5\u6536\u53D1\u7ED9\u4F60\u7684\u5B9A\u5411\u6D88\u606F\u3002",
    msgLoadFail: "\u901A\u77E5\u52A0\u8F7D\u5931\u8D25",
    msgNoTitle: "(\u65E0\u6807\u9898)",
    msgOfficial: "\u5B98\u65B9\u516C\u544A",
    msgOpenLink: "\u67E5\u770B\u94FE\u63A5",
    msgPersonal: "\u53D1\u7ED9\u6211\u7684",
    msgStyleEvent: "\u6D3B\u52A8",
    msgStyleUpdate: "\u7248\u672C\u66F4\u65B0",
    msgStyleWarning: "\u5B89\u5168\u63D0\u9192",
    msgTabFeed: "\u7535\u8111\u63A8\u9001",
    msgActionFail: "\u64CD\u4F5C\u5931\u8D25",
    msgMarkAllRead: "\u5168\u90E8\u5DF2\u8BFB",
    msgMarkingRead: "\u6B63\u5728\u6807\u8BB0\u2026",
    msgNoUnread: "\u6682\u65E0\u672A\u8BFB\u6D88\u606F",
    msgOnlyUnread: "\u53EA\u770B\u672A\u8BFB",
    msgShowAll: "\u663E\u793A\u5168\u90E8",
    healthTitle: "\u8FDE\u63A5\u4F53\u68C0",
    healthSub: "\u9010\u8DF3\u68C0\u67E5\u672C\u673A\u63D2\u4EF6\u3001\u95F8\u673A\u3001\u96A7\u9053\u3001DSH \u548C\u5B98\u65B9\u8D26\u53F7\uFF1B\u53EA\u8BFB\u68C0\u6D4B\uFF0C\u4E0D\u6539\u8BBE\u7F6E\u3002",
    healthOverallOk: "\u94FE\u8DEF\u6B63\u5E38",
    healthOverallWarn: "\u90E8\u5206\u9879\u76EE\u9700\u6CE8\u610F",
    healthOverallFail: "\u53D1\u73B0\u8FDE\u63A5\u95EE\u9898",
    healthRunning: "\u4F53\u68C0\u4E2D\u2026",
    healthRun: "\u91CD\u65B0\u4F53\u68C0",
    healthCopy: "\u590D\u5236\u8BCA\u65AD",
    healthCopied: "\u8BCA\u65AD\u5DF2\u590D\u5236",
    healthCopyFail: "\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5",
    healthOpenConnect: "\u53BB\u8FDE\u63A5\u9875\u5904\u7406",
    healthStateOk: "\u6B63\u5E38",
    healthStateWarn: "\u6CE8\u610F",
    healthStateFail: "\u5F02\u5E38",
    healthCheckHost: "DSH \u5BBF\u4E3B / \u63D2\u4EF6",
    healthCheckGate: "\u672C\u673A\u95F8\u673A",
    healthCheckTunnel: "\u96A7\u9053 / frpc",
    healthCheckDsh: "\u95F8\u673A \u2192 DSH",
    healthCheckAccount: "\u5B98\u65B9\u670D\u52A1\u5668 / \u8D26\u53F7",
    healthCheckStartup: "\u542F\u52A8\u8BCA\u65AD",
    healthHostDetail: "\u63D2\u4EF6 v{v}\uFF0C\u672C\u673A\u63A5\u53E3\u6B63\u5E38",
    healthHostFail: "\u8BFB\u4E0D\u5230\u63D2\u4EF6\u72B6\u6001\u63A5\u53E3",
    healthGateDetail: "PID {pid} \xB7 \u5728\u7EBF\u4F1A\u8BDD {sessions}",
    healthGateWarn: "\u7AEF\u53E3\u53EF\u8FBE\uFF0C\u4F46\u95F8\u673A\u5065\u5EB7\u63A5\u53E3\u672A\u901A\u8FC7",
    healthGateFail: "\u672C\u673A\u95F8\u673A\u672A\u8FD0\u884C\u6216\u4E0D\u53EF\u8FBE",
    healthTunnelDetail: "\u8FDC\u7A0B\u7AEF\u53E3 {port}",
    healthTunnelPending: "\u96A7\u9053\u6B63\u5728\u542F\u52A8\u6216\u81EA\u6108\uFF0C\u8BF7\u7A0D\u5019",
    healthTunnelFail: "\u96A7\u9053\u672A\u5C31\u7EEA",
    healthDshDetail: "\u95F8\u673A\u5DF2\u8BC6\u522B DSH \u7AEF\u53E3",
    healthDshFail: "\u95F8\u673A\u672A\u8BC6\u522B\u5230 DSH \u7AEF\u53E3",
    healthDshUnknown: "\u9065\u6D4B\u6682\u4E0D\u53EF\u7528\uFF0C\u65E0\u6CD5\u5224\u65AD\u95F8\u673A\u2192DSH",
    healthAccountLogged: "\u5B98\u65B9\u670D\u52A1\u5668\u53EF\u8FBE\uFF0C\u5DF2\u767B\u5F55",
    healthAccountGuest: "\u5B98\u65B9\u670D\u52A1\u5668\u53EF\u8FBE\uFF0C\u4F46\u8D26\u53F7\u672A\u767B\u5F55\u6216\u767B\u5F55\u5DF2\u8FC7\u671F",
    healthAccountFail: "\u5B98\u65B9\u670D\u52A1\u5668\u4E0D\u53EF\u8FBE",
    noDevicesHint: "\u624B\u673A\u626B\u7801\u6253\u5F00\u9762\u677F\u5E76\u901A\u8FC7\u52A8\u6001\u7801\u9A8C\u8BC1\u540E,\u8BBE\u5907\u4F1A\u663E\u793A\u5728\u8FD9\u91CC;\u672C\u673A\u76F4\u5F00\u7684\u9762\u677F\u4E0D\u8BA1\u5165\u3002",
    noOnlineDevices: "\u5F53\u524D\u6CA1\u6709\u8BBE\u5907\u5728\u7EBF",
    officialAppDownload: "\u53BB\u5B98\u7F51\u4E0B\u8F7D",
    officialAppNotice: "\u4EC5\u652F\u6301\u5B98\u7F51\u4E0B\u8F7D\u7684\u5B98\u65B9 App\u300CDshRemote\u300D(com.dsh.remote);\u5E94\u7528\u5546\u5E97\u4E0E\u4E0B\u8F7D\u7AD9\u7684\u540C\u540D\u5E94\u7528\u4E0E\u672C\u63D2\u4EF6\u65E0\u5173\u3002",
    openFailed: "\u6253\u5F00\u9762\u677F\u5931\u8D25",
    openPanel: "\u6253\u5F00\u9762\u677F",
    opening: "\u6B63\u5728\u6253\u5F00\u2026",
    pairedEmpty: "\u8FD8\u6CA1\u6709\u624B\u673A\u901A\u8FC7\u626B\u7801\u914D\u5BF9",
    pairedLongTag: "\u957F\u671F\u514D\u626B\u7801",
    pairedTitle: "\u5DF2\u914D\u5BF9\u7684\u624B\u673A",
    pairedUnpair: "\u89E3\u9664\u914D\u5BF9",
    pairedUnpairFail: "\u89E3\u9664\u5931\u8D25",
    pairedUnpaired: "\u5DF2\u89E3\u9664\u8BE5\u8BBE\u5907\u914D\u5BF9",
    pairedUnpairing: "\u89E3\u9664\u4E2D\u2026",
    pairedWebNote: "\u53E6\u6709 {n} \u4E2A\u7F51\u9875\u767B\u5F55\u4F1A\u8BDD\uFF08\u6D4F\u89C8\u5668\u6253\u5F00\uFF0C\u672A\u957F\u671F\u7ED1\u5B9A\uFF09\uFF0C\u5728\u4E0A\u65B9\u300C\u5728\u7EBF / \u5386\u53F2\u300D\u5206\u533A\u67E5\u770B\u6216\u8E22\u51FA",
    pairAppTempNote: "\u624B\u673A App \u626B\u6B64\u7801\u53EA\u83B7\u5F97 1 \u5C0F\u65F6\u4E34\u65F6\u4F1A\u8BDD,\u4E0D\u4F1A\u957F\u671F\u7ED1\u5B9A;\u8981\u957F\u671F\u514D\u626B\u7801\u8BF7\u5207\u5230\u4E0A\u9762\u7684\u300C\u957F\u671F\u7801\u300D\u3002",
    pairLongIncomplete: "\u914D\u5BF9\u7801\u54CD\u5E94\u4E0D\u5B8C\u6574",
    pairSegLong: "\u957F\u671F\u7801",
    pairSegTemp: "\u4E34\u65F6\u7801",
    pairExpired: '\u914D\u5BF9\u5DF2\u8FC7\u671F,\u70B9"\u5237\u65B0\u4E8C\u7EF4\u7801"\u91CD\u65B0\u751F\u6210',
    qrGateDown: "\u672C\u673A\u95F8\u673A\u672A\u8FDE\u63A5\uFF0C\u8FDE\u63A5\u6062\u590D\u540E\u624D\u80FD\u626B\u7801\u914D\u5BF9\u3002",
    pairLeft: "\u5269\u4F59",
    pairOnce: "\u4E00\u6B21\u6027\u914D\u5BF9\u94FE\u63A5",
    pairStatic: "\u5F15\u5BFC\u94FE\u63A5(24 \u5C0F\u65F6\u6709\u6548)",
    pairUses: "\u5269\u4F59\u6B21\u6570",
    pairFetchFailed: "\u672A\u80FD\u83B7\u53D6\u914D\u5BF9\u7801\uFF0C\u8BF7\u68C0\u67E5\u8FDE\u63A5\u540E\u5237\u65B0\u4E8C\u7EF4\u7801\u3002",
    checkingAccount: "\u6B63\u5728\u786E\u8BA4\u8D26\u53F7\u72B6\u6001\u2026",
    stopUnknown: "\u65E0\u6CD5\u786E\u8BA4\u505C\u6B62\u7ED3\u679C\uFF0C\u8BF7\u5237\u65B0\u72B6\u6001\u540E\u518D\u8BD5\u3002",
    refreshStatus: "\u5237\u65B0\u72B6\u6001",
    pairUsesLabel: "\u626B\u7801\u6B21\u6570",
    pairUsesOne: "1 \u6B21(\u626B\u5B8C\u6362\u7801)",
    pairUsesTimes: "\u6B21",
    pluginUpdDesc: "\u5F53\u524D\u7248\u672C v{cur},\u5B98\u7F51\u5DF2\u53D1\u5E03 v{v}\u3002\u66F4\u65B0\u540E\u53EF\u83B7\u5F97\u6700\u65B0\u4FEE\u590D\u4E0E\u65B0\u529F\u80FD\u3002",
    pluginUpdTitle: "\u53D1\u73B0\u63D2\u4EF6\u65B0\u7248\u672C v{v}",
    apTitle: "\u516C\u544A",
    apLater: "\u7A0D\u540E\u518D\u8BF4",
    apAck: "\u77E5\u9053\u4E86",
    apAckFail: "\u786E\u8BA4\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5",
    apAckFailNet: "\u786E\u8BA4\u5931\u8D25\uFF1A\u7F51\u7EDC\u5F02\u5E38\uFF0C\u8BF7\u91CD\u8BD5",
    apViewLink: "\u67E5\u770B\u94FE\u63A5",
    forceUpdTitle: "\u63D2\u4EF6\u7248\u672C\u8FC7\u4F4E\uFF0C\u9700\u8981\u66F4\u65B0",
    forceUpdDesc: "\u5F53\u524D\u63D2\u4EF6 v{cur} \u5DF2\u4F4E\u4E8E\u6700\u4F4E\u652F\u6301\u7EBF\uFF08{min}\uFF09\u3002\u4E3A\u4FDD\u969C\u8FDE\u63A5\u5B89\u5168\u4E0E\u529F\u80FD\u5B8C\u6574\uFF0C\u8BF7\u66F4\u65B0\u5230\u6700\u65B0\u7248\u540E\u518D\u4F7F\u7528\uFF1B\u6B64\u7A97\u53E3\u5728\u66F4\u65B0\u5B8C\u6210\u524D\u4E0D\u4F1A\u5173\u95ED\u3002",
    forceUpdCopy: "\u5B89\u88C5\u547D\u4EE4\uFF08\u5305\u5B89\u88C5\u5F62\u6001\u5728\u7EC8\u7AEF\u6267\u884C\uFF09",
    pushComposerHint: "\u53D1\u9001\u540E,\u624B\u673A App \u4E0E\u672C\u673A\u901A\u77E5\u4E2D\u5FC3\u90FD\u4F1A\u5F39\u51FA\u8FD9\u6761\u6D88\u606F",
    pushComposerTitle: "\u53D1\u9001\u6D88\u606F",
    pushDesc: "\u628A\u8BBE\u5907\u8FDE\u5165\u3001\u88AB\u8E22\u3001\u9ED1\u540D\u5355\u30012FA\u3001\u914D\u5BF9\u7B49\u5B89\u5168\u4E8B\u4EF6,\u4EE5\u53CA\u7CFB\u7EDF\u6D88\u606F\u5B9E\u65F6\u63A8\u9001\u5230\u4F60\u7684\u624B\u673A\u3002",
    pushEmpty: "\u6682\u65E0\u63A8\u9001\u3002\u5F00\u542F\u63A8\u9001\u540E,\u5B89\u5168\u4E8B\u4EF6\u4F1A\u663E\u793A\u5728\u8FD9\u91CC\u3002",
    pushEnabledHint: "\u603B\u5F00\u5173:\u5F00\u542F\u540E\u624B\u673A\u53EF\u6536\u5230\u672C\u673A\u9762\u677F\u7684\u63A8\u9001\u6D88\u606F",
    pushEnabledLabel: "\u63A5\u6536\u624B\u673A\u63A8\u9001",
    pushGroupOfficial: "\u5B98\u65B9\u6D88\u606F",
    pushGroupSecurity: "\u5B89\u5168\u52A8\u6001",
    pushKindBan: "\u9ED1\u540D\u5355",
    pushKindDev: "\u8BBE\u5907",
    pushKindJoin: "\u8BBE\u5907\u8FDE\u5165",
    pushKindKick: "\u8E22\u4E0B\u7EBF",
    pushKindMsg: "\u6D88\u606F",
    pushKindPair: "\u914D\u5BF9",
    pushKindTest: "\u6D4B\u8BD5",
    pushKindTotp: "2FA",
    pushKindVerify: "\u9A8C\u8BC1",
    pushMsgBodyLabel: "\u5185\u5BB9",
    pushManualFold: "\u624B\u52A8\u53D1\u9001 / \u6D4B\u8BD5",
    pushMsgBodyPh: "\u8F93\u5165\u8981\u63A8\u9001\u7684\u6D88\u606F\u2026",
    pushMsgTitleLabel: "\u6807\u9898(\u53EF\u9009)",
    pushMsgTitlePh: "\u4E0D\u586B\u5219\u53EA\u663E\u793A\u6D88\u606F\u5185\u5BB9",
    pushOff: "\u672A\u5F00\u542F",
    pushOn: "\u5DF2\u5F00\u542F",
    pushPollFailed: "\u8BFB\u53D6\u63A8\u9001\u914D\u7F6E\u5931\u8D25",
    pushRecent: "\u6700\u8FD1\u63A8\u9001",
    pushRefresh: "\u5237\u65B0",
    pushRefreshing: "\u5237\u65B0\u4E2D\u2026",
    pushSaveFailed: "\u8BBE\u7F6E\u4FDD\u5B58\u5931\u8D25",
    pushSend: "\u53D1\u9001",
    pushSendFail: "\u6D88\u606F\u53D1\u9001\u5931\u8D25",
    pushSendOff: "\u63A8\u9001\u5F00\u5173\u672A\u5F00\u542F,\u6D88\u606F\u672A\u53D1\u51FA",
    pushSendOk: "\u6D88\u606F\u5DF2\u63A8\u9001",
    pushSending: "\u53D1\u9001\u4E2D\u2026",
    pushSystemHint: "\u8BBE\u5907\u8FDE\u5165 / \u88AB\u8E22 / \u9ED1\u540D\u5355 / 2FA / \u914D\u5BF9",
    pushSystemLabel: "\u7CFB\u7EDF\u5B89\u5168\u4E8B\u4EF6",
    pushTest: "\u53D1\u9001\u6D4B\u8BD5\u63A8\u9001",
    pushTestBody: "\u8FD9\u662F\u4E00\u6761\u6765\u81EA DSH \u8FDC\u7A0B\u52A9\u624B\u7684\u6D4B\u8BD5\u63A8\u9001\u6D88\u606F",
    pushTestFail: "\u6D4B\u8BD5\u63A8\u9001\u53D1\u9001\u5931\u8D25",
    pushTestOk: "\u6D4B\u8BD5\u63A8\u9001\u5DF2\u53D1\u9001",
    pushTestTitle: "\u6D4B\u8BD5\u63A8\u9001",
    pushTesting: "\u53D1\u9001\u4E2D\u2026",
    pushTitle: "\u6D88\u606F\u63A8\u9001",
    qrAlt: "\u914D\u5BF9\u4E8C\u7EF4\u7801",
    refresh: "\u5237\u65B0\u4E8C\u7EF4\u7801",
    save: "\u4FDD\u5B58",
    saved: "\u5DF2\u4FDD\u5B58",
    saving: "\u4FDD\u5B58\u4E2D\u2026",
    cnCurrent: "\u5F53\u524D\u751F\u6548:{n}",
    cnFail: "\u64CD\u4F5C\u5931\u8D25(\u95F8\u673A\u672A\u8FD0\u884C?)",
    cnHint: "\u51FA\u7801\u7ED9\u624B\u673A\u626B\u7801\u65F6\u4F1A\u5E26\u4E0A\u8FD9\u4E2A\u540D\u5B57,App \u8BBE\u5907\u5217\u8868\u663E\u793A\u5B83;\u7559\u7A7A\u5219\u7528 Windows \u7535\u8111\u540D\u3002\u5DF2\u914D\u5BF9\u7684\u7535\u8111\u5728 App \u91CC\u6253\u5F00\u4E00\u6B21\u300C\u72B6\u6001\u300D\u9762\u677F\u4E5F\u4F1A\u81EA\u52A8\u8DDF\u4E0A\u65B0\u540D\u5B57\u3002",
    cnPlaceholder: "\u7559\u7A7A = \u4F7F\u7528 Windows \u7535\u8111\u540D",
    cnSave: "\u4FDD\u5B58",
    cnSaved: "\u5DF2\u4FDD\u5B58",
    cnSaving: "\u4FDD\u5B58\u4E2D\u2026",
    cnTitle: "\u7535\u8111\u540D",
    sdCurrent: "\u5F53\u524D {n} \u5929",
    sdDay1: "1 \u5929",
    sdDay30: "30 \u5929",
    sdDay7: "7 \u5929",
    sdHint: "\u65B0\u8BBE\u5907\u9A8C\u8BC1\u901A\u8FC7\u540E,\u514D\u91CD\u590D\u9A8C\u8BC1\u7684\u6709\u6548\u671F\u3002\u53EA\u5F71\u54CD\u4E4B\u540E\u65B0\u7B7E\u53D1\u7684\u4F1A\u8BDD;\u8981\u7ACB\u5373\u8BA9\u5168\u90E8\u8BBE\u5907\u91CD\u65B0\u9A8C\u8BC1,\u7528 2FA \u9875\u7684\u300C\u5168\u90E8\u8E22\u4E0B\u7EBF\u300D\u3002",
    sdLoadFail: "\u8BFB\u53D6\u5931\u8D25(\u95F8\u673A\u672A\u8FD0\u884C?)",
    sdLoading: "\u2026",
    sdSaveFail: "\u4FDD\u5B58\u5931\u8D25",
    sdTitle: "\u4F1A\u8BDD\u6709\u6548\u671F",
    sigAdvanced: "\u9AD8\u7EA7",
    sigAdvancedHint: "\u91CD\u542F\u95F8\u673A\u7B49\u8FD0\u7EF4\u64CD\u4F5C",
    sigCleared: "\u5DF2\u6E05\u9664:{s} \u53F0\u5728\u7EBF\u4F1A\u8BDD\u3001{d} \u53F0\u8BBE\u5907\u5BC6\u94A5\u3001{g} \u4E2A\u672A\u7528\u914D\u5BF9\u7801",
    sigClearedRecords: "\u3001{n} \u6761\u8BBE\u5907\u8BB0\u5F55",
    sigClearing: "\u6B63\u5728\u6E05\u9664\u2026",
    sigDevsHint: "\u67E5\u770B / \u505C\u6B62\u6388\u6743",
    sigHealthBad: "\u95F8\u673A\u672A\u54CD\u5E94(\u96A7\u9053/\u8FDB\u7A0B\u53EF\u80FD\u5DF2\u505C)",
    sigHealthOk: "\u95F8\u673A\u8FD0\u884C\u4E2D \xB7 \u5F3A\u5236\u7B7E\u540D{e} \xB7 \u5DF2\u6388\u6743 {n} \u53F0 \xB7 \u5728\u7EBF {s} \u53F0",
    sigHealthOff: "\u672A\u5F00\u542F",
    sigHealthOn: "\u5DF2\u751F\u6548",
    sigOnlineTag: "\xB7 \u5728\u7EBF",
    sigRestart: "\u91CD\u542F\u95F8\u673A",
    sigRestarting: "\u91CD\u542F\u4E2D\u2026",
    sigRevokeAll: "\u6E05\u9664\u6240\u6709\u6388\u6743",
    sigRevokeAllDo: "\u786E\u8BA4\u6E05\u9664",
    sigRevokeAllText: "\u5C06\u64A4\u9500\u3010\u6240\u6709\u8BBE\u5907\u3011\u7684\u767B\u5F55\u4F1A\u8BDD\u4E0E\u7B7E\u540D\u5BC6\u94A5,\u4F5C\u5E9F\u672A\u4F7F\u7528\u7684\u914D\u5BF9\u7801,\u5E76\u6E05\u7A7A\u5168\u90E8\u8BBE\u5907\u8BB0\u5F55\u3002\u4E4B\u540E\u6BCF\u53F0\u624B\u673A/\u6D4F\u89C8\u5668\u90FD\u5FC5\u987B\u91CD\u65B0\u626B\u7801,\u786E\u5B9A\u7EE7\u7EED?",
    sigUnnamed: "(\u672A\u547D\u540D)",
    sigCancel: "\u53D6\u6D88",
    sigConfirm: "\u518D\u786E\u8BA4\u4E00\u6B21:\u6240\u6709\u5E38\u7528\u8BBE\u5907\u90FD\u5DF2\u5347\u7EA7\u5230 v1.0.55+ \u5E76\u5B8C\u6210\u5BC6\u94A5\u7ED1\u5B9A?\u5F00\u542F\u8BEF\u4F24\u81EA\u5DF1\u65F6,\u56DE\u6765\u8FD9\u91CC\u5173\u6389\u5373\u53EF(\u7ACB\u5373\u751F\u6548)\u3002",
    sigCounts: "\u8BBE\u5907 {d} \xB7 \u6301\u5BC6\u94A5 {k} \xB7 \u6301\u516C\u94A5 {p}",
    sigDedupe: "\u4E00\u952E\u53BB\u91CD({n})",
    sigDedupeDone: "\u5DF2\u5220\u9664 {n} \u53F0\u91CD\u590D\u6863\u6848",
    sigDedupeHint: "\u91CD\u590D\u65E7\u6863 {n} \u53F0:\u5220\u9664\u591A\u4F59\u65E7\u6863(\u5E76\u505C\u6B62\u5176\u6388\u6743),\u6BCF\u53F0\u53EA\u4FDD\u7559\u6700\u65B0/\u5DF2\u6388\u6743\u7684\u4E00\u6761;\u540C\u673A\u6362\u7F51\u540E\u540C\u540D\u4E0D\u540C IP \u7684\u5DF2\u89E3\u9664\u6388\u6743\u65E7\u6863\u4E5F\u7B97\u91CD\u590D",
    sigDedupePart: "\u5DF2\u5220\u9664 {ok}/{n} \u53F0,\u5176\u4F59\u53EA\u505C\u6B62\u6388\u6743(\u5220\u6863\u9700\u65B0\u7248\u95F8\u673A+\u672C\u673A\u9762\u677F)",
    sigDedupeYes: "\u786E\u8BA4\u53BB\u91CD",
    sigDevs: "\u8BBE\u5907\u51ED\u8BC1",
    sigFail: "\u5207\u6362\u5931\u8D25(\u9700 DSH \u91CD\u542F\u540E\u751F\u6548\u7684 host \u8DEF\u7531\u672A\u5C31\u7EEA?)",
    sigFail2: "\u64CD\u4F5C\u5931\u8D25",
    sigForceYes: "\u4ECD\u8981\u5F00\u542F\uFF08\u6211\u5DF2\u786E\u8BA4\u98CE\u9669\uFF09",
    sigHasKeyB: "\u5BC6\u94A5",
    sigHasPub: "\u516C\u94A5",
    sigHint: "\u5224\u636E:\u8FD0\u884C\u65E5\u5FD7\u91CC\u300C\u5BBD\u5BB9\u671F:\u65E0\u7B7E\u540D\u8BF7\u6C42\u300D\u4E0D\u518D\u51FA\u73B0(\u4E8B\u4EF6 60s \u8282\u6D41,\u5173\u6389\u624B\u673A\u6D4F\u89C8\u5668\u540E\u53F0\u5237\u65B0\u518D\u7B49\u51E0\u5206\u949F\u518D\u770B)\u3002",
    sigLoading: "\u2026",
    sigNoKey: "\u65E0\u5BC6\u94A5",
    sigOff: "\u5BBD\u5BB9\u671F",
    sigOn: "\u5F3A\u5236",
    sigRdCanOn: "\u53EF\u5F00\u542F",
    sigRdLock: "\u6D3B\u8DC3\u8BBE\u5907 {w}/{t} \u5DF2\u7ED1\u516C\u94A5\uFF0C\u8FD8\u5DEE {n} \u53F0\uFF1B\u6B64\u65F6\u5F00\u542F\u4F1A\u628A\u672A\u7ED1\u8BBE\u5907\u5168\u90E8\u62E6\u5728\u5F15\u5BFC\u9875\u3002",
    sigRdNotReady: "\u672A\u5C31\u7EEA(\u6709\u8BBE\u5907\u672A\u7ED1\u5BC6\u94A5)",
    sigRdReady: "\u5C31\u7EEA",
    sigRdTitle: "\u5C31\u7EEA\u5EA6",
    sigRevoke: "\u505C\u6B62\u6388\u6743",
    sigRevoked: "\u5DF2\u505C\u6B62\u6388\u6743,\u8BE5\u8BBE\u5907\u9700\u91CD\u65B0\u914D\u5BF9\u6216\u8F93\u52A8\u6001\u7801",
    sigRevokedBadge: "\u5DF2\u89E3\u9664\u6388\u6743",
    sigRevokedKeep: "\u5DF2\u505C\u6B62\u6388\u6743,\u8BE5\u8BBE\u5907\u9700\u91CD\u65B0\u914D\u5BF9\u6216\u8F93\u52A8\u6001\u7801(\u8BB0\u5F55\u4FDD\u7559:\u5220\u9664\u6863\u6848\u9700\u672C\u673A\u7BA1\u7406\u5458\u9762\u677F)",
    sigRevokedPurged: "\u5DF2\u89E3\u9664\u6388\u6743,\u8BBE\u5907\u8BB0\u5F55\u5DF2\u5220\u9664",
    sigRevoking: "\u505C\u6B62\u4E2D\u2026",
    sigSwitchHint: "\u5F00\u542F\u540E,\u65E0\u6709\u6548\u8BBE\u5907\u7B7E\u540D\u7684\u8BF7\u6C42\u4E00\u5F8B 401+\u5F15\u5BFC\u9875;\u6301 30 \u5929\u4F1A\u8BDD\u4F46\u672A\u7ED1\u5BC6\u94A5\u7684\u8BBE\u5907\u4F1A\u88AB\u62D2\u3002",
    sigSwitchLabel: "\u5F00\u542F\u5F3A\u5236\u6821\u9A8C",
    sigTitle: "\u5F3A\u5236\u8BBE\u5907\u7B7E\u540D",
    sigYes: "\u786E\u8BA4\u5F00\u542F",
    starAsk: "\u5982\u679C\u4F60\u89C9\u5F97\u672C\u9879\u76EE\u6709\u6240\u5E2E\u52A9\uFF0C\u4E00\u9897 Star\uFF0C\u4FBF\u662F\u5BF9\u5F00\u53D1\u8005\u6700\u597D\u7684\u8BA4\u53EF\uFF01",
    starAskClose: "\u5173\u95ED\u8FD9\u6761\u6D88\u606F",
    startCtl: "\u5F00\u59CB\u63A7\u5236",
    startFailed: "\u542F\u52A8\u5931\u8D25:",
    startTimeout: "\u672C\u673A\u95F8\u673A(127.0.0.1:3080)\u5728 100 \u79D2\u5185\u6CA1\u6709\u5C31\u7EEA\u3002\n\u8BF7\u67E5\u770B kit \u76EE\u5F55\u4E0B\u7684 browserctl_start.log \u4E0E browserctl_fwd.log;\n\u6700\u5E38\u89C1\u539F\u56E0\u662F\u5B89\u5168\u8F6F\u4EF6\u62E6\u622A frpc.exe(\u8BE6\u89C1 INSTALL.md \u5E38\u89C1\u95EE\u9898\u7B2C 1 \u6761)\u3002",
    startTimeoutShort: "\u672C\u673A\u95F8\u673A(127.0.0.1:3080)\u5728 100 \u79D2\u5185\u6CA1\u6709\u5C31\u7EEA,\u8BF7\u67E5\u770B kit \u76EE\u5F55\u4E0B\u7684\u65E5\u5FD7\u6587\u4EF6\u3002",
    starting: "\u6B63\u5728\u542F\u52A8\u96A7\u9053\u2026",
    statusLoading: "\u6B63\u5728\u751F\u6210\u4E8C\u7EF4\u7801\u2026",
    statusNoSecret: "\u5F53\u524D\u672A\u8FDE\u63A5",
    statusChecking: "\u6B63\u5728\u68C0\u67E5\u8FDE\u63A5\u72B6\u6001\u2026",
    statusUnknown: "\u6682\u65F6\u65E0\u6CD5\u786E\u8BA4\u8FDE\u63A5\u72B6\u6001\uFF0C\u8BF7\u7A0D\u540E\u5237\u65B0\u3002",
    statusReady: "\u96A7\u9053\u5DF2\u5C31\u7EEA",
    statusTunnelBuilding: "\u96A7\u9053\u6B63\u5728\u5EFA\u7ACB,\u51E0\u79D2\u540E\u81EA\u52A8\u51FA\u4E8C\u7EF4\u7801(\u65E0\u9700\u518D\u70B9\u300C\u5F00\u59CB\u63A7\u5236\u300D)",
    statusTunnelStarting: "\u96A7\u9053\u6B63\u5728\u5EFA\u7ACB,\u8BF7\u7A0D\u5019\u51E0\u79D2\u540E\u5237\u65B0\u4E8C\u7EF4\u7801",
    statusTunnelStartingNow: "\u6B63\u5728\u5EFA\u7ACB\u8FDE\u63A5\uFF0C\u8FDE\u901A\u540E\u4F1A\u81EA\u52A8\u663E\u793A\u914D\u5BF9\u7801\u3002",
    statusTunnelStuck: "\u96A7\u9053\u672A\u80FD\u81EA\u52A8\u5EFA\u7ACB,\u9700\u8981\u624B\u52A8\u4FEE\u590D\u2014\u2014\u8BF7\u70B9\u300C\u91CD\u5EFA\u96A7\u9053\u300D",
    tunnelRebuild: "\u91CD\u5EFA\u96A7\u9053",
    tunnelRebuilding: "\u6B63\u5728\u91CD\u5EFA\u96A7\u9053\u2026",
    stopCtl: "\u505C\u6B62\u63A7\u5236",
    stopCtlConfirm: "\u786E\u8BA4\u505C\u6B62\uFF1F",
    stopCtlWarn: "\u505C\u6B62\u540E\u516C\u7F51\u94FE\u63A5\u7ACB\u5373\u5931\u6548,\u6B63\u5728\u8FDE\u63A5\u7684\u8BBE\u5907\u90FD\u4F1A\u65AD\u5F00\u3002",
    stopping: "\u6B63\u5728\u505C\u6B62\u2026",
    subtitle: "\u624B\u673A\u626B\u7801\u6216\u590D\u5236\u94FE\u63A5,\u76F4\u63A5\u6253\u5F00\u672C\u673A\u52A9\u624B\u9762\u677F",
    sysFail: "\u8BFB\u53D6\u5931\u8D25(\u95F8\u673A\u672A\u8FD0\u884C?)",
    sysFree: "\u4F59",
    sysHint: "\u6570\u636E\u6765\u81EA\u672C\u673A\u95F8\u673A,\u7EA6 10 \u79D2\u7F13\u5B58\u3002",
    sysMem: "\u5185\u5B58",
    sysTitle: "\u4E3B\u673A\u72B6\u6001",
    tab: "DSH \u8FDC\u7A0B\u52A9\u624B",
    tabConnect: "\u8FDE\u63A5",
    tabDevices: "\u8BBE\u5907",
    tabLog: "\u6392\u969C",
    tabPush: "\u63A8\u9001",
    tabSecurity: "\u5B89\u5168",
    ticketCopyContent: "\u590D\u5236\u65E5\u5FD7\u5185\u5BB9",
    ticketCopyContentDesc: "\u628A\u5DF2\u6253\u7801\u7684\u5168\u6587\u590D\u5236\u5230\u526A\u8D34\u677F\uFF0C\u53EF\u76F4\u63A5\u7C98\u8D34\u7ED9\u522B\u4EBA\u3002",
    ticketCopyFail: "\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u6253\u5F00\u5BFC\u51FA\u7684 txt \u624B\u52A8\u590D\u5236\u3002",
    ticketCopyOk: "\u65E5\u5FD7\u5185\u5BB9\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F",
    ticketCopyPath: "\u590D\u5236\u8DEF\u5F84",
    ticketCopyPathOk: "\u8DEF\u5F84\u5DF2\u590D\u5236",
    ticketDestTitle: "\u5BFC\u51FA\u53BB\u5411",
    ticketExportAgain: "\u91CD\u65B0\u5BFC\u51FA",
    ticketExportDo: "\u751F\u6210\u5E76\u5BFC\u51FA\u8BCA\u65AD\u65E5\u5FD7",
    ticketExportDone: "\u5DF2\u5BFC\u51FA\u5230\uFF1A",
    ticketExportHostOld: "\u63D2\u4EF6\u5BBF\u4E3B\u8FD8\u662F\u65E7\u7248\u672C\uFF08\u65B0\u529F\u80FD\u8981\u5B8C\u5168\u91CD\u542F DSH \u624D\u751F\u6548\uFF09\u3002\u8BF7\u5F7B\u5E95\u9000\u51FA DSH \u518D\u91CD\u65B0\u6253\u5F00\uFF0C\u7136\u540E\u91CD\u8BD5\u3002",
    ticketExportNote: "\u65E5\u5FD7\u53EA\u5728\u672C\u673A\u751F\u6210\u3001\u4E0D\u4F1A\u81EA\u52A8\u4E0A\u4F20\uFF1B\u4F55\u65F6\u4E0A\u4F20\u3001\u4E0A\u4F20\u54EA\u4E00\u7248\u5B8C\u5168\u7531\u4F60\u5728\u7F51\u9875\u7AEF\u51B3\u5B9A\u3002",
    ticketExportSubtitle: "\u5BFC\u51FA\u672C\u673A\u8BCA\u65AD\u65E5\u5FD7\uFF08\u81EA\u52A8\u6253\u7801\uFF09\uFF0C\u7136\u540E\u9009\u62E9\u65E5\u5FD7\u53BB\u5411\u3002",
    ticketExporting: "\u6B63\u5728\u5BFC\u51FA\u2026",
    ticketLoading: "\u52A0\u8F7D\u4E2D\u2026",
    ticketNoContent: "\u65E5\u5FD7\u8FD8\u6CA1\u751F\u6210\uFF0C\u8BF7\u5148\u300C\u751F\u6210\u5E76\u5BFC\u51FA\u8BCA\u65AD\u65E5\u5FD7\u300D\u3002",
    ticketOpenFolder: "\u6253\u5F00\u6240\u5728\u6587\u4EF6\u5939",
    ticketOpenWeb: "\u6253\u5F00\u7F51\u9875\u7248\u5DE5\u5355",
    ticketOpenWebDesc: "\u63A8\u8350\uFF1A\u767B\u5F55\u540E\u5728\u7F51\u9875\u7AEF\u63D0\u4EA4\u5DE5\u5355\uFF0C\u5E76\u628A\u8FD9\u4EFD txt \u4F5C\u4E3A\u300C\u8FD0\u884C\u65E5\u5FD7\u300D\u4E0A\u4F20\u3002",
    ticketOpening: "\u6B63\u5728\u6253\u5F00\u2026",
    ticketSaveGo: "\u4FDD\u5B58\u5230\u8FD9\u91CC",
    ticketSaveOk: "\u5DF2\u53E6\u5B58\u5230\uFF1A",
    ticketSaveOther: "\u5B58\u5230\u5176\u4ED6\u6587\u4EF6\u5939",
    ticketSaveOtherDesc: "\u628A\u8FD9\u4EFD\u65E5\u5FD7\u518D\u5B58\u4E00\u4EFD\u5230\u4F60\u9009\u7684\u6587\u4EF6\u5939\u3002",
    ticketSavePathPh: "\u7C98\u8D34\u6587\u4EF6\u5939\u5B8C\u6574\u8DEF\u5F84\uFF0C\u5982 C:\\Users\\\u4F60\\Documents",
    ticketSaving: "\u6B63\u5728\u4FDD\u5B58\u2026",
    tickets: "\u5DE5\u5355\u53CD\u9988",
    ticketMineTitle: "\u6211\u7684\u5DE5\u5355",
    ticketMineHint: "\u53EA\u8BFB\uFF1A\u5F53\u524D\u5B98\u65B9\u8D26\u53F7\u7684\u5DE5\u5355\u4E0E\u6700\u8FD1\u56DE\u590D",
    ticketMineRefresh: "\u5237\u65B0",
    ticketMineLoginHint: "\u767B\u5F55\u5B98\u65B9\u8D26\u53F7\u540E\u53EF\u5728\u8FD9\u91CC\u67E5\u770B\u5DE5\u5355\u8FDB\u5EA6\uFF1B\u4E5F\u53EF\u4EE5\u6253\u5F00\u7F51\u9875\u7248\u5DE5\u5355\u3002",
    ticketMineTimeline: "\u56DE\u590D\u65F6\u95F4\u7EBF",
    ticketMineBack: "\u8FD4\u56DE\u6211\u7684\u5DE5\u5355",
    ticketMineAttachments: "\u9644\u4EF6",
    ticketMineUnreadOnly: "\u53EA\u770B\u672A\u8BFB\u56DE\u590D",
    ticketMineNoUnread: "\u6CA1\u6709\u672A\u8BFB\u56DE\u590D",
    ticketMineEmpty: "\u8FD8\u6CA1\u6709\u5DE5\u5355",
    ticketMineUnread: "\u672A\u8BFB\u56DE\u590D",
    ticketMineMore: "\u52A0\u8F7D\u66F4\u591A",
    ticketRoleAdmin: "\u7BA1\u7406\u5458",
    ticketRoleMe: "\u6211",
    totpAppHint: "\u624B\u673A\u7AEF\u9700\u8981\u5B89\u88C5\u9A8C\u8BC1\u5668 App \u751F\u6210\u52A8\u6001\u7801,\u63A8\u8350\u5FAE\u8F6F\u5B98\u65B9 Microsoft Authenticator:",
    totpAppLink: "\u5FAE\u8F6F\u5B98\u7F51\u4E0B\u8F7D",
    totpBind: "2FA \u7ED1\u5B9A\u4E8C\u7EF4\u7801",
    totpDisable: "\u7981\u7528 2FA",
    totpDisableConfirm: "\u786E\u8BA4\u5173\u95ED 2FA\uFF1F",
    totpDisableWarn: "\u5173\u95ED\u540E\u65B0\u8BBE\u5907\u65E0\u9700\u52A8\u6001\u7801\u5373\u53EF\u901A\u8FC7\u914D\u5BF9\u9A8C\u8BC1\uFF08\u5DF2\u4FE1\u4EFB\u8BBE\u5907\u4E0D\u53D7\u5F71\u54CD\uFF09\u3002\u786E\u5B9A\u8981\u5173\u95ED\u5417\uFF1F",
    totpEnable: "\u542F\u7528 2FA",
    totpHintShort: "\u5F00\u542F\u540E,\u624B\u673A\u6253\u5F00\u9762\u677F\u9700\u5148\u8F93\u5165\u9A8C\u8BC1\u5668 6 \u4F4D\u52A8\u6001\u7801;\u8FDE\u9519 5 \u6B21\u51BB\u7ED3 15 \u5206\u949F\u3002",
    totpKick: "\u5168\u90E8\u8E22\u4E0B\u7EBF",
    totpOff: "\u672A\u542F\u7528",
    totpOn: "\u5DF2\u542F\u7528",
    totpReset: "\u91CD\u7F6E\u5BC6\u94A5",
    totpSecretLabel: "\u5BC6\u94A5(\u624B\u52A8\u8F93\u5165\u7528)",
    totpTitle: "\u4E24\u6B65\u9A8C\u8BC1 (2FA)",
    totpRecoveryTitle: "2FA \u4E00\u6B21\u6027\u6062\u590D\u7801",
    totpRecoveryOnce: "\u4EC5\u663E\u793A\u8FD9\u4E00\u6B21\uFF0C\u8BF7\u73B0\u5728\u6284\u5199\u6216\u4FDD\u5B58\u5230\u79BB\u7EBF\u4F4D\u7F6E\u3002\u6BCF\u4E2A\u6062\u590D\u7801\u53EA\u80FD\u4F7F\u7528\u4E00\u6B21\uFF1B\u5173\u95ED\u6216\u91CD\u7F6E 2FA \u540E\u5168\u90E8\u5931\u6548\uFF0C\u91CD\u7F6E 2FA \u4F1A\u751F\u6210\u65B0\u7684\u4E00\u7EC4\u3002",
    totpRecoveryRemaining: "\u4E00\u6B21\u6027\u6062\u590D\u7801\u5269\u4F59 {n}/{total} \u4E2A",
    totpRecoveryCopy: "\u590D\u5236\u5168\u90E8\u6062\u590D\u7801",
    totpRecoveryCopied: "\u6062\u590D\u7801\u5DF2\u590D\u5236",
    totpRecoverySaved: "\u6211\u5DF2\u4FDD\u5B58\uFF0C\u5173\u95ED",
    updateApplyBtn: "\u4E00\u952E\u66F4\u65B0\u5230 v{v}",
    updateApplyDone: "\u5DF2\u66F4\u65B0\u5230 v{v}\uFF0C\u91CD\u542F DSH \u540E\u751F\u6548",
    updateApplyTip: "\u81EA\u52A8\u4E0B\u8F7D\u5B98\u65B9 zip \u8986\u76D6\u5F53\u524D\u63D2\u4EF6\u76EE\u5F55\uFF08\u4F1A\u5148\u505C\u6B62\u96A7\u9053\uFF09\uFF0C\u91CD\u542F DSH \u5373\u5B8C\u6210\u66F4\u65B0\uFF1B\u4EC5\u9002\u7528\u4E8E\u89E3\u538B\u76EE\u5F55\u5B89\u88C5",
    updateApplying: "\u6B63\u5728\u66F4\u65B0\uFF08\u4E0B\u8F7D\u5E76\u8986\u76D6\uFF0C\u52FF\u5173\u95ED\u9762\u677F\uFF09\u2026",
    updPhaseStop: "\u6B63\u5728\u505C\u96A7\u9053\u2026",
    updPhaseDownload: "\u6B63\u5728\u4E0B\u8F7D\u66F4\u65B0\u5305\u2026",
    updPhaseVerify: "\u6B63\u5728\u89E3\u5305\u6821\u9A8C\u2026",
    updPhaseCopy: "\u6B63\u5728\u8986\u76D6\u6587\u4EF6\u2026",
    updPhaseValidate: "\u6B63\u5728\u6821\u9A8C\u5B89\u88C5\u5305\u2026",
    updateCheck: "\u68C0\u67E5\u66F4\u65B0",
    updateChecking: "\u68C0\u67E5\u4E2D\u2026",
    updateCur: "\u5F53\u524D\u7248\u672C",
    updateDownload: "\u4E0B\u8F7D\u65B0\u7248\u672C",
    updateDownloadTip: "\u5728\u6D4F\u89C8\u5668\u6253\u5F00\u5B98\u65B9 zip \u76F4\u94FE\u624B\u52A8\u4E0B\u8F7D\uFF08\u7EA6 6.4 MB\uFF0C\u8D70\u5B98\u7F51\u670D\u52A1\u5668\uFF09\uFF1B\u4E00\u952E\u66F4\u65B0\u5931\u8D25\u65F6\u7684\u5907\u7528\u65B9\u5F0F",
    updateFailed: "\u66F4\u65B0\u68C0\u67E5\u5931\u8D25",
    updateFound: "\u53D1\u73B0\u65B0\u7248\u672C v{v}",
    updateGuideLocal: "\u66F4\u65B0\u65B9\u6CD5\uFF1A\u4E0B\u8F7D\u65B0 zip \u89E3\u538B\u540E\u8986\u76D6\u63D2\u4EF6\u76EE\u5F55\uFF08{dir}\uFF09\uFF0C\u91CD\u542F DSH \u751F\u6548\uFF1B\u82E5\u8986\u76D6\u540E\u96A7\u9053\u8D77\u4E0D\u6765\uFF0C\u5148\u53CC\u51FB\u76EE\u5F55\u91CC\u7684 fix-antivirus.bat \u89E3\u9664\u6740\u8F6F\u62E6\u622A",
    updateGuidePackage: "\u66F4\u65B0\u65B9\u6CD5\uFF1A\u547D\u4EE4\u884C\u6267\u884C {cmd}\uFF0C\u91CD\u542F DSH \u751F\u6548",
    updateGuideProfileHint: "\u82E5\u547D\u4EE4\u62A5\u9519\u7F3A\u5C11 --profile\uFF0C\u8BF7\u5728\u672B\u5C3E\u8865\u4E0A --profile <profile \u540D>\uFF08\u684C\u9762\u7248\u56FA\u5B9A\u4E3A desktop\uFF09",
    updateGuideTestNote: "\uFF08\u66F4\u65B0\u4F1A\u8986\u76D6\u5F53\u524D\u5B89\u88C5\u76EE\u5F55\uFF0C\u91CD\u542F DSH \u751F\u6548\uFF09",
    updateIgnore: "\u5FFD\u7565\u6B64\u7248\u672C",
    updateIgnoreTip: "\u672C\u7248\u672C\u4E0D\u518D\u63D0\u9192\uFF1B\u5B98\u7F51\u53D1\u5E03\u66F4\u65B0\u7248\u672C\u540E\u4F1A\u91CD\u65B0\u63D0\u793A",
    updateImportBtn: "\u5BFC\u5165\u66F4\u65B0\u5305",
    updateImportDone: "\u5DF2\u5BFC\u5165 v{v}\uFF0C\u91CD\u542F DSH \u540E\u751F\u6548",
    updateImportLabel: "\u65E0\u6CD5\u5728\u7EBF\u66F4\u65B0\uFF1F\u53EF\u5BFC\u5165\u5DF2\u4E0B\u8F7D\u7684\u63D2\u4EF6\u5305",
    restartGateTitle: "\u66F4\u65B0\u5DF2\u5199\u5165\uFF0C\u91CD\u542F\u751F\u6548",
    restartGateBody: "\u63D2\u4EF6\u6587\u4EF6\u5DF2\u66F4\u65B0\u5230 v{cv}\uFF0C\u4F46\u5F53\u524D\u8FD0\u884C\u7684\u63D2\u4EF6\u540E\u53F0\uFF08host \u534A\uFF09\u8FD8\u662F {hv}\u3002\u91CD\u542F DeepSeek \u540E\u81EA\u52A8\u751F\u6548\uFF0C\u65E0\u9700\u91CD\u65B0\u5B89\u88C5\u3002",
    restartGateHostOld: "\u8F83\u65E9\u7248\u672C\uFF08\u672A\u4E0A\u62A5\u7248\u672C\u53F7\uFF09",
    restartGateHint: "\u66F4\u65B0\u671F\u95F4\u96A7\u9053\u4F1A\u6682\u505C\uFF1B\u66F4\u65B0\u5B8C\u6210\u540E\u4F1A\u7528\u65B0\u7248\u672C\u81EA\u52A8\u91CD\u5EFA\uFF08\u65E7\u7248\u672C\u6267\u884C\u66F4\u65B0\u65F6\u9700\u771F\u6B63\u91CD\u542F DSH \u624D\u4F1A\u89E6\u53D1\u8FD9\u4E00\u6B65\uFF09\u3002",
    restartGateOldHostHint: "\u5F53\u524D\u63D2\u4EF6\u540E\u53F0\u6CA1\u6709\u70ED\u91CD\u8F7D\u80FD\u529B\uFF0C\u4E5F\u6CA1\u6709\u91CD\u542F DSH \u7684\u63A5\u53E3\uFF1A\u5173\u7A97\u53E3\u53EA\u662F\u6536\u8FDB\u7CFB\u7EDF\u6258\u76D8\u3002\u8BF7\u4ECE\u6258\u76D8\u56FE\u6807\u53F3\u952E\u9000\u51FA DSH\uFF0C\u518D\u91CD\u65B0\u6253\u5F00\u3002",
    restartGateNotRestarted: "\u68C0\u6D4B\u5230 DSH \u8FDB\u7A0B\u6CA1\u6709\u53D8\u5316\uFF1A\u5173\u7A97\u53E3\u53EA\u662F\u6536\u8FDB\u6258\u76D8\uFF0C\u5E76\u6CA1\u6709\u771F\u6B63\u9000\u51FA\u3002\u8BF7\u4ECE\u7CFB\u7EDF\u6258\u76D8\u53F3\u952E\u9000\u51FA DSH\uFF0C\u518D\u91CD\u65B0\u6253\u5F00\u3002",
    restartGateLater: "\u7A0D\u540E\u518D\u8BF4",
    restartGateRecheck: "\u6211\u5DF2\u91CD\u542F\uFF0C\u91CD\u65B0\u68C0\u67E5",
    updateImportNotZip: "\u6240\u9009\u6587\u4EF6\u4E0D\u662F .zip \u5B89\u88C5\u5305",
    updateImportTip: "\u9009\u62E9\u4ECE\u5B98\u7F51\u6216 GitHub \u4E0B\u8F7D\u7684 dsh-remote-plugin-x.y.z.zip\uFF0C\u81EA\u52A8\u6821\u9A8C\u7248\u672C\u4E0E\u5173\u952E\u6587\u4EF6\u540E\u8986\u76D6\u5B89\u88C5\uFF08\u4F1A\u5148\u505C\u96A7\u9053\uFF09\uFF0C\u91CD\u542F DSH \u751F\u6548\uFF1B\u89E3\u538B\u76EE\u5F55\u4E0E npm/GitHub \u5B89\u88C5\u90FD\u53EF\u7528",
    updateImportTooBig: "\u6587\u4EF6\u8D85\u8FC7 64MB\uFF0C\u4E0D\u662F\u6709\u6548\u7684\u63D2\u4EF6\u5305",
    updateLst: "\u6700\u65B0\u7248\u672C",
    updateNotesTitle: "\u66F4\u65B0\u8BF4\u660E",
    updateRecheck: "\u91CD\u65B0\u68C0\u67E5",
    updateRecheckTip: "\u91CD\u65B0\u5411\u5B98\u65B9\u66F4\u65B0\u6E90\u67E5\u8BE2\u6700\u65B0\u7248\u672C\uFF08\u6570\u636E\u6E90\uFF1AGitHub Release\uFF0C\u5B98\u7F51\u670D\u52A1\u5668\u6BCF\u5C0F\u65F6\u540C\u6B65\uFF0C\u56FD\u5185\u76F4\u8FDE\uFF09",
    updateUpToDate: "\u5DF2\u662F\u6700\u65B0\u7248\u672C",
    hotReloadBtn: "\u7ACB\u5373\u70ED\u91CD\u8F7D",
    hotReloadDoing: "\u6B63\u5728\u70ED\u91CD\u8F7D\u2026",
    hotReloadFail: "\u70ED\u91CD\u8F7D\u5931\u8D25\uFF0C\u53EF\u91CD\u8BD5\u6216\u91CD\u542F DSH \u5B8C\u6210\u66F4\u65B0",
    hotReloadFail404: "\u5F53\u524D\u8FD0\u884C\u7684\u63D2\u4EF6\u540E\u53F0 {hv} \u8FD8\u6CA1\u6709\u70ED\u91CD\u8F7D\u80FD\u529B\uFF081.1.26 \u4E4B\u524D\u52A0\u5165\uFF09\uFF1B\u8BF7\u91CD\u542F DSH \u5B8C\u6210\u672C\u6B21\u66F4\u65B0\uFF0C\u4E4B\u540E\u7684\u66F4\u65B0\u5C31\u80FD\u7528\u70ED\u91CD\u8F7D\u4E86",
    hotReloadRouteMissing: "\u63D2\u4EF6\u540E\u53F0\u7248\u672C\u5DF2\u7ECF\u66F4\u65B0\uFF0C\u4F46\u70ED\u91CD\u8F7D\u8DEF\u7531\u6CA1\u6709\u54CD\u5E94\uFF1B\u53EF\u80FD host \u534A\u8FD8\u6CA1\u5B8C\u5168\u52A0\u8F7D\uFF0C\u8BF7\u91CD\u8BD5\u6216\u91CD\u542F DSH",
    hotReloadTimeout: "\u70ED\u91CD\u8F7D\u8D85\u65F6\uFF1A\u63D2\u4EF6\u96C6\u8FD8\u6CA1\u6709\u6362\u5230\u65B0\u7248\u672C\uFF0C\u8BF7\u91CD\u8BD5\u6216\u91CD\u542F DSH",
    hotReloadRestartNeeded: "\u70ED\u91CD\u8F7D\u6CA1\u6709\u5B8C\u5168\u5B8C\u6210\uFF08{reason}\uFF09\uFF0C\u9700\u8981\u91CD\u542F DSH \u624D\u80FD\u8BA9\u5168\u90E8\u63D2\u4EF6\u751F\u6548",
    dshRestartBtn: "\u91CD\u542F DSH",
    dshRestartDoing: "\u6B63\u5728\u91CD\u542F DSH\u2026",
    dshRestartConfirm: "\u91CD\u542F DSH \u4F1A\u5173\u95ED\u6240\u6709\u4F1A\u8BDD\u4E0E\u7EC8\u7AEF\uFF08\u7EA6 5\u201315 \u79D2\uFF09\uFF0C\u786E\u5B9A\u7EE7\u7EED\uFF1F",
    dshRestartWaiting: "DSH \u6B63\u5728\u91CD\u542F\uFF0C\u9875\u9762\u6062\u590D\u540E\u4F1A\u81EA\u52A8\u5237\u65B0\u2026",
    dshRestartFail: "\u91CD\u542F DSH \u5931\u8D25\uFF0C\u8BF7\u4ECE\u7CFB\u7EDF\u6258\u76D8\u9000\u51FA\u540E\u624B\u52A8\u6253\u5F00",
    dshRestartTimeout: "\u7B49\u5F85 DSH \u91CD\u542F\u8D85\u65F6\uFF0C\u8BF7\u624B\u52A8\u68C0\u67E5\u6258\u76D8\u56FE\u6807/\u8FDB\u7A0B",
    unlagReloadBtn: "\u7528\u5237\u65B0\u63D2\u4EF6\u91CD\u8F7D",
    unlagReloadDoing: "\u6B63\u5728\u91CD\u8F7D\u63D2\u4EF6\u2026",
    unlagReloadFail: "\u5237\u65B0\u63D2\u4EF6\u4E0D\u53EF\u7528\u6216\u91CD\u8F7D\u5931\u8D25",
    wpTitle: "\u7F51\u9875\u4E00\u952E\u914D\u5BF9",
    wpLoading: "\u8BFB\u53D6\u4E2D\u2026",
    wpOn: "\u5DF2\u5F00\u542F",
    wpOff: "\u672A\u5F00\u542F",
    wpEnable: "\u5141\u8BB8\u540C\u8D26\u53F7\u7F51\u9875\u914D\u5BF9",
    wpDisable: "\u5173\u95ED\u7F51\u9875\u914D\u5BF9",
    wpSaving: "\u4FDD\u5B58\u4E2D\u2026",
    wpWorking: "\u5904\u7406\u4E2D\u2026",
    wpApprove: "\u540C\u610F",
    wpDeny: "\u62D2\u7EDD",
    wpRevoke: "\u79FB\u9664\u6388\u6743",
    wpRevokeConfirm: "\u786E\u8BA4\u79FB\u9664",
    wpPendingTag: "{n} \u4E2A\u7533\u8BF7",
    wpBoundHint: "\u5DF2\u6388\u6743 {n} \u4E2A\u8D26\u53F7\u53EF\u514D\u9A8C\u8BC1\u8FDB\u5165\u672C\u673A",
    wpHint: "\u5F00\u542F\u540E\uFF0C\u5DF2\u767B\u5F55\u5B98\u65B9\u8D26\u53F7\u4E14\u901A\u8FC7\u4E24\u6B65\u9A8C\u8BC1\u7684\u7F51\u9875\uFF0C\u53EF\u4EE5\u5728\u4E2A\u4EBA\u4E2D\u5FC3\u70B9\u300C\u8FDE\u63A5\u300D\u76F4\u63A5\u8FDB\u5165\u672C\u673A\u3002\u9996\u6B21\u8FDE\u63A5\u4ECD\u9700\u4F60\u5728\u8FD9\u91CC\u70B9\u540C\u610F\uFF1B\u6BCF\u6B21\u8FDE\u63A5\u90FD\u4F1A\u63A8\u9001\u901A\u77E5\u3002",
    wpLoadFail: "\u8BFB\u53D6\u7F51\u9875\u914D\u5BF9\u72B6\u6001\u5931\u8D25",
    wpActionFail: "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5",
    wpNone: "\u6682\u65E0\u5F85\u540C\u610F\u7533\u8BF7",
    pairSegWeb: "\u7F51\u9875\u914D\u5BF9",
    relNow: "\u521A\u521A",
    relMin: "{n} \u5206\u949F\u524D",
    relHour: "{n} \u5C0F\u65F6\u524D",
    relDay: "{n} \u5929\u524D",
    platScript: "\u811A\u672C/API",
    platBrowser: "\u6D4F\u89C8\u5668",
    pairRouteGone: "\u8DEF\u7531\u672A\u52A0\u8F7D(HTTP {code});\u8BF7\u91CD\u542F DSH \u540E\u91CD\u8BD5",
    pairHealTimeout: "\u7B49\u5F85\u914D\u5BF9\u7801\u8D85\u65F6\uFF0C\u8BF7\u5237\u65B0\u72B6\u6001\u540E\u91CD\u8BD5\u3002",
    banReasonAdmin: "\u7BA1\u7406\u5458\u5C01\u7981"
  }
};

// locale/en.json
var en_default = {
  meta: {
    description: "Securely tunnel this DeepSeek assistant web panel to your phone or any browser for remote control, anywhere.",
    title: "DshRemote"
  },
  panel: {
    about: "About",
    aboutAccount: "Sign in",
    aboutAccountLogged: "Signed in",
    aboutApp: "App Download",
    aboutDesc: "Securely tunnel this DeepSeek assistant web panel to your phone or any browser for remote control, anywhere.",
    aboutGithub: "GitHub",
    aboutPluginId: "Plugin ID: {id} (verify the official ID; beware of copycats)",
    aboutQq: "QQ Group",
    aboutWebsite: "Website",
    appCopyLink: "Copy pairing link",
    appLoading: "Generating long-term pairing code\u2026",
    appNoQr: "Long-term pairing code unavailable",
    appOnceHint: 'This is a long-term pairing code: the app registers the device and saves its login, then reconnects without scanning. Scanning the one-time QR on the "Connect" tab only grants a 1-hour temporary session, not a persistent binding.',
    appInstHint: 'Local instance port {inst}. If the phone says "not from this computer", compare here - multiple gate instances under one account route the scan elsewhere.',
    appQrAlt: "Long-term pairing QR code",
    appReady: "Long-term pairing code ready",
    appRefresh: "Refresh pairing code",
    appSubtitle: "Scan once to pair; the app reconnects without scanning",
    banAdd: "Add",
    banAddConfirm: "Ban",
    banAddFail: "Failed to add",
    banAddInvalid: "Invalid IP address",
    banAddOk: "Banned {ip}",
    banAddPh: "IP address to ban",
    banAddReason: "Manual ban",
    banCancel: "Cancel",
    banEmpty: 'No banned IPs. Click "Ban" on a device to add.',
    banTitle: "IP Blacklist",
    bannedOk: "Banned {n}",
    banBusy: "Banning\u2026",
    banOneConfirm: "Confirm ban?",
    banUnban: "Unban",
    banUnbanFail: "Unban failed",
    banUnbanOk: "Unbanned {ip}",
    banWarnDesc: "This blocks the IP address; other devices on the same network may also be blocked.",
    cancel: "Cancel",
    close: "Close",
    config: "Settings",
    configAcctCopied: "Copied",
    configAcctCopy: "Copy link",
    configAcctLoadFail: "Official server unreachable, please try again later.",
    configAcctLoggedIn: "Signed in",
    configAcctLoggedOut: "Signed out (tunnel will disconnect; sign in again to restore)",
    configAcctLoggingOut: "Signing out\u2026",
    configAcctLogout: "Sign out",
    configAcctOauthBtn: "Sign in / Register",
    configAcctOauthCancel: "Cancel",
    configAcctOauthDone: "Authorized \u2014 applying your account and dedicated port\u2026",
    configAcctOauthExpired: "Authorization expired, please start again.",
    configAcctOauthFail: "Authorization failed:",
    configAcctOauthHint: "Your browser will open the official site to sign in / register, then come back automatically",
    configAcctOauthNetwork: "Official server unreachable, please try again later.",
    configAcctOauthOpenAgain: "Reopen approval page",
    configAcctOauthOpenBrowser: 'Browser opened: sign in to your account on the site and click "Approve". If it did not open, use the button below.',
    configAcctOauthOpenFail: "Could not open your browser automatically \u2014 open the approval page via the link below.",
    configAcctOauthOpening: "Opening browser\u2026",
    configAcctOauthWait: "Waiting for approval\u2026",
    configAcctPort: "Dedicated port",
    configAcctRestartFail: 'Signed in, but tunnel restart failed: press "Start" to launch it manually.',
    configAcctTitle: "Official account",
    configHost: "Server address (host)",
    configHostPh: "e.g. frps.example.com",
    configHostRequired: "Server address is required",
    configLoadFailed: "Could not read the server settings. Close and reopen settings to retry.",
    configInvalidPort: "Use a whole number from 1 to 65535. Leave the remote port blank or use a different port from frps.",
    configOfficial: "Official server",
    configOfficialHint: "Register / sign in to your official account \u2014 works out of the box",
    configOfficialNote: "Official server: sign in (or register) and a dedicated entry is assigned automatically \u2014 no server details to fill in.",
    configPort: "frps port",
    configRemotePort: "Remote port (optional)",
    configSelfhost: "Self-hosted server",
    configSelfhostHint: "Use your own frps server",
    configSubtitle: "Connect to the official server or your own frps server",
    configToken: "FRP token",
    configTokenKeep: "Saved (leave blank to keep)",
    configTokenNote: "Token is stored only in local browserctl_secrets.json (gitignored, never committed or uploaded).",
    configTokenPh: "Enter the frps auth token",
    copied: "Copied",
    copyLink: "Copy link",
    copySecret: "Copy secret",
    devCardMeta: "live / history / banned / paired",
    devCardTitle: "Devices & access",
    devConnTimes: "{n} connections",
    devSecBanned: "Banned IPs",
    devSecHistory: "History \xB7 aggregated",
    devSecOnlineN: "Online \xB7 {n}",
    devSecPaired: "Paired phones",
    devTotalOnline: "total {d}",
    devUnknown: "Unknown device",
    deviceKick: "Kick",
    devicesOnline: "{n} online",
    dupBadge: "{n} duplicates",
    durDay: "{n} d",
    durDayHour: "{d} d {h} h",
    durHour: "{n} h",
    durHourMin: "{h} h {m} min",
    durLess1Min: "under 1 min",
    durMin: "{n} min",
    durSec: "{n} s",
    githubRepo: "GitHub repository",
    guideQrAlt: "Official app download page QR code",
    guideSkip: "I have the app \u2014 show the pairing code",
    guideStep1: "This PC is ready: what you see is the official plugin panel v{v}.",
    guideStep2: "Scan the QR on the right with your phone's camera app to open the official download page and install the official DshRemote app; same-named apps on app stores are not ours.",
    guideStep3: "When installed, tap the button below and scan this page's pairing code with the app.",
    guideTitle: "First time here? Install the official app first",
    histByDevice: "by device",
    histCount: "{n} total",
    histEmpty: "No device history yet",
    hostEnvEmpty: "Host environment not detected",
    hostEnvLine: "Host: {host} \xB7 DSH: {dsh}",
    kickAllConfirm: "Confirm kick all?",
    kickBusy: "Kicking\u2026",
    kickFail: "Kick failed",
    kickOneConfirm: "Confirm kick?",
    kickWarnDesc: "This disconnects the device; it must scan again or enter the one-time code.",
    kickedAll: "All devices kicked",
    kickedOne: "Device kicked",
    kindApp: "App",
    kindWeb: "Web",
    lastSeenOnline: "last active {d}",
    netError: "Network error",
    onlineFor: "online {d}",
    elevateHint: "If antivirus blocked frpc.exe or permissions got in the way, retry with administrator rights below (Windows will show a UAC prompt).",
    elevateStart: "Start as administrator",
    elevateStop: "Stop as administrator",
    elevateStopHint: "Stop did not take effect: these processes may be running as administrator.",
    elevateStartTimeout: "Connection not confirmed after 45 seconds. Refresh the status or check the startup log.",
    elevateStopTimeout: "Could not confirm the gate stopped. Refresh the status and retry.",
    elevating: "Waiting for elevation\u2026",
    avFix: "Fix antivirus block (admin)",
    avFixing: "Fixing antivirus block\u2026",
    avFixHint: "The failure looks like antivirus blocking: Defender / vendor suites flag frpc.exe as PUA and refuse to run it. Click below \u2014 Windows will show a UAC prompt, the fix script unblocks files, adds an exclusion for this folder and verifies frpc.exe, then the tunnel is rebuilt automatically.",
    settingsTitle: "Settings",
    settingsGeneral: "General",
    settingsAboutSec: "About & updates",
    settingsLegalSec: "Legal & privacy",
    settingsCfgRow: "Server & connection mode",
    legalAck: "Got it",
    legalMeta: "Effective {d} \xB7 Version {v}",
    legalPrivacy: "Privacy Policy",
    legalTerms: "User Agreement",
    linkCopied: "Copied",
    linkCopy: "Copy link",
    linkNote: 'Paired devices appear in the "Paired phones" section on the Devices tab and can be unpaired anytime; never share the pairing code with others.',
    linkOpenSite: "Open site",
    linkStep1: "Open the official site above in the phone browser (sign-in optional; this entry never changes, no matter how ports rotate)",
    linkStep2: 'On the computer, open the Connect tab and switch to the "Long-term" segment to show the pairing code (it rotates automatically after each scan)',
    linkStep3: "Scan it with the iPhone camera (not WeChat): the browser registers and binds the device, then opens the panel verification-free for 30 days",
    linkStep4: 'On the panel page, tap Share \u2192 "Add to Home Screen" to keep the entry permanently; after the 30-day window, scan a fresh code to renew',
    linkStepsTitle: "Binding steps",
    linkSubtitle: 'For devices without the app (iPhone / iPad): open the official site, then scan the long-term pairing code from the "App pairing" tab \u2014 one scan registers the device for 30 days of verification-free access; then "Add to Home Screen" to use it like an app. No PWA invite link needed.',
    linkTitle: "iOS / No-App devices",
    linkWebTag: "Web pairing",
    logEmpty: "No events yet. Device verifications, kicks and 2FA toggles are recorded here.",
    logCount: "{n} events",
    logNone: "None",
    logTabAll: "All",
    logTabBan: "Blacklist",
    logTabKick: "Kick",
    logTabLogin: "Login",
    logTabPair: "Pairing",
    logTabSettings: "Settings",
    logTabSys: "System",
    logTabTotp: "2FA",
    logTabUnsigned: "Unsigned",
    logTitle: "Event log",
    loginBtn: "Sign in",
    loginEmail: "Email",
    loginLoggingIn: "Signing in\u2026",
    loginOfficialAccount: "Sign in to official account",
    loginOr: "or",
    loginPassword: "Password",
    loginPwdTitle: "Sign in with password",
    loginRequired: "Sign in required",
    loginRequiredDesc: "Using the official server requires signing in first; a dedicated entry is assigned after login. Tap below to sign in.",
    msgBack: "Back to list",
    msgCenter: "Notifications",
    msgEmptyFeed: "No pushes yet. Once push is enabled on this PC, its notifications will be collected here.",
    msgEmptyMine: "No messages",
    msgEmptyOfficial: "No announcements",
    msgGuestHint: "Showing public announcements; sign in to the official account to receive direct messages.",
    msgLoadFail: "Failed to load notifications",
    msgNoTitle: "(no title)",
    msgOfficial: "Announcement",
    msgOpenLink: "Open link",
    msgPersonal: "For you",
    msgStyleEvent: "Event",
    msgStyleUpdate: "Update",
    msgStyleWarning: "Security notice",
    msgTabFeed: "From this PC",
    msgActionFail: "Action failed",
    msgMarkAllRead: "Mark all read",
    msgMarkingRead: "Marking\u2026",
    msgNoUnread: "No unread messages",
    msgOnlyUnread: "Unread only",
    msgShowAll: "Show all",
    healthTitle: "Connection check",
    healthSub: "Checks the local plugin, gate, tunnel, DSH and official account hop by hop. Read-only; changes nothing.",
    healthOverallOk: "Link healthy",
    healthOverallWarn: "Some checks need attention",
    healthOverallFail: "Connection problem found",
    healthRunning: "Checking\u2026",
    healthRun: "Check again",
    healthCopy: "Copy diagnostics",
    healthCopied: "Diagnostics copied",
    healthCopyFail: "Copy failed \u2014 please try again",
    healthOpenConnect: "Open Connection to fix",
    healthStateOk: "OK",
    healthStateWarn: "Check",
    healthStateFail: "Failed",
    healthCheckHost: "DSH host / plugin",
    healthCheckGate: "Local gate",
    healthCheckTunnel: "Tunnel / frpc",
    healthCheckDsh: "Gate \u2192 DSH",
    healthCheckAccount: "Official server / account",
    healthCheckStartup: "Startup diagnostics",
    healthHostDetail: "Plugin v{v}; local API reachable",
    healthHostFail: "Plugin status API is unreachable",
    healthGateDetail: "PID {pid} \xB7 active sessions {sessions}",
    healthGateWarn: "Port reachable, but the gate health check failed",
    healthGateFail: "The local gate is not running or unreachable",
    healthTunnelDetail: "Remote port {port}",
    healthTunnelPending: "The tunnel is starting or self-healing; please wait",
    healthTunnelFail: "The tunnel is not ready",
    healthDshDetail: "The gate detected the DSH port",
    healthDshFail: "The gate has not detected the DSH port",
    healthDshUnknown: "Telemetry is unavailable; cannot check gate \u2192 DSH",
    healthAccountLogged: "Official server reachable; signed in",
    healthAccountGuest: "Official server reachable, but not signed in or the login expired",
    healthAccountFail: "The official server is unreachable",
    noDevicesHint: "Devices appear here after opening the panel via the QR link and passing the 2FA code; locally opened panels are not counted.",
    noOnlineDevices: "No devices online right now",
    officialAppDownload: "Get the official app",
    officialAppNotice: "Only the official DshRemote app (com.dsh.remote) downloaded from our website is supported; same-named apps from app stores or download sites are unrelated.",
    openFailed: "Failed to open panel",
    openPanel: "Open panel",
    opening: "Opening\u2026",
    pairedEmpty: "No phones paired yet",
    pairedLongTag: "No-scan pairing",
    pairedTitle: "Paired phones",
    pairedUnpair: "Unpair",
    pairedUnpairFail: "Unpair failed",
    pairedUnpaired: "Device unpaired",
    pairedUnpairing: "Unpairing\u2026",
    pairedWebNote: "{n} more web sessions (browser, not persistently bound) \u2014 see the Online / History sections above to kick them",
    pairAppTempNote: 'Scanning this code with the app grants only a 1-hour temporary session; for long-term pairing switch to the "Long-term" segment above.',
    pairLongIncomplete: "Incomplete pairing response",
    pairSegLong: "Long-term",
    pairSegTemp: "Temporary",
    pairExpired: "Pairing expired \u2014 refresh to generate a new one",
    qrGateDown: "The local gate is disconnected. Pairing will be available once it reconnects.",
    pairLeft: "expires in",
    pairOnce: "One-time pairing link",
    pairStatic: "Bootstrap link (valid for 24 hours)",
    pairUses: "Uses left",
    pairFetchFailed: "Could not get a pairing code. Check the connection and refresh the code.",
    checkingAccount: "Checking account status\u2026",
    stopUnknown: "Could not confirm the stop. Refresh the status before trying again.",
    refreshStatus: "Refresh status",
    pairUsesLabel: "Uses",
    pairUsesOne: "1 use (rotate after scan)",
    pairUsesTimes: "uses",
    pluginUpdDesc: "You are on v{cur}; v{v} has been released with the latest fixes and features.",
    pluginUpdTitle: "New plugin version v{v}",
    apTitle: "Announcement",
    apLater: "Later",
    apAck: "Got it",
    apAckFail: "Acknowledge failed, please retry",
    apAckFailNet: "Acknowledge failed: network error, please retry",
    apViewLink: "Open link",
    forceUpdTitle: "Plugin update required",
    forceUpdDesc: "Plugin v{cur} is below the minimum supported build ({min}). Please update to the latest version before continuing; this window stays open until the update is done.",
    forceUpdCopy: "Install command (run in a terminal for package installs)",
    pushComposerHint: "The message pops up on the phone App and in this PC's notification centre",
    pushComposerTitle: "Send a message",
    pushDesc: "Realtime push of security events \u2014 device connect / kick / blacklist / 2FA / pairing \u2014 plus system messages to your phone.",
    pushEmpty: "No pushes yet. Security events will appear here once push is enabled.",
    pushEnabledHint: "Master switch: receive push from this panel on your phone",
    pushEnabledLabel: "Receive phone push",
    pushGroupOfficial: "Official",
    pushGroupSecurity: "Security activity",
    pushKindBan: "Ban",
    pushKindDev: "Device",
    pushKindJoin: "Connect",
    pushKindKick: "Kick",
    pushKindMsg: "Message",
    pushKindPair: "Pair",
    pushKindTest: "Test",
    pushKindTotp: "2FA",
    pushKindVerify: "Verify",
    pushMsgBodyLabel: "Content",
    pushManualFold: "Manual send & test",
    pushMsgBodyPh: "Type the message to push\u2026",
    pushMsgTitleLabel: "Title (optional)",
    pushMsgTitlePh: "Leave empty to show the message only",
    pushOff: "Off",
    pushOn: "On",
    pushPollFailed: "Failed to load push config",
    pushRecent: "Recent pushes",
    pushRefresh: "Refresh",
    pushRefreshing: "Refreshing\u2026",
    pushSaveFailed: "Failed to save settings",
    pushSend: "Send",
    pushSendFail: "Failed to send message",
    pushSendOff: "Push is off \u2014 message not sent",
    pushSendOk: "Message pushed",
    pushSending: "Sending\u2026",
    pushSystemHint: "Device connect / kick / blacklist / 2FA / pairing",
    pushSystemLabel: "Security events",
    pushTest: "Send test push",
    pushTestBody: "This is a test push from DSH Remote Assistant",
    pushTestFail: "Failed to send test push",
    pushTestOk: "Test push sent",
    pushTestTitle: "Test push",
    pushTesting: "Sending\u2026",
    pushTitle: "Push Notifications",
    qrAlt: "Pairing QR code",
    refresh: "Refresh QR",
    save: "Save",
    saved: "Saved",
    saving: "Saving\u2026",
    cnCurrent: "In effect: {n}",
    cnFail: "Action failed (gate not running?)",
    cnHint: "This name is sent when the phone scans the pairing code and shown in the App device list; leave empty to use the Windows computer name. Paired computers pick up the new name once their Status panel is opened in the App.",
    cnPlaceholder: "Empty = use Windows computer name",
    cnSave: "Save",
    cnSaved: "Saved",
    cnSaving: "Saving\u2026",
    cnTitle: "Computer name",
    sdCurrent: "Currently {n} days",
    sdDay1: "1 day",
    sdDay30: "30 days",
    sdDay7: "7 days",
    sdHint: 'How long a verified device stays trusted. Only affects sessions issued afterwards; to force all devices to re-verify now, use "Kick all devices" on the 2FA tab.',
    sdLoadFail: "Load failed (gate not running?)",
    sdLoading: "\u2026",
    sdSaveFail: "Save failed",
    sdTitle: "Session lifetime",
    sigAdvanced: "Advanced",
    sigAdvancedHint: "Ops: restart gate, clear all",
    sigCleared: "Cleared {s} online sessions, {d} device keys, {g} unused pairing codes",
    sigClearedRecords: ", {n} device records",
    sigClearing: "Clearing\u2026",
    sigDevsHint: "View & revoke",
    sigHealthBad: "Gate not responding (tunnel or process may be stopped)",
    sigHealthOk: "Gate running \xB7 signatures {e} \xB7 {n} authorized \xB7 {s} online",
    sigHealthOff: "off",
    sigHealthOn: "enforced",
    sigOnlineTag: "\xB7 online",
    sigRestart: "Restart gate",
    sigRestarting: "Restarting\u2026",
    sigRevokeAll: "Clear all authorizations",
    sigRevokeAllDo: "Confirm clear",
    sigRevokeAllText: "This revokes every device's login sessions and signature keys, voids unused pairing codes and clears all device records. Every phone/browser must re-scan afterwards. Continue?",
    sigUnnamed: "(unnamed)",
    sigCancel: "Cancel",
    sigConfirm: "Confirm once more: all regular devices are on v1.0.55+ with keys bound? If this locks you out, come back here to switch it off (effective immediately).",
    sigCounts: "Devices {d} \xB7 With key {k} \xB7 With pubkey {p}",
    sigDedupe: "Dedupe ({n})",
    sigDedupeDone: "Removed {n} duplicate records",
    sigDedupeHint: "{n} stale duplicate records: the extras will be purged (and revoked), keeping the newest/authorized one per device; same-name revoked records from different IPs count too",
    sigDedupePart: "Removed {ok}/{n}; the rest were only revoked (deletion needs the new gate + local panel)",
    sigDedupeYes: "Confirm dedupe",
    sigDevs: "Device credentials",
    sigFail: "Switch failed (host route not ready? needs DSH restart)",
    sigFail2: "Operation failed",
    sigForceYes: "Enable anyway (I accept the risk)",
    sigHasKeyB: "Key",
    sigHasPub: "PubKey",
    sigHint: 'Criterion: "grace: unsigned request" stops appearing in the run log (events are throttled to 60s; close background phone browser tabs and wait a few minutes before judging).',
    sigLoading: "\u2026",
    sigNoKey: "No key",
    sigOff: "Grace period",
    sigOn: "Enforced",
    sigRdCanOn: "Ready to enable",
    sigRdLock: "{w}/{t} active devices have a bound key, {n} still missing; enabling now would lock them out on the boot page.",
    sigRdNotReady: "Not ready (some devices have no bound key)",
    sigRdReady: "Ready",
    sigRdTitle: "Readiness",
    sigRevoke: "Revoke",
    sigRevoked: "Revoked; the device must re-pair or verify with a code",
    sigRevokedBadge: "Revoked",
    sigRevokedKeep: "Revoked; the device must re-pair or verify with a code (record kept; deleting it needs the local admin panel)",
    sigRevokedPurged: "Revoked; device record deleted",
    sigRevoking: "Revoking\u2026",
    sigSwitchHint: "When enabled, requests without a valid device signature are rejected with 401 + onboarding page; devices holding a 30-day session but no bound key are refused.",
    sigSwitchLabel: "Enable enforcement",
    sigTitle: "Enforce device signatures",
    sigYes: "Confirm",
    starAsk: "If you find this project helpful, a Star is the best recognition for the developer!",
    starAskClose: "Dismiss this message",
    startCtl: "Start control",
    startFailed: "Start failed:",
    startTimeout: "The local gate (127.0.0.1:3080) was not ready within 100 seconds.\nCheck browserctl_start.log and browserctl_fwd.log in the kit folder;\nthe most common cause is antivirus software blocking frpc.exe (see INSTALL.md FAQ #1).",
    startTimeoutShort: "The local gate (127.0.0.1:3080) was not ready within 100 seconds; check the log files in the kit folder.",
    starting: "Starting tunnel\u2026",
    statusLoading: "Generating QR code\u2026",
    statusNoSecret: "Disconnected",
    statusChecking: "Checking connection\u2026",
    statusUnknown: "Connection status is unavailable. Refresh the status shortly.",
    statusReady: "Tunnel ready",
    statusTunnelBuilding: "Tunnel is starting \u2014 the QR appears automatically in a few seconds (no need to click Start again)",
    statusTunnelStarting: "Tunnel starting; refresh the QR in a few seconds",
    statusTunnelStartingNow: "Connecting. The pairing code will appear when the tunnel is ready.",
    statusTunnelStuck: "Tunnel failed to auto-establish \u2014 manual fix required, click Rebuild tunnel",
    tunnelRebuild: "Rebuild tunnel",
    tunnelRebuilding: "Rebuilding tunnel\u2026",
    stopCtl: "Stop control",
    stopCtlConfirm: "Confirm stop?",
    stopCtlWarn: "Stopping closes the public link immediately and disconnects every connected device.",
    stopping: "Stopping\u2026",
    subtitle: "Scan or copy the link to open this panel from any device",
    sysFail: "Load failed (gate not running?)",
    sysFree: "free",
    sysHint: "Sampled by the local gate, ~10s cache.",
    sysMem: "Memory",
    sysTitle: "Host status",
    tab: "DshRemote",
    tabConnect: "Connect",
    tabDevices: "Devices",
    tabLog: "Troubleshoot",
    tabPush: "Push",
    tabSecurity: "Security",
    ticketCopyContent: "Copy log content",
    ticketCopyContentDesc: "Copy the redacted full text to the clipboard for pasting into a chat.",
    ticketCopyFail: "Copy failed \u2014 open the exported txt and copy manually.",
    ticketCopyOk: "Log content copied to clipboard",
    ticketCopyPath: "Copy path",
    ticketCopyPathOk: "Path copied",
    ticketDestTitle: "Where the log goes",
    ticketExportAgain: "Export again",
    ticketExportDo: "Export diagnostic logs",
    ticketExportDone: "Exported to:",
    ticketExportHostOld: "The plugin host is still the old version (this feature needs a full DSH restart). Quit DSH completely, reopen it, then try again.",
    ticketExportNote: "Logs are generated locally and never uploaded automatically; you decide what to upload on the web.",
    ticketExportSubtitle: "Export the local diagnostic log (auto-redacted), then choose where it goes.",
    ticketExporting: "Exporting\u2026",
    ticketLoading: "Loading\u2026",
    ticketNoContent: 'Log not generated yet \u2014 click "Export diagnostic logs" first.',
    ticketOpenFolder: "Open folder",
    ticketOpenWeb: "Open web ticket page",
    ticketOpenWebDesc: "Recommended: sign in, submit the ticket on the web and upload this txt as a log file.",
    ticketOpening: "Opening\u2026",
    ticketSaveGo: "Save here",
    ticketSaveOk: "Saved to: ",
    ticketSaveOther: "Save to another folder",
    ticketSaveOtherDesc: "Keep another copy of this log in a folder you choose.",
    ticketSavePathPh: "Paste a full folder path, e.g. C:\\Users\\you\\Documents",
    ticketSaving: "Saving\u2026",
    tickets: "Ticket Feedback",
    ticketMineTitle: "My tickets",
    ticketMineHint: "Read-only: tickets and latest replies for the signed-in official account",
    ticketMineRefresh: "Refresh",
    ticketMineLoginHint: "Sign in to the official account to see ticket progress here, or open the web ticket page.",
    ticketMineTimeline: "Reply timeline",
    ticketMineBack: "Back to my tickets",
    ticketMineAttachments: "Attachments",
    ticketMineUnreadOnly: "Unread replies only",
    ticketMineNoUnread: "No unread replies",
    ticketMineEmpty: "No tickets yet",
    ticketMineUnread: "Unread reply",
    ticketMineMore: "Load more",
    ticketRoleAdmin: "Admin",
    ticketRoleMe: "Me",
    totpAppHint: "An authenticator app on the phone generates the codes; Microsoft Authenticator is recommended:",
    totpAppLink: "Get it from Microsoft",
    totpBind: "2FA binding QR code",
    totpDisable: "Disable 2FA",
    totpDisableConfirm: "Confirm: disable 2FA?",
    totpDisableWarn: "After disabling, new devices can pass pairing without a one-time code (trusted devices are unaffected). Are you sure?",
    totpEnable: "Enable 2FA",
    totpHintShort: "Devices must enter a 6-digit code to open the panel; 5 wrong tries lock for 15 minutes.",
    totpKick: "Kick all devices",
    totpOff: "Disabled",
    totpOn: "Enabled",
    totpReset: "Reset secret",
    totpSecretLabel: "Secret (manual entry)",
    totpTitle: "Two-Factor Auth (2FA)",
    totpRecoveryTitle: "2FA one-time recovery codes",
    totpRecoveryOnce: "Shown only once. Write these down or store them offline now. Each code works once; disabling or resetting 2FA invalidates all of them, and resetting issues a new set.",
    totpRecoveryRemaining: "One-time recovery codes left: {n}/{total}",
    totpRecoveryCopy: "Copy all recovery codes",
    totpRecoveryCopied: "Recovery codes copied",
    totpRecoverySaved: "I saved them \u2014 close",
    updateApplyBtn: "Update to v{v}",
    updateApplyDone: "Updated to v{v}; restart DSH to apply",
    updateApplyTip: "Downloads the official zip and overwrites this plugin folder (the tunnel stops first). Restart DSH to finish; works for extracted-folder installs only",
    updateApplying: "Updating (downloading & overwriting)\u2026",
    updPhaseStop: "Stopping tunnel\u2026",
    updPhaseDownload: "Downloading update\u2026",
    updPhaseVerify: "Unpacking & verifying\u2026",
    updPhaseCopy: "Copying files\u2026",
    updPhaseValidate: "Verifying package\u2026",
    updateCheck: "Check for updates",
    updateChecking: "Checking\u2026",
    updateCur: "Current version",
    updateDownload: "Download",
    updateDownloadTip: "Open the official zip direct link in your browser (about 6.4 MB) as a manual fallback",
    updateFailed: "Update check failed",
    updateFound: "New version v{v} available",
    updateGuideLocal: "To update: download the new zip, extract it over the plugin folder ({dir}), then restart DSH. If the tunnel fails afterwards, run fix-antivirus.bat in the folder first",
    updateGuidePackage: 'To update: run "{cmd}" in a terminal, then restart DSH',
    updateGuideProfileHint: 'If the command complains about a missing --profile, append --profile <profile name> ("desktop" on DSH Desktop)',
    updateGuideTestNote: "(The update overwrites the current install directory; restart DSH to apply)",
    updateIgnore: "Ignore this version",
    updateIgnoreTip: "Skip reminders for this version; newer releases will notify again",
    updateImportBtn: "Import package",
    updateImportDone: "Imported v{v}; restart DSH to apply",
    updateImportLabel: "Can't update online? Import a downloaded plugin package",
    restartGateTitle: "Update written \u2014 restart to apply",
    restartGateBody: "Plugin files were updated to v{cv}, but the running host half is still {hv}. Restart DeepSeek to apply \u2014 no reinstall needed.",
    restartGateHostOld: "an older version (version not reported)",
    restartGateHint: "The tunnel pauses during an update and is rebuilt automatically with the new version afterwards (when the update was run by an older host, a real DSH restart is required first).",
    restartGateOldHostHint: "This host half has no hot reload and no DSH restart endpoint. Closing the window only hides DSH in the tray \u2014 right-click the tray icon, quit DSH, then open it again.",
    restartGateNotRestarted: "The DSH process did not change: closing the window only hides it in the tray. Right-click the tray icon, quit DSH, then open it again.",
    restartGateLater: "Later",
    restartGateRecheck: "I restarted \u2014 re-check",
    updateImportNotZip: "The selected file is not a .zip package",
    updateImportTip: "Pick the dsh-remote-plugin-x.y.z.zip downloaded from the website or GitHub; it is verified (version and key files) and installed automatically (the tunnel stops first), then restart DSH. Works for both extracted-folder and npm/GitHub installs",
    updateImportTooBig: "File exceeds 64MB; not a valid plugin package",
    updateLst: "Latest version",
    updateNotesTitle: "Release notes",
    updateRecheck: "Check again",
    updateRecheckTip: "Query the official update source again (GitHub Release, mirrored hourly by the website server)",
    updateUpToDate: "You are up to date",
    hotReloadBtn: "Hot reload now",
    hotReloadDoing: "Hot reloading\u2026",
    hotReloadFail: "Hot reload failed; retry or restart DSH to finish updating",
    hotReloadFail404: "The running host half {hv} does not support hot reload yet (added in 1.1.26). Restart DSH to finish this update; later updates can hot-reload",
    hotReloadRouteMissing: "The host version is updated but the hot-reload route did not answer; the host half may not be fully loaded. Retry or restart DSH",
    hotReloadTimeout: "Hot reload timed out: the plugin set has not switched to the new version yet. Retry or restart DSH",
    hotReloadRestartNeeded: "Hot reload did not fully finish ({reason}); restart DSH to activate every plugin",
    dshRestartBtn: "Restart DSH",
    dshRestartDoing: "Restarting DSH\u2026",
    dshRestartConfirm: "Restarting DSH closes every session and terminal (about 5\u201315 seconds). Continue?",
    dshRestartWaiting: "DSH is restarting; this page will reload when it is back\u2026",
    dshRestartFail: "Failed to restart DSH; quit it from the tray and open it manually",
    dshRestartTimeout: "Timed out waiting for DSH to restart; check the tray icon/process manually",
    unlagReloadBtn: "Reload via refresh plugin",
    unlagReloadDoing: "Reloading plugins\u2026",
    unlagReloadFail: "The refresh plugin is unavailable or the reload failed",
    wpTitle: "Web pairing",
    wpLoading: "Loading\u2026",
    wpOn: "On",
    wpOff: "Off",
    wpEnable: "Allow web pairing",
    wpDisable: "Turn off web pairing",
    wpSaving: "Saving\u2026",
    wpWorking: "Working\u2026",
    wpApprove: "Allow",
    wpDeny: "Deny",
    wpRevoke: "Remove",
    wpRevokeConfirm: "Confirm",
    wpPendingTag: "{n} request(s)",
    wpBoundHint: "{n} account(s) can open this device without verification",
    wpHint: "When on, a signed-in web account that passed two-factor auth can tap Connect in the account center to open this device. The first connection still needs your approval here; every connection sends a notification.",
    wpLoadFail: "Failed to load web pairing status",
    wpActionFail: "Action failed, please retry",
    wpNone: "No pending requests",
    pairSegWeb: "Web pair",
    relNow: "just now",
    relMin: "{n} min ago",
    relHour: "{n} h ago",
    relDay: "{n} d ago",
    platScript: "Script/API",
    platBrowser: "Browser",
    pairRouteGone: "Route not loaded (HTTP {code}); restart DSH and try again",
    pairHealTimeout: "Timed out waiting for a pairing code. Refresh the status and retry.",
    banReasonAdmin: "Banned by administrator"
  }
};

// src/client.jsx
var import_jsx_runtime24 = require("react/jsx-runtime");
function BrowserCtlButton({ wide, useStore, actions, t }) {
  const open = useStore((state) => state.open);
  (0, import_react24.useEffect)(() => {
    if (typeof window === "undefined") return;
    const onPanel = (e) => {
      if (e && e.detail && e.detail.open === false) actions.close();
    };
    window.addEventListener(PANEL_EVT, onPanel);
    return () => window.removeEventListener(PANEL_EVT, onPanel);
  }, [actions]);
  return /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(import_dsh_client_ui_primitives6.Tooltip, { label: t("tab"), delayMs: 500, disabled: wide, children: /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
    Button,
    {
      variant: "ghost",
      className: "dshBrowserCtlLauncher",
      "data-wide": wide ? "true" : "false",
      "aria-label": t("tab"),
      "aria-haspopup": "dialog",
      "aria-expanded": open,
      icon: /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(CtlIcon, { size: wide ? 16 : 18 }),
      onClick: () => {
        fetch(API_P + "/browserctl/api/ensure", { cache: "no-store" }).catch(() => {
        });
        actions.open();
        try {
          window.dispatchEvent(new CustomEvent(PANEL_EVT, { detail: { open: true } }));
        } catch (_) {
        }
      },
      children: wide ? t("tab") : null
    }
  ) });
}
var inject = ["slots", "locale", "uiWorkspace", "sidebarRight", "sidebarRightTabs"];
function apply(ctx) {
  ctx.effect(() => installPathPrefixAdapter(), "browserctl: panel path prefix adapter");
  ctx.effect(
    () => consumeOpenSessionHash((sid) => ctx.uiWorkspace.openSession(sid)),
    "browserctl: push deep-link open session"
  );
  ctx.effect(() => {
    const pending = /* @__PURE__ */ new Map();
    let timer = null;
    const openNow = (url) => {
      if (!ctx.sidebarRight || typeof ctx.sidebarRight.openTab !== "function") return "unsupported";
      try {
        ctx.sidebarRight.openTab(previewKind, { params: { url } });
        try {
          window.__bcPreviewDebug = {
            active: ctx.sidebarRight.active && ctx.sidebarRight.active(),
            mounted: ctx.sidebarRight.mounted && ctx.sidebarRight.mounted.getSnapshot()
          };
        } catch (_) {
        }
        return "opened";
      } catch (e) {
        try {
          window.__bcPreviewDebug = { error: String(e && e.message || e) };
        } catch (_) {
        }
        return String(e && e.message || e).includes("no session surface is mounted") ? "pending" : "failed";
      }
    };
    const flush = () => {
      for (const [url, since] of pending) {
        const result = openNow(url);
        if (result === "opened" || result === "failed" || result === "unsupported" || Date.now() - since > 3e4) {
          if (result !== "pending") pending.delete(url);
        }
      }
      if (!pending.size && timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const openLocalPreview = (url) => {
      const target = String(url || "");
      const result = openNow(target);
      if (result === "opened") return true;
      if (result === "pending") {
        pending.set(target, pending.get(target) || Date.now());
        if (timer === null) timer = setInterval(flush, 100);
        return true;
      }
      if (result === "failed") {
        try {
          console.error("[bc-preview] openTab failed for an existing session");
        } catch (_) {
        }
      }
      return false;
    };
    const previous = window.__bcOpenLocalPreview;
    window.__bcOpenLocalPreview = openLocalPreview;
    return () => {
      if (timer !== null) clearInterval(timer);
      pending.clear();
      if (window.__bcOpenLocalPreview === openLocalPreview) {
        if (previous) window.__bcOpenLocalPreview = previous;
        else delete window.__bcOpenLocalPreview;
      }
    };
  }, "browserctl: local preview sidebar tabs");
  const view = (0, import_dsh_client_store.defineStore)({
    init: () => ({ open: false }),
    actions: {
      open: (draft) => {
        draft.open = true;
      },
      close: (draft) => {
        draft.open = false;
      }
    }
  });
  const btnView = (0, import_dsh_client_store.defineStore)({
    init: () => ({ open: false }),
    actions: {
      open: (draft) => {
        draft.open = true;
      },
      close: (draft) => {
        draft.open = false;
      }
    }
  });
  ctx.effect(() => ctx.locale.register(NS, {
    zh: zh_default.panel,
    en: en_default.panel
  }), "browserctl: dictionaries");
  ctx.effect(() => installStyles(), "browserctl: styles");
  ctx.effect(() => installSwipeSidebars(ctx), "browserctl: swipe sidebars");
  const previewKind = NS + "-local-preview";
  ctx.effect(() => ctx.sidebarRightTabs && typeof ctx.sidebarRightTabs.register === "function" && ctx.sidebarRightTabs.register({
    id: previewKind,
    kind: previewKind,
    multiple: true,
    keepMounted: true,
    priority: "extension",
    title: () => "\u672C\u673A\u9884\u89C8"
  }), "browserctl: local preview tab type");
  ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
    name: "sidebar.right.pane.tab",
    key: previewKind,
    locale: NS
  }, LocalPreviewTab)), "browserctl: local preview body");
  ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({
    name: "sidebar.footer.action",
    id: "browserctl",
    order: 30,
    label: () => ctx.locale.bind(NS)("tab"),
    locale: NS,
    store: btnView
  }, BrowserCtlButton));
  ctx.slots.inject("shell.overlay", () => ctx.slots.register({
    name: "shell.overlay",
    id: "browserctl",
    order: 30,
    locale: NS,
    store: view
  }, BrowserCtlOverlay));
}
var __demoPanel = { BrowserCtlOverlay, installStyles };

return module.exports; } });

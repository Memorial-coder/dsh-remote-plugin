/* pdf.js 预览前置 polyfill（2026-12-05 重写）。
 *
 * 为什么：取文件预览的 WebView（SysPanelSheet 新开）既没有 App ShimInjector，
 * 也不走闸机 _inject_pwa_tags 的 bc-polyfill 注入，而 pdf.js 6.3.289 在
 * **模块求值阶段**就调用 Promise.withResolvers（27 处，类字段初始化）与
 * AbortSignal.any——Chromium < 119（华为/荣耀 ArkWeb 自报 Chrome/114、
 * 长期未升级的 Android System WebView）直接 TypeError，import 整体拒绝，
 * 预览页顶层 catch 落「加载失败」。本文件在 pdf.min.mjs 之前以 module script
 * 加载，必须先把全部缺口补齐。
 *
 * 覆盖面 = shared/bc-polyfill.js 的 bcPatch 全量对齐（勿在本文件单点改逻辑；
 * 改 bcPatch 语义请改 shared 并跑 check_polyfill_sync.py，再回填本文件）。
 * 与 canonical 的两处刻意差异：
 *   - 守卫与暴露用 self（页面/Worker 两个 realm 都成立），本文件还会被
 *     PDFVIEW 页整段拼进 Worker Blob 前置，绝不能引用 window/document。
 *   - 去掉 canonical 尾部的 PatchedBlob 包装：预览页自己显式构造 Worker Blob，
 *     不依赖 dsh-pdf-worker-ready 标记机制。
 * 全部特性检测：新内核上一个原型都不碰，完全 inert。
 */
(function () {
  'use strict';
  if (self.__bcPdfPolyfill) return;
  self.__bcPdfPolyfill = 1;

  /* realm 无关：本函数体还会以源码形式前置进 pdf.js Worker Blob。 */
  function bcPatch() {
    var needs = false;

    function def(target, name, value) {
      try {
        Object.defineProperty(target, name, {
          value: value, writable: true, configurable: true, enumerable: false
        });
      } catch (e) {
        try { target[name] = value; } catch (e2) {}
      }
    }

    function each(iterable, fn) {
      if (iterable == null) return;
      if (typeof iterable[Symbol.iterator] === 'function') {
        for (var it = iterable[Symbol.iterator](), st = it.next(); !st.done; st = it.next()) fn(st.value);
        return;
      }
      for (var i = 0; i < iterable.length; i++) fn(iterable[i]);
    }

    /* ---- Promise.withResolvers（Chrome 119）/ Promise.try ---- */
    if (typeof Promise === 'function' && typeof Promise.withResolvers !== 'function') {
      def(Promise, 'withResolvers', function withResolvers() {
        var out = {};
        out.promise = new Promise(function (resolve, reject) {
          out.resolve = resolve;
          out.reject = reject;
        });
        return out;
      });
      needs = true;
    }
    if (typeof Promise === 'function' && typeof Promise.try !== 'function') {
      def(Promise, 'try', function (fn) {
        var args = Array.prototype.slice.call(arguments, 1);
        return new Promise(function (resolve) { resolve(fn.apply(undefined, args)); });
      });
      needs = true;
    }

    /* ---- AbortSignal.any（Chrome 116）/ timeout ---- */
    if (typeof AbortSignal === 'function' && typeof AbortSignal.any !== 'function') {
      def(AbortSignal, 'any', function any(signals) {
        var out = new AbortController();
        var list = [];
        each(signals, function (s) { if (s) list.push(s); });
        for (var i = 0; i < list.length; i++) {
          if (list[i].aborted) {
            try { out.abort(list[i].reason); } catch (e) { out.abort(); }
            return out.signal;
          }
        }
        var onAbort = function () {
          for (var j = 0; j < list.length; j++) {
            try { list[j].removeEventListener('abort', onAbort); } catch (e) {}
          }
          try { out.abort(this.reason); } catch (e2) { out.abort(); }
        };
        for (var k = 0; k < list.length; k++) list[k].addEventListener('abort', onAbort);
        return out.signal;
      });
      needs = true;
    }
    if (typeof AbortSignal === 'function' && typeof AbortSignal.timeout !== 'function') {
      def(AbortSignal, 'timeout', function timeout(ms) {
        var out = new AbortController();
        setTimeout(function () { try { out.abort(); } catch (e) {} }, ms);
        return out.signal;
      });
      needs = true;
    }

    /* ---- 分组工具（Chrome 117） ---- */
    function groupBy(plainObject, collection, iteratee) {
      var out = plainObject ? Object.create(null) : new Map();
      var index = 0;
      each(collection, function (item) {
        var key = iteratee(item, index);
        index = index + 1;
        if (plainObject) {
          if (!Object.prototype.hasOwnProperty.call(out, key)) out[key] = [];
          out[key].push(item);
        } else {
          var bucket = out.get(key);
          if (bucket === undefined) { bucket = []; out.set(key, bucket); }
          bucket.push(item);
        }
      });
      return out;
    }
    if (typeof Object.groupBy !== 'function') {
      def(Object, 'groupBy', function (collection, iteratee) {
        return groupBy(true, collection, iteratee);
      });
      needs = true;
    }
    if (typeof Map === 'function' && typeof Map.groupBy !== 'function') {
      def(Map, 'groupBy', function (collection, iteratee) {
        return groupBy(false, collection, iteratee);
      });
      needs = true;
    }

    /* ---- Set 集合运算（Chrome 122） ---- */
    if (typeof Set === 'function') {
      var sp = Set.prototype;
      if (typeof sp.union !== 'function') {
        def(sp, 'union', function (other) {
          var out = new Set(this);
          each(other, function (v) { out.add(v); });
          return out;
        });
        needs = true;
      }
      if (typeof sp.intersection !== 'function') {
        def(sp, 'intersection', function (other) {
          var out = new Set();
          var self2 = this;
          each(other, function (v) { if (self2.has(v)) out.add(v); });
          return out;
        });
        needs = true;
      }
      if (typeof sp.difference !== 'function') {
        def(sp, 'difference', function (other) {
          var out = new Set(this);
          each(other, function (v) { out.delete(v); });
          return out;
        });
        needs = true;
      }
      if (typeof sp.symmetricDifference !== 'function') {
        def(sp, 'symmetricDifference', function (other) {
          var out = new Set(this);
          var self2 = this;
          each(other, function (v) {
            if (self2.has(v)) out.delete(v); else out.add(v);
          });
          return out;
        });
        needs = true;
      }
      if (typeof sp.isSubsetOf !== 'function') {
        def(sp, 'isSubsetOf', function (other) {
          var target = other instanceof Set ? other : new Set(other);
          var ok = true;
          this.forEach(function (v) { if (!target.has(v)) ok = false; });
          return ok;
        });
        needs = true;
      }
      if (typeof sp.isSupersetOf !== 'function') {
        def(sp, 'isSupersetOf', function (other) {
          var self2 = this;
          var ok = true;
          each(other, function (v) { if (!self2.has(v)) ok = false; });
          return ok;
        });
        needs = true;
      }
      if (typeof sp.isDisjointFrom !== 'function') {
        def(sp, 'isDisjointFrom', function (other) {
          var target = other instanceof Set ? other : new Set(other);
          var ok = true;
          this.forEach(function (v) { if (target.has(v)) ok = false; });
          return ok;
        });
        needs = true;
      }
    }

    /* ---- 不可变数组方法（Chrome 110；老 Safari 仍缺） ---- */
    if (typeof Array.prototype.toSorted !== 'function') {
      def(Array.prototype, 'toSorted', function (compare) {
        var copy = Array.prototype.slice.call(this);
        copy.sort(compare);
        return copy;
      });
      needs = true;
    }
    if (typeof Array.prototype.toReversed !== 'function') {
      def(Array.prototype, 'toReversed', function () {
        return Array.prototype.slice.call(this).reverse();
      });
      needs = true;
    }
    if (typeof Array.prototype.toSpliced !== 'function') {
      def(Array.prototype, 'toSpliced', function (start, deleteCount) {
        var copy = Array.prototype.slice.call(this);
        var extra = Array.prototype.slice.call(arguments, 2);
        var args = [start, deleteCount].concat(extra);
        Array.prototype.splice.apply(copy, args);
        return copy;
      });
      needs = true;
    }
    if (typeof Array.prototype.with !== 'function') {
      def(Array.prototype, 'with', function (index, value) {
        var copy = Array.prototype.slice.call(this);
        var i = index < 0 ? copy.length + index : index;
        if (i < 0 || i >= copy.length) throw new RangeError('Array.with: index out of range');
        copy[i] = value;
        return copy;
      });
      needs = true;
    }
    if (typeof Array.prototype.findLast !== 'function') {
      def(Array.prototype, 'findLast', function (fn, thisArg) {
        for (var i = this.length - 1; i >= 0; i--) {
          if (fn.call(thisArg, this[i], i, this)) return this[i];
        }
        return undefined;
      });
      needs = true;
    }
    if (typeof Array.prototype.findLastIndex !== 'function') {
      def(Array.prototype, 'findLastIndex', function (fn, thisArg) {
        for (var i = this.length - 1; i >= 0; i--) {
          if (fn.call(thisArg, this[i], i, this)) return i;
        }
        return -1;
      });
      needs = true;
    }
    if (typeof Object.hasOwn !== 'function') {
      def(Object, 'hasOwn', function (object, key) {
        return Object.prototype.hasOwnProperty.call(object, key);
      });
      needs = true;
    }

    /* ---- pdf.js 预览链路（Chrome 140/147） ---- */
    if (typeof Math === 'object' && Math && typeof Math.sumPrecise !== 'function') {
      def(Math, 'sumPrecise', function sumPrecise(numbers) {
        if (numbers == null || typeof numbers[Symbol.iterator] !== 'function') {
          throw new TypeError('Math.sumPrecise: argument must be iterable');
        }
        var sum = 0;
        for (var it = numbers[Symbol.iterator](), st = it.next(); !st.done; st = it.next()) {
          var n = st.value;
          if (typeof n !== 'number') throw new TypeError('Math.sumPrecise: non-number element');
          sum = sum + n;
        }
        return sum;
      });
      needs = true;
    }
    if (typeof Map === 'function' && typeof Map.prototype.getOrInsert !== 'function') {
      def(Map.prototype, 'getOrInsert', function (key, value) {
        if (!this.has(key)) this.set(key, value);
        return this.get(key);
      });
      needs = true;
    }
    if (typeof Map === 'function' && typeof Map.prototype.getOrInsertComputed !== 'function') {
      def(Map.prototype, 'getOrInsertComputed', function (key, callback) {
        if (typeof callback !== 'function') throw new TypeError('Map.getOrInsertComputed: callback must be a function');
        if (!this.has(key)) this.set(key, callback(key));
        return this.get(key);
      });
      needs = true;
    }
    if (typeof WeakMap === 'function' && typeof WeakMap.prototype.getOrInsert !== 'function') {
      def(WeakMap.prototype, 'getOrInsert', function (key, value) {
        if (!this.has(key)) this.set(key, value);
        return this.get(key);
      });
      needs = true;
    }
    if (typeof WeakMap === 'function' && typeof WeakMap.prototype.getOrInsertComputed !== 'function') {
      def(WeakMap.prototype, 'getOrInsertComputed', function (key, callback) {
        if (typeof callback !== 'function') throw new TypeError('WeakMap.getOrInsertComputed: callback must be a function');
        if (!this.has(key)) this.set(key, callback(key));
        return this.get(key);
      });
      needs = true;
    }

    /* ---- Uint8Array base64/hex（Chrome 140）——pdf.js base64 流与 wasm 路径在用 ---- */
    var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    if (typeof Uint8Array === 'function' && typeof Uint8Array.fromBase64 !== 'function') {
      def(Uint8Array, 'fromBase64', function fromBase64(source) {
        var s = String(source);
        var out = [];
        var buffer = 0;
        var bits = 0;
        for (var i = 0; i < s.length; i++) {
          var code = s.charCodeAt(i);
          if (code <= 32 || code === 61) continue;
          var ch = s.charAt(i);
          var v;
          if (ch === '+' || ch === '-') v = 62;
          else if (ch === '/' || ch === '_') v = 63;
          else v = B64.indexOf(ch);
          if (v < 0) throw new SyntaxError('Uint8Array.fromBase64: invalid character');
          buffer = ((buffer & 0x3f) << 6) | v;
          bits = bits + 6;
          buffer = buffer & 0xfff;
          if (bits >= 8) {
            bits = bits - 8;
            out.push((buffer >> bits) & 0xff);
          }
        }
        if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) {
          throw new SyntaxError('Uint8Array.fromBase64: invalid final bits');
        }
        return new Uint8Array(out);
      });
      needs = true;
    }
    var HEX_DIGITS = '0123456789abcdefABCDEF';
    if (typeof Uint8Array === 'function' && typeof Uint8Array.fromHex !== 'function') {
      def(Uint8Array, 'fromHex', function fromHex(source) {
        var s = String(source);
        if (s.length % 2 !== 0) throw new SyntaxError('Uint8Array.fromHex: odd length');
        var out = [];
        for (var i = 0; i < s.length; i += 2) {
          var hi = HEX_DIGITS.indexOf(s.charAt(i));
          var lo = HEX_DIGITS.indexOf(s.charAt(i + 1));
          if (hi < 0 || lo < 0) throw new SyntaxError('Uint8Array.fromHex: invalid character');
          out.push(((hi % 16) << 4) | (lo % 16));
        }
        return new Uint8Array(out);
      });
      needs = true;
    }
    if (typeof Uint8Array === 'function' && typeof Uint8Array.prototype.toHex !== 'function') {
      def(Uint8Array.prototype, 'toHex', function toHex() {
        var HEX = '0123456789abcdef';
        var out = '';
        for (var i = 0; i < this.length; i++) out += HEX[this[i] >> 4] + HEX[this[i] & 15];
        return out;
      });
      needs = true;
    }
    if (typeof Uint8Array === 'function' && typeof Uint8Array.prototype.toBase64 !== 'function') {
      def(Uint8Array.prototype, 'toBase64', function toBase64() {
        var binary = '';
        for (var i = 0; i < this.length; i++) binary += String.fromCharCode(this[i]);
        if (typeof btoa === 'function') return btoa(binary);
        var out = '';
        for (var j = 0; j < this.length; j += 3) {
          var a = this[j];
          var b = j + 1 < this.length ? this[j + 1] : -1;
          var c = j + 2 < this.length ? this[j + 2] : -1;
          out += B64.charAt(a >> 2);
          out += B64.charAt(((a & 3) << 4) | (b < 0 ? 0 : b >> 4));
          out += b < 0 ? '=' : B64.charAt(((b & 15) << 2) | (c < 0 ? 0 : c >> 6));
          out += c < 0 ? '=' : B64.charAt(c & 63);
        }
        return out;
      });
      needs = true;
    }

    return needs;
  }

  /* 暴露 patch 源码：PDFVIEW 页构造 Worker Blob 时整段前置（Worker realm 没有
     页面 polyfill，worker 内部同样在用 withResolvers/sumPrecise/getOrInsert）。 */
  self.__bcPatchSource = '(' + bcPatch.toString() + ')();';
  bcPatch();
})();

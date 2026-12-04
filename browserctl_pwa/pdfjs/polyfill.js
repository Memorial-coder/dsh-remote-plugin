/* pdf.js 6.3 前置 polyfill（Chrome 144 WebView < 145/147 必需）——对齐 kb/29.3 口径 */
(function () {
  try {
    if (typeof Math !== 'object') return;
    var MSP = 'sumPrecise';
    if (typeof Math[MSP] !== 'function') {
      // 与 147 原生口径一致：数组求和用扩展精度（acc 累加器近似即可，预览不做金融级精度）
      Object.defineProperty(Math, MSP, {
        value: function (items) {
          var sum = 0;
          for (var it = items[Symbol.iterator](), step = it.next(); !step.done; step = it.next()) {
            sum += step.value;
          }
          return sum;
        },
        writable: true, configurable: true,
      });
    }
    var GOC = 'getOrInsertComputed';
    if (typeof Map !== 'function' || typeof Map.prototype[GOC] === 'function') return;
    Object.defineProperty(Map.prototype, GOC, {
      value: function (key, callback) {
        if (this.has(key)) return this.get(key);
        var value = callback(key);
        this.set(key, value);
        return value;
      },
      writable: true, configurable: true,
    });
  } catch (e) { /* 环境异常不阻断预览 */ }
})();

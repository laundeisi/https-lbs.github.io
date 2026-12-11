# -*- coding: utf-8 -*-
import io, os, re

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tools.html")
s = io.open(p, encoding="utf-8").read()

# 1) line() 自动翻译标签
old_line = """      function line(label, value) {
        return '<div class="conv-line"><span>' + label + '</span><span>' + value + '</span></div>';
      }"""
new_line = """      function line(label, value) {
        var T = window.i18nText ? window.i18nText(label) : label;
        return '<div class="conv-line"><span>' + T + '</span><span>' + value + '</span></div>';
      }"""
assert old_line in s, "line() not found"
s = s.replace(old_line, new_line, 1)

# 2) 电池结果里的固定文案
old_batt = """            battResult.innerHTML = `
              <h4>Estimated Battery Life:</h4>
              <p class="highlight-val">${displayTime}</p>
              <p style="font-size: 0.85rem; color: var(--ink-soft); margin-top: 10px;">Average Current: ${avgCurrent.toFixed(3)} mA</p>
            `;
          } else {
            battResult.innerHTML = `<p style="color: var(--danger);">Please enter valid positive numbers.</p>`;
          }"""
new_batt = """            var T = window.i18nText || function (x) { return x; };
            battResult.innerHTML = `
              <h4>${T('Estimated Battery Life:')}</h4>
              <p class="highlight-val">${displayTime}</p>
              <p style="font-size: 0.85rem; color: var(--ink-soft); margin-top: 10px;">${T('Average current')}: ${avgCurrent.toFixed(3)} mA</p>
            `;
          } else {
            var T = window.i18nText || function (x) { return x; };
            battResult.innerHTML = `<p style="color: var(--danger);">${T('Please enter valid positive numbers.')}</p>`;
          }"""
assert old_batt in s, "battery block not found"
s = s.replace(old_batt, new_batt, 1)

# 3) ADC 结果
old_adc = """            adcResult.innerHTML = `
              <h4>Evaluation Result:</h4>
              <p>Your ADC has <strong>${Math.pow(2, bits)}</strong> discrete steps.</p>
              <p>The minimum detectable voltage change (1 LSB) is <strong>${lsbMv} mV</strong>.</p>
            `;"""
new_adc = """            var T = window.i18nText || function (x) { return x; };
            adcResult.innerHTML = `
              <h4>${T('Evaluation Result:')}</h4>
              <p>${T('Your ADC has')} <strong>${Math.pow(2, bits)}</strong> ${T('discrete steps.')}</p>
              <p>${T('The minimum detectable voltage change (1 LSB) is')} <strong>${lsbMv} mV</strong>.</p>
            `;"""
assert old_adc in s, "adc block not found"
s = s.replace(old_adc, new_adc, 1)

# 4) 区域提示与 ADC 说明改为静态句子 + i18nText
old_hint = """        hint.textContent = imperial
          ? 'Your region was detected as ' + info.region + ', which uses imperial units in specifications. The converter starts in \\u00b0F and inches.'
          : 'Your region was detected as ' + (info ? info.region : 'OTHER') + ', which uses metric units. The converter starts in \\u00b0C and millimetres.';"""
new_hint = """        var T = window.i18nText || function (x) { return x; };
        hint.textContent = T(imperial
          ? 'Imperial units detected for your region. The converter starts in \\u00b0F and inches.'
          : 'Metric units detected for your region. The converter starts in \\u00b0C and millimetres.');"""
assert old_hint in s, "hint block not found"
s = s.replace(old_hint, new_hint, 1)

old_note = """          adcNote.textContent = imperial
            ? 'Electrical units have no imperial counterpart: volts, milliamps and millivolt-per-bit are SI in every datasheet, so this calculator is unaffected by region.'
            : 'This calculator is unit-neutral: volts and milliamps are SI in every datasheet, so region does not change the result.';"""
new_note = """          var T2 = window.i18nText || function (x) { return x; };
          adcNote.textContent = T2(imperial
            ? 'Electrical units have no imperial counterpart: volts, milliamps and millivolt-per-bit are SI in every datasheet, so this calculator is unaffected by region.'
            : 'This calculator is unit-neutral: volts and milliamps are SI in every datasheet, so region does not change the result.');"""
assert old_note in s, "adc note not found"
s = s.replace(old_note, new_note, 1)

# 5) 语言切换后重算三块结果，让标签跟着变
old_listener = """      document.addEventListener('geo:region', function (e) { applyRegion(e.detail); });"""
new_listener = """      /* Re-render results when the language changes: their labels are built
         at runtime, so they must be rebuilt rather than walked. */
      var langSel = document.getElementById('lang-select');
      if (langSel) {
        langSel.addEventListener('change', function () {
          window.setTimeout(function () { convertTemp(); convertLength(); convertDelta(); }, 350);
        });
      }

      document.addEventListener('geo:region', function (e) { applyRegion(e.detail); });"""
assert old_listener in s, "listener not found"
s = s.replace(old_listener, new_listener, 1)

io.open(p, "w", encoding="utf-8").write(s)
print("tools.html 运行时翻译已接入")

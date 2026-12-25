const assert = require('node:assert/strict');

// A focused DOM node can still be clipped by a scrollport or covered by the next button.
module.exports = async function checkFocus(run, selector, pressed = false) {
  const result = await run(`(() => {
    const button = document.activeElement;
    if (!button.matches(${JSON.stringify(selector)} + ':focus-visible')) return 'wrong target: ' + (button.id || button.className || button.tagName);
    const r = button.getBoundingClientRect(), s = getComputedStyle(button);
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const points = [[x, y], [r.left + 1, y], [r.right - 2, y], [x, r.top + 1], [x, r.bottom - 2]];
    if (!points.every(([x, y]) => button.contains(document.elementFromPoint(x, y)))) return 'clipped or covered';
    const probe = document.createElement('span');
    probe.style.color = matchMedia('(forced-colors: active)').matches ? 'Highlight' : '${pressed ? 'currentColor' : 'var(--accent)'}';
    button.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    const width = parseFloat(s.outlineWidth);
    // Keep at least one device pixel inside the border shared with the next control.
    if (s.outlineStyle !== 'solid' || width < 1.6 || (-parseFloat(s.outlineOffset) - width) * devicePixelRatio < 0.8 ||
        s.outlineColor !== expected || s.outlineColor === s.backgroundColor) return s.outline + ' at ' + s.outlineOffset + ', expected ' + expected;
    return 'visible';
  })()`);
  assert.equal(result, 'visible', `${selector}: ${result}`);
};

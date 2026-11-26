// radio.js — the farm radio log. The voice is NAMED: MARTHA · FARM RADIO,
// the Golden Acres farm radio on the dawn watch — every line in the log is
// spoken by her, not by a generic "TOWER". The feed only ever reports things
// that actually happened in the game (clearances, passes, tank warnings,
// rain warnings). Rendered into #radio-log; the last 4 lines show, the full
// feed lives in the pilot log. Lines are kept short so none truncates.

const lines = [];
const MAX = 24;

export function radio(speaker, text) {
  lines.push({ speaker, text });
  if (lines.length > MAX) lines.shift();
  render();
}

export function radioLines() { return lines.slice(); }

function render() {
  const el = document.getElementById('radio-log');
  if (!el) return;
  const last = lines.slice(-4);
  el.innerHTML = '<div class="rhead">RADIO · MARTHA · FARM RADIO</div>' + last.map((l) =>
    `<div class="rline"><b class="${l.speaker === 'MARTHA · FARM RADIO' ? 'twr' : l.speaker === 'DUSTER-7' ? 'plt' : 'sys'}">${l.speaker}</b> ${l.text}</div>`,
  ).join('');
}

export function clearRadio() { lines.length = 0; render(); }

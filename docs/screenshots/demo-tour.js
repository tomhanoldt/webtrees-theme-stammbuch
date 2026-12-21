// A tour through the made-up family (docs/screenshots/demo-family.js) for the README's GIF.
// Load it after lupe.js on a page with that data; ?autoplay starts it, so does the key "d".
// Recorded with macOS screencapture -v, turned into a GIF with ffmpeg (palette) and gifsicle.
// Plays a fixed tour through the made-up family for a screen recording:
// press "d" (or call demo()). Uses only what a user does: wheel to pan,
// ctrl+wheel to zoom, clicks.
(() => {
  const stage = document.getElementById('lupe-stage');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ease = t => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
  const centre = () => { const b = stage.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; };
  // glide the map by (dx, dy) screen pixels over ms, as a trackpad would
  async function pan(dx, dy, ms) {
    const steps = Math.round(ms / 16); let px = 0, py = 0;
    for (let i = 1; i <= steps; i++) {
      const k = ease(i / steps), x = dx * k, y = dy * k;
      const c = centre();
      stage.dispatchEvent(new WheelEvent('wheel', { deltaX: x - px, deltaY: y - py, clientX: c.x, clientY: c.y, bubbles: true, cancelable: true }));
      px = x; py = y; await wait(16);
    }
  }
  async function zoom(amount, ms) {
    const steps = Math.round(ms / 16);
    for (let i = 0; i < steps; i++) {
      const c = centre();
      stage.dispatchEvent(new WheelEvent('wheel', { deltaY: amount / steps, ctrlKey: true, clientX: c.x, clientY: c.y, bubbles: true, cancelable: true }));
      await wait(16);
    }
  }
  const node = name => [...document.querySelectorAll('#lupe-world [data-id]')].find(g => g.textContent.includes(name));
  const click = el => el && el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0, clientY: 0, detail: 1 }));
  const view = v => document.querySelector(`input[name="lupe-view"][value="${v}"]`).click();
  async function demo() {
    view('lens'); await wait(1200);
    await pan(-260, -200, 2600); await wait(500);    // up the father's line
    await pan(80, 420, 2600); await wait(500);       // down to the mother's
    await pan(180, -220, 1800); await wait(400);     // back
    click(node('Georg Becker')); await wait(1800);   // a relative: the way to the anchor
    await zoom(-35, 700); await wait(600);           // closer
    document.getElementById('lupe-center').click(); await wait(1600);
    view('tree'); await wait(1400);
    await zoom(45, 700); await wait(400);            // further out
    await pan(-420, -120, 2400); await wait(500);
    click(node('Fritz Becker')); await wait(1800);
    // the page starts with the direct line alone
    document.getElementById('lupe-siblings').click(); await wait(2400);  // its brothers and sisters join
    document.getElementById('lupe-around').click(); await wait(2600);    // and the rest of the family, faint
    document.getElementById('lupe-around').click(); await wait(1400);
    document.getElementById('lupe-siblings').click(); await wait(2000);  // back to the line alone
  }
  window.demo = demo;
  addEventListener('keydown', e => { if (e.key === 'd' && !e.target.closest('input')) demo(); });
})();
// ?autoplay starts the tour by itself (for recordings in a window no tool controls)
if (location.search.includes('autoplay')) {
  try { localStorage.clear(); } catch (e) { /* private mode */ }
  setTimeout(() => window.demo(), 2500);
}

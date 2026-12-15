/* A service message too long for its row scrolls through it, like the text on a platform sign, instead of being cut off.
   The message is drawn twice, end to end, and moved left by one copy's width, so the loop has no jump.
   The list is rebuilt every second, so the position comes from the clock: a rebuilt row carries on where the old one was. */
const TICKER = { pxPerSecond: 70, gapPx: 30 };
function runTickers(root) {
  for (const box of root.querySelectorAll(".tick")) {
    const text = box.firstElementChild;
    if (!text || text.scrollWidth <= box.clientWidth) continue;   // it fits: leave it still
    const seconds = (text.scrollWidth + TICKER.gapPx) / TICKER.pxPerSecond;
    box.innerHTML = `<span class="tick-run" style="animation-duration:${seconds.toFixed(2)}s;animation-delay:-${(Date.now() / 1000 % seconds).toFixed(2)}s">${text.outerHTML}${text.outerHTML.replace("<span", '<span class="again" aria-hidden="true"')}</span>`;
  }
}

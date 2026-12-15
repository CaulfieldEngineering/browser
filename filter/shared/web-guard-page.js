// The one part of the page guard (web-guard.js) that runs in the page's own world: a shadow root a page makes is kept
// open and announced (an event on its host), so the guard, in its own world, can watch what is drawn inside it
// (a picture inside a shadow root would otherwise be out of the guard's sight). It changes
// nothing else and holds no state; a page that removes it only loses the announcement, not the guard's sweep.
(function () {
  const E = typeof Element !== 'undefined' && Element.prototype;
  if (!E || !E.attachShadow || E.attachShadow.__wg) return;
  const orig = E.attachShadow;
  const wrapped = function attachShadow(init) {
    const root = orig.call(this, Object.assign({}, init, { mode: 'open' }));
    try { this.dispatchEvent(new CustomEvent('__wg_shadow', { bubbles: true, composed: true })); } catch (e) {}
    return root;
  };
  Object.defineProperty(wrapped, '__wg', { value: true });
  E.attachShadow = wrapped;
})();

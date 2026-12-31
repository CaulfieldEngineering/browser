// The YouTube app on the iPhone (ios/Browser/YouTube.swift): YouTube's mobile page (m.youtube.com), tidied. Runs in the
// filter's world, in the main frame, on youtube.com only. It only hides, in place, never moves YouTube's layout:
//   - Shorts: the Shorts tab in YouTube's bottom bar (the hide rules take the shelves and tiles, and a Shorts address
//     goes to YouTube's home; the same rule as on the laptop).
//   - YouTube's Incognito, and every control that clears or pauses its watch or search history or removes a video
//     or a past search from it (menu rows, settings switches, the buttons of a dialog about history, the remove
//     control beside a past search): the app keeps History, and nothing in it hides or clears what was watched or searched.
//   - "Open App" and "Get the app" prompts (the real app is beside this one; the links to it do nothing here).
// Found by YouTube's own element names and exact words, never "any element containing a word".
(function (run) { const G = globalThis.FilterGate; if (G && G.when) G.when(run); else run(); })(function () {
  'use strict';
  const g = globalThis;
  if (g.__ytTidy || typeof location === 'undefined' || !/(^|\.)youtube\.com$/i.test(location.hostname)) return;
  const B = g.IGFilterBridge;
  const stat = (n) => { try { B && B.stat && B.stat(n); } catch (e) {} };
  const state = (g.__ytTidy = { hidden: 0, reasons: {} });

  // The words of the controls that hide or clear history, and Incognito, as YouTube writes them (lower case, exact).
  const HISTORY = ['turn on incognito', 'incognito', 'turn off incognito', 'clear all watch history', 'clear watch history',
    'pause watch history', 'clear all search history', 'clear search history', 'pause search history',
    'remove from watch history', 'remove from history', 'manage all history', 'manage all activity', 'clear history'];
  const PROMPTS = ['open app', 'get the app', 'open in app', 'open youtube app', 'switch to the app'];
  // What a menu row or a button is, on m.youtube.com; the row is what goes.
  const ROW = 'ytm-menu-service-item-renderer, ytm-menu-navigation-item-renderer, ytm-menu-item, ytm-compact-link-renderer, ' +
    'ytm-setting-generic-category, ytm-settings-switch-renderer, ytm-account-item-renderer, ytm-button-renderer, yt-list-item-view-model, ' +
    '[role="menuitem"], [role="option"], [role="listitem"], button, a';

  const css = '[data-ytt-gone]{display:none !important}';
  const addStyle = () => { const p = document.head || document.documentElement; if (p && !document.getElementById('ytt-style')) { const s = document.createElement('style'); s.id = 'ytt-style'; s.textContent = css; p.appendChild(s); } };
  const words = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const hide = (el, why) => {
    if (!el || el.hasAttribute('data-ytt-gone') || el === document.body || el === document.documentElement) return;
    el.setAttribute('data-ytt-gone', why);
    state.hidden++; state.reasons[why] = (state.reasons[why] || 0) + 1;
    stat('yt-tidy-' + why);
  };

  function apply() {
    addStyle();
    // Shorts, in the bottom bar: the tab marked pivot-shorts, or the tab whose words are exactly "Shorts".
    for (const tab of document.querySelectorAll('ytm-pivot-bar-item-renderer')) {
      if (tab.querySelector('.pivot-shorts') || words(tab) === 'shorts') hide(tab, 'shorts');
    }
    // Incognito and the history controls; the app prompts.
    for (const el of document.querySelectorAll(ROW)) {
      if (el.hasAttribute('data-ytt-gone') || el.closest('[data-ytt-gone]')) continue;
      const w = words(el);
      if (!w || w.length > 40) continue;
      const why = HISTORY.includes(w) ? 'history' : PROMPTS.includes(w) ? 'prompt' : null;
      if (!why) continue;
      // The row around a button or link, when it is one of YouTube's menu rows; else the control itself.
      const row = el.parentElement && el.parentElement.closest('ytm-menu-service-item-renderer, ytm-menu-navigation-item-renderer, ytm-menu-item, ytm-compact-link-renderer, yt-list-item-view-model, [role="menuitem"]');
      hide(row && words(row) === w ? row : el, why);
    }
    applyMore();
  }

  // Settings switches whose row starts with a history control's words and goes on to describe it.
  const SWITCH_ROW = 'ytm-settings-switch-renderer, ytm-setting-generic-category, yt-list-item-view-model, [role="listitem"]';
  const STARTS = ['pause watch history', 'pause search history', 'turn on incognito', 'turn off incognito', 'clear watch history', 'clear search history', 'clear all watch history', 'clear all search history'];
  // Dialogs and sheets about history (YouTube's "Remove from search history?" and its plain Remove button), and the
  // remove control beside a past search in the search box.
  const DIALOG = '[role="dialog"], [role="alertdialog"], ytm-dialog, ytm-bottom-sheet-renderer, ytm-alert-with-button-renderer, bottom-sheet-container, tp-yt-paper-dialog';
  const ACTIONS = /^(remove|delete|clear|pause|turn on|turn off|ok|yes)\b/;
  const SUGGESTIONS = 'ytm-search-suggestion, .searchbox-dropdown, ytm-searchbox [role="listbox"], [role="listbox"]';
  function applyMore() {
    for (const row of document.querySelectorAll(SWITCH_ROW)) {
      if (row.closest('[data-ytt-gone]')) continue;
      const w = words(row);
      if (w.length < 200 && STARTS.some((x) => w.startsWith(x))) hide(row, 'history');
    }
    for (const d of document.querySelectorAll(DIALOG)) {
      if (d.closest('[data-ytt-gone]')) continue;
      const w = (d.textContent || '').replace(/\s+/g, ' ').toLowerCase();
      if (!/(watch|search) history|incognito/.test(w)) continue;
      for (const b of d.querySelectorAll('button, [role="button"], ytm-button-renderer, a')) {
        if (!b.closest('[data-ytt-gone]') && ACTIONS.test(words(b))) hide(b, 'history');
      }
    }
    for (const list of document.querySelectorAll(SUGGESTIONS)) {
      for (const b of list.querySelectorAll('button, [role="button"]')) {
        const w = words(b);
        if (!b.closest('[data-ytt-gone]') && /^(remove|delete)\b/.test(w)) hide(b, 'history');
      }
    }
  }

  let t = 0;
  const soon = () => { if (!t) t = setTimeout(() => { t = 0; apply(); }, 60); };
  new MutationObserver(soon).observe(document, { childList: true, subtree: true, characterData: true });
  document.addEventListener('DOMContentLoaded', apply, { once: true });
  setInterval(apply, 1500);
  apply();
});

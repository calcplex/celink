// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 CalcPlex. Part of celink: https://github.com/calcplex/celink
//
// The exit test mode panel, one for every calculator: one button. A click
// uses the calculator this site was allowed when it is plugged in, else
// opens the browser's device list, and the exit runs as soon as one is
// picked. The transport (ce-exit.mjs for the TI-84 Plus CE, the TI-84 Evo's
// over Web Serial) says how a calculator is found and exited and has the
// calculator's own lines; everything else is here: the shared words, the
// in-flight guard, the counting and the feedback box.
//
// The panel is the game pages' send box (.evo-sendbox): the line on top, the
// button, the status under it. After a good exit the line on top says so and
// keeps saying it until the next click: an unplug does not take it back, and
// neither does a replug, which the page cannot tell from a calculator that
// restarts on its own after the exit.
//
// Counting (analytics; fixed vocabularies, nothing personal). Every page that
// mounts this panel sends the same events; the page path tells them apart:
//   exit_test_mode_unsupported {reason}   this browser can't (browser | mobile | not_loaded)
//   exit_test_mode_shown                  the button is ready
//   exit_test_mode_click                  the button was clicked
//   exit_test_mode_list                   the device list opened
//   exit_test_mode_connect {reason, picker}  the list closed: ok, or why not
//   exit_test_mode_cancel {picker}        it closed with nothing picked
//   exit_test_mode_wrong                  the other calculator was picked
//   exit_test_mode_start                  the exit went to a picked calculator
//   exit_test_mode_success {picker} / exit_test_mode_fail {reason, open_detail, picker}
//                                         unless the transport counts them itself
//   exit_test_mode_feedback {reason}      a report was sent (the last outcome)
//
// The feedback box is feedback-box.mjs, the CE download pages' own:
// "Something not working? Tell us" under the panel opens it, and it opens by
// itself under a failed exit. What the page knows when the box opens rides in
// front of the student's words: the tool, the calculator, the last outcome,
// the browser and the computer (one coarse word each) and the page. A preview
// posts nothing.
import { esc, platformName, track } from './core.mjs';
import { feedbackBox } from './feedback-box.mjs';

// The words both calculators share; `short` is the calculator's short name.
export const WORDS = {
  checking: 'Checking your browser…',
  plug: short => `Plug your ${short} into this computer, turn it on, and click Exit test mode.`,
  ready: '<strong>Calculator connected.</strong> Click Exit test mode below.',
  shut: '<strong>Calculator not connected.</strong>',
  picking: 'Select your calculator in the popup…',
  working: 'Taking the calculator out of test mode…',
  done: '<strong>Test mode is off.</strong>',
  notLoaded: "The tool didn't load properly. <strong>Reload the page</strong> and try again. If that doesn't help, hold <strong>Shift</strong> while you click reload to fetch a fresh copy.",
  fbAsk: "What didn't work?",
  fbAskFailed: 'What happened?',
};

/** The browser as one coarse word and its major version ("chrome 131"); '' when it doesn't say. */
export function browserName(nav = globalThis.navigator) {
  const brands = nav?.userAgentData?.brands;
  if (Array.isArray(brands)) {
    const pick = ['Microsoft Edge', 'Google Chrome', 'Opera', 'Chromium']
      .map(b => brands.find(x => x.brand === b)).find(Boolean);
    if (pick) return `${pick.brand.replace(/^(Microsoft|Google) /, '').toLowerCase()} ${String(pick.version).split('.')[0]}`;
  }
  const ua = String(nav?.userAgent ?? '');
  const m = /\b(Edg|Firefox|Chrome|Version)\/(\d+)/.exec(ua.replace(/Chrome\/[\d.]+ (?=.*Edg\/)/, ''));
  if (!m) return '';
  const name = { Edg: 'edge', Firefox: 'firefox', Chrome: 'chrome', Version: /Safari/.test(ua) ? 'safari' : '' }[m[1]];
  return name ? `${name} ${m[2]}` : '';
}

/**
 * Wire the panel inside `root` to `transport`. `nav` stands in for
 * navigator (the feedback tag's browser and computer). Returns the click
 * handler's promise maker, for tests.
 */
export function mount(root, transport, { nav = globalThis.navigator } = {}) {
  if (!root || !transport) return null;
  const $ = sel => root.querySelector(sel);
  const conn = $('.exit-conn');
  const btn = $('.exit-btn');
  const status = $('.exit-status');
  const fbSlot = $('.exit-fb-slot');
  const fbOpen = $('.exit-fb-open');
  const fbLine = $('.exit-fb-line');  // "Something not working? Tell us", hidden while the box is open
  const T = transport;
  const base = new Map([[conn, conn.className], [status, status.className]]);
  const say = (el, cls, html) => { el.className = base.get(el) + (cls ? ` ${cls}` : ''); el.innerHTML = html; };
  let busy = false;
  let shut = false;       // plugged in, but the last click could not open it
  let done = false;       // the last exit landed: the line on top says so until the next click
  let last = '';          // the last outcome, for the feedback tag and event
  let picker = '';        // this click's device list, when one was shown
  let listShown = false;  // a device list was opened on this page load
  const crossLink = () => `<a href="${esc(T.other.href)}">Use the ${esc(T.other.short)} tool</a>.`;
  const notListed = T.listShowsOther ? '' : `Have a ${esc(T.other.name)}? It won't show in the list. ${crossLink()}`;
  const lines = (...parts) => parts.filter(Boolean).join('<br>');
  // A transport's help block (.ce-fix) goes in the send box's help card, as
  // the game pages' box shows its help: centred in the box's text column
  // (.evo-status.evo-box), framed by the CE stylesheet's card (.ce-card-status).
  const helpCard = html => (html.startsWith('<div class="ce-fix') ? 'evo-box ce-card-status is-bad' : '');
  // Made before the can't-run return, which still wires the box.
  const feedback = feedbackBox({
    prefix: 'Exit test mode',
    track: () => track('exit_test_mode_feedback', { reason: (last.split(': ')[1] || last || 'none').replace(/\s+/g, '_') }),
  });

  const kind = T.support();
  if (kind) {
    track('exit_test_mode_unsupported', { reason: kind });
    say(conn, 'warn', `<p class="msg">${kind === 'not_loaded' ? WORDS.notLoaded : T.unsupportedHtml(kind)}</p>`);
    btn.disabled = true;
    // the box above is the whole message: no button that can do nothing
    // (inline, as the send box's row is display:flex, which [hidden] loses to)
    (btn.closest('.evo-actions') ?? btn).style.display = 'none';
    last = `unsupported: ${kind}`;
    wireFeedback();
    return null;
  }

  function paint(present) {
    if (present && shut) say(conn, '', `<p class="msg">${WORDS.shut}</p>`);
    else if (present) say(conn, 'ok', `<p class="msg">${WORDS.ready}</p>`);
    else say(conn, '', `<p class="msg">${WORDS.plug(T.short)}</p>${listShown ? '' : T.hintHtml()}`);
  }
  async function refresh() {
    if (busy || done) return;
    const present = await T.present();
    if (busy || done) return;
    paint(present);
  }

  function failed(err, { box = true } = {}) {
    const reason = T.reason(err);
    last = `fail: ${reason}`;
    shut = reason === 'open_failed';
    const html = T.failHtml(err) ?? '';
    say(status, helpCard(html) || 'err', html);
    if (box) openFeedback(true);
  }

  async function run() {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    closeFeedback();
    say(status, '', '');
    picker = '';
    track('exit_test_mode_click', {});
    try {
      // 1. the calculator: the allowed one when it is plugged in, else the list
      const here = await T.present();
      if (done) { done = false; paint(here); }
      if (!here) {
        track('exit_test_mode_list', {});
        listShown = true;
        say(status, '', lines(WORDS.picking, notListed));
        try {
          await T.pick();
          picker = T.pickerParams().picker || '';
          track('exit_test_mode_connect', { reason: 'ok', ...T.pickerParams() });
        } catch (err) {
          picker = T.pickerParams(err).picker || '';
          track('exit_test_mode_connect', { reason: T.reason(err), ...T.pickerParams(err) });
          if (T.isWrong(err)) {
            last = 'wrong calculator';
            track('exit_test_mode_wrong', {});
            say(status, '', `That's a ${esc(T.other.name)}. ${crossLink()}`);
            return;
          }
          if (T.isCancel(err)) {
            last = 'cancelled';
            track('exit_test_mode_cancel', picker ? { picker } : {});
            const html = lines(notListed, T.failHtml(err));
            say(status, helpCard(html), html);
            return;
          }
          failed(err);
          return;
        }
      }
      // 2. the exit, at once
      track('exit_test_mode_start', {});
      say(status, '', WORDS.working);
      try {
        await T.exit();
      } catch (err) {
        if (!T.countsExit) {
          const detail = T.openDetail(err);
          track('exit_test_mode_fail', { reason: T.reason(err), ...(detail && { open_detail: detail }), ...(picker ? { picker } : {}) });
        }
        failed(err);
        return;
      }
      if (!T.countsExit) track('exit_test_mode_success', picker ? { picker } : {});
      last = 'done';
      done = true;
      shut = false;
      say(conn, 'ok', `<p class="msg">${WORDS.done}</p>`);
      say(status, '', '');
    } finally {
      busy = false;
      btn.disabled = false;
      refresh();
    }
  }

  btn.addEventListener('click', run);
  // A fix's own "Connect again" runs the same click.
  status.addEventListener('click', e => {
    if (e.target.closest?.('.ce-connect-again')) run();
  });

  // ---- the feedback box (feedback-box.mjs): its tag is the outcome (note),
  // then this click's list, the browser and the computer (route)
  function openFeedback(afterFail = false) {
    if (!fbSlot) return;
    const old = fbSlot.querySelector('.ce-fb');
    const text = old?.querySelector('textarea')?.value ?? '';
    const route = [picker && `picker ${picker}`, browserName(nav), platformName(nav)].filter(Boolean).join(' · ');
    fbSlot.innerHTML = feedback.html(T.name, { ask: afterFail ? WORDS.fbAskFailed : WORDS.fbAsk, note: last || 'no exit yet', route, text });
    if (fbLine) fbLine.hidden = true;
    if (!afterFail) fbSlot.querySelector('textarea').focus();
  }
  function closeFeedback() {
    const fb = fbSlot?.querySelector('.ce-fb');
    if (fb && !fb.querySelector('textarea')?.value.trim()) {
      fbSlot.innerHTML = '';
      if (fbLine) fbLine.hidden = false;
    }
  }
  function wireFeedback() {
    if (!fbSlot) return;
    fbOpen?.addEventListener('click', e => { e.preventDefault(); openFeedback(false); });
    feedback.watch(fbSlot);
  }

  wireFeedback();
  T.watch(() => { shut = false; refresh(); });
  track('exit_test_mode_shown', {});
  refresh();
  return run;
}

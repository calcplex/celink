// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 CalcPlex. Part of celink: https://github.com/calcplex/celink
/*
 * Portions derived from libticalcs and libtifiles (tilibs; see CREDITS.md in
 * the celink repository), whose files carry these notices:
 *   Copyright (C) 1999-2005  Romain Liévin
 *   Copyright (C) 1999-2005  Romain Lievin
 *
 * This program is distributed in the hope that it will be useful, but
 * WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY
 * or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License
 * for more details.
 */
//
// What the CalcPlex pages share: the install route for each CE OS version,
// the pinned arTIfiCE release files, the strict file checks that stand in
// front of the cable, the error wording and the analytics vocabulary.
import { CALC_ERRORS, LINK_LOST, EVO_PRODUCT_ID } from '../celink.mjs';
import { APP_MAGIC, TYPE, checksum, parseAppFile } from '../tifiles.mjs';

/** An Error with a stable `code` for analytics; its message is written for the student. */
export function refusal(code, message, details = {}) {
  return Object.assign(new Error(message), { code, ...details });
}

export async function digest(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...hash].map(x => x.toString(16).padStart(2, '0')).join('');
}

// Programs, AppVars and groups share one table of names. Math values live
// apart: the real A that `5→A` leaves behind never blocks program A.
export const NAMED = [TYPE.PROGRAM, TYPE.PROTECTED_PROGRAM, TYPE.APPVAR, TYPE.TEMP_PROGRAM, TYPE.GROUP];

export const TICONNECT_URL = 'https://education.ti.com/en/products/computer-software/ti-connect-ce-sw.html';

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * The install route for a CE OS version:
 *   'native'       5.4 and earlier, assembly runs as it is
 *   'v21'          5.5 to 5.8.4, arTIfiCE v2.1 (one file, program A)
 *   'v3'           5.8.5, arTIfiCE v3 (two files and an app that stays)
 *   'unsupported'  newer than any published jailbreak
 *   'unknown'      not a CE version at all
 */
export function compatibility(version) {
  if (!/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(version)) return 'unknown';
  const [major, minor, micro] = version.split('.').map(Number);
  if (major !== 5) return 'unknown';
  if (minor <= 4) return 'native';
  if (minor < 8 || (minor === 8 && micro <= 4)) return 'v21';
  if (minor === 8 && micro === 5) return 'v3';
  return 'unsupported';
}

// How the installer names each route. A reason never suggests changing the OS.
export const ROUTES = {
  native: {
    label: 'No jailbreak needed',
    heading: 'No jailbreak needed',
    reason: 'Assembly programs already run on this version.',
  },
  v21: {
    label: 'arTIfiCE v2.1',
    heading: 'This calculator needs arTIfiCE v2.1',
    reason: 'arTIfiCE v2.1 covers 5.5 through 5.8.4. It is one file and it becomes program A.',
  },
  v3: {
    label: 'arTIfiCE v3',
    heading: 'This calculator needs arTIfiCE v3',
    reason: 'arTIfiCE v3 is the version that covers 5.8.5. It is two files and an app that stays on the calculator.',
  },
  unsupported: {
    label: 'No jailbreak yet',
    heading: 'arTIfiCE does not cover this version yet',
    reason: 'No published jailbreak covers this version yet.',
  },
  unknown: {
    label: 'Version not recognised',
    heading: 'The version could not be read',
    reason: 'This version was not recognised.',
  },
};

/** True on OS 5.2 and earlier, where an assembly program starts through Asm(. */
export function needsAsm(version) {
  return compatibility(version) === 'native' && Number(version.split('.')[1]) < 3;
}

/** True on OS 5.3.0 and later, which start archived programs, assembly included, from prgm. */
export function launchesArchived(version) {
  if (!/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(version)) return false;
  const [major, minor] = version.split('.').map(Number);
  return major === 5 && minor >= 3;
}

/**
 * How to start the assembly program `name`, as one sentence. `route` is the
 * calculator's start route when the page knows its tools (gamesend's
 * startRoute: v21 with AsmHook2 starts from prgm, as v3). `python` is
 * inspect's `pythonApp`: with TI's Python app on it, prgm first asks for
 * TI-Basic or Python.
 */
export function startHint(version, name, route = compatibility(version), python = false) {
  if (route === 'v21') return `Press ${prgmStep(python)}, run A, and pick ${name}.`;
  // The home screen line is Asm(prgmNAME, with no closing parenthesis.
  if (needsAsm(version)) return `Start it with Asm(: press 2nd, then 0 to open the catalog, scroll down to Asm( and press enter, then press prgm, pick ${name}, and press enter.`;
  return prgmHint(name, python);
}
const prgmStep = python => (python ? 'prgm, choose TI-Basic' : 'prgm');
/** How to start `name` from the prgm list: every TI-Basic program, on any OS. */
export function prgmHint(name, python = false) {
  return `Press ${prgmStep(python)}, pick ${name}, and press enter twice.`;
}

// The keypad strip with prgm boxed, a crop of a photo of the calculator,
// at twice the width it is shown.
export const PRGM_KEY = { src: '/images/ce/ce-prgm-key.webp', width: 720, height: 246, alt: 'The prgm key highlighted on the TI-84 Plus CE keypad' };

// The prgm key inside a sentence: the key as printed, with a small "?". A
// mouse resting on it, a click or tap, or Enter opens PRGM_KEY in a box under
// the sentence (mountKeyHelp). `prefix` names the classes, so each page
// styles it in its own stylesheet:
//   <prefix>-keyhelp      the button; aria-expanded="true" while its picture shows
//   <prefix>-keyhelp-q    the "?" inside it
//   <prefix>-keyhelp-pop  the picture's box, one per page, hidden while closed
export function keyHelpHtml(prefix) {
  const p = esc(prefix);
  return `<button type="button" class="${p}-keyhelp" aria-expanded="false" aria-controls="${p}-keyhelp-pop"><kbd>prgm</kbd><span class="${p}-keyhelp-q" aria-hidden="true">?</span></button>`;
}

/** `text` escaped for HTML, with its first "prgm" as keyHelpHtml(prefix). */
export function withKeyHelp(text, prefix) {
  const s = String(text);
  const at = s.search(/\bprgm\b/);
  return at < 0 ? esc(s) : esc(s.slice(0, at)) + keyHelpHtml(prefix) + esc(s.slice(at + 4));
}

// A "?" with its own words (os540.mjs: why update to OS 5.4.0): the prgm
// key's button and box, the words in place of the picture (mountKeyHelp
// reads data-help). `label` names the button for screen readers.
export function helpHtml(prefix, text, label) {
  const p = esc(prefix);
  return `<button type="button" class="${p}-keyhelp" data-help="${esc(text)}" aria-label="${esc(label)}" aria-expanded="false" aria-controls="${p}-keyhelp-pop"><span class="${p}-keyhelp-q" aria-hidden="true">?</span></button>`;
}

// The box: its width, the space it keeps from the viewport's sides and from
// the sentence, and how long a mouse rests before it opens or leaves before
// it closes (ms).
export const KEY_HELP = { width: 340, gutter: 16, gap: 8, openDelay: 150, closeDelay: 250 };

/** The box's width in a viewport `viewWidth` CSS pixels wide. */
export function keyHelpWidth(viewWidth) {
  return Math.max(0, Math.min(KEY_HELP.width, viewWidth - 2 * KEY_HELP.gutter));
}

/**
 * Where the box goes, in viewport pixels (it is position: fixed): under the
 * paragraph or list item that holds the key (`block`), so it never covers the
 * sentence it explains; above that block only when it does not fit under it
 * and does above. Its left edge lines up with the key's, pulled in to keep
 * the gutter on both sides. `key` and `block` are client rects.
 */
export function keyHelpPlace({ key, block, width, height, view }) {
  const { gutter, gap } = KEY_HELP;
  const left = Math.max(gutter, Math.min(key.left, view.width - gutter - width));
  const below = block.bottom + gap;
  const above = block.top - gap - height;
  const top = below + height > view.height - gutter && above >= gutter ? above : below;
  return { left, top };
}

/**
 * Wires every keyHelpHtml(prefix) button on the page to one box holding the
 * picture, added to the end of the body. It opens when a mouse rests on the
 * key (and stays while the mouse moves onto the box), on a click or tap, and
 * on Enter or Space; a click or tap keeps it open until the key is clicked
 * again. Escape, a click outside the key and the box, or focus moving away
 * from a key opened by click closes it. Touch never opens it by hover. The
 * picture loads on the first open. `onOpen` runs once per page load, on the
 * first open. Returns { close, refresh }: call refresh() after repainting
 * anything that may hold the key, so a box whose key was painted away closes
 * and one whose key moved follows it.
 */
export function mountKeyHelp(prefix, { onOpen = () => {}, doc = globalThis.document, win = globalThis.window } = {}) {
  const cls = `${prefix}-keyhelp`;
  let pop = doc.getElementById(`${cls}-pop`);
  // A second call on the same page hands back the first one's controls.
  if (pop?.keyHelp) return pop.keyHelp;
  if (!pop) {
    pop = doc.createElement('div');
    pop.id = `${cls}-pop`;
    pop.className = `${cls}-pop`;
    pop.hidden = true;
    pop.style.position = 'fixed';
    const pic = doc.createElement('img');
    pic.setAttribute('alt', PRGM_KEY.alt);
    pic.setAttribute('width', String(PRGM_KEY.width));
    pic.setAttribute('height', String(PRGM_KEY.height));
    pic.setAttribute('decoding', 'async');
    const x = doc.createElement('button');
    x.setAttribute('type', 'button');
    x.className = `${cls}-x`;
    x.setAttribute('aria-label', 'Close');
    x.textContent = '×';
    pop.append(pic, x);
    doc.body.append(pop);
  }
  const img = pop.querySelector('img');
  let key = null, pinned = false, opened = false, openTimer = 0, closeTimer = 0;
  const keyOf = t => t?.closest?.(`.${cls}`) ?? null;
  const inPop = t => !!t && pop.contains(t);
  const stopTimers = () => { win.clearTimeout(openTimer); win.clearTimeout(closeTimer); };

  function place() {
    if (!key) return;
    const view = { width: doc.documentElement.clientWidth, height: win.innerHeight };
    const width = keyHelpWidth(view.width);
    pop.style.width = `${width}px`;
    const block = key.closest('p, li') || key;
    const { left, top } = keyHelpPlace({ key: key.getBoundingClientRect(), block: block.getBoundingClientRect(), width, height: pop.offsetHeight, view });
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }
  function open(k, pin) {
    stopTimers();
    if (!k.isConnected) return;
    if (key && key !== k) key.setAttribute('aria-expanded', 'false');
    if (!key) {
      win.addEventListener('scroll', place, { passive: true, capture: true });
      win.addEventListener('resize', place);
    }
    key = k;
    pinned = pin;
    if (!img.getAttribute('src')) img.setAttribute('src', PRGM_KEY.src);
    // A helpHtml key: its words, not the picture.
    const words = k.getAttribute('data-help') || '';
    let note = pop.querySelector(`.${cls}-note`);
    if (words && !note) {
      note = doc.createElement('p');
      note.className = `${cls}-note`;
      pop.append(note);
    }
    if (note) {
      note.textContent = words;
      note.hidden = !words;
    }
    img.hidden = !!words;
    k.setAttribute('aria-expanded', 'true');
    pop.hidden = false;
    place();
    if (!opened) {
      opened = true;
      onOpen();
    }
  }
  function close() {
    stopTimers();
    if (!key) return;
    key.setAttribute('aria-expanded', 'false');
    key = null;
    pinned = false;
    pop.hidden = true;
    win.removeEventListener('scroll', place, { capture: true });
    win.removeEventListener('resize', place);
  }

  doc.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const k = keyOf(e.target);
    if (k === key || (key && inPop(e.target))) win.clearTimeout(closeTimer);
    if (k && k !== key) {
      win.clearTimeout(openTimer);
      openTimer = win.setTimeout(() => open(k, false), KEY_HELP.openDelay);
    }
  });
  doc.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse') return;
    const from = keyOf(e.target) || (inPop(e.target) ? pop : null);
    const to = e.relatedTarget;
    if (!from || (to && (from.contains(to) || inPop(to) || (key && key.contains(to))))) return;
    win.clearTimeout(openTimer);
    if (key && !pinned) closeTimer = win.setTimeout(close, KEY_HELP.closeDelay);
  });
  doc.addEventListener('click', e => {
    if (key && inPop(e.target) && e.target.closest?.(`.${cls}-x`)) {
      const k = key;
      close();
      k.focus?.();
      return;
    }
    const k = keyOf(e.target);
    if (k) {
      if (k === key && pinned) close();
      else open(k, true);
    } else if (key && !inPop(e.target)) {
      close();
    }
  });
  doc.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  doc.addEventListener('focusout', e => {
    const to = e.relatedTarget;
    if (key && pinned && e.target === key && to && !inPop(to) && keyOf(to) !== key) close();
  });
  pop.keyHelp = {
    close,
    refresh() {
      if (key && !key.isConnected) close();
      else place();
    },
  };
  return pop.keyHelp;
}

// "Game didn't start?" under a Sent message: what each route may have gone
// wrong, as [id, label]. The ids are the analytics vocabulary.
export const START_CHOICES = {
  v3: [['invalid', 'It says ERROR: INVALID'], ['not_listed', "I can't find it in prgm"], ['other', 'Something else']],
  v21: [['error', 'It shows an error'], ['no_a', "I can't find A in prgm"], ['other', 'Something else']],
  native: [['error', 'It shows an error'], ['not_listed', "I can't find it in prgm"], ['other', 'Something else']],
};

// A calculator whose games start from a shell app (jailbreakState 'shell'):
// no choice mentions prgm, A or a hook, since the student starts games from
// inside the shell.
export const SHELL_CHOICES = [['error', 'It shows an error'], ['other', 'Something else']];

/**
 * Whether a Sent message offers "Game didn't start?": an assembly game on a
 * games page that can start as it is ('none'), with the tool the page found
 * ('found') or from a shell ('shell'). A 'missing' message already says it
 * won't start.
 */
export function startHelpShown(page, asm, state) {
  return page !== 'math' && !!asm && (state === 'found' || state === 'none' || state === 'shell');
}

// ce_start_report's choice for the first open of the math page's "Can't
// find it?", apart from `open` (a games panel's "Game didn't start?"), so a
// read by route never mixes the two panels.
export const FIND_HELP_OPEN = 'find_open';

/**
 * Whether the math page's Sent message offers "Can't find it?": on OS 5.3
 * and later, where its programs arrive archived and show in prgm with a *.
 * Below 5.3 they stay in RAM and the list shows them as sent.
 */
export function findHelpShown(page, os) {
  return page === 'math' && launchesArchived(os);
}

/**
 * The choices for a route. With the OS version: below 5.3 there is no
 * Python edition, whose TI-Basic-first menu is the only answer to "I can't
 * find it in prgm", so that choice is left out. With `jb` 'shell', the
 * shell's two choices, on the routes a shell works on.
 */
export function startHelpChoices(route, os, jb) {
  if (jb === 'shell') return route === 'v21' || route === 'v3' ? SHELL_CHOICES : [];
  const list = Object.hasOwn(START_CHOICES, route) ? START_CHOICES[route] : [];
  return os && needsAsm(os) ? list.filter(([id]) => id !== 'not_listed') : list;
}

// An answer part the page turns into a button that sends the game again, so
// the fix an answer names is one click away whatever the card's own main
// button says at the time. One shared, frozen part: pages compare by identity.
export const SEND_AGAIN = Object.freeze({ button: 'send', text: 'Send again' });

const MEMORY_FIX = "If the error says MEMORY, delete or archive a few programs you don't need (2nd, +, 2: Mem Management).";
// Every send carries the game's libraries, so a LibLoad error is not named:
// a fresh send is the generic fix. Memory errors belong to "It shows an
// error", so Something else does not repeat them where that choice exists.
const RESEND = ['Try sending it again. ', SEND_AGAIN];
const INSTALLER_LINK = { link: 'installer', text: 'jailbreak installer' };
const FOLLOW_INSTALLER = ['Open the ', INSTALLER_LINK, ' and follow its steps for your calculator.'];
// The TI-Basic step with what follows it: for a calculator with the Python app
// (`python` true), one without it (nothing), or one the page has not listed.
const tiBasicFirst = (python, then = '') => (python === false ? []
  : [`${python ? 'Choose' : 'On a Python edition, choose'} TI-Basic first${then}.`]);
// The prgm list is sorted A to Z with the * ignored, and an archived program
// shows with a * before its name; these pages archive every program on 5.3
// and later, the versions that offer "I can't find it in prgm" and the math
// page's "Can't find it?".
const IN_THE_LIST = name => `The list is in alphabetical order, so scroll down to find it. It shows as *${name}.`;
const lowerFirst = s => s.charAt(0).toLowerCase() + s.slice(1);

// Sentences, each a string or an array of parts, joined by spaces into one
// list of parts with neighbouring strings merged.
function sentences(...list) {
  const out = [];
  list.forEach((s, i) => {
    for (const part of [...(i ? [' '] : []), ...[].concat(s)]) {
      if (typeof part === 'string' && typeof out.at(-1) === 'string') out[out.length - 1] += part;
      else out.push(part);
    }
  });
  return out;
}

/**
 * "I can't find it in prgm", for a program `name` sent archived: the list's
 * order and the *, then the Python app's menu, then a fresh send. The
 * games' choice and the math page's "Can't find it?" say this one answer.
 * `python` is inspect's `pythonApp`.
 */
export function findHelpAnswer(name, python) {
  return sentences(IN_THE_LIST(name), ...tiBasicFirst(python, `, then pick ${name}`), ['Still not there? ', SEND_AGAIN]);
}

/**
 * The answer to one "Game didn't start?" choice: a list of parts, each a
 * string, { link: 'installer', text } for the page to turn into a link to
 * the jailbreak installer, or SEND_AGAIN for its button. [] for a route or
 * choice with no answer. `jb` 'shell' answers SHELL_CHOICES. `python` is
 * inspect's `pythonApp`.
 */
export function startHelpAnswer(route, choice, { os, name, jb, shell: shellName, python }) {
  const reopenHook = `Press apps and open AsmHook2, then start ${name} again from prgm.`;
  const notListed = () => findHelpAnswer(name, python);
  const shell = {
    error: () => sentences(`Start ${name} from ${shellName || 'your shell'}, not from prgm.`, MEMORY_FIX),
    other: () => sentences(RESEND),
  };
  const answers = jb === 'shell' ? {
    // The installer's v21 route sends arTIfiCE and Snake and resets nothing.
    v21: { ...shell, other: () => sentences(RESEND, ['Still stuck? ', ...FOLLOW_INSTALLER]) },
    // Its v3 route clears RAM first, which a calculator with a working shell must never be sent into.
    v3: shell,
  } : {
    v3: {
      invalid: () => sentences(reopenHook),
      not_listed: notListed,
      // The installer resets RAM on this route, so it comes last.
      other: () => sentences(reopenHook, MEMORY_FIX, ['Still stuck? ', ...FOLLOW_INSTALLER]),
    },
    v21: {
      error: () => sentences(`Games start from arTIfiCE on this calculator: ${lowerFirst(startHint(os, name, undefined, python))}`, MEMORY_FIX),
      no_a: () => sentences(...tiBasicFirst(python), [python === false ? '' : 'Still no A? ', ...FOLLOW_INSTALLER]),
      other: () => sentences(RESEND, ['Still stuck? ', ...FOLLOW_INSTALLER]),
    },
    native: {
      // 5.2 and earlier run only from RAM: a copy in archive (sent another
      // way, or by an older version of this page) says ERROR: ARCHIVED.
      error: () => sentences(startHint(os, name, undefined, python), ...(needsAsm(os) ? [['If it says ARCHIVED, ', SEND_AGAIN, ' puts it back in RAM.']] : []), MEMORY_FIX),
      not_listed: notListed,
      // No jailbreak on this route, so never the installer.
      other: () => sentences(RESEND),
    },
  };
  const answer = Object.hasOwn(answers, route) && Object.hasOwn(answers[route], choice) ? answers[route][choice] : null;
  return answer ? answer() : [];
}

// With the installer's popup: where the fix is the jailbreak, the
// answer is a button that opens it (the page's own jailbreak button, `button:
// true`), not a sentence about the installer; ERROR: INVALID on a hook
// calculator is the hook off, so its button turns it back on, and the keys by
// hand stay under it. Otherwise startHelpAnswer's own parts.
export const TURN_ON = Object.freeze({ link: 'installer', button: true, text: 'Turn it back on' });
export const REJAILBREAK = Object.freeze({ link: 'installer', button: true, text: 'Re-jailbreak' });
export function startHelpAnswerApp(route, choice, opts) {
  if (route === 'v3' && choice === 'invalid' && opts.jb !== 'shell') {
    return sentences('Your jailbreak is off. A RAM reset turns it off.', [TURN_ON], `Or by hand: press apps and open AsmHook2, then start ${opts.name} again from prgm.`);
  }
  const parts = startHelpAnswer(route, choice, opts);
  const out = [];
  for (let k = 0; k < parts.length; k++) {
    const [before, after] = [parts[k - 1], parts[k + 1]];
    if (parts[k] === INSTALLER_LINK && typeof before === 'string' && before.endsWith(FOLLOW_INSTALLER[0]) && typeof after === 'string' && after.startsWith(FOLLOW_INSTALLER[2])) {
      out[out.length - 1] = before.slice(0, -FOLLOW_INSTALLER[0].length);
      out.push(REJAILBREAK);
      const rest = after.slice(FOLLOW_INSTALLER[2].length);
      if (rest) out.push(rest);
      k++;
    } else out.push(parts[k]);
  }
  return out.filter(p => p !== '');
}

/**
 * The author's release assets, pinned by SHA-256 (github.com/YvanTT/arTIfiCE/releases).
 * `replaces`: sent under its own name, replacing whatever variable holds it.
 * `expectReboot`: the calculator restarts as it lands, so there is no read-back.
 */
export const OFFICIAL = {
  v21: {
    label: 'arTIfiCE v2.1', tag: 'v2.1', files: [
      { file: 'arTIfiCE_v2.1.8xp', sha256: '46e2cd27a93bad402de8811d01d77f52b0419fb09a9162957703ffe0ef756caa', name: 'A', type: TYPE.PROGRAM, replaces: true },
    ],
  },
  v3: {
    label: 'arTIfiCE v3', tag: 'v3', files: [
      { file: 'arTIfiCE.8xp', sha256: '98cbadab42f34d63542d3648f97ff4ad20527ff39c35df12bbc00842454d262b', name: 'PPPP', type: TYPE.PROGRAM, replaces: true },
      { file: 'INEQUVAR.8xv', sha256: 'cc47cdda6fef69590a5377c095443e1cda911454ef68c173f0de5d17be2a0000', name: 'INEQUVAR', type: TYPE.APPVAR, replaces: true, expectReboot: true },
    ],
  },
};
export const HOSTED_BASE = '/downloads/ce/artifice/';

export function officialFiles(route) {
  return OFFICIAL[route]?.files ?? [];
}

/** The official file of `route` these bytes are, or null. */
export async function identifyOfficial(route, bytes) {
  const hash = await digest(bytes);
  return officialFiles(route).find(f => f.sha256 === hash) ?? null;
}

/** This site's copy of an official file, refused unless it matches its pin. */
export async function fetchOfficial(spec, fetcher = globalThis.fetch) {
  const response = await fetcher(HOSTED_BASE + spec.file);
  if (!response?.ok) throw refusal('FETCH', `${spec.file} could not be downloaded from this site.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (await digest(bytes) !== spec.sha256) throw refusal('BAD_HASH', `${spec.file} did not match the author's published release and was discarded.`);
  return bytes;
}

const VARIABLE_MAGIC = '**TI83F*\x1a\x0a';
const textOf = (b, from, to) => new TextDecoder().decode(b.subarray(from, to));
const beforeNul = b => (b.indexOf(0) < 0 ? b : b.subarray(0, b.indexOf(0)));

/**
 * The one program or AppVar in a .8xp/.8xv file, refusing anything else: a
 * group, a damaged file, a name outside A-Z and 0-9. This is stricter than
 * tifiles.parseFile on purpose; it decides what may reach the calculator.
 */
export function parseVariable(input) {
  const b = new Uint8Array(input);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 74 || textOf(b, 0, 10) !== VARIABLE_MAGIC || ![0, 0x13].includes(b[10])) {
    throw refusal('BAD_FILE', 'Choose a TI-84 Plus CE .8xp or .8xv file.');
  }
  const section = v.getUint16(53, true);
  const header = v.getUint16(55, true);
  const size = v.getUint16(57, true);
  if (header !== 13 || 55 + section + 2 !== b.length || section !== 2 + header + 2 + size || v.getUint16(70, true) !== size) {
    throw refusal('BAD_FILE', 'Choose a file containing one variable. The file is invalid or contains a group.');
  }
  const type = b[59];
  if (![TYPE.PROGRAM, TYPE.PROTECTED_PROGRAM, TYPE.APPVAR].includes(type)) {
    throw refusal('BAD_FILE', 'Only programs and AppVars are supported.');
  }
  const name = new TextDecoder().decode(beforeNul(b.subarray(60, 68)));
  if (!/^[A-Z][A-Z0-9]{0,7}$/.test(name)) {
    throw refusal('BAD_FILE', 'Only names that start with a letter and hold letters and digits are supported.');
  }
  if (v.getUint16(b.length - 2, true) !== checksum(b.subarray(55, b.length - 2))) throw refusal('BAD_FILE', 'The file checksum is invalid. Download it again.');
  return { name, type, payload: b.slice(72, 72 + size), bytes: b };
}

export function sameVariable(a, b) {
  const x = parseVariable(a);
  const y = parseVariable(b);
  return x.name === y.name && x.type === y.type && x.payload.length === y.payload.length
    && x.payload.every((byte, i) => byte === y.payload[i]);
}

/**
 * A Flash application file (.8ek): 78-byte **TIFL** headers, each followed by
 * its data (name at 17, device type at 48, data type at 49, length at 74).
 * Refuses the whole file if any entry is an operating system, whatever the
 * entry order, and refuses a truncated file. Returns { name, entries, file },
 * `file` being tifiles.parseAppFile's result, which sendApp writes.
 */
export function parseFlashApp(input) {
  const b = new Uint8Array(input);
  const notApp = () => refusal('BAD_APP', 'Choose the .8ek application file you downloaded from TI.');
  const entries = [];
  for (let at = 0; at + 78 <= b.length && textOf(b, at, at + 8) === APP_MAGIC;) {
    const length = new DataView(b.buffer, b.byteOffset).getUint32(at + 74, true);
    const name = new TextDecoder().decode(beforeNul(b.subarray(at + 17, at + 25))).replace(/\s+$/, '');
    entries.push({ device: b[at + 48], data: b[at + 49], length, name });
    if (length > b.length - (at + 78)) throw refusal('BAD_APP', 'That file is incomplete. Download it again from TI.');
    at += 78 + length;
  }
  if (!entries.length) throw notApp();
  if (entries.some(e => e.data === TYPE.OS)) {
    throw refusal('BAD_APP', 'That is a calculator operating system, not an application.');
  }
  const notCE = () => refusal('BAD_APP', 'That file is not for the TI-84 Plus CE family.');
  const noApp = () => refusal('BAD_APP', 'That file is not a calculator application.');
  if (entries.some(e => e.device !== 0x73)) throw notCE();
  // One application per file: Send would write only the first.
  if (entries.filter(e => e.data === TYPE.FLASH_APP).length > 1) throw notApp();
  // What Send writes (tifiles.parseAppFile), so a file Send would refuse is
  // refused here too, and the name is the one the app is written under.
  let file;
  try {
    file = parseAppFile(b);
  } catch (e) {
    throw e.code === 'UNSUPPORTED_TYPE' ? notCE() : noApp();
  }
  return { name: file.entries[0].name, entries, file };
}

/** A TI-84 Plus CE by the start of the product name it reports: TI-84 Plus CE, TI-84+CE, TI-84 Plus CE-T. */
export function isCE(productName) {
  return /^TI-84 ?\+ ?CE|^TI-84 Plus CE/.test(productName);
}

// The product name (parameter 0x0002) the CE's boot code and OS answer when
// the calculator's certificate holds no product name field. They answer the
// product number (0x0001) as the constant 0x13 either way, so a CE still
// says it is a CE.
export const NO_CERT_NAME = 'NoCertProductName';
const CE_PRODUCT_NUMBER = 0x13;
const CE_USB_PRODUCT_ID = 0xE008;

/**
 * A TI-84 Plus CE whose certificate has no product name: NO_CERT_NAME,
 * product number 0x13, an OS 5 version, and, when `usbProductId` is given,
 * the CE's USB product id. The TI-84 Plus, Plus SE and Plus C SE answer other
 * product numbers and run OS 2 to 4.
 *
 * So this is almost always a TI-84 Plus CE, not always: a TI-83 Premium CE
 * without the field also answers 0x13 (and e008) and passes. tilibs tells
 * the two apart with parameter 0x004B (exact_math, nonzero on an 83 Premium
 * CE), which info() does not request: asking for it would change the request
 * every connect sends, for every calculator.
 */
export function unnamedCE({ productName, productNumber, osVersion, usbProductId } = {}) {
  return productName === NO_CERT_NAME && productNumber === CE_PRODUCT_NUMBER
    && /^5\.\d+\.\d+/.test(osVersion ?? '')
    && (usbProductId === undefined || usbProductId === CE_USB_PRODUCT_ID);
}

/**
 * True for the installer's refusal of a calculator that gave no model name
 * (NO_CERT_NAME) and failed unnamedCE: it may well be a CE, so the manual
 * installation (TI Connect CE) stays offered, unlike for a named wrong model.
 */
export function unreadModel(err) {
  return err?.code === 'WRONG_MODEL' && err.model === NO_CERT_NAME;
}

/** The model as a page shows it: NO_CERT_NAME is never shown. */
export function modelLabel(model) {
  return model === NO_CERT_NAME ? 'TI-84 Plus CE' : model;
}

// The rest of the TI-84 Plus CE family, which arTIfiCE supports with the same
// files and the same steps: the TI-84 Plus CE-T and the TI-83 Premium CE, by
// the exact product names they report.
const FAMILY_NAMES = Object.freeze(['TI-84 Plus CE-T', 'TI-83 Premium CE']);

/** Another calculator of the TI-84 Plus CE family: a name in FAMILY_NAMES. */
export function familyCE({ productName } = {}) {
  return FAMILY_NAMES.includes(productName);
}

/**
 * The installer's model and version gate: { model, os, route }. A TI-84 Plus
 * CE is one of the two names it reports, with or without " USB", or a CE with
 * no name (unnamedCE, given `productNumber` and `usbProductId`). The rest of
 * its family (familyCE) passes too, with `family: true`: the same route for
 * the same OS. Anything else is refused. `model` stays as the calculator gave
 * it.
 */
export function checkCalculator(model, os, { productNumber, usbProductId } = {}) {
  const named = /^TI-84(?:\+| Plus )CE(?: USB)?$/.test(model);
  const ce = named || unnamedCE({ productName: model, productNumber, osVersion: os, usbProductId });
  const family = !ce && familyCE({ productName: model });
  if (!ce && !family) {
    const text = model === NO_CERT_NAME ? 'Could not read which calculator this is.' : `Detected ${model || 'an unknown model'}.`;
    throw refusal('WRONG_MODEL', `${text} Connect a TI-84 Plus CE.`, { model });
  }
  if (!/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(os)) throw refusal('NO_OS_VERSION', 'Could not read an exact OS version. No files will be sent.');
  return { model, os, route: compatibility(os), ...(family ? { family: true } : {}) };
}

/**
 * `html` (or plain text) with the key names printed on `model`'s keypad. On a
 * TI-83 Premium CE, 2nd is labelled 2nde, and apps is reached with 2nde then
 * résol (the key, <kbd>apps</kbd> or a plain "press apps"; the apps menu
 * keeps its name); no other key is renamed. For any other model `html` comes
 * back as it is.
 */
export function keyNames(html, model) {
  if (!/^TI-83 Premium CE/.test(model ?? '')) return html;
  return String(html).replace(/<kbd>apps<\/kbd>/g, '<kbd>2nde</kbd> <kbd>résol</kbd>').replace(/\b([Pp]ress) apps\b/g, '$1 2nde résol').replace(/\b2nd\b/g, '2nde');
}

/**
 * Whether this page takes the rest of the TI-84 Plus CE family (familyCE) as
 * well as a TI-84 Plus CE: the build marks an element of the page
 * data-ce-family. The sending pages pass it to inspect() and sendGame() as
 * `family`.
 */
export function familyPage(doc = globalThis.document) {
  return !!doc?.querySelector?.('[data-ce-family]');
}

// arTIfiCE v3 installs through TI's Inequality Graphing app, so the installer
// reads the app list before asking for a RAM reset.
export const INEQUALZ_URL = 'https://education.ti.com/en/software/details/en/8C7FB96338F9469BB9D970AFC034EC39/inequality-graphing-app.html';

/** Whether list() rows show Inequalz: 'present', 'missing', or 'unknown' when there is no listing. */
export function inequalzStatus(rows) {
  if (!Array.isArray(rows)) return 'unknown';
  return rows.some(r => r.type === TYPE.FLASH_APP && /^inequal/i.test(r.name.trim())) ? 'present' : 'missing';
}

// userAgentData's platform when the browser gives one, else null; the
// callers then read the userAgent.
function platformHint(nav) {
  return nav.userAgentData?.platform || null;
}

// On Windows, WebUSB reaches a CE only through the driver TI Connect CE installs.
export function isWindows(nav) {
  const hint = platformHint(nav);
  return hint ? hint === 'Windows' : /Windows|Win32|Win64|WOW64/i.test(nav.userAgent);
}

// Chrome OS has no TI Connect CE, so failure text there must not mention it.
export function isChromeOS(nav) {
  const hint = platformHint(nav);
  return hint ? hint === 'Chrome OS' || hint === 'Chromium OS' : /\bCrOS\b/.test(nav.userAgent);
}

// The help chat's <platform>: one coarse word, never the userAgent itself.
const PLATFORM_HINTS = { macOS: 'mac', Linux: 'linux', Android: 'android', iOS: 'ios' };

/** windows, mac, chromeos, linux, android or ios as the browser reports it; '' when it doesn't say. */
export function platformName(nav) {
  if (!nav) return '';
  if (isWindows(nav)) return 'windows';
  if (isChromeOS(nav)) return 'chromeos';
  const hint = platformHint(nav);
  if (hint) return PLATFORM_HINTS[hint] || '';
  const ua = String(nav.userAgent || '');
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  // An iPad asks for the desktop site as a Mac; it has a touch screen.
  if (/Macintosh|Mac OS X/.test(ua)) return nav.maxTouchPoints > 1 ? 'ios' : 'mac';
  if (/Linux|X11/.test(ua)) return 'linux';
  return '';
}

// Every analytics parameter below is a fixed vocabulary, never the browser's
// or the library's text: GA4 folds a high-cardinality value into "(other)".
// Beyond the reasons and calcParams:
//   choice       ce_jb_prompt, how the jailbreak prompt closed: installer | send_anyway | cancel;
//                ce_start_report, what "Game didn't start?" got: open | invalid | error | no_a |
//                not_listed | other (START_CHOICES, SHELL_CHOICES), and find_open, the first
//                open of the math page's "Can't find it?" (FIND_HELP_OPEN; it has no choices);
//                open and not_listed are always a games page's;
//                ce_delete_reason, the reason picked after a delete (DELETE_REASONS);
//                ce_rate, the stars given: '1' to '5', or a change as '4to2' (rateParams);
//                a vote within a day of this browser's fresh send adds '@Nm' (sentTag)
//   jb           ce_calc_info, jailbreakState at connect: none | found | shell | missing | blocked;
//                ce_start_report: found | shell | none, and none at all with find_open
//   connected    ce_download, a calculator connected at the click: 1 | 0
//   screen       ce_step, the installer screen reached, once per screen per page load;
//                files_v21_snake / files_v21_only are the clicks on Send arTIfiCE and Snake /
//                Send only arTIfiCE, counted before the send
//   outcome      ce_delete: deleted | nothing (none of the game's files was there) | failed;
//                ce_send_success: sent | replaced (a copy was already there) | added (the game was
//                there with optional parts missing, and the send added them all) | partial (some
//                of the game's optional parts were left out for archive space; sendOutcome)
//   freed_kb     ce_delete, deleted only: KB of the game's or program's own files removed,
//                rounded up
//   last_reason  ce_delete and ce_delete_reason for a delete offered by the list of games
//                under a send refused for space: that refusal's reason (no_space | no_ram |
//                calc_error_12), or partial under a send that left optional parts out
//   page         ce_key_help, the first time a page shows the prgm key's picture: hub | game |
//                math | installer; ce_delete and ce_delete_reason: hub | game | math;
//                ce_rate: hub | game | math
//   open_detail  ce_connect_fail: openDetail; ce_send_fail and a failed ce_delete, only for a
//                stalled listing: stalled_list | stalled_list_again (stallDetail);
//                ce_connect_fail other_model or wrong_model: the picked device's USB product id
//                as four lower-case hex digits, e.g. e003 (notCEParams)
//   evo_hw       ce_connect_fail other_model or wrong_model: the model the calculator named,
//                as ce_calc_info sends it, when it is plain letters, digits, spaces and + . -;
//                the installer's events once it has read the model (trackWith), and the
//                sending pages' events once they have (trackModel): that model, as their
//                ce_calc_info sent it

export const PREVIEW_HOST = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

// Parameters a page adds to every event it sends from then on: a function,
// read at each send. An event's own parameters win over them.
let pageParams = () => ({});
export function trackWith(params) {
  pageParams = params;
}

// The model of the calculator a sending page last read (trackModel): every
// event after it names it in evo_hw, as ce_calc_info does, so sends and
// their failures split by model. Its own slot, so a page's trackWith and a
// second sender on the same page never replace it. An event's own evo_hw and
// a page's parameters win over it.
let seenModel = '';
export function trackModel(model) {
  seenModel = typeof model === 'string' && PLAIN_MODEL.test(model) ? model : '';
}

/** Send a GA4 event; a localhost preview logs it instead, so test runs are not counted. */
export function track(event, params) {
  try {
    const extra = { ...(seenModel ? { evo_hw: seenModel } : {}), ...pageParams() };
    if (Object.keys(extra).length) params = { ...extra, ...params };
    if (PREVIEW_HOST) console.info('[not sent: preview]', event, params);
    else if (typeof window.gtag === 'function') window.gtag('event', event, params);
  } catch { /* analytics never breaks the page */ }
}

// Connect failures this page load has reported so far.
let connectFails = 0;

/**
 * ce_connect_fail, with where the connect died when the error says, and
 * `retried`: how many failed connects this page load reported before this
 * one (0 for the first; 9 stands for 9 or more).
 */
export function trackConnectFail(err, extra = {}, device) {
  const reason = failReason(err);
  const detail = openDetail(err);
  const retried = Math.min(connectFails++, 9);
  track('ce_connect_fail', { reason, ...(detail && { open_detail: detail }), ...notCEParams(reason, err, device), ...refusedAt(err), retried, ...extra });
}

// The reasons for a calculator that answered but is not a TI-84 Plus CE: the
// games pages' other_model and the installer's stricter wrong_model.
export const NOT_CE_REASONS = Object.freeze(['other_model', 'wrong_model']);
// A model name as a calculator reports it, sent only when it is this plain.
const PLAIN_MODEL = /^[A-Za-z0-9 +.-]{1,40}$/;

/** A USB device's product id as four lower-case hex digits (0xE003 is 'e003'), or undefined. */
export function productHex(device) {
  const id = device?.productId;
  return Number.isInteger(id) && id >= 0 && id <= 0xFFFF ? id.toString(16).padStart(4, '0') : undefined;
}

/**
 * ce_connect_fail's extra parameters for a calculator that is not a TI-84
 * Plus CE (NOT_CE_REASONS): the picked `device`'s product id in open_detail,
 * and the model the calculator named (the refusal's `model`) in evo_hw.
 * Nothing for any other reason. The TI-84 Plus Silver Edition and the TI-84
 * Plus C Silver Edition share the CE's product id, e008, so the model is
 * what tells those apart.
 */
export function notCEParams(reason, err, device) {
  if (!NOT_CE_REASONS.includes(reason)) return {};
  const id = productHex(device);
  const model = typeof err?.model === 'string' && PLAIN_MODEL.test(err.model) ? err.model : undefined;
  return { ...(id && { open_detail: id }), ...(model && { evo_hw: model }) };
}

// How long a page whose tab is hidden keeps a calculator it is not using.
export const AWAY_MS = 500;

/**
 * Opens a link, trying again for a moment while something else holds the
 * calculator: another page lets it go soon after its tab is hidden (AWAY_MS),
 * and a program just closed takes a moment to end.
 */
export async function openHeld(link, { tries = 5, wait = AWAY_MS } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await link.open();
    } catch (err) {
      if (i >= tries || openDetail(err) !== 'claim_network') throw err;
    }
    await new Promise(resolve => setTimeout(resolve, wait));
  }
}

// What a Connect click says when another tab of the site is sending or
// deleting (tabHandoff below).
export const TAB_BUSY_TEXT = 'Your calculator is busy in another tab. Wait for it to finish there, then try again.';

/**
 * The calculator shared between this site's tabs. Only one tab can hold it,
 * so before a Connect click opens it, `claim()` asks the other tabs to let it
 * go, over a BroadcastChannel (which only reaches pages of the same origin).
 * A tab that is mid-job answers busy and keeps it; any other tab parks (no
 * connecting on its own while the other tab has it), and the one holding it
 * closes it and says so. The page says what it is through:
 *   holding()    it has the calculator open
 *   busy()       it is sending, deleting or otherwise mid-job
 *   release()    close the link (a promise); called only when holding
 *   park(who)    another tab, a 'page' or the 'installer', is taking it
 *   freed(who)   another tab let it go unasked, and no tab holds it now
 * held(on) tells the other tabs this one opened it or lost it; the page
 * calls it whenever that may have changed (it only sends on a change). An
 * installer that lost it waits for the calculator to start again, so to the
 * other tabs it keeps it until letGo(). letGo() says this tab is done with it
 * for now: any other tab may take it.
 * claim() resolves 'busy' when the holder is mid-job, else 'free', after the
 * holder's answer or `wait` ms, and at once when no other tab holds it (in
 * the first `settle` ms after load, once those had their moment).
 * othersHold() says whether another tab holds it, once the tabs that were
 * open at load had a moment to answer. alone(fn) runs fn, a connect nobody
 * clicked for, one tab at a time, and not while another tab holds the
 * calculator. Without BroadcastChannel every tab acts alone: claim() is
 * 'free' and othersHold() false.
 */
export function tabHandoff({ who = 'page', holding, busy, release, park = () => {}, freed = () => {}, name = 'ce-usb', wait = 500, settle = 100, Channel = globalThis.BroadcastChannel, locks = globalThis.navigator?.locks } = {}) {
  let ch = null;
  try { if (typeof Channel === 'function') ch = new Channel(name); } catch { ch = null; }
  if (!ch) {
    return { claim: async () => 'free', held() {}, letGo() {}, othersHold: async () => false, alone: fn => fn(), close() {} };
  }
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const others = new Set(); // tabs that said they hold it
  const pending = new Map(); // claim id -> { waitFor, finish }
  let mine = false, had = false, seq = 0; // mine: the other tabs count this one as the holder
  const post = m => { try { ch.postMessage({ ...m, from: id }); } catch { /* channel closed */ } };
  const answered = (req, from, value) => {
    const p = pending.get(req);
    if (!p) return;
    if (value === 'busy') p.finish('busy');
    else {
      p.waitFor.delete(from);
      if (!p.waitFor.size) p.finish('free');
    }
  };
  ch.onmessage = async ({ data: m }) => {
    if (!m || m.from === id) return;
    switch (m.t) {
      case 'who': if (mine) post({ t: 'hold' }); break;
      case 'hold': others.add(m.from); break;
      case 'free':
        others.delete(m.from);
        if (m.done && !others.size) freed(m.who === 'installer' ? 'installer' : 'page');
        break;
      case 'released': others.delete(m.from); if (m.to === id) answered(m.req, m.from, 'free'); break;
      case 'busy': if (m.to === id) answered(m.req, m.from, 'busy'); break;
      case 'release': {
        const has = holding();
        if (busy()) {
          if (has || mine) post({ t: 'busy', to: m.from, req: m.req });
          return;
        }
        others.add(m.from); // it is about to open it
        park(m.who === 'installer' ? 'installer' : 'page');
        if (has) await Promise.resolve(release()).catch(() => {});
        if (has || mine) {
          mine = had = false;
          post({ t: 'released', to: m.from, req: m.req });
        }
        break;
      }
      default: break;
    }
  };
  post({ t: 'who' });
  const moment = () => new Promise(resolve => setTimeout(resolve, settle));
  const settled = moment();
  return {
    async claim() {
      const req = `${id}:${++seq}`;
      await settled;
      const waitFor = new Set(others);
      // Posted with no await before pending.set, so no answer can come first.
      post({ t: 'release', who, req });
      const answer = !waitFor.size ? 'free' : await new Promise(resolve => {
        const finish = value => {
          clearTimeout(timer);
          pending.delete(req);
          resolve(value);
        };
        const timer = setTimeout(() => {
          for (const tab of waitFor) others.delete(tab); // no answer: a crashed tab holds nothing
          finish('free');
        }, wait);
        pending.set(req, { waitFor, finish });
      });
      if (answer === 'free') mine = true;
      else if (!mine) post({ t: 'free' });
      return answer;
    },
    held(on) {
      if (on) had = true;
      else if (had && who === 'installer') return;
      if (!!on === mine) return;
      mine = !!on;
      post({ t: mine ? 'hold' : 'free' });
    },
    letGo() {
      had = false;
      if (!mine) return;
      mine = false;
      post({ t: 'free', who, done: true });
    },
    async othersHold() {
      await settled;
      return others.size > 0;
    },
    async alone(fn) {
      await settled;
      const go = async () => { if (!others.size) await fn(); };
      if (!locks?.request) await go();
      else await locks.request(name, async () => {
        await go();
        await moment(); // this tab's word that it holds it reaches the others
      });
    },
    close() {
      for (const p of pending.values()) p.finish('free');
      try { ch.close(); } catch { /* already closed */ }
    },
  };
}

/**
 * A page's one link to the calculator, shared with the site's other tabs
 * (tabHandoff, whose methods it adds to) and closed while nobody looks at the
 * page: half a second after the tab is hidden with no job running, so another
 * site's page or TI Connect CE can open the calculator. The page keeps what it
 * shows, and the link opens again when the student comes back. The page
 * connects without a click when its tab is seen and no other tab has the
 * calculator: never while hidden or mid-job, and never two tabs at once.
 *   page()         the page's name in ce_link_back
 *   link()         its link, or null; forget() drops it and what it knew
 *   busy()         a job is running
 *   parked()       who took the calculator, as park(who) was told ('' clears it)
 *   waiting(on)    a connect nobody clicked for starts or ends
 *   connect()      that connect; look() goes through it, when allowed
 *   refresh()      the student is back and nothing is open: look() if a
 *                  calculator is there
 *   list(link)     read the calculator again; listed(now) keeps the answer
 *   note(err)      a listing with no answer: the page keeps what it knew
 *   back()         after the link opened again
 *   changed()      paint
 * The page calls tell() on every change, failed(err) after a connect failed,
 * and wake() before it uses a link that is asleep().
 */
export function tabLink({
  page, link, forget, busy, parked, park, waiting, connect, refresh, list, listed, note = err => err, back = () => {}, changed,
  away = AWAY_MS, document = globalThis.document, window = globalThis.window, report = track, ...handoff
}) {
  let connecting = false, resting = null, closing = null, waking = null;
  let comeBack = false; // a connect to try when the student comes back
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const asleep = () => !!link() && resting === link();
  const wait = on => { connecting = on; waiting(on); };
  const cancelled = () => refusal('CANCELLED', 'Another tab took the calculator.');

  const tab = tabHandoff({
    ...handoff,
    holding: () => !!link(),
    busy,
    park,
    release: async () => {
      const l = link();
      forget();
      await l.close().catch(() => {});
      changed();
    },
    freed: who => {
      if (link()) return;
      if (parked() === 'page' || parked() === who) park('');
      comeBack = true;
      seen();
    },
  });

  function rest({ leaving = false } = {}) {
    if (!link() || asleep() || busy() || connecting || !(leaving || document.hidden)) return;
    resting = link();
    closing = resting.close().catch(() => {});
    tab.letGo();
  }

  // Opens the resting link again. What is on the calculator may have changed
  // meanwhile, so it is read again. One that is running a game does not
  // answer: the link is kept, with what the page knew.
  const wake = () => (waking ??= reopen(resting).finally(() => { waking = null; }));
  async function reopen(l) {
    let silent = null, tried = false;
    try {
      await Promise.race([closing, pause(1000)]); // a page kept for Back may never hear that it closed
      // The tab the student came from lets go in a moment (AWAY_MS).
      for (const end = Date.now() + 4 * away; (await tab.othersHold()) && Date.now() < end;) await pause(away / 5);
      await tab.alone(async () => {
        tried = true;
        if (link() !== l) throw cancelled();
        await openHeld(l, { wait: away });
        const now = await list(l).catch(async err => {
          if (link() !== l || (err?.code !== 'TIMEOUT' && err?.code !== 'CALC_ERROR')) throw err;
          silent = note(err);
          if (!l.opened) await l.open();
        });
        if (link() !== l) throw cancelled();
        if (now) listed(now);
        resting = null;
        tab.held(true);
      });
      if (!tried) throw cancelled();
      report('ce_link_back', { page: page(), outcome: 'back', ...(silent && { reason: failReason(silent) }) });
    } catch (err) {
      resting = null;
      await l.close().catch(() => {});
      if (link() !== l) return;
      forget();
      if (!tried) {
        park('page');
        report('ce_link_back', { page: page(), outcome: 'other_tab' });
        return;
      }
      failed(err);
      const detail = openDetail(err);
      report('ce_link_back', { page: page(), outcome: 'lost', reason: failReason(err), ...(detail && { open_detail: detail }) });
    }
  }

  function failed(err) { comeBack = openDetail(err) === 'claim_network'; }

  async function seen() {
    if (document.hidden || busy() || connecting) return;
    if (asleep()) {
      wait(true);
      await wake();
      wait(false);
      await back();
    } else if (!link() && (comeBack || parked() === 'page')) {
      if (parked() === 'page') {
        if (await tab.othersHold()) return;
        park('');
      }
      comeBack = false;
      await refresh();
    }
  }

  async function look() {
    const free = () => {
      if (document.hidden) comeBack = true;
      return !document.hidden && !link() && !busy() && !connecting && !parked();
    };
    if (!free()) return;
    await tab.alone(async () => {
      if (!free()) return;
      wait(true);
      try { await connect(); } catch { /* leaves the Connect button */ }
      wait(false);
    });
  }

  // A moment later, so a click that brought the window forward lands first.
  const cameBack = () => setTimeout(seen, 300);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setTimeout(rest, away);
    else cameBack();
  });
  window.addEventListener('focus', cameBack);
  window.addEventListener('pagehide', () => {
    rest({ leaving: true });
    link()?.close().catch(() => {});
    tab.letGo();
  });

  return {
    ...tab, asleep, wake, look, failed,
    tell() {
      if (link() || !busy()) tab.held(!!link() && !asleep());
      if (document.hidden) setTimeout(rest, away);
    },
  };
}

/**
 * `at` for a calculator refusal: the operation and the reply that carried it,
 * e.g. `send_rts`, or `ready_mode_before_send` when the ready step before a
 * send was refused. Nothing for any other error. Where a refusal happens
 * tells causes apart: 0x0036 at send_rts or delete_delete is a program
 * running on the calculator. For a send with no room in the archive, how
 * short it was: `room_spare` when only the room kept beyond the files is
 * missing, else room_100 and room_300 (KB at most) or room_more. A send taken
 * back after the refusal (sendGame's `undone`) ends in `_undone`.
 */
export function refusedAt(err) {
  if (err?.code === 'NO_ARCHIVE_SPACE') return { at: err.spare ? 'room_spare' : `room_${[100, 300].find(kb => err.needKB <= kb) ?? 'more'}` };
  if (err?.code !== 'CALC_ERROR' || !err.op || !err.step) return {};
  return { at: `${err.op}_${err.step}${err.readying ? `_before_${err.readying}` : ''}${err.undone ? '_undone' : ''}` };
}

// The site's analytics name the OS and model parameters evo_os and evo_hw on
// every calculator's pages, and free memory evo_ram_free and evo_arch_free.
// `home` is 1 when the calculator was on its home screen at connect. Free
// RAM and archive go in whole KB, rounded down, and only when read. `retried`
// is 1 when free RAM first read 0 and was read again (gamesend.freeRamAgain);
// a second 0 is unknown and sends no evo_ram_free. `ce_boot` is the boot code's
// version as the calculator reports it (5.0.0.0089, 5.8.4.0058), sent only in
// that shape. `model` is python_app when the listing at connect shows TI's
// Python app (inspect's `pythonApp`), no_python_app when it does not, and
// absent when the calculator was not listed.
const freeKB = bytes => (Number.isFinite(bytes) && bytes >= 0 ? Math.floor(bytes / 1024) : undefined);
const BOOT = /^\d{1,3}\.\d{1,3}\.\d{1,3}(\.\d{4})?$/;
// ce_lang: the calculator's language as parameter 0x0006 reads it (9 English,
// 12 French), when the calculator gave one.
export function calcParams({ os, model, home, ramFree, archiveFree, reread, boot, pythonApp, language }) {
  const ram = freeKB(ramFree), arch = freeKB(archiveFree);
  return {
    evo_os: os, evo_hw: model, ...(typeof boot === 'string' && BOOT.test(boot) ? { ce_boot: boot } : {}), ...(home === undefined ? {} : { home: home ? 1 : 0 }),
    ...(ram === undefined ? {} : { evo_ram_free: ram }), ...(arch === undefined ? {} : { evo_arch_free: arch }),
    ...(reread ? { retried: 1 } : {}),
    ...(pythonApp === undefined ? {} : { model: pythonApp ? 'python_app' : 'no_python_app' }),
    ...(Number.isInteger(language) ? { ce_lang: language } : {}),
  };
}

/**
 * Games, by main program name, whose AppVars all go to archive on an OS that
 * starts archived programs, whatever each file's own flag says. Geometry Dash
 * (AGD) reads its levels in place and keeps them in archive itself.
 */
export const ARCHIVE_ALL_APPVARS = ['AGD'];

/**
 * sendGame's `archive` mode for a page and the game's main program `main`.
 * Every page (hub, game pages, the installer, the math page) puts programs in
 * archive where the OS starts archived programs, and below that puts every
 * program in RAM (sendGame's 'programs-ram'). A game in ARCHIVE_ALL_APPVARS
 * gets 'programs+appvars': its AppVars go to archive too, on the same OSes. `page` stays an argument so a
 * page can differ again.
 */
export function archiveMode(page, main = null) {
  return ARCHIVE_ALL_APPVARS.includes(main) ? 'programs+appvars' : 'programs';
}

/** ce_send_success's `outcome` for sendGame's result: partial, then added, then replaced, then sent. */
export function sendOutcome(r) {
  return r.leftOut?.length ? 'partial' : r.added?.length ? 'added' : r.replaced?.length ? 'replaced' : 'sent';
}

/**
 * A game's optional parts, as sendGame takes them, from the site's list of
 * them ({ NAME: { base, whole, parts: [{ label, names }] } }, by main program name),
 * or [] for a game the list does not cover or a malformed entry.
 */
export function partsOf(list, main) {
  const g = list?.[main];
  const ok = g && typeof g.base === 'string' && Array.isArray(g.parts) && g.parts.length
    && g.parts.every(p => p && typeof p.label === 'string' && Array.isArray(p.names) && p.names.length && p.names.every(n => typeof n === 'string'));
  return ok ? g.parts : [];
}

/** What a game's required files hold (the list's `base`, 'the first world' say), for a game partsOf covers; otherwise null. */
export function baseOf(list, main) {
  return partsOf(list, main).length ? list[main].base : null;
}

/** Labels as a sentence takes them: 'a', 'a and b', 'a, b and c'. */
export const joinLabels = labels => (labels.length < 2 ? labels.join('') : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`);

/** ce_jb_prompt's `choice`: either button by its name, and any other close (Escape, a click outside) as cancel. */
export function jbPromptChoice(closedWith) {
  return closedWith === 'installer' || closedWith === 'send_anyway' ? closedWith : 'cancel';
}

/**
 * The pages' full-screen popup (class ce-modal): `html` inside a <dialog>,
 * resolving what `wire(dialog, done)` passes to done. Escape or a click
 * outside resolves false. Outside means on the backdrop, pressed and
 * released there: a click on the dialog's own padding stays, and so does
 * the second click of a double-click that opened the dialog. `stay()`, when
 * given, keeps the dialog open against Escape and a click outside while it
 * returns true.
 */
export function modal(html, wire, { stay = () => false, className = 'ce-modal' } = {}) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = className;
    d.innerHTML = html;
    document.body.append(d);
    const done = v => {
      if (!d.open) return;
      d.close();
      d.remove();
      resolve(v);
    };
    const outside = e => {
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    d.addEventListener('cancel', e => { e.preventDefault(); if (!stay()) done(false); });
    d.addEventListener('pointerdown', e => { pressedOutside = e.target === d && outside(e); });
    d.addEventListener('click', e => {
      if (e.target === d && pressedOutside && e.detail < 2 && outside(e) && !stay()) done(false);
      pressedOutside = false;
    });
    wire(d, done);
    d.showModal();
  });
}

// The pages the jailbreak installer can send a student back to when the
// jailbreak is done, by path, with the name its last screen shows. The
// installer's address carries the path as ?next=<path>; anything that is not
// one of these paths, exactly, is ignored, and the name always comes from here.
export const INSTALLER_RETURNS = {
  '/downloads/ti84plusce/math/plexmath/': 'PlexMath',
};

/** The page `search` (?next=<path>) names: { href, name } from INSTALLER_RETURNS, or null. */
export function installerReturn(search) {
  let next = null;
  try { next = new URLSearchParams(search).get('next'); } catch { return null; }
  const href = Object.keys(INSTALLER_RETURNS).find(p => p === next);
  return href ? { href, name: INSTALLER_RETURNS[href] } : null;
}

/** The installer's address that comes back to `path` when it is done (`path` one of INSTALLER_RETURNS). */
export function installerWithReturn(installer, path) {
  return Object.hasOwn(INSTALLER_RETURNS, path) ? `${installer}?next=${path}` : installer;
}

// A download's name as the site gives it: the file name without its folder
// or extension, e.g. "SnakeCE" for /downloads/ce/SnakeCE.8xg.
export const downloadName = file => file.split('/').pop().replace(/\.[^.]+$/, '');
const DOWNLOAD_FILE = /\.(8xg|8xp|8xv|zip)$/i;

/** ce_download's parameters for a click on `file` (a decoded path), or null when it is not a calculator file. */
export function downloadParams(file, page, connected) {
  return DOWNLOAD_FILE.test(file) ? { game: downloadName(file), page, connected: connected ? 1 : 0 } : null;
}

/** The installer's ce_step: the function it returns sends the event the first time each screen shows. */
export function stepTracker(send = track) {
  const seen = new Set();
  return (screen, route) => {
    if (seen.has(screen)) return;
    seen.add(screen);
    send('ce_step', { screen, ...(route && { route }) });
  };
}

/** ce_start_report: the function it returns sends each game's choice once per page load. */
export function startReporter(send = track) {
  const seen = new Set();
  return ({ choice, page, route, jb, game, os }) => {
    const key = `${game}:${choice}`;
    if (seen.has(key)) return;
    seen.add(key);
    // A panel without a jailbreak state (the math page's) sends no jb.
    send('ce_start_report', { choice, page, route, ...(jb === undefined ? {} : { jb }), game, evo_os: os });
  };
}

// `os`, the connected calculator's OS as it reads it, as evo_os; none, no evo_os.
const osParam = os => (typeof os === 'string' && os ? { evo_os: os } : {});

/**
 * ce_delete's parameters: freed_kb for a delete, reason and at for a
 * failure, last_reason (the send refusal's reason) for a delete offered by
 * the out-of-space list, and the calculator's OS (osParam).
 */
export function deleteParams({ game, page, route, outcome, bytes = 0, err, lastReason, os }) {
  const params = { game, page, route, outcome, ...osParam(os) };
  if (outcome === 'deleted') params.freed_kb = Math.ceil(bytes / 1024);
  if (outcome === 'failed') Object.assign(params, { reason: failReason(err) }, refusedAt(err), stallDetail(err) ? { open_detail: stallDetail(err) } : {});
  if (lastReason) params.last_reason = lastReason;
  return params;
}

// The line under a finished delete, as [id, label]; the ids are the
// analytics vocabulary.
export const DELETE_REASONS = [['didnt_work', "It didn't work"], ['didnt_like', "Didn't like it"], ['done', 'Done with it'], ['need_space', 'Need space']];

/** ce_delete_reason's parameters, or null for a choice outside DELETE_REASONS. */
export function deleteReasonParams({ game, page, choice, lastReason, os }) {
  if (!DELETE_REASONS.some(([id]) => id === choice)) return null;
  return { game, page, choice, ...(lastReason && { last_reason: lastReason }), ...osParam(os) };
}

/**
 * ce_delete_reason for one finished delete: the function it returns sends
 * the first choice in DELETE_REASONS and ignores every later call. True
 * when it sent.
 */
export function deleteReasonReporter({ game, page, lastReason, os }, send = track) {
  let sent = false;
  return choice => {
    const params = sent ? null : deleteReasonParams({ game, page, choice, lastReason, os });
    if (!params) return false;
    sent = true;
    send('ce_delete_reason', params);
    return true;
  };
}

// Stars for a game or math program on the connected calculator: "Played it?
// Rate it:" ("Used it?" on the math page) and five stars on its card. One vote
// per game per browser, kept in localStorage and open to change; it goes out
// as ce_rate. A card this browser just sent shows them too, so the student
// learns stars exist before leaving; such a vote carries the minutes since
// that send ('5@3m', sentTag), so a vote on the download can be told from
// one on the game.
export const RATE_STARS = 5;
export const RATE_STORE = 'calcplex-rated';
// A low score asks what to change, in the feedback box.
export const RATE_ASK_AT = 3;

const wholeStars = n => Number.isInteger(n) && n >= 1 && n <= RATE_STARS;

/**
 * ce_rate's parameters, or null for anything but a whole number of stars from
 * 1 to 5. `from`, the vote it replaces, makes the choice a change ('4to2'),
 * which counts as one vote moved from 4 to 2; the same stars again is null.
 * `os` goes out as evo_os (osParam).
 */
export function rateParams({ game, page, stars, from = 0, since = null, os = '' }) {
  if (!wholeStars(stars) || !game) return null;
  const tag = sentTag(since);
  const calcOs = osParam(os);
  if (!from) return { game, page, choice: String(stars) + tag, ...calcOs };
  if (!wholeStars(from) || from === stars) return null;
  return { game, page, choice: `${from}to${stars}${tag}`, ...calcOs };
}

// When this browser last sent each program fresh (it was not on the
// calculator before), as { 'ce:/downloads/ce/Snake.8xp': ms, 'evo:SNAKE': ms }.
// A vote within SENT_WINDOW_MIN of that send is tagged with the minutes since,
// floored to SENT_BUCKETS so `choice` keeps few values (GA4 folds a
// many-valued dimension into "(other)"); later votes, and votes on a game the
// calculator already had, go out untagged.
export const SENT_STORE = 'calcplex-sent';
export const SENT_WINDOW_MIN = 24 * 60;
export const SENT_BUCKETS = [0, 1, 2, 3, 5, 10, 20, 30, 60];

/** '@5m' for 5 to 9 minutes after the send, '@60m' for an hour or more; '' for no recent send. */
export function sentTag(since) {
  if (typeof since !== 'number' || !Number.isFinite(since) || since < 0 || since >= SENT_WINDOW_MIN) return '';
  return `@${SENT_BUCKETS.filter(b => b <= since).at(-1)}m`;
}

/** Note a fresh send of `key`. False when the browser would not store it. */
export function rememberSend(key, now = Date.now(), store = globalThis.localStorage) {
  try {
    const all = readRatings(store, SENT_STORE);
    // Drop sends past the window so the map stays small.
    for (const k of Object.keys(all)) if (!(now - all[k] < SENT_WINDOW_MIN * 60000)) delete all[k];
    store.setItem(SENT_STORE, JSON.stringify({ ...all, [key]: now }));
    return true;
  } catch {
    return false;
  }
}

/** Whole minutes since this browser's fresh send of `key`, or null (none, or past the window). */
export function sentAgo(key, now = Date.now(), store = globalThis.localStorage) {
  const t = readRatings(store, SENT_STORE)[key];
  if (typeof t !== 'number' || !Number.isFinite(t)) return null;
  const min = Math.floor((now - t) / 60000);
  return min >= 0 && min < SENT_WINDOW_MIN ? min : null;
}

// The browser's votes as { 'ce:SNAKE': 4, ... }. Storage that is missing,
// blocked or garbled counts as no votes, so the stars still show.
function readRatings(store, name = RATE_STORE) {
  try {
    const v = JSON.parse(store?.getItem(name) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** The stars this browser gave the game (`key`, e.g. 'ce:SNAKE'), or 0. */
export function ratedStars(key, store = globalThis.localStorage) {
  const n = readRatings(store)[key];
  return wholeStars(n) ? n : 0;
}

/** Keep a vote. False when the browser would not store it (the vote still counts). */
export function rememberRating(key, stars, store = globalThis.localStorage) {
  try {
    store.setItem(RATE_STORE, JSON.stringify({ ...readRatings(store), [key]: stars }));
    return true;
  } catch {
    return false;
  }
}

// The words a student last sent with a low score, by the same key, so a
// changed vote reopens the box with them to edit instead of starting over.
// Kept only in the student's own browser.
export const RATE_NOTES = 'calcplex-rated-notes';

/** The words this browser last sent with its vote on `key`, or ''. */
export function ratedNote(key, store = globalThis.localStorage) {
  const t = readRatings(store, RATE_NOTES)[key];
  return typeof t === 'string' ? t.slice(0, FEEDBACK_MAX) : '';
}

/** Keep those words. False when the browser would not store them. */
export function rememberRatingNote(key, text, store = globalThis.localStorage) {
  try {
    store.setItem(RATE_NOTES, JSON.stringify({ ...readRatings(store, RATE_NOTES), [key]: String(text).slice(0, FEEDBACK_MAX) }));
    return true;
  } catch {
    return false;
  }
}

// The feedback box under "Why did you delete it?" (It didn't work, Didn't like it):
// free text into CalcPlex's feedback form (a Google Form with one paragraph
// question, read by hand). The page writes what it already knows in front of
// the student's words, so the form needs no second field. A cross-site post
// to the form's own endpoint gets an opaque reply: a send that reaches
// Google counts as sent.
export const FEEDBACK_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSdEZQzSDRSt1wJ5gphgUgVBad0z5W_k7eH5HTMpY7SwdTGJZg';
export const FEEDBACK_FIELD = 'entry.298278995';
export const FEEDBACK_MAX = 2000;

/** The row the form gets: "[CE · Snake · deleted: It didn't work · OS 5.8.2] words". Empty parts drop out. */
export function feedbackText(text, parts) {
  const tag = parts.filter(p => p !== undefined && p !== null && p !== '').map(p => String(p).replace(/[[\]\s]+/g, ' ').trim()).join(' · ');
  return `[${tag}] ${String(text).trim().slice(0, FEEDBACK_MAX)}`;
}

/** Post one answer to `form`. Rejects only when the request never left (offline, blocked). */
export async function sendFeedback(text, parts, post = globalThis.fetch, form = FEEDBACK_FORM) {
  const body = new URLSearchParams({ [FEEDBACK_FIELD]: feedbackText(text, parts) });
  await post(`${form}/formResponse`, { method: 'POST', mode: 'no-cors', body });
}

/**
 * What a shown out-of-space list does when the page's calculator or its
 * listing changes. `refusedBy` is the calculator that refused the send and
 * `rows` the listing the list was drawn from. 'wait' with no calculator
 * (its Deletes wait for the cable), 'drop' for any other calculator (the
 * same one plugged in again cannot be told apart, and its listing answers
 * another refusal), 'redraw' when the listing changed, else 'keep'.
 */
export function spaceListChange({ refusedBy, calc, rows }) {
  if (!calc) return 'wait';
  if (calc !== refusedBy) return 'drop';
  return calc.rows === rows ? 'keep' : 'redraw';
}

/**
 * Whether a card's game is on the calculator, kept in step with the listing.
 * `rowsNow()` is the listing to check, or null when there is none (no
 * calculator, or Delete off); `check(rows)` resolves whether the game is in
 * `rows`, or 'half' when only some of it is; `repaint()` runs when a new
 * answer changes what the card shows.
 * `ownedNow()` (optional) is an array the caller replaces whenever the
 * calculator may have changed in a way the listing does not show (a failed
 * send): a new one is checked again like a new listing, even when the
 * listing could not be taken again.
 * The function this returns reads the answer: false until the check for the
 * current listing resolves; a new listing resets it to false and checks
 * again; an answer for an older listing, or a failed check, changes nothing.
 */
export function presenceTracker({ rowsNow, ownedNow = () => null, check, repaint }) {
  let checked = null, checkedOwned = null, round = 0, here = false;
  return () => {
    const rows = rowsNow();
    const owned = rows ? ownedNow() : null;
    if (rows !== checked || owned !== checkedOwned) {
      checked = rows;
      checkedOwned = owned;
      const mine = ++round;
      here = false;
      if (rows) {
        new Promise(resolve => resolve(check(rows))).then(answer => {
          const now = answer === 'half' ? answer : !!answer;
          if (mine !== round || now === here) return;
          here = now;
          repaint();
        }, () => { /* no answer: the card keeps Send */ });
      }
    }
    return here;
  };
}

// The calculator's own answer when a variable does not fit.
const OUT_OF_MEMORY = 0x000C;

/**
 * Which memory a refused send ran out of: 'archive' or 'ram' from the space
 * check before anything moves, 'any' when the calculator itself refused for
 * memory part way. null for any other error.
 */
export function outOfSpace(err) {
  if (err?.code === 'NO_ARCHIVE_SPACE') return 'archive';
  if (err?.code === 'NO_RAM_SPACE') return 'ram';
  if (err?.code === 'CALC_ERROR' && err.calcError === OUT_OF_MEMORY) return 'any';
  return null;
}

/**
 * Transfers that go in order and are retried as a whole: `run()` resumes at
 * the step that failed, so a step that finished is never sent twice. `next`
 * is the index `run()` starts at.
 */
export function resumable(steps) {
  let next = 0;
  return {
    get next() { return next; },
    async run() {
      while (next < steps.length) {
        await steps[next]();
        next++;
      }
    },
  };
}

const LINK_DEAD = [...LINK_LOST, 'LINK_CLOSED'];
const FILE_CODES = ['BAD_FILE', 'BAD_ENTRY', 'BAD_NAME', 'UNSUPPORTED_TYPE'];
// "Busy" and "go to the home screen": wait and retry, no need to reconnect.
const CALC_BUSY = [0x0011, 0x0034];

// Refused while a program runs on the calculator, a shell such as arTIfiCE
// included. The link survives it, so the same button works once the program
// is quit. Its reason stays calc_error_54.
export const PROGRAM_RUNNING = 0x0036;
export function programRunning(err) {
  return err?.code === 'CALC_ERROR' && err.calcError === PROGRAM_RUNNING;
}
// The key that leaves the arTIfiCE shell.
export const LEAVE_SHELL_KEY = 'mode'; // clear does nothing in the arTIfiCE v2.1 shell; mode returns to the home screen
export const RUNNING_TEXT = "Your calculator is running a program or app. Quit it and go back to the home screen, then try again.";

// Plain words for the calculator's refusals. celink's own messages keep
// libticalcs' technical wording.
const REFUSAL_TEXT = {
  0x0004: 'invalid argument or name',
  0x0006: 'a variable or app cannot be deleted from the archive',
  0x0008: 'transmission error',
  0x0009: 'the calculator is in boot mode',
  0x000C: 'the calculator is out of memory. Delete or archive something and try again',
  0x000D: 'invalid name',
  0x000E: 'invalid name',
  0x0011: 'the calculator is busy',
  0x0012: 'a variable with that name is locked and cannot be replaced',
  0x001B: 'the variable is too large for the calculator',
  0x001C: 'the ping value was too small',
  0x001D: 'the ping value was too large',
  0x0021: 'wrong size for that parameter',
  0x0022: 'unknown parameter',
  0x0023: 'that parameter is read-only',
  0x0027: 'bad modify request',
  0x0029: 'remote-control problem',
  0x002B: 'the battery is low. Charge the calculator and try again',
  0x002C: 'the Flash app was rejected',
  0x002D: 'the Flash app was rejected',
  0x002E: 'the Flash app was rejected: its signature does not match',
  0x002F: 'the Flash app was rejected',
  0x0030: 'the Flash app was rejected',
  0x0034: 'the calculator is busy. Go to the home screen and try again',
  0x0036: 'a program is running on the calculator',
};
// The codes whose meaning is clearer when it was an app being written.
const APP_REFUSAL_TEXT = {
  0x0006: 'an older copy of this app is on the calculator and could not be removed',
  0x000C: 'there is not enough free archive memory for this app. Delete or move something out of the archive and try again',
  0x0011: 'the calculator is busy. Go to the home screen and try again',
  0x001B: 'the app is too large for this calculator',
  0x002B: 'the battery is too low to write Flash. Charge the calculator and try again',
  0x002C: 'the calculator rejected the app',
  0x002D: 'the calculator rejected the app',
  0x002E: 'the calculator rejected the app because its signature does not match. The file may be damaged, changed, or not made for this calculator',
  0x002F: 'the calculator rejected the app',
  0x0030: 'the calculator rejected the app',
  0x0034: 'the calculator is busy. Go to the home screen and try again',
  0x0036: 'a program is running on the calculator',
};

/**
 * What to show for a CALC_ERROR; undefined for any other error. A refusal of
 * the ready() just before an app send reads in the app's terms too.
 */
export function refusalText(err) {
  if (err?.code !== 'CALC_ERROR') return undefined;
  const code = `0x${err.calcError.toString(16).padStart(4, '0')}`;
  const app = (err.op === 'sendApp' || err.readying === 'sendApp') && APP_REFUSAL_TEXT[err.calcError];
  if (app) return `The calculator refused the app (error ${code}: ${app}).`;
  const what = REFUSAL_TEXT[err.calcError] ?? 'an error code this library does not know; please report it';
  return `The calculator refused the request (error ${code}: ${what}).`;
}

/** True when the link is gone and a new one must be opened. */
export function linkDead(err) {
  return LINK_DEAD.includes(err?.code);
}

/** True for a calculator refusal code the library has no description for. */
export function unknownRefusal(err) {
  return err?.code === 'CALC_ERROR' && !Object.hasOwn(CALC_ERRORS, err.calcError);
}

// The pages' own error codes that have a reason of their own.
const PAGE_REASONS = new Map([
  ['NO_ARCHIVE_SPACE', 'no_space'],
  ['NO_RAM_SPACE', 'no_ram'],
  ['NO_JAILBREAK', 'no_jailbreak'],
  ['READBACK', 'readback_mismatch'],
  ['NOT_VERIFIED', 'readback_mismatch'],
  ['FETCH', 'fetch_failed'],
  ['BAD_HASH', 'bad_hash'],
  ['COLLISION', 'collision'],
  ['WRONG_ROUTE', 'wrong_route'],
  ['WRONG_MODEL', 'wrong_model'],
  ['TAB_BUSY', 'tab_busy'],
  // The installer's check before a send: a program was running, nothing sent.
  ['RUNNING_BEFORE', 'running_before'],
]);

/** The `reason` an analytics event gives any error. */
export function failReason(err) {
  return linkReason(err) ?? PAGE_REASONS.get(err?.code) ?? 'other';
}

// The calculator's own out-of-memory refusal part way through a send, in the
// words the space check before a send uses.
export const OUT_OF_MEMORY_TEXT = "Your calculator ran out of memory. Delete or archive a few programs you don't need (2nd, +, 2: Mem Management), then try again.";

/**
 * What a CE download page shows for a failed connect or send. `own` maps a
 * reason to the page's own sentence. Other errors get the refusal or the
 * library's message, which says "game"; the math page's things are
 * programs. The page's own sentences say "game" only where they mean one.
 * A send that stopped part way asks for Send again, unless it stopped for
 * memory: that sentence already says to free some and try again. A read the
 * calculator refused the way it does while a program runs (`runningRead`)
 * reads as a running program too.
 * A broken read-back's own words already ask for Send again, so they get no
 * second ask.
 */
export function pageErrorText(err, { page, own = {} } = {}) {
  const reason = failReason(err);
  let text = programRunning(err) || err?.runningRead ? RUNNING_TEXT : Object.hasOwn(own, reason) ? own[reason] : outOfSpace(err) === 'any' ? OUT_OF_MEMORY_TEXT : '';
  if (!text) {
    const engine = refusalText(err) || err?.message || String(err);
    text = page === 'math' ? engine.replace(/\bgame\b/g, 'program') : engine;
  }
  if (asksSendAgain(err) && err?.code !== 'READBACK') text += ' Press Send again to finish.';
  return text;
}

/**
 * Whether pageErrorText's words for `err` ask for another send: a broken
 * read-back ("Click Send again to retry.") or a send that stopped part way
 * for anything but memory. The page puts a Send again button beside them.
 */
export function asksSendAgain(err) {
  return err?.code === 'READBACK' || (!!(err?.partial?.length || err?.removed?.length) && !outOfSpace(err));
}

// Where the installer's reasons have always differed from the games pages':
// a low battery on the app send is low_battery, and a refusal naming several
// files, or a Send Snake space, jailbreak or read-back refusal, is other.
const LOW_BATTERY = 0x002B;
const INSTALLER_OTHER = ['NO_ARCHIVE_SPACE', 'NO_RAM_SPACE', 'NO_JAILBREAK', 'READBACK'];

/** The `reason` the installer's analytics give any error. */
export function installerFailReason(err) {
  if (err?.code === 'CALC_ERROR' && err.calcError === LOW_BATTERY && err.op === 'sendApp') return 'low_battery';
  if (INSTALLER_OTHER.includes(err?.code) || (err?.code === 'COLLISION' && err.names?.length > 1)) return 'other';
  return failReason(err);
}

/** True for a TI-84 Evo, which shares TI's vendor id but takes no CE files. */
export function isEvoDevice(device) {
  return device?.productId === EVO_PRODUCT_ID;
}

// Where a CE download page sends a TI-84 Evo picked in the device list, when
// the page's script tag names no address of its own.
export const EVO_PAGES = Object.freeze({ games: '/downloads/ti84evo/games/', math: '/downloads/ti84evo/math/' });

/** The Evo address for `page` (hub, game or math): `setting`, or the default. */
export function evoAddress(page, setting) {
  return setting || (page === 'math' ? EVO_PAGES.math : EVO_PAGES.games);
}

/** What a CE download page says when the picked device is a TI-84 Evo, as text. */
export function evoText(page) {
  return `That's a TI-84 Evo. These ${page === 'math' ? 'programs' : 'games'} only run on the TI-84 Plus CE.`;
}

/**
 * evoText with a link to `href`, as HTML. An address on another site opens
 * in a new tab.
 */
export function evoHtml(page, href) {
  const target = /^https?:\/\//.test(href) ? ' target="_blank" rel="noopener"' : '';
  const words = page === 'math' ? 'Programs for your Evo are here.' : 'Games for your Evo are here.';
  return `${esc(evoText(page))} <a href="${esc(href)}"${target}>${words}</a>`;
}

/**
 * The `reason` for an error from the cable or a file, or undefined.
 * no_webusb is a browser without WebUSB; other_model is a calculator that
 * answered but is not a TI-84 Plus CE. Both were `unsupported` before.
 */
export function linkReason(err) {
  const code = err?.code;
  if (code === 'NO_DEVICE_SELECTED' || err?.name === 'NotFoundError') return 'no_device';
  if (code === 'NO_WEBUSB') return 'no_webusb';
  if (code === 'OTHER_MODEL') return 'other_model';
  if (code === 'TI84_EVO') return 'evo';
  if (code === 'OPEN_FAILED') return 'open_failed';
  if (code === 'TIMEOUT') return 'timeout';
  if (code === 'CALC_ERROR') return CALC_BUSY.includes(err.calcError) ? 'calc_busy' : `calc_error_${err.calcError}`;
  if (linkDead(err)) return 'link_lost';
  if (FILE_CODES.includes(code)) return 'bad_file';
  return undefined;
}

const OPEN_STEPS = ['open', 'config', 'claim'];
const OPEN_CAUSES = { SecurityError: 'security', NetworkError: 'network', InvalidStateError: 'state', NotFoundError: 'notfound', AbortError: 'abort' };

// The error names an `other` failure may carry, as open_detail words. Any
// other name is other_error: a name is never passed on as it came.
const OTHER_NAMES = {
  Error: 'error', TypeError: 'type_error', RangeError: 'range_error', ReferenceError: 'reference_error', SyntaxError: 'syntax_error',
  SecurityError: 'security_error', NetworkError: 'network_error', InvalidStateError: 'state_error', AbortError: 'abort_error',
  NotAllowedError: 'not_allowed_error', NotSupportedError: 'not_supported_error', OperationError: 'operation_error', DataError: 'data_error',
  TimeoutError: 'timeout_error', InvalidAccessError: 'access_error', QuotaExceededError: 'quota_error', UnknownError: 'unknown_error',
};
// The library's and the pages' own codes are upper-case words like NO_ENDPOINTS.
const CODE_WORD = /^[A-Z][A-Z0-9_]{1,23}$/;

/**
 * ce_connect_fail's `open_detail`: where a connect died. OPEN_FAILED gives
 * `<step>_<cause>` (a Chromebook policy block reads open_security, a held
 * interface claim_network); a TIMEOUT means the calculator never answered
 * (no_reply), or is a stalled listing (stallDetail).
 * An error whose reason is `other` gives what kind of error it was, never its
 * message: `code_<code>` for an error code (code_no_endpoints), else its name
 * from OTHER_NAMES (type_error), other_error for any other name, and thrown
 * for a value that is not an error object at all.
 */
export function openDetail(err) {
  if (err?.code === 'TIMEOUT') return stallDetail(err) ?? 'no_reply';
  if (failReason(err) === 'other') {
    if (err === null || typeof err !== 'object') return 'thrown';
    if (typeof err.code === 'string' && CODE_WORD.test(err.code)) return `code_${err.code.toLowerCase()}`;
    return Object.hasOwn(OTHER_NAMES, err.name) ? OTHER_NAMES[err.name] : 'other_error';
  }
  if (err?.code !== 'OPEN_FAILED') return undefined;
  const step = OPEN_STEPS.includes(err.step) ? err.step : 'other';
  const cause = Object.hasOwn(OPEN_CAUSES, err.cause?.name) ? OPEN_CAUSES[err.cause.name] : 'other';
  return `${step}_${cause}`;
}

/**
 * A listing the calculator stopped answering part way through, with no
 * defragment before it (readyEach marks a listing's timeout `listing`).
 * A damaged variable entry in RAM makes every listing go silent after the
 * RAM variables, and the calculator's USB then stays silent until it is
 * turned off and on. Its own Mem Management stops with ERROR: MEMORY near
 * the entry, and only a RAM reset (All RAM) cures it. One timeout is more
 * often a cable or a calculator gone to sleep, so a reset is only asked for
 * the second time (stallText).
 */
export function stalledListing(err) {
  return err?.code === 'TIMEOUT' && !!err.listing && !err.defrag;
}

export const STALL_TEXT = 'The calculator stopped responding. Unplug it, turn it off and back on (2nd, on, then on), plug it back in, and try again.';
// No-break spaces keep each menu choice on one line ("1: All RAM" never splits).
export const STALL_RESET_TEXT = "The calculator stopped responding again. Reset its RAM to fix it: unplug it, then press 2nd, +, 7:\u00a0Reset, 1:\u00a0All\u00a0RAM, 2:\u00a0Reset. This deletes programs that aren't archived. Then plug it back in and try again.";
// A RAM reset removes AsmHook2's hook, which games on 5.8.5 start through.
export const STALL_HOOK_TEXT = 'Before you start a game, press apps and open AsmHook2.';

/**
 * What a CE page says for a timeout after a stalled listing (stallLog's
 * note), or undefined for any other error: the first stall, and a timeout
 * at connect after one (the calculator's USB still silent), turn it off and
 * on; a second stall resets RAM, and on route v3 outside the math page opens
 * AsmHook2 again. `route` is used when the error carries none.
 */
export function stallText(err, { page, route } = {}) {
  if (err?.code !== 'TIMEOUT') return undefined;
  if (err.stalls > 1) return (err.route ?? route) === 'v3' && page !== 'math' ? `${STALL_RESET_TEXT} ${STALL_HOOK_TEXT}` : STALL_RESET_TEXT;
  return err.stalls || err.afterStall ? STALL_TEXT : undefined;
}

/**
 * `open_detail` for a timeout stallLog noted: stalled_list (the first stalled
 * listing in this tab), stalled_list_again (a later one: the RAM reset was
 * asked for), no_reply_after_stall (a connect that timed out after one).
 * Undefined otherwise.
 */
export function stallDetail(err) {
  if (err?.code !== 'TIMEOUT') return undefined;
  if (err.stalls) return err.stalls > 1 ? 'stalled_list_again' : 'stalled_list';
  return err.afterStall ? 'no_reply_after_stall' : undefined;
}

/**
 * Stalled listings in this tab, kept in sessionStorage so a reload after
 * turning the calculator off and on still counts the first. `storage` returns
 * the Storage to use; when it is missing or throws, the count lives in this
 * page load only. note(err) marks a stalled listing with `stalls`, its number
 * in this tab; with `connecting`, a timeout at connect after a stall gets
 * `afterStall`. It returns `err`, and notes an error once.
 */
export function stallLog(storage = () => globalThis.sessionStorage) {
  const KEY = 'ce-stalls';
  let mem = 0;
  const count = () => {
    try {
      const n = Number(storage()?.getItem(KEY));
      return Number.isInteger(n) && n > mem ? n : mem;
    } catch {
      return mem;
    }
  };
  return {
    count,
    note(err, { connecting = false } = {}) {
      if (err?.stalls || err?.afterStall) return err; // noted already
      if (stalledListing(err)) {
        mem = count() + 1;
        try { storage()?.setItem(KEY, String(mem)); } catch { /* counted for this page load */ }
        err.stalls = mem;
      } else if (connecting && err?.code === 'TIMEOUT' && !err.defrag && count()) {
        err.afterStall = true;
      }
      return err;
    },
  };
}

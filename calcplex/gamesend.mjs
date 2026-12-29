// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 CalcPlex. Part of celink: https://github.com/calcplex/celink
//
// Sending a game to a TI-84 Plus CE: every file of it, every time, but a C
// library the calculator has a newer version of; libraries first, after a
// space check, with each variable read back. The pages own the words on
// screen; this module owns what goes over the cable.
import { NAMED, NO_CERT_NAME, compatibility, digest, familyCE, isCE, isEvoDevice, launchesArchived, outOfSpace, programRunning, refusal, unnamedCE } from './core.mjs';
import { CELink } from '../celink.mjs';
import { makeEntry, parseFile, TYPE } from '../tifiles.mjs';
import { ARCHIVE_MARGIN, archiveRoom, entryBytes, sectorFit } from './archroom.mjs';

export const PROGRAMS = [TYPE.PROGRAM, TYPE.PROTECTED_PROGRAM];
const SIZE_WORD = [...PROGRAMS, TYPE.APPVAR, TYPE.TEMP_PROGRAM];
const NOT_VARIABLES = [TYPE.FLASH_APP, TYPE.OS, TYPE.CERTIFICATE, TYPE.LICENSE];

const clash = (row, e) => row.name === e.name && (row.type === e.type || (NAMED.includes(row.type) && NAMED.includes(e.type)));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const kb = n => Math.ceil(n / 1024);
const brokenCopy = name => `${name} didn't arrive intact. Click Send again to retry.`;

/** An assembly or C program: 0xEF 0x7B right after the size word. */
export function isAssembly(entry) {
  const d = entry.data;
  return PROGRAMS.includes(entry.type) && d.length >= 4 && d[2] === 0xEF && d[3] === 0x7B;
}

/**
 * A CE C library's version, or null: an AppVar opening (after the size word)
 * with C0 C1, or BF FE for LibLoad, then its version byte.
 */
export function library(entry) {
  const d = entry?.data;
  if (!d || entry.type !== TYPE.APPVAR || d.length < 5) return null;
  if (d[2] === 0xC0 && d[3] === 0xC1) return { version: d[4], loader: false };
  if (d[2] === 0xBF && d[3] === 0xFE) return { version: d[4], loader: true };
  return null;
}

/**
 * The calculator believes a variable's size word over the length it was
 * sent, so a variable whose size word exceeds its data is zero-padded to the
 * declared size, and reads back as it was sent.
 */
export function fixSizeWord(e) {
  const d = e.data;
  if (!SIZE_WORD.includes(e.type) || d.length < 2) return e;
  const declared = (d[0] | (d[1] << 8)) + 2;
  if (declared <= d.length) return e;
  const data = new Uint8Array(declared);
  data.set(d);
  return { ...e, data };
}

/** A file's variables. A Flash app or an OS never goes through a game button. */
export function gameEntries(bytes) {
  const { entries } = parseFile(bytes);
  if (entries.some(e => NOT_VARIABLES.includes(e.type))) throw refusal('BAD_FILE', 'This file is not a program or a variable.');
  return entries.map(fixSizeWord);
}

/**
 * Every variable of every file, once, in sending order: LibLoad, the other
 * libraries, data, then programs, so a send that stops half way never leaves
 * a program without what it needs. A library bundled twice keeps the newer
 * copy; two different variables under one name is a broken package.
 */
export function collectEntries(files) {
  const out = [];
  for (const bytes of files) {
    for (const e of gameEntries(bytes)) {
      const i = out.findIndex(o => clash(o, e));
      if (i < 0) {
        out.push(e);
        continue;
      }
      const [had, got] = [library(out[i]), library(e)];
      if (had && got) {
        if (got.version > had.version) out[i] = e;
      } else if (out[i].type !== e.type || !same(out[i].data, e.data)) {
        throw refusal('BAD_FILE', `This game's files contain two different variables named ${e.name}.`);
      }
    }
  }
  const rank = e => {
    const lib = library(e);
    if (lib) return lib.loader ? 0 : 1;
    return PROGRAMS.includes(e.type) ? 3 : 2;
  };
  return out.map((e, i) => [e, i]).sort((x, y) => rank(x[0]) - rank(y[0]) || x[1] - y[1]).map(([e]) => e);
}

/**
 * The calculator to use: the one this page was already allowed if there is
 * exactly one, else the browser's picker. A TI-84 Evo it was allowed does not
 * count, so a CE plugged in beside one can still be picked. A second picker
 * in one click fails like a cancel, so this prompts at most once.
 */
export async function pickCalculator({ usb = globalThis.navigator?.usb } = {}) {
  const granted = (await CELink.granted({ usb })).filter(d => !isEvoDevice(d));
  if (granted.length === 1) return CELink.fromDevice(granted[0]);
  return CELink.request({ usb });
}

/**
 * `link` with ready() run before each exchange, as libticalcs' group receive
 * (backup.cc) does: these pages keep the link open across clicks. A refusal
 * from ready() names the exchange it was readying in `readying`, so an app send's
 * refusal reads in the app's terms. A listing that times out after ready()
 * answered carries `listing: true`: a calculator that goes silent part way
 * through its own listing (core's stalledListing).
 */
export function readyEach(link) {
  const readied = op => async (...args) => {
    try {
      await link.ready();
    } catch (err) {
      if (err?.code === 'CALC_ERROR') err.readying = op;
      throw err;
    }
    if (op !== 'list') return link[op](...args);
    try {
      return await link.list(...args);
    } catch (err) {
      if (err?.code === 'TIMEOUT') err.listing = true;
      throw err;
    }
  };
  return {
    info: readied('info'), list: readied('list'), send: readied('send'),
    sendApp: readied('sendApp'), receive: readied('receive'), delete: readied('delete'),
  };
}

/**
 * { model, os, boot, route, ramFree, archiveFree, home }, refusing anything
 * but a CE. With `family` (the jailbreak installer's sends, and the pages
 * the build marks for it, core's familyPage) the rest of the TI-84 Plus CE
 * family passes too (familyCE).
 */
export async function identify(link, { family = false } = {}) {
  const info = await link.info();
  // A CE with no name passes on its ids and USB id, as in the installer's
  // checkCalculator. A named one passes on isCE's prefix, which is looser
  // than checkCalculator's exact names.
  if (!isCE(info.productName) && !unnamedCE({ ...info, usbProductId: link.device?.productId })
    && !(family && familyCE(info))) {
    const shown = info.productName !== NO_CERT_NAME && info.productName;
    throw refusal('OTHER_MODEL', `This is a ${shown || 'calculator this page does not know'}. These files are for the TI-84 Plus CE.`, { model: info.productName });
  }
  return {
    model: info.productName, os: info.osVersion, boot: info.bootVersion, route: compatibility(info.osVersion),
    ramFree: info.ramFree, archiveFree: info.archiveFree, home: info.atHomescreen,
    // The calculator's language (parameter 0x0006: 9 English), for ce_lang.
    ...(Number.isInteger(info.language) ? { language: info.language } : {}),
  };
}

/**
 * Free RAM (parameter 0x000E) can read 0 on a calculator with plenty, often
 * the first read after a CE is plugged in or turned on, where a later read
 * has the real figure. So a 0 is read once more, after a listing (the
 * re-read that comes back right); a second 0 leaves ramFree out, as a
 * refused read does: unknown, never 0. A calculator that really is full
 * still refuses a send itself (out of memory, 0x000C). `info` is info()'s or
 * identify()'s answer; anything else is a reading that is not 0, returned as
 * it is. A re-read answer carries `reread: true`, and its archive figure.
 */
export async function freeRamAgain(link, info) {
  if (info.ramFree !== 0) return info;
  const again = await link.info();
  const { ramFree, ...rest } = info;
  return {
    ...rest, ...(again.ramFree ? { ramFree: again.ramFree } : {}),
    ...(again.archiveFree === undefined ? {} : { archiveFree: again.archiveFree }), reread: true,
  };
}

// What on a calculator means assembly games can run, on which routes, and
// how a game then starts: 'A' (prgm, run A, pick the game), 'prgm' (the prgm
// menu, once the app has been opened since the last RAM reset: the app
// installs a hook, and a RAM reset removes it) or 'shell' (only from inside
// the app). An app counts by its exact name and type, since an app starts on
// every OS. arTIfiCE's program A counts only by its exact size (data with the
// size word) and then its SHA-256, one row per release; an older release of
// A has no row, so the installer replaces it. Nothing else counts: an
// installer program may sit on a calculator that never ran it (on 5.5 and
// later it cannot run without a jailbreak), and data AppVars, some named
// like their app, outlive the app.
export const JAILBREAKS = [
  { tool: 'AsmHook2', name: 'AsmHook2', types: [TYPE.FLASH_APP], routes: ['v21', 'v3'], start: 'prgm' },
  { tool: 'Cesium', name: 'Cesium', types: [TYPE.FLASH_APP], routes: ['v21', 'v3'], start: 'shell' },
  { tool: 'CEaShell', name: 'CEaShell', types: [TYPE.FLASH_APP], routes: ['v21', 'v3'], start: 'shell' },
  // The CalcPlex app, a shell that starts games from inside itself. `label` is
  // how the page names it: "from CalcPlex" would read as the website.
  { tool: 'CalcPlex', name: 'CalcPlex', label: 'the CalcPlex app', types: [TYPE.FLASH_APP], routes: ['v21', 'v3'], start: 'shell' },
  // arTIfiCE_v2.1.8xp. The OS patched v2.x in 5.8.5.
  { tool: 'arTIfiCE v2.1', name: 'A', types: PROGRAMS, routes: ['v21'], start: 'A', size: 904, sha256: 'a3d6b61efdc4352b945e78d67278a1975854d4f81070c8235e0abfcf21fcfd12' },
];

// How the pages tell a student to start a game on each route (startHint in
// core). A tool makes a calculator read as jailbroken only where this is how
// games start with it. A listing cannot show whether a hook is active, so
// 'prgm' can still be wrong: a RAM reset removes the hook, and so can an
// older shell opened after the app. Opening the app again restores it.
// Also where a tool starts them from prgm: AsmHook2 does that on every
// route it works on (on v21 too, where it may be there with no A; startRoute
// then words v21 as v3).
export const ROUTE_START = { v21: 'A', v3: 'prgm' };

// The installer's mark that AsmHook2's hook is on: a tiny AppVar it leaves in
// RAM (never archived) each time it turns the hook on. A RAM reset turns the
// hook off and deletes the mark; the AsmHook2 app stays in the archive, and
// opening it turns the hook back on. So the app listed with no mark reads
// 'found_off'. The mark can be wrong: Inequalz's second option also turns
// the hook off, and a hook turned on by opening the app by hand leaves no mark.
export const JB_MARKER = Object.freeze({ name: 'CPJBON', type: TYPE.APPVAR, tool: 'AsmHook2 on' });
export const JB_MARKER_TEXT = 'CalcPlex: AsmHook2 was turned on. A RAM reset deletes this.';
const isMarker = r => r.name === JB_MARKER.name && r.type === JB_MARKER.type && !r.archived;
// An app's listed name with any padding after it removed: a name shorter
// than 8 characters, padded, would otherwise hide the app.
const appName = r => String(r.name).replace(/[\s\0]+$/, '');
const listedName = (j, r) => (j.types.includes(TYPE.FLASH_APP) ? appName(r) : r.name);
const matches = (j, r) => listedName(j, r) === j.name && j.types.includes(r.type) && (j.size == null || r.size === j.size);
// TI's Python app, by name and type only: its size changes with its version.
const PYTHON_APP = { name: 'Python', types: [TYPE.FLASH_APP] };
/** Whether a listing shows TI's Python app: prgm then first asks for TI-Basic or Python. */
export const hasPythonApp = rows => rows.some(r => matches(PYTHON_APP, r));

/**
 * The jailbreak tools a listing may show, as fixed labels: an app by name
 * and type, an arTIfiCE program by name and size only. A hint for display,
 * never for jailbreakState: it reads no bytes, and A is a common program
 * name, so only inspect()'s tools may decide what the page says.
 */
export function jailbreakTools(rows) {
  return JAILBREAKS.filter(j => rows.some(r => matches(j, r))).map(j => j.tool);
}

// The calculator's answer to a read while a program runs: 0x0006 for a name
// that is not there, and 0x0036 is its answer to a send or delete in the
// same state, so either counts as a running program for a name that is.
const READ_REFUSED_WHILE_RUNNING = 0x0006;
const refusedWhileRunning = err =>
  programRunning(err) || (err?.code === 'CALC_ERROR' && err.calcError === READ_REFUSED_WHILE_RUNNING);

const sameVar = (a, b) => a.name === b.name && a.type === b.type;

/** With no I/O: the `owned` entries a new listing still shows, by name, type and size. */
export function keepOwned(owned, rows) {
  return (owned ?? []).filter(o => (rows ?? []).some(r => sameVar(r, o) && r.size === o.size));
}

/**
 * After a send that failed and kept the link: `owned` without the names it
 * may have changed. A copy that failed its read-back is still listed, often
 * at the same size, and is not the copy that was sent. `names` are the
 * file's own variables. A failure before anything moved leaves the
 * calculator, and `owned`, as they were: no `partial` on the error (the space check), or
 * nothing sent and nothing removed (the first delete refused, as while a
 * program runs). sendGame deletes every listed variable a file replaces
 * before it sends that file, so a copy it changed is always in one of them.
 */
export function ownedAfterFailedSend(owned, err, names = []) {
  if (!err?.partial?.length && !err?.removed?.length) return (owned ?? []).slice();
  const gone = new Set([...(err.partial ?? []), ...(err.removed ?? []), ...names]);
  return (owned ?? []).filter(o => !gone.has(o.name));
}

/** After deleteGame: `owned` kept in step with its listing. */
export function ownedAfterDelete(owned, r) {
  return keepOwned(owned, r?.rows);
}

/**
 * The calculator and the jailbreak tools on it, and the listing, for the
 * page to match its own files against. A program that counts only by its
 * hash is read back once, and only on a route it works on; it counts if it
 * hashes right, or if the calculator refuses the read the way it does while
 * a program runs. Anything else it matched by size is dropped. Any other
 * error during a read means the link is gone, and is thrown. `owned` is
 * [], where the page's bookkeeping (keepOwned) starts. Free RAM read as 0
 * is read again after the listing (freeRamAgain). A listing that
 * times out (readyEach's `listing`) carries the calculator's `route`.
 * With `family`, the rest of the TI-84 Plus CE family is taken too (identify).
 * `pythonApp` is whether the listing shows TI's Python app.
 */
export async function inspect(openLink, { family = false } = {}) {
  const link = readyEach(openLink);
  const first = await identify(link, { family });
  const rows = await link.list().catch(err => {
    // The page words a listing that went silent by route.
    if (err?.listing) err.route = first.route;
    throw err;
  });
  const calc = await freeRamAgain(link, first);
  const tools = [];
  for (const j of JAILBREAKS) {
    const row = rows.find(r => matches(j, r));
    if (!row) continue;
    if (!j.sha256) {
      tools.push(j.tool);
      continue;
    }
    if (!j.routes.includes(calc.route)) continue;
    let real = false;
    try {
      real = await digest((await link.receive(row.name, row.type)).data) === j.sha256;
    } catch (err) {
      // Refused, not different: a running program may refuse reads.
      if (refusedWhileRunning(err)) real = true;
      // Only a calculator's refusal is an answer; anything else is a lost link.
      else if (err?.code !== 'CALC_ERROR') throw err;
    }
    if (real) tools.push(j.tool);
  }
  if (rows.some(isMarker)) tools.push(JB_MARKER.tool);
  return { ...calc, tools, rows, owned: [], pythonApp: hasPythonApp(rows) };
}

/**
 * The shell apps on the calculator that work on this route, by name, for the
 * page to say which one starts games: 'Cesium', 'CEaShell', 'the CalcPlex
 * app' (a row's `label` when it has one), two joined with "or", three as
 * "A, B or C". '' when none (the page then says nothing about a shell).
 */
export function shellLabel(route, tools) {
  const names = JAILBREAKS.filter(j => j.start === 'shell' && tools.includes(j.tool) && j.routes.includes(route))
    .map(j => j.label ?? j.name);
  return names.length > 2 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names.join(' or ');
}

/**
 * What to say before an assembly game goes: 'none' (runs as it is), 'found'
 * (a tool is there that works on this route and starts games the way the
 * page says), 'shell' (a shell app that works on this route, which starts
 * games from inside itself), 'missing' (suggest the installer) or 'blocked'
 * (no jailbreak exists, and sendGame refuses). 'found' wins over 'shell',
 * since the page's own start sentence is then right.
 */
export function jailbreakState(route, tools) {
  if (route === 'native') return 'none';
  if (route === 'v21' || route === 'v3') {
    const works = j => tools.includes(j.tool) && j.routes.includes(route);
    // Only AsmHook2 starts games here and its mark is gone (JB_MARKER).
    const starts = j => works(j) && (j.start === ROUTE_START[route] || j.start === 'prgm');
    if (tools.includes('AsmHook2') && !tools.includes(JB_MARKER.tool) && !JAILBREAKS.some(j => starts(j) && j.tool !== 'AsmHook2')) return 'found_off';
    if (JAILBREAKS.some(j => works(j) && (j.start === ROUTE_START[route] || j.start === 'prgm'))) return 'found';
    return JAILBREAKS.some(j => works(j) && j.start === 'shell') ? 'shell' : 'missing';
  }
  return 'blocked';
}

/**
 * The route whose way of starting games applies: v21 with a tool that
 * starts games from prgm (AsmHook2) starts them as v3 does, so its words
 * (startHint, the "Game didn't start?" choices and answers) are v3's.
 * Every other calculator keeps its own route.
 */
export function startRoute(route, tools = []) {
  if (route !== 'v21') return route;
  return JAILBREAKS.some(j => j.start === 'prgm' && j.routes.includes(route) && tools.includes(j.tool)) ? 'v3' : route;
}

// A variable's cost: its data, its name and the calculator's own header. On
// the generous side, so a refusal means the send really would run out.
const cost = (e, archived) => e.data.length + e.name.length + (archived ? 20 : 9);

// The archive's own rule (ARCHIVE_MARGIN, archiveRoom) lives in archroom.mjs,
// so a page can check the room without loading this module.
export { ARCHIVE_MARGIN, archiveRoom };

/**
 * The free RAM an assembly game needs to start: it is copied to RAM to run,
 * even when archived, and many unpack themselves there too. `launchRam` maps
 * a program's name to { size, ram }, a figure measured for the build of that
 * program `size` bytes long; a program it does not cover, or a different
 * build, gets the program's size plus 1 KB. Resolves { bytes, measured }, or
 * null for a send with no assembly program. A figure that also gives `starts`
 * (the measurement itself, `ram` being it plus a safety margin) adds `starts`.
 */
export function ramToStart(entries, launchRam = null) {
  let best = null;
  for (const e of entries.filter(isAssembly)) {
    const m = launchRam?.[e.name];
    const known = m && m.size === e.data.length && Number.isInteger(m.ram) && m.ram > 0;
    const bytes = known ? m.ram : e.data.length + 1024;
    const bare = known && Number.isInteger(m.starts) && m.starts > 0 && m.starts <= m.ram ? { starts: m.starts } : {};
    if (!best || bytes > best.bytes) best = { bytes, measured: !!known, ...bare };
  }
  return best;
}

// The RAM free planInstall counts on for a calculator on OS 5.2 or earlier,
// where a program runs only from RAM, with nothing else in RAM.
export const CLEAN_RAM = 152800;

// A game sent again when there is no room beside its old copy: whether that
// copy's room will do. `old` is the game's own archived variables (never a
// library: other games need it). Only when, with them gone, a whole sector is
// still spare after every file, since the free figure counts sector tails no
// file fits in (archroom's sectorFit).
function roomInOldCopy({ steps, rows, archiveFree, old, freed }) {
  const bytes = r => entryBytes(r.size ?? 0, r.name.length);
  const archived = rows.filter(r => r.archived && r.type !== TYPE.FLASH_APP && !old.includes(r)).map(bytes);
  const sending = steps.filter(s => s.archived).map(s => entryBytes(s.entry.data.length, s.entry.name.length));
  const { sectors, used } = sectorFit(archived, sending, archiveFree + freed);
  return used < sectors - 1;
}

/**
 * With no I/O: what to delete and send, and whether it fits. `rows` is the
 * calculator's listing; `archive` is 'file' (each variable where its file
 * says), 'programs' (every program archived, the rest where its file says),
 * 'programs+appvars' (every program and AppVar archived, the rest where its
 * file says), 'programs-ram' (every program in RAM, the rest where its file
 * says: OS 5.2 and earlier, which cannot run an archived program) or 'all'
 * (every variable archived). `launchRam` as ramToStart takes it.
 */
export function planInstall(entries, { rows, ramFree = null, archiveFree = null, archive = 'file', launchRam = null }) {
  const steps = entries.map(e => {
    const remove = rows.filter(r => clash(r, e));
    const archived = archive === 'programs-ram' && PROGRAMS.includes(e.type) ? false
      : archive === 'all' || !!e.archived
      || ((archive === 'programs' || archive === 'programs+appvars') && PROGRAMS.includes(e.type))
      || (archive === 'programs+appvars' && e.type === TYPE.APPVAR);
    return { entry: e, archived, remove, reason: remove.length ? 'replace' : 'new' };
  });
  // RAM freed by a delete is back at once, but the delete runs only just
  // before its own file, so RAM is a running balance in send order.
  let ramNeed = 0, ramBack = 0, balance = ramFree ?? 0, low = balance, arcBack = 0;
  const arcSizes = [], old = [];
  for (const s of steps) {
    for (const r of s.remove) {
      if (r.size == null) continue;
      const freed = r.size + r.name.length + 9;
      if (r.archived) {
        if (!library(s.entry)) {
          arcBack += freed;
          old.push(r);
        }
        continue;
      }
      ramBack += freed;
      balance += freed;
    }
    if (s.archived) {
      arcSizes.push(cost(s.entry, true));
    } else {
      const c = cost(s.entry, false);
      ramNeed += c;
      balance -= c;
      low = Math.min(low, balance);
    }
  }
  const { need, reserve: arcReserve } = archiveRoom(arcSizes);
  // `clearFirst`: the old copy, deleted before the first file so the calculator
  // collects all its room at once.
  const clearFirst = archiveFree != null && need + arcReserve > archiveFree && old.length > 0
    && roomInOldCopy({ steps, rows, archiveFree, old, freed: arcBack }) ? old : [];
  const arcNeed = clearFirst.length ? Math.max(0, need - arcBack) : need;
  const space = { ramNeed, arcNeed, arcReserve, ramBack, ramFree, archiveFree, ramShort: ramFree == null ? 0 : Math.max(0, -low) };
  const warnings = [];
  const start = ramToStart(entries, launchRam);
  // OS 5.2 and earlier keep the program itself in RAM, so even an empty
  // calculator can leave too little to start it: that game needs a newer OS,
  // and gets no advice to free RAM nothing else is using. Within the margin,
  // a clean calculator's RAM is the target, so the measured figure counts.
  let target = start?.bytes;
  if (archive === 'programs-ram' && start?.starts) {
    const room = CLEAN_RAM - ramNeed;
    if (start.starts > room) return { steps, space, warnings: [{ code: 'NEEDS_NEWER_OS' }], clearFirst };
    if (target > room) target = start.starts;
  }
  if (ramFree != null && start && balance < target) {
    warnings.push({
      code: 'LOW_RAM_TO_RUN', needKB: kb(target), freeKB: Math.max(0, Math.floor(balance / 1024)),
      shortKB: kb(target - balance), measured: start.measured,
    });
  }
  return { steps, space, warnings, clearFirst };
}

// The first OS that runs a program from archive (OS 5.2 and earlier copy it
// to RAM beside itself), so the floor of a game that cannot start that way.
export const ARCHIVE_RUN_OS = '5.3';

/**
 * The lowest OS a game (`entries`) can start on, '' for none: '5.3' when an
 * empty calculator on OS 5.2 or earlier leaves too little RAM beside it
 * (planInstall's NEEDS_NEWER_OS), else the `os` its RAM list row names (the
 * lowest version it is known to run on). Send refuses below it (osFloorText).
 */
export function osFloor(entries, launchRam = null) {
  if (planInstall(entries, { rows: [], archive: 'programs-ram', launchRam }).warnings.some(w => w.code === 'NEEDS_NEWER_OS')) return ARCHIVE_RUN_OS;
  const row = entries.filter(isAssembly).map(e => launchRam && launchRam[e.name]).find(m => m && /^\d+\.\d+\.\d+$/.test(m.os || ''));
  return row ? row.os : '';
}

export const osFloorText = floor => `This game needs OS ${floor} or newer.`;

/**
 * Refuse a plan that does not fit, naming how much to free. `what` names what
 * was being sent. `least`: the plan is a game's smallest install (its required
 * files, every optional part left out); a string names what that install holds
 * ('the first world', say) and the words say it. An archive refusal carries
 * `arcRoom`, the free archive it asks for, and `spare`: the files alone would
 * go in, and only the room kept beyond them is missing.
 */
export function checkSpace({ space }, { what = 'this game', least = null } = {}) {
  const { ramNeed, arcNeed, arcReserve = 0, ramFree, archiveFree, ramShort } = space;
  const arcRoom = arcNeed + arcReserve;
  if (archiveFree != null && arcRoom > archiveFree) {
    const needKB = kb(arcRoom - archiveFree);
    const lead = typeof least === 'string' ? `Not enough room on the calculator, even with only ${least}.` : `Not enough room on the calculator for ${what}.`;
    throw refusal('NO_ARCHIVE_SPACE', `${lead} Delete about ${needKB} KB of programs or apps you don't need (2nd, +, 2: Mem Management), then try again.`, { needKB, arcRoom, spare: arcNeed <= archiveFree, ...(least ? { least: true } : {}) });
  }
  if (ramShort > 0) {
    throw refusal('NO_RAM_SPACE', `Not enough RAM on the calculator: this game needs ${kb(ramNeed)} KB and there's ${Math.floor(ramFree / 1024)} KB free. Delete or archive a few programs you don't need (2nd, +, 2: Mem Management), then try again.`, { needKB: kb(ramShort) });
  }
}

// `entries` with the empty saves the calculator has none of, before the first
// program. Any variable the listing shows under a save's name, in RAM or in the
// archive, is the player's and leaves that save out.
function withSaves(entries, newSaves, rows) {
  const saves = newSaves.map(([name, type, size]) => ({ ...makeEntry({ name, type, body: new Uint8Array(size), archived: true }), save: true }))
    .filter(e => !rows.some(r => clash(r, e)));
  const at = entries.findIndex(e => PROGRAMS.includes(e.type));
  return at < 0 ? [...entries, ...saves] : [...entries.slice(0, at), ...saves, ...entries.slice(at)];
}

// A single read of the free-memory parameters can come back wrong (0 bytes
// free on a calculator with plenty), so free RAM read as 0 is read again
// after the listing before any planning (freeRamAgain: a second 0 is
// unknown, so no RAM refusal and no LOW_RAM_TO_RUN from it), and a refusal
// from a first read asks the calculator once more, a 0 then also unknown. Returns the plan and whether it took a second read.
//
// `parts` are optional parts in sending order, [{ label, names }]: when the
// whole send is refused for archive, parts are left out from the end until
// what is left fits, RAM included. Every file no part names is required. A
// send refused for RAM is refused, and so is one whose required
// files do not fit, with the required files' figures: under `what` when
// given (a top-up), otherwise as the game's smallest install (`base` names
// what it holds), so the refusal names the least archive to free, not the
// whole game's. Also returns the parts left out. `newSaves` as sendGame takes
// them, matched against the listing each plan is made from (withSaves).
async function planThatFits(link, todo, calc, archive, launchRam, parts = [], { what = null, listed = null, base = null, newSaves = [] } = {}) {
  const plan = async ({ ramFree, archiveFree }, rows = null, entries = todo) => {
    rows ??= await link.list();
    return { ...planInstall(withSaves(entries, newSaves, rows), { rows, ramFree, archiveFree, archive, launchRam }), rows };
  };
  const fits = p => {
    try {
      checkSpace(p);
      return true;
    } catch (err) {
      if (err.code !== 'NO_ARCHIVE_SPACE' && err.code !== 'NO_RAM_SPACE') throw err;
      return false;
    }
  };
  const fitting = async (free, rows = null) => {
    const whole = await plan(free, rows);
    try {
      checkSpace(whole);
      return { plan: whole, leftOut: [] };
    } catch (err) {
      if (err.code !== 'NO_ARCHIVE_SPACE') throw err;
      let smaller = whole;
      for (let k = parts.length - 1; k >= 0; k--) {
        const drop = new Set(parts.slice(k).flatMap(part => part.names));
        smaller = await plan(free, whole.rows, todo.filter(e => !drop.has(e.name)));
        if (fits(smaller)) return { plan: smaller, leftOut: parts.slice(k) };
      }
      if (what) checkSpace(smaller, { what });
      if (parts.length) checkSpace(smaller, { least: base || true });
      throw err;
    }
  };
  let free = calc, rows = listed;
  if (calc.ramFree === 0) {
    rows ??= await link.list();
    free = await freeRamAgain(link, calc);
  }
  try {
    return { ...await fitting(free, rows), rechecked: !!free.reread };
  } catch (err) {
    if (free.reread || (err.code !== 'NO_RAM_SPACE' && err.code !== 'NO_ARCHIVE_SPACE')) throw err;
  }
  const again = await link.info();
  return { ...await fitting(again.ramFree === 0 ? { ...again, ramFree: undefined } : again), rechecked: true };
}

/**
 * With no I/O: the parts a send only has to add. When the listing already
 * has every required file of the game (each of its own files no part names,
 * libraries aside) under its name and type at the size this download sends,
 * the parts not all there at their sizes, in order; otherwise null: a
 * required file missing or of another size (another build) means the whole
 * game is sent. null too when nothing is missing.
 */
export function partsToAdd(entries, parts, rows = []) {
  if (!parts?.length) return null;
  const named = new Set(parts.flatMap(part => part.names));
  const here = e => (rows ?? []).some(r => r.name === e.name && r.type === e.type && r.size === e.data.length);
  if (!entries.filter(e => !named.has(e.name) && !library(e)).every(here)) return null;
  const missing = parts.filter(part => !entries.filter(e => part.names.includes(e.name)).every(here));
  return missing.length ? missing : null;
}

// After a send that left parts out: the archive to free before sending again
// adds them (that send only adds parts, with the libraries), by the space
// check's rule, against free archive read again now (estimated from the plan
// if that read fails).
async function roomToAdd(link, entries, archive, plan) {
  const { space } = planInstall(entries, { rows: [], archiveFree: 0, archive });
  let free = null;
  try {
    free = (await link.info()).archiveFree;
  } catch { /* the estimate below */ }
  if (!Number.isFinite(free)) free = Math.max(0, (plan.space.archiveFree ?? 0) - plan.space.arcNeed);
  return Math.max(0, kb(space.arcNeed + space.arcReserve - free));
}

// The names of the C libraries in `entries` the calculator has a newer version
// of: a program there may need it (LibLoad stops one that asks for a later
// version than it finds), and a game made for an older version runs with it.
// Only a copy of another size is read; one the calculator refuses to read is
// taken as not newer.
async function newerLibraries(link, entries, rows) {
  const newer = [];
  for (const e of entries) {
    const ours = library(e);
    const row = ours && rows.find(r => sameVar(r, e));
    if (row?.size == null || row.size === e.data.length) continue;
    try {
      const theirs = library(await link.receive(row.name, row.type));
      if (theirs?.loader === ours.loader && theirs.version > ours.version) newer.push(e.name);
    } catch (err) {
      if (err?.code !== 'CALC_ERROR') throw err;
    }
  }
  return newer;
}

/**
 * Send a game over an open link. `files` is the bytes of each of its files.
 *   onProgress(done, total)  bytes across every variable
 *   onStep(step, name)       'delete', 'send' or 'verify'
 *   onBusy()                 the calculator asked for a delay and then went quiet: a CE does
 *                            that while it defragments its archive (CELink send)
 *   verify                   'full' reads each variable back; 'size' lists once at the end
 *   archive                  'file' stores each variable where its file says; 'programs' puts
 *                            every program in archive on an OS that starts archived programs
 *                            (5.3.0 and later) and stores everything else where its file says,
 *                            and below 5.3 is 'programs-ram': every program in RAM, even one
 *                            its file archives (5.2 and earlier give ERR:ARCHIVED for an
 *                            archived program), the rest where its file says;
 *                            'programs+appvars' is 'programs' with every AppVar archived too,
 *                            and below 5.3 is also 'programs-ram'; 'all' archives all
 *   launchRam                measured free RAM to start, as ramToStart takes it
 *   parts                    the game's optional parts in sending order, [{ label, names }]:
 *                            when the whole game does not fit in archive, as many as fit, from
 *                            the first (planThatFits); when the calculator already has the
 *                            game with some parts missing (partsToAdd), only the libraries and
 *                            the missing parts go, as many as fit, and a refusal names the
 *                            first missing part
 *   base                     with parts: what the required files hold ('the first world'), for a
 *                            refusal when not even they fit, which names their archive (the
 *                            least to free) instead of the whole game's
 *   family                   the rest of the TI-84 Plus CE family is taken too (identify)
 *   newSaves                 [name, type, size] of each save the game must find on its first
 *                            start: one the calculator has none of goes to archive as `size` zero
 *                            bytes, the save the game itself would make, and one that is there is
 *                            left alone. It counts for room and is taken back by `undo`, but it is
 *                            not one of the game's files: no answer, error or byte count names it
 *   undo                     a send the calculator refuses for room part way deletes again what it
 *                            put there under names that held nothing before (a part it added
 *                            whole to a game already there stays)
 * Resolves { os, route, asm, sent, replaced, kept, archived, warnings, bytes, rechecked, verify,
 * added, leftOut, addKB, defrag }: `kept` the libraries not sent because the calculator's are
 * newer, `added` the labels of the parts a send that only added parts
 * sent (otherwise []), `leftOut` those of the parts not sent (none: []), and with any,
 * `addKB`, the archive to free before sending again adds them; `defrag` whether onBusy
 * was called (an error carries `defrag: true` too). A
 * failure part way carries `partial`, the names already on the calculator,
 * and `removed`, names deleted whose new copy never landed. A variable the
 * calculator refused for space may still be listed, empty, under its name;
 * one this send created is deleted again and named in `emptied`. With `undo`,
 * the names deleted again leave `partial`, and `undone` is true once a new
 * listing shows none of them.
 */
export async function sendGame(openLink, files, { onProgress = null, onStep = null, onBusy = null, verify = 'full', archive = 'file', launchRam = null, parts = [], base = null, family = false, newSaves = [], undo = false } = {}) {
  const all = collectEntries(files);
  const link = readyEach(openLink);
  const calc = await identify(link, { family });
  const asm = all.some(isAssembly);
  if (asm && (calc.route === 'unsupported' || calc.route === 'unknown')) {
    throw refusal('NO_JAILBREAK', `There's no jailbreak for OS ${calc.os} yet, so this game can't run on it.`);
  }
  // 5.2 and earlier run a program only from RAM, so there every program goes to RAM.
  const mode = (archive === 'programs' || archive === 'programs+appvars') && !launchesArchived(calc.os) ? 'programs-ram' : archive;
  const rows = await link.list();
  const kept = await newerLibraries(link, all, rows);
  const todo = all.filter(e => !kept.includes(e.name));
  // A game already there with parts missing gets only those, with the libraries.
  const missing = partsToAdd(todo, parts, rows);
  const adding = missing ? new Set(missing.flatMap(part => part.names)) : null;
  const { plan, rechecked, leftOut } = missing
    ? await planThatFits(link, todo.filter(e => library(e) || adding.has(e.name)), calc, mode, launchRam, missing.slice(1), { what: missing[0].label, listed: rows, newSaves })
    : await planThatFits(link, todo, calc, mode, launchRam, parts ?? [], { listed: rows, base, newSaves });
  const own = plan.steps.filter(s => !s.entry.save);
  const total = own.reduce((n, s) => n + s.entry.data.length, 0);
  let before = 0, sending = null, defrag = false;
  const busy = () => { defrag = true; onBusy?.(); };
  const landed = [], replaced = [], removed = new Set();
  const sent = () => landed.filter(s => !s.entry.save).map(s => s.entry.name);
  const remove = async r => {
    onStep?.('delete', r.name);
    await link.delete(r.name, r.type);
    removed.add(r.name);
  };
  try {
    for (const r of plan.clearFirst) await remove(r);
    for (const s of plan.steps) {
      const e = s.entry;
      for (const r of s.remove) if (!plan.clearFirst.includes(r)) await remove(r);
      onStep?.('send', e.name);
      sending = s;
      await link.send(e, { archive: s.archived, onBusy: busy, onProgress: onProgress && !e.save ? done => onProgress(before + done, total) : undefined });
      sending = null;
      if (!e.save) before += e.data.length;
      removed.delete(e.name);
      landed.push(s);
      if (verify === 'full' && !e.save) {
        onStep?.('verify', e.name);
        await readBack(link, e);
      }
      if (s.reason === 'replace') replaced.push(e.name);
    }
    if (verify === 'size' && own.length) {
      onStep?.('verify', null);
      await checkSizes(link, own.map(s => s.entry));
    }
  } catch (err) {
    err.partial = sent();
    err.removed = [...removed];
    if (defrag) err.defrag = true;
    if (sending && err?.code === 'CALC_ERROR') {
      const gone = await dropEmpty(link, sending, plan.rows);
      if (gone) err.emptied = [gone];
      if (undo && outOfSpace(err)) {
        // A part added whole to a game that was there works without the next one.
        const whole = new Set((missing ?? []).filter(part => part.names.every(n => err.partial.includes(n))).flatMap(part => part.names));
        await takeBack(link, landed.filter(s => !whole.has(s.entry.name)), sending, err);
      }
    }
    throw err;
  }
  const archived = own.filter(s => s.archived).map(s => s.entry.name);
  const added = missing ? missing.filter(part => !leftOut.includes(part)).map(part => part.label) : [];
  // A send that only adds parts plans no program, so whether the game can
  // start on this OS at all is the whole game's answer.
  const warnings = missing && planInstall(todo, { rows: [], archive: mode, launchRam }).warnings.some(w => w.code === 'NEEDS_NEWER_OS')
    ? [{ code: 'NEEDS_NEWER_OS' }] : plan.warnings;
  const r = { os: calc.os, route: calc.route, asm, sent: sent(), replaced, kept, archived, warnings, bytes: total, rechecked, verify, added, leftOut: leftOut.map(part => part.label), defrag };
  if (leftOut.length) {
    const rest = new Set(leftOut.flatMap(part => part.names));
    r.addKB = await roomToAdd(link, todo.filter(e => library(e) || rest.has(e.name)), mode, plan);
  }
  return r;
}

/**
 * A send or a delete that waits for the calculator to be free. While a
 * program, an app or a graph being drawn is on its screen it refuses both,
 * and the first refusal comes before anything has changed: then `waiting()`
 * is called and `job` asked again every `everyMs`, until it is quit or
 * `forMs` have passed. A refusal after something changed is thrown as it is.
 */
export async function onceQuit(job, { waiting = () => {}, forMs = 60000, everyMs = 2000 } = {}) {
  const until = Date.now() + forMs;
  for (;;) {
    try {
      return await job();
    } catch (err) {
      const changed = [err?.partial, err?.removed, err?.deleted].some(names => names?.length);
      if (!programRunning(err) || changed || Date.now() >= until) throw err;
    }
    waiting();
    await new Promise(r => setTimeout(r, everyMs));
  }
}

/**
 * The CE C libraries' AppVar names (CE-Programming toolchain, LibLoad and the
 * libraries its clibs.8xg carries, plus GRAPHC). planDelete never takes a
 * save of one of these names, whatever the save list says.
 */
export const LIBRARY_NAMES = ['LibLoad', 'GRAPHX', 'FILEIOC', 'KEYPADC', 'FONTLIBC', 'USBDRVCE', 'SRLDRVCE', 'MSDDRVCE', 'FATDRVCE', 'LCDDRVCE', 'GRAPHC'];

/**
 * With no I/O: which listed variables deleting a game removes. Only what
 * this game's files put there: the same name and type, never a C library,
 * and never a name in `keep` (one another game also sends). A listed name
 * of another type is the student's own and is `skipped`. Programs come
 * first, then data, so a delete that stops half way never leaves a program
 * without its data. `saves` ([name, type] pairs) are the files the game
 * itself writes while it runs (high scores, settings): they go last, only a
 * listed row of that exact name and type, never a library's name or a kept
 * one. A save that is not listed is simply not there. Resolves
 * { remove, skipped }, both listing rows.
 */
export function planDelete(entries, rows = [], { keep = [], saves = [] } = {}) {
  const remove = [], skipped = [];
  const own = entries.filter(e => !library(e) && !keep.includes(e.name));
  const rank = e => (PROGRAMS.includes(e.type) ? 0 : 1);
  for (const e of own.map((e, i) => [e, i]).sort((x, y) => rank(x[0]) - rank(y[0]) || x[1] - y[1]).map(([e]) => e)) {
    for (const r of rows ?? []) {
      if (r.name !== e.name) continue;
      (r.type === e.type ? remove : skipped).push(r);
    }
  }
  for (const [name, type] of saves ?? []) {
    if (LIBRARY_NAMES.includes(name) || keep.includes(name)) continue;
    for (const r of rows ?? []) {
      if (r.name === name && r.type === type && !remove.includes(r)) remove.push(r);
    }
  }
  return { remove, skipped };
}

/**
 * Delete a game from the calculator over an open link: what planDelete
 * picks from a fresh listing, RAM and archive alike, then list again,
 * by planDelete's rule, `saves` included. Nothing is read back.
 * Resolves { deleted, bytes, rows }: the names deleted, their listed size
 * and the listing after. A failure part way carries `deleted`, the names
 * already gone. A name the calculator acknowledged and still lists is a
 * READBACK refusal.
 */
export async function deleteGame(openLink, files, { keep = [], saves = [] } = {}) {
  const entries = collectEntries(files);
  const link = readyEach(openLink);
  const before = await link.list();
  const { remove } = planDelete(entries, before, { keep, saves });
  const deleted = [];
  let bytes = 0;
  try {
    if (!remove.length) return { deleted, bytes, rows: before };
    for (const r of remove) {
      await link.delete(r.name, r.type);
      deleted.push(r.name);
      bytes += r.size ?? 0;
    }
    const rows = await link.list();
    const left = remove.find(r => rows.some(row => row.name === r.name && row.type === r.type));
    if (left) throw refusal('READBACK', `${left.name} is still on the calculator. Try again.`, { variable: left.name });
    return { deleted, bytes, rows };
  } catch (err) {
    err.deleted = deleted.slice();
    throw err;
  }
}

/**
 * With no I/O: which of `games` are on the calculator, in their order.
 * `games` is the build's list, [{ file, label, game, vars }] with `vars` the
 * [name, type] pairs planDelete would consider for that download; a game is
 * there when a listed variable has one of those names and its type.
 * `memory`: 'archive' keeps a game with an archived copy, 'ram' one with a
 * copy in RAM (deleting an archived variable frees no RAM), 'any' either.
 */
export function gamesOnCalculator(games, rows = [], { memory = 'any' } = {}) {
  return games.filter(g => {
    const here = (rows ?? []).filter(r => g.vars.some(([name, type]) => r.name === name && r.type === type));
    if (memory === 'archive') return here.some(r => r.archived);
    if (memory === 'ram') return here.some(r => !r.archived);
    return here.length > 0;
  });
}

/**
 * With no I/O: whether the download `file` on the build's list `games` is on
 * the calculator, by gamesOnCalculator's rule (planDelete's, precomputed),
 * in any memory. 'half' when only some of it is: the game's `need` lists
 * groups of its variables' names, and it cannot do without one of each. null
 * when the list has no such download, or there is no list: the page can then
 * ask the download itself.
 */
export function listedOnCalculator(games, file, rows) {
  const game = (games ?? []).find(g => g.file === file);
  if (!game) return null;
  if (!gamesOnCalculator([game], rows).length) return false;
  const here = name => game.vars.some(([n, type]) => n === name && rows.some(r => r.name === n && r.type === type));
  return (game.need ?? []).every(group => group.some(here)) || 'half';
}

/**
 * With no I/O: the games a send refused for space offers to delete. Those
 * of `games` on the calculator in the memory that ran out, never the game
 * being sent (`sending`, its file): the send replaces its own old copy, and
 * planInstall counts that copy's room where it will do. Each with `size`, the
 * bytes it holds in that memory, the largest first.
 */
export function spaceGames({ games, rows, memory, sending }) {
  const counts = r => memory === 'any' || r.archived === (memory === 'archive');
  const size = g => rows.reduce((n, r) => n + (counts(r) && g.vars.some(([name, type]) => r.name === name && r.type === type) ? r.size ?? 0 : 0), 0);
  return gamesOnCalculator(games ?? [], rows, { memory }).filter(g => g.file !== sending)
    .map(g => ({ ...g, size: size(g) })).sort((a, b) => b.size - a.size);
}

// TI's own apps that can make room, by listed name: the languages, and each
// large app with what it is for. TI's site has every one of them to put back.
// Not here: apps math classes use (PlySmlt2, Prob Sim), one a jailbreak needs
// (Inequalz), and small ones.
const TI_LANGUAGES = ['Deutsch', 'Español', 'Français', 'Nederlan', 'Portug', 'Svenska'];
const TI_APPS = { CabriJr: 'geometry', CelSheet: 'spreadsheets', EasyData: 'lab sensors', Python: 'coding' };

/**
 * With no I/O: TI's own apps in a listing that a send refused for archive can
 * name, as [{ names, use, size }]: the languages as one row first (no `use`),
 * then each large app, the largest first.
 */
export function tiApps(rows) {
  const here = (rows ?? []).filter(r => r.type === TYPE.FLASH_APP).map(r => ({ name: appName(r), size: r.size ?? 0 }));
  const languages = here.filter(a => TI_LANGUAGES.includes(a.name));
  const apps = here.filter(a => Object.hasOwn(TI_APPS, a.name)).sort((a, b) => b.size - a.size);
  return [
    ...(languages.length ? [{ names: languages.map(a => a.name), size: languages.reduce((n, a) => n + a.size, 0) }] : []),
    ...apps.map(a => ({ names: [a.name], use: TI_APPS[a.name], size: a.size })),
  ];
}

// After a send the calculator refused for space, a listed variable of the
// name and type it was sending, holding no more than its size word, is
// deleted, but only one this send made: absent from the listing taken before
// the send, or listed then and deleted by this send. Resolves the name
// deleted, or null. Never throws: the refusal is what the page reports.
async function dropEmpty(link, step, rowsBefore = []) {
  const e = step.entry;
  const was = rowsBefore.filter(r => r.name === e.name && r.type === e.type);
  if (was.some(r => !step.remove.includes(r))) return null;
  try {
    const row = (await link.list()).find(r => r.name === e.name && r.type === e.type);
    if (!row || row.archived || row.size == null || row.size > 2) return null;
    await link.delete(row.name, row.type);
    return row.name;
  } catch {
    return null;
  }
}

// After a refusal for room: of the steps that `landed`, those that replaced
// nothing are deleted, the last first, so a cable pulled here leaves what one
// pulled earlier in the send would. `refused` is the step after them. Never
// throws: the refusal is what the page reports.
async function takeBack(link, landed, refused, err) {
  const fresh = [...landed, refused].filter(s => !s.remove.length).map(s => s.entry);
  const back = fresh.filter(e => e !== refused.entry).reverse();
  if (!back.length) return;
  try {
    for (const e of back) {
      await link.delete(e.name, e.type).catch(why => { if (why?.code !== 'CALC_ERROR') throw why; });
    }
    const rows = await link.list();
    const left = fresh.filter(e => rows.some(r => sameVar(r, e))).map(e => e.name);
    err.partial = err.partial.filter(name => left.includes(name) || !fresh.some(e => e.name === name));
    err.undone = !left.length;
  } catch { /* the link is gone: `partial` stays as it was */ }
}

async function readBack(link, e) {
  const back = await link.receive(e.name, e.type);
  if (same(back.data, e.data)) return;
  const at = back.data.findIndex((x, i) => x !== e.data[i]);
  throw refusal('READBACK', brokenCopy(e.name), {
    variable: e.name, sentBytes: e.data.length, backBytes: back.data.length,
    firstDiff: at < 0 ? Math.min(back.data.length, e.data.length) : at,
  });
}

async function checkSizes(link, entries) {
  const rows = await link.list();
  for (const e of entries) {
    const r = rows.find(row => row.name === e.name && row.type === e.type);
    if (!r || (r.size != null && r.size !== e.data.length)) throw refusal('READBACK', brokenCopy(e.name), { variable: e.name });
  }
}

const CALC_FILE = /\.8x[pvg]$/i;
const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;

/**
 * The bytes of each .8xp/.8xv/.8xg file in a games page's .zip, so Send sends
 * what Download gives. `include` picks entries by path. Stored and deflated
 * entries only, CRC-checked; no ZIP64.
 */
export async function unpackZip(bytes, { include = null } = {}) {
  try {
    return await readZip(bytes, include);
  } catch (err) {
    // A read past the end, or a deflate stream that will not inflate.
    if (err instanceof RangeError || err instanceof TypeError) throw refusal('BAD_FILE', 'The game download is damaged. Try again in a moment.');
    throw err;
  }
}

async function readZip(bytes, include) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const unreadable = () => refusal('BAD_FILE', 'The game download is not a readable zip.');
  let end = -1;
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 22 - 0xFFFF); p--) {
    if (dv.getUint32(p, true) === EOCD) {
      end = p;
      break;
    }
  }
  if (end < 0) throw unreadable();
  const count = dv.getUint16(end + 10, true);
  let p = dv.getUint32(end + 16, true);
  if (count === 0xFFFF || p === 0xFFFFFFFF) throw refusal('BAD_FILE', 'The game download is packed in a way this page cannot read.');
  const found = new Map();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== CENTRAL) throw unreadable();
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const packed = dv.getUint32(p + 20, true);
    const size = dv.getUint32(p + 24, true);
    const nameLength = dv.getUint16(p + 28, true);
    const local = dv.getUint32(p + 42, true);
    const path = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    if (!CALC_FILE.test(path) || /(^|\/)__MACOSX\//.test(path)) continue;
    if (include && !include.includes(path)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = await inflate(bytes.subarray(start, start + packed), method, path, size);
    if (data.length !== size || crc32(data) !== crc) throw refusal('BAD_FILE', `${path} in the game download is damaged. Try again in a moment.`);
    found.set(path, data);
  }
  for (const want of include ?? []) {
    if (!found.has(want)) throw refusal('BAD_FILE', `The game download is missing ${want}.`);
  }
  if (!found.size) throw refusal('BAD_FILE', 'The game download has no calculator files in it.');
  return [...found.values()];
}

async function inflate(raw, method, path, size) {
  if (method === 0) return raw.slice();
  if (method !== 8) throw refusal('BAD_FILE', `${path} is packed in a way this page cannot read.`);
  let inflater;
  try {
    inflater = new DecompressionStream('deflate-raw');
  } catch {
    // 'deflate-raw' came in Chrome 103; earlier Chrome has WebUSB without it.
    return inflateRaw(raw, size);
  }
  const stream = new Blob([raw]).stream().pipeThrough(inflater);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

// The Huffman decoding below follows puff.c (zlib's contrib/puff), Copyright (C) 2002-2013 Mark Adler.
// A canonical Huffman code from its code lengths: how many codes of each
// length, and the symbols in code order.
function huffman(lengths) {
  const counts = new Uint16Array(16), offsets = new Uint16Array(16), symbols = new Uint16Array(lengths.length);
  for (const n of lengths) counts[n]++;
  for (let n = 1; n < 15; n++) offsets[n + 1] = offsets[n] + counts[n];
  lengths.forEach((n, symbol) => { if (n) symbols[offsets[n]++] = symbol; });
  return { counts, symbols };
}

// Raw deflate (RFC 1951) into at most `size` bytes. Data that does not decode
// throws a RangeError, as a read past the end of the zip does.
function inflateRaw(raw, size) {
  const out = new Uint8Array(size);
  let pos = 0, held = 0, count = 0, o = 0;
  const bad = () => new RangeError('Bad deflate data');
  const bits = n => {
    for (; count < n; count += 8) {
      if (pos >= raw.length) throw bad();
      held |= raw[pos++] << count;
    }
    const v = held & ((1 << n) - 1);
    held >>>= n;
    count -= n;
    return v;
  };
  const decode = ({ counts, symbols }) => {
    let code = 0, first = 0, index = 0;
    for (let n = 1; n < 16; n++) {
      code |= bits(1);
      if (code - first < counts[n]) return symbols[index + code - first];
      index += counts[n];
      first = (first + counts[n]) << 1;
      code <<= 1;
    }
    throw bad();
  };
  let last;
  do {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      held = count = 0;
      if (pos + 4 > raw.length) throw bad();
      const length = raw[pos] | raw[pos + 1] << 8;
      if (length !== (~(raw[pos + 2] | raw[pos + 3] << 8) & 0xFFFF) || pos + 4 + length > raw.length || o + length > size) throw bad();
      out.set(raw.subarray(pos + 4, pos + 4 + length), o);
      pos += 4 + length;
      o += length;
      continue;
    }
    let lit, dist;
    if (type === 1) {
      lit = huffman(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
      dist = huffman(new Array(30).fill(5));
    } else if (type === 2) {
      const nlit = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
      const order = new Array(19).fill(0);
      for (let i = 0; i < ncode; i++) order[CODE_LENGTH_ORDER[i]] = bits(3);
      const lengthCode = huffman(order);
      const lengths = [];
      while (lengths.length < nlit + ndist) {
        const symbol = decode(lengthCode);
        if (symbol < 16) lengths.push(symbol);
        else {
          if (symbol === 16 && !lengths.length) throw bad();
          const [value, repeat] = symbol === 16 ? [lengths[lengths.length - 1], 3 + bits(2)] : symbol === 17 ? [0, 3 + bits(3)] : [0, 11 + bits(7)];
          if (lengths.length + repeat > nlit + ndist) throw bad();
          for (let i = 0; i < repeat; i++) lengths.push(value);
        }
      }
      lit = huffman(lengths.slice(0, nlit));
      dist = huffman(lengths.slice(nlit));
    } else throw bad();
    for (;;) {
      const symbol = decode(lit);
      if (symbol === 256) break;
      if (symbol < 256) {
        if (o >= size) throw bad();
        out[o++] = symbol;
        continue;
      }
      const l = symbol - 257;
      if (l > 28) throw bad();
      const length = LENGTH_BASE[l] + bits(LENGTH_EXTRA[l]), d = decode(dist);
      if (d > 29) throw bad();
      const back = DIST_BASE[d] + bits(DIST_EXTRA[d]);
      if (back > o || o + length > size) throw bad();
      for (let i = 0; i < length; i++, o++) out[o] = out[o - back];
    }
  } while (!last);
  return out.subarray(0, o);
}

let crcTable;
export function crc32(b) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

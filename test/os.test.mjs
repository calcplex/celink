// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 CalcPlex. Part of celink: https://github.com/calcplex/celink
//
// celink-os.mjs: operating system files (parseOSFile) and sendOS, against
// the simulator's model of an OS transfer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CELink } from '../celink.mjs';
import { BOOT_MODE_REFUSAL, compareVersions, parseOSFile, sendOS } from '../celink-os.mjs';
import { parseFile } from '../tifiles.mjs';
import { SimulatedCalculator } from '../sim/calculator.mjs';
import { OS, appFile, be32, noViolations, osFile, rawHost, received, written } from './testkit.mjs';

const TIMEOUTS = { timeout: 500, streamTimeout: 1000 };
const SEND = { version: '5.4.0', below: '5.3.0', timeout: 500, osTimeout: 1000, busyTimeout: 2000 };

/** A calculator, and a `link` whose sendOS sends to it as a page would: on its USB device. */
async function opened(simOptions = {}) {
  const sim = new SimulatedCalculator({ os: OS.early, ...simOptions });
  return { sim, link: { sendOS: (bytes, options) => sendOS(sim, bytes, options) } };
}

/** Reconnect as a page does after the calculator restarts: plug back in, open, ready. */
async function reconnect(sim) {
  sim.replug();
  const link = CELink.fromDevice(sim, TIMEOUTS);
  await link.open();
  return link;
}

const vpkts = (sim, type) => sim.commands.filter(c => c.type === type).map(c => c.data);

// ---------------------------------------------------------------- the file

test('parseOSFile reads the version, the minimum it records, the header and the signature fields', () => {
  const { os } = parseOSFile(osFile({ size: 30000 }));
  assert.equal(os.version, '5.4.0.0034');
  assert.equal(os.base, '5.4.0');
  assert.equal(os.build, 34);
  assert.equal(os.minimum, '5.3.6');
  assert.equal(os.header.length, 256, 'the header ends at the first FF FF FF FF');
  assert.equal(os.size, 30000 + 256 + 4 + 128 + 3);
  assert.deepEqual(os.signatures.map(s => s.length), [256, 128]);
});

test('parseOSFile refuses what is not a TI-signed TI-84 Plus CE OS', () => {
  const cases = [
    [new Uint8Array(100), 'BAD_FILE'],
    [appFile('HELLO', 300), 'NOT_AN_OS'],
    [osFile({ hardwareId: 0x0A }), 'WRONG_MODEL'],
    [osFile({ deviceType: 0x88 }), 'WRONG_MODEL'],
    [osFile({ keyId: [0x0A, 0x00] }), 'WRONG_MODEL'],
    [osFile({ signed: false }), 'NOT_SIGNED'],
    [osFile({ text: '5.8.5.0074' }), 'BAD_VERSION'],
    [osFile().subarray(0, 5000), 'BAD_FILE'],
  ];
  for (const [bytes, code] of cases) assert.throws(() => parseOSFile(bytes), { code }, code);
  const twice = new Uint8Array([...osFile(), ...osFile()]);
  assert.throws(() => parseOSFile(twice), { code: 'BAD_FILE' }, 'one section only');
  const noMarker = osFile();
  noMarker.fill(0x00, 78 + 256, 78 + 260);
  assert.throws(() => parseOSFile(noMarker), { code: 'BAD_FILE' }, 'no FF FF FF FF ends the header');
  assert.throws(() => parseFile(osFile()), { code: 'UNSUPPORTED_TYPE' }, 'tifiles.mjs leaves an OS to celink-os.mjs');
});

test('compareVersions compares part by part, missing parts as 0', () => {
  assert.ok(compareVersions('5.2.2.0043', '5.3.0') < 0);
  assert.ok(compareVersions('5.3.0.0037', '5.3.0') > 0);
  assert.equal(compareVersions('5.3.0', '5.3.0.0'), 0);
  assert.ok(compareVersions('5.10.0', '5.9.9') > 0);
});

// ---------------------------------------------------------------- refusals before anything is sent

test('sendOS needs the version it may send and the OS the calculator must be below', async () => {
  const { sim, link } = await opened();
  await assert.rejects(link.sendOS(osFile(), {}), { code: 'BAD_ENTRY' });
  await assert.rejects(link.sendOS(osFile(), { version: '5.4', below: '5.3.0' }), { code: 'BAD_ENTRY' });
  await assert.rejects(link.sendOS('not bytes', SEND), { code: 'BAD_ENTRY' });
  await assert.rejects(sendOS(null, osFile(), SEND), { code: 'NO_DEVICE' });
  await assert.rejects(link.sendOS(new Uint8Array(10), SEND), { code: 'OS_FILE', fileCode: 'BAD_FILE', osStage: 'check' });
  await assert.rejects(link.sendOS(osFile({ version: '5.5.0.0011' }), SEND), { code: 'OS_VERSION', osStage: 'check' });
  await assert.rejects(link.sendOS(osFile({ version: '5.4.1.0001' }), SEND), { code: 'OS_VERSION' });
  assert.equal(written(sim).length, 0, 'nothing went over the cable');
});

test('sendOS refuses a calculator on OS 5.3 or later, and one with a low battery, before the OS transfer starts', async () => {
  for (const os of [OS.native, OS.v21, OS.v3]) {
    const { sim, link } = await opened({ os });
    const err = await link.sendOS(osFile(), SEND).catch(e => e);
    assert.equal(err.code, 'OS_TOO_NEW', `${os.major}.${os.minor}.${os.micro}`);
    assert.equal(err.osStage, 'check');
    assert.match(err.info.osVersion, /^5\.[38]/);
    assert.equal(received(sim, 0x0002), 0, 'no Begin OS Transfer');
    assert.equal(sim.opened, false, 'the device is closed after a refusal');
    noViolations(sim);
  }
  const { sim, link } = await opened({ lowBattery: true });
  await assert.rejects(link.sendOS(osFile(), SEND), { code: 'BATTERY_LOW', osStage: 'check' });
  assert.equal(received(sim, 0x0002), 0);
});

test('sendOS refuses a calculator that does not show it is a TI-84 Plus CE, before the OS transfer starts', async () => {
  const exactMath = sim => {
    const params = sim.params.bind(sim);
    sim.params = () => ({ ...params(), 0x004B: [1] });
  };
  const cases = [
    ['no product number', { invalidParams: [0x0001] }],
    ['no product name, and another on the USB device', { invalidParams: [0x0002], productName: 'TI-84 Plus' }],
    ['another name', { productName: 'TI-84 Plus' }],
    ['a family name', { productName: 'TI-83 Premium CE' }],
    ['no certificate name on another USB id', { productName: 'NoCertProductName', productId: 0xE003 }],
    ['exact math', {}, exactMath],
  ];
  for (const [what, options, patch] of cases) {
    const { sim, link } = await opened(options);
    patch?.(sim);
    const err = await link.sendOS(osFile(), SEND).catch(e => e);
    assert.equal(err.code, 'NOT_A_CE', what);
    assert.equal(err.osStage, 'check', what);
    assert.equal(received(sim, 0x0002), 0, `${what}: no Begin OS Transfer`);
    assert.equal(sim.opened, false, `${what}: the device is closed after a refusal`);
  }
  // A CE with no name in its certificate, on the CE's USB id, takes the OS,
  // and so does one that answers no 0x0002 but names itself on the USB device.
  for (const options of [{ productName: 'NoCertProductName' }, { invalidParams: [0x0002] }]) {
    const { sim, link } = await opened(options);
    await link.sendOS(osFile(), SEND);
    assert.equal(sim.osInstalls.length, 1, JSON.stringify(options));
  }
});

test('a calculator waiting for its OS gets one only when it matches the calculator identified before', async () => {
  for (const identified of [undefined, new SimulatedCalculator({ productName: 'TI-83 Premium CE' })]) {
    const sim = new SimulatedCalculator({ os: OS.early, waitingForOS: true });
    const err = await sendOS(sim, osFile(), { ...SEND, identified }).catch(e => e);
    assert.equal(err.code, 'NOT_IDENTIFIED', String(identified?.productName));
    assert.equal(err.osStage, 'check');
    assert.equal(received(sim, 0x0002), 0, 'no Begin OS Transfer');
    assert.equal(sim.opened, false);
  }
  const sim = new SimulatedCalculator({ os: OS.early, waitingForOS: true });
  const r = await sendOS(sim, osFile(), { ...SEND, identified: new SimulatedCalculator() });
  assert.deepEqual(r.info, { waitingForOS: true });
  assert.equal(sim.osInstalls.length, 1);
});

// ---------------------------------------------------------------- the transfer

test('an OS goes as libticalcs sends it: basic mode, Begin with the size, the header, chunks at 0x30000 on, End', async () => {
  const file = osFile({ size: 20000 });
  const { os } = parseOSFile(file);
  const { sim, link } = await opened();
  const stages = [];
  const progress = [];
  const r = await link.sendOS(file, { ...SEND, onStage: s => stages.push(s), onProgress: (a, b) => progress.push([a, b]) });
  assert.deepEqual(r, { version: '5.4.0.0034', bytes: os.size, confirmed: true, info: r.info });
  assert.equal(r.info.osVersion, '5.0.0.0089');
  assert.deepEqual(stages, ['check', 'mode', 'begin', 'header', 'data', 'eot']);
  assert.deepEqual(progress[0], [0, os.size]);
  assert.deepEqual(progress.at(-1), [os.size, os.size]);

  const pings = vpkts(sim, 0x0001);
  assert.deepEqual([...pings.at(-1)], [0x00, 0x02, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x0F, 0xA0], 'the basic mode, 0x0FA0');
  const begin = vpkts(sim, 0x0002);
  assert.equal(begin.length, 1);
  assert.deepEqual([...begin[0]], [0, 0, 0, 0, 0, 0, 0, ...[os.size >>> 24, (os.size >>> 16) & 0xFF, (os.size >>> 8) & 0xFF, os.size & 0xFF]]);
  assert.deepEqual([...vpkts(sim, 0x0004)[0]], [...os.header]);
  const chunks = vpkts(sim, 0x0005);
  assert.equal(chunks.length, Math.ceil(os.size / 1000), '1000 bytes a chunk at the 0x3EC the calculator asked for');
  let at = 0;
  for (const c of chunks) {
    assert.equal(c[0] | c[1] << 8 | c[2] << 16 | c[3] << 24, 0x30000 + at, 'little-endian address');
    at += c.length - 4;
  }
  assert.equal(received(sim, 0xDD00), 1);
  assert.deepEqual(sim.osInstalls[0].data, os.data, 'the OS arrived byte for byte');
  assert.equal(sim.opened, false, 'the device is closed: the calculator restarts');
  noViolations(sim);
});

test('after the restart the calculator has the new OS, its RAM cleared and its archive kept', async () => {
  const vars = [
    { name: 'INRAM', type: 0x05, data: new Uint8Array([2, 0, 0xBB, 0x6D]) },
    { name: 'KEPT', type: 0x05, data: new Uint8Array([2, 0, 0xBB, 0x6D]), archived: true },
  ];
  const { sim, link } = await opened({ vars });
  await link.sendOS(osFile(), SEND);
  assert.equal(sim.disconnected, true, 'the calculator left the bus to restart');
  const again = await reconnect(sim);
  await again.ready();
  assert.equal((await again.info()).osVersion, '5.4.0.0034');
  assert.deepEqual((await again.list()).map(v => v.name), ['KEPT']);
  noViolations(sim);
});

test('an OS whose size is a whole number of chunks ends on a full chunk, never an empty one', async () => {
  const file = osFile({ size: 20000 - 391 });
  assert.equal(parseOSFile(file).os.size % 1000, 0);
  const { sim, link } = await opened();
  await link.sendOS(file, SEND);
  assert.ok(vpkts(sim, 0x0005).every(c => c.length > 4));
  noViolations(sim);
});

test('the calculator\'s chunk size is used, whatever it is, and its delays are waited out', async () => {
  const { sim, link } = await opened({ osChunk: 0x200, osTiming: { headerDelay: 40000, eotDelay: 40000 } });
  await link.sendOS(osFile({ size: 5000 }), SEND);
  assert.ok(vpkts(sim, 0x0005).every(c => c.length <= 0x200));
  noViolations(sim);
});

// ---------------------------------------------------------------- when it goes wrong

test('unplugged part way: the old OS is gone, ready() is refused 0x0009, and sending again installs the OS', async () => {
  const file = osFile({ size: 20000 });
  const { sim, link } = await opened();
  let pulled = false;
  const err = await link.sendOS(file, { ...SEND, onProgress: a => { if (!pulled && a >= 8000) { pulled = true; sim.unplug(); } } }).catch(e => e);
  assert.ok(['DISCONNECTED', 'USB_ERROR', 'TIMEOUT'].includes(err.code), err.code);
  assert.equal(err.osStage, 'data');
  assert.ok(err.osBytes >= 8000);
  assert.equal(sim.waitingForOS, true);

  let again = await reconnect(sim);
  await assert.rejects(again.ready(), { code: 'CALC_ERROR', calcError: BOOT_MODE_REFUSAL });
  await again.close();
  const r = await sendOS(sim, file, { ...SEND, identified: sim });
  assert.deepEqual(r.info, { waitingForOS: true }, 'no OS to check: the calculator identified before gets the OS');
  assert.equal(received(sim, 0x0007), 1, 'no parameter request to a calculator waiting for an OS (only the first send asked)');
  again = await reconnect(sim);
  await again.ready();
  assert.equal((await again.info()).osVersion, '5.4.0.0034');
  noViolations(sim);
});

test('unplugged before the header was acknowledged: the calculator keeps its OS', async () => {
  const { sim, link } = await opened();
  const err = await link.sendOS(osFile(), { ...SEND, onStage: s => { if (s === 'header') sim.unplug(); } }).catch(e => e);
  assert.equal(err.osStage, 'header');
  assert.equal(err.osBytes, 0);
  assert.equal(sim.waitingForOS, false);
  const again = await reconnect(sim);
  await again.ready();
  assert.equal((await again.info()).osVersion, '5.0.0.0089');
});

test('an OS the calculator will not take is refused at its header with OS_REFUSED, and it keeps its OS', async () => {
  const { sim, link } = await opened({ osMinimum: '5.5.0' });
  const err = await link.sendOS(osFile(), SEND).catch(e => e);
  assert.equal(err.code, 'OS_REFUSED');
  assert.equal(err.calcError, 0x0019);
  assert.equal(err.osStage, 'header');
  assert.equal(err.osBytes, 0);
  assert.equal(received(sim, 0x0005), 0);
  const again = await reconnect(sim);
  await again.ready();
  assert.equal((await again.info()).osVersion, '5.0.0.0089');
  noViolations(sim);
});

test('an OS the calculator finds damaged after the transfer: the send resolves, the calculator waits for an OS', async () => {
  const { sim, link } = await opened({ osValid: () => false });
  const r = await link.sendOS(osFile(), SEND);
  assert.equal(r.confirmed, true, 'the transfer itself was acknowledged');
  const again = await reconnect(sim);
  await assert.rejects(again.ready(), { code: 'CALC_ERROR', calcError: BOOT_MODE_REFUSAL }, 'reading the version is what tells');
});

test('a refusal part way through the data is a CALC_ERROR at the data stage, and the calculator waits for an OS', async () => {
  const { sim, link } = await opened({ refuse: { step: 'data', code: 0x0008, times: 1 } });
  const err = await link.sendOS(osFile(), SEND).catch(e => e);
  assert.equal(err.code, 'CALC_ERROR');
  assert.equal(err.osStage, 'data');
  assert.equal(sim.waitingForOS, true);
});

test('a link that drops after the End of Transmission resolves unconfirmed', async () => {
  const { sim, link } = await opened();
  sim.intercept = type => {
    if (type !== 0xDD00) return false;
    sim.unplug();
    return true;
  };
  const r = await link.sendOS(osFile(), SEND);
  assert.equal(r.confirmed, false);
  assert.equal(sim.opened, false);
});

test('the simulator holds a host to the OS transfer: Begin OS Transfer only in the basic mode, data only at the next address', async () => {
  const host = await rawHost({ os: OS.early });
  await host.ready();
  const refused = await host.command(0x0002, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0x10, 0]);
  assert.equal(refused[10], 0x00, 'an error packet (0xEE00)');
  assert.equal(refused[9], 0xEE);
  assert.match(host.sim.violations.join(' '), /not accepted in mode/);

  const basic = await rawHost({ os: OS.early });
  await basic.write(1, [0x00, 0x00, 0x04, 0x00]);
  await basic.read();
  await basic.command(0x0001, [0x00, 0x02, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x0F, 0xA0]);
  const { os } = parseOSFile(osFile());
  await basic.command(0x0002, [0, 0, 0, 0, 0, 0, 0, ...be32(os.size)]);
  await basic.command(0x0004, os.header);
  await basic.read(); // the header's Delay Acknowledgement is acknowledged by command()'s caller in celink; here, read on
  await basic.write(5, [0xE0, 0x00]);
  const wrong = await basic.command(0x0005, [0x00, 0x10, 0x03, 0x00, 1, 2, 3]);
  assert.equal(wrong[9], 0xEE, 'data for the wrong address is refused');
  assert.match(basic.sim.violations.join(' '), /OS Data for address 0x31000/);
});

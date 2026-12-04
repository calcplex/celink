<!-- SPDX-License-Identifier: GPL-2.0-or-later -->
# Credits

## tilibs

celink is a port of parts of [tilibs](https://github.com/debrouxl/tilibs)
(GPL-2.0-or-later), read at commit `6dba390`:

- **libticalcs**: the DUSB raw and virtual packet layers, the commands and the
  TI-84 Plus CE calculator functions (`dusb_rpkt.cc`, `dusb_vpkt.cc`,
  `dusb_cmd.cc`, `calc_84p.cc`), and the calculator error table and its
  descriptions (`dusb_cmd.cc`, `error.cc`).
- **libtifiles**: TI-8x variable files, group files and Flash application
  files (`files8x.cc`, `filetypes.cc`, `types83p.cc`, `typesxx.cc`), and the
  certificate field reader behind an application's name and the OS header
  (`cert.cc`).
- **libticonv**: variable names, detokenizing and the TI-83 Plus character set
  (`ticonv.cc`, `tokens.cc`, `charset.cc`).

The copyright lines of the ported files name Romain Liévin (roms), Benjamin
Moody (FloppusMaximus) and Kevin Kofler, and those of `cert.cc` (2015) name
Benjamin Moody and Lionel Debroux; each derived file's header repeats those of
the files it comes from. Lionel Debroux has maintained tilibs since 2009, and
its AUTHORS files also list Julien Blache (jb), Tijl Coosemans (Kalimero),
Jesse Palmer (jp3d) and Tyler Cassidy (tylerc).

The USB handling was compared with libticables (`linux/link_usb1.cc`); where
it differs, the code says why.

`calcplex/core.mjs` follows libtifiles for its Flash application check and
rewords libticalcs' error descriptions.

`celink-os.mjs` reads operating system files as libtifiles reads Flash files
and sends them as libticalcs' `send_os_834pce` does (`calc_84p.cc`).

## Other

- Benjamin Moody's [The TI-84 Plus USB Protocol: A Partial Analysis](https://brandonw.net/calcstuff/DirectUSB.txt)
  (2006), an early description of the protocol.
- The [CE C toolchain](https://github.com/CE-Programming/toolchain):
  `calcplex/gamesend.mjs` recognises its libraries by their headers.
- [arTIfiCE](https://github.com/YvanTT/arTIfiCE) by YvanTT (GPL-3.0), which
  `calcplex/installer.mjs` sends, pinned to the release files by SHA-256. Its
  files are not in this repository.
- [AsmHook2](https://github.com/RoccoLoxPrograms/AsmHook2) by RoccoLoxPrograms,
  the app arTIfiCE v3 installs; `calcplex/installer.mjs` looks for it by name
  and shows how to open it.
- [puff](https://github.com/madler/zlib/tree/master/contrib/puff) by Mark Adler, from
  zlib's `contrib/puff` (zlib licence). The Huffman decoding in the inflate of
  `calcplex/gamesend.mjs` and `calcplex/ce-send/gamesend.mjs` follows `puff.c`,
  rewritten in JavaScript. Its notice, from `puff.h`:

  ```
  Copyright (C) 2002-2013 Mark Adler, all rights reserved
  version 2.3, 21 Jan 2013

  This software is provided 'as-is', without any express or implied
  warranty.  In no event will the author be held liable for any damages
  arising from the use of this software.

  Permission is granted to anyone to use this software for any purpose,
  including commercial applications, and to alter it and redistribute it
  freely, subject to the following restrictions:

  1. The origin of this software must not be misrepresented; you must not
     claim that you wrote the original software. If you use this software
     in a product, an acknowledgment in the product documentation would be
     appreciated but is not required.
  2. Altered source versions must be plainly marked as such, and must not be
     misrepresented as being the original software.
  3. This notice may not be removed or altered from any source distribution.

  Mark Adler    madler@alumni.caltech.edu
  ```

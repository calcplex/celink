<!-- SPDX-License-Identifier: GPL-2.0-or-later -->
# calcplex/

The calcplex.com page code that runs on celink. The site serves it with the
library, so it is published here, each file as the page that loads it serves
it: some code is switched on for one page and not another, so `core.mjs` and
`gamesend.mjs` are here twice.

The jailbreak installer's page:

| File | What it is |
|---|---|
| `installer.mjs` | The TI-84 Plus CE jailbreak installer, which sends [arTIfiCE](https://github.com/YvanTT/arTIfiCE) |
| `transport.mjs` | The installer's link: collision rules and a read-back after every send |
| `connect.mjs` | The installer's Connect step: where a failed connect leads, and connecting the same calculator again part way through an install |
| `os540.mjs` | The installer's update to OS 5.4.0, over `celink-os.mjs` |
| `core.mjs` | Routing by OS version, strict checks on variable and Flash app files, SHA-256 pins for the arTIfiCE release files, refusal messages |
| `gamesend.mjs` | Sending a game: C libraries first, a space check, then each variable read back |
| `archroom.mjs` | How much free archive a send needs (both pages) |

`ce-send/`, the download pages and the exit test mode pages:

| File | What it is |
|---|---|
| `ce-send.mjs` | The Send to calculator buttons on the download pages |
| `sendconnect.mjs` | Connect help for those buttons: the device list, the cable, and a failed connect's fix |
| `ce-exit.mjs` | Exit test mode: sends the calculator one empty AppVar and deletes it again, as sending a file from TI Connect CE does |
| `exit-panel.mjs` | The exit test mode page's one-button panel |
| `feedback-box.mjs` | The feedback box a page opens under a question, and the link under a failed connect or send |
| `core.mjs`, `gamesend.mjs` | As above, as these pages serve them |
| `external/` | `ce-send.mjs` as an external site serves it: Delete without the arrow menu, connect help on program pages, and `data-ce-holdback`. It imports the rest from `ce-send/` |

On the site the build points their imports of the library at its served
copies. `installer.mjs` and `ce-send.mjs` start on import and need the
site's markup, so they have no tests. The installer's `core.mjs`,
`transport.mjs` and `gamesend.mjs` (with `archroom.mjs` through it) are
tested in `calcplex/test/`, run by `npm test`; the other files, `ce-send/`'s
copies included, have no direct tests.

# Writing Tools

**[Open Courius](https://dadskeleton.com/courius/)** · [All the tools](https://dadskeleton.com/courius/index.html)

Courius, a screenplay editor that runs in the browser, with a set of idea tools built into it. Everything is static files and local storage: no account, no server, no build step, and it works offline once opened.

## Courius

`Courius.html` is the main app. It has two modes, switched at the top of the window.

**Simple** is the page and the formatting keys: Tab and Enter move through line types, names and headings complete themselves, and real page breaks, dual dialogue, notes, find and replace, and export are all there. On a phone, swipe a line right or left to turn it from action into dialogue into a character name, and back. Sentences start with a capital by themselves; Settings turns that off.

**Pro** adds what a working script needs:

| Area | What it does |
| --- | --- |
| Board | Scene cards with color, status and synopsis, drag to reorder, an outline view, and structure templates |
| Revise | Colored revision sets with asterisks, locked scene numbers (2A, 2B), locked pages, omitted scenes |
| Drafts | Automatic and named drafts of the whole script, with a line-by-line compare |
| Check | Format problems, with a jump to each one |
| Alternate lines | Several versions of a line, one shown at a time |
| Reports | Scenes, characters, locations and a production breakdown, with CSV export |
| Table read | Reads the script aloud with a voice per character, and can leave your part silent |

**Files on disk.** In Chrome and Edge, **Export > Save to a file as you write** keeps an `.fdx` or `.fountain` file up to date, in a synced folder if you like. If something else changes that file, Courius stops writing to it and asks. Safari and Firefox do not let a page do this, so there Courius reminds you to download a copy when a script has gone days without one. Installed as an app from Chrome or Edge, Courius also opens these files from the desktop.

**Writing together.** The people button in the top bar shares a script live, for free, without an account. There are three ways, and a script can use them all:

- **Live link.** Send the invite link. The browsers connect to each other directly and everyone sees each line, caret and scene move as it happens. Public relays make the introduction and carry only scrambled connection details, never the script. Both writers need Courius open at the same time. Some office and phone networks block direct connections; the panel says so when that happens.
- **Mailbox.** A small service in your own Cloudflare account that keeps changes until your co-writers open the script, and carries them live where a direct connection is blocked. Changes are scrambled in the browser with the key from the invite link, so the mailbox holds nothing it can read. It fits Cloudflare's free plan. See [mailbox/README.md](mailbox/README.md).
- **Shared folder** (Chrome and Edge on a computer). Pick a folder that Google Drive, Dropbox, iCloud Drive or OneDrive already keeps in sync and that you share with your co-writer. Each writer's changes travel as a file there, so you can write at different times, and changes arrive as fast as the drive syncs.

**Showing it.** *Let someone read along* makes a second link. Whoever opens it sees the script as you write it, on a page without an editor, and cannot change it: the mailbox refuses whatever a reader sends, and the link cannot be turned into an invite. Readers get what is printed (lines, scene numbers, title page), never your notes, names or older text. *Turn off the view-only link* removes the script from it at once. It needs the mailbox.

Both links also come as a QR code to scan with a phone. The code is drawn in your browser, because it holds the key to the script.

Edits merge letter by letter, also after working offline, and undo only takes back your own. A line somebody is writing in stays when someone else deletes it at that moment. If two people split the same line at the same instant, its second half shows up twice; delete one. A shared script is written in one tab at a time: a second tab follows along, and **Write here** moves the pen to it. Anyone with the invite link can edit, so send it only to people you write with. **Stop sharing** makes the link useless for you, and everyone keeps their copy.

**Who changed what.** Coming back to a shared script, Courius says who changed how many lines while you were away. **See who changed what** lists the changes by person and scene, before and after, and can put any of them back. The list is kept in your browser and starts when you first open the script with this version.

**Check the connection** (in the same panel) tries each thing co-writing depends on and says in plain words what works on this network. **Copy report** gives you a text to send to someone who helps you; it holds no names, addresses, links or script text.

**Reviewing a version.** You can also just send an export. When their version comes back, open it and Courius offers to review it: each difference is shown with who made it, and you keep yours or take theirs. The merge is one step to undo. It works from the copy saved when you exported, so it can tell your changes from theirs.

**Your writing.** Words and time by day, week or month, days in a row and a daily goal, for all scripts or one, with CSV export. It counts what you type: pasted and imported text and a co-writer's lines are left out.

It opens PDF scripts, Final Draft (`.fdx`) and Fountain, saves the last two, formats plain script text you paste in, writes RTF for Word, and makes its own PDF with the font embedded, including watermarks, highlighted parts and sides for one character.

**Ideas** holds the other tools. They can fill the window or sit beside the script, and what they make goes into the open script or a new one.

| File | Tab in Courius | What it is for |
| --- | --- | --- |
| `BeatHive.html` | Beats | A premise inbox and beat ladders that become a script |
| `Joterie.html` | Brainstorm | Timed jotting, then keep or toss |
| `Synax.html` | Words and twists | Word, character and situation sparks, and trending topics bent into premises |
| `FeedbackForm.html` | Feedback | A sketch rubric to fill in and send |

Each file also still opens on its own. `ThisButThat.html` is now the Twists mode in Synax; the old address leads there and keeps everything saved in it. `index.html` lists your scripts and recent work, and makes backups.

Links into the app: `Courius.html#new`, `#new/sketch` (or `half`, `hour`, `feature`, `example`), `#simple`, `#pro`, `#board`, `#reports`, `#ideas/synax`, `#ideas/twists`.

## Accessibility

- Every part works from the keyboard. Tab belongs to the script page, so **F6** moves to the next part of the window. Arrow keys move along tabs, and Alt with the up and down arrows moves the chosen scene.
- Screen readers hear the line type when it changes, and suggestions as they appear.
- A high-contrast theme, turned on by itself when the system asks for more contrast, and support for Windows contrast themes.
- Atkinson Hyperlegible as the page font, in Settings. It is set to Courier's width, so pages break in the same places. Exports stay in Courier.

Checked with axe-core on every screen and theme. Not yet tested by people who use screen readers daily.

## Run Locally

Serve the repo root as static files:

```bash
python3 -m http.server 8017
```

Then open:

```text
http://127.0.0.1:8017/index.html
```

## Backups

Work lives in the browser that made it, so clearing site data erases it. Use **Download backup** on the home page. The file holds every script, saved draft, ladder, jot and note, and **Restore** puts it back on any computer. Scripts that are only in the browser you restore into stay there.

A browser gives the suite about five million characters, half that in Safari. When that gets short, Courius compresses the scripts you are not writing in, so about five times as many fit.

## Tests

```bash
node --test tests/*.test.js
```

covers page layout, file formats, merging, live co-writing, the writing log, compressed storage and backups, and writing and reading PDFs. The browser pass is:

```bash
./scripts/smoke-suite.sh
```

What it checks:

- all core apps load
- console stays clean
- Gmail/export handoffs still open valid compose targets
- revisioned persistence still writes
- snapshot restore flows still work
- Courius paginates, builds a PDF and hosts the other tools
- malformed local metadata is escaped instead of rendered as executable markup

The script starts its own local static server and exits non-zero on failure.

Writing together has its own tests, with several real browsers, a mailbox in Cloudflare's local runtime and a local relay. One of them types, disconnects and reloads at random and then counts every letter:

```bash
cd tests/cowriting && npm install && npx playwright install chromium && npm test
```

GitHub runs all three after every push (`.github/workflows/tests.yml`). The tools themselves still need no build and no packages.

## How it is put together

- `courius-layout.js`: the page engine. Line breaks, page breaks, (MORE)/(CONT'D), scene lengths, locked pages, format checks, draft compare
- `courius-format.js`: FDX, Fountain and RTF, plus the plain-text parser
- `courius-pdf.js`: the PDF writer, with font subsetting
- `courius-pdf-import.js`: works out line types from a PDF's margins, using `vendor/pdfjs` (PDF.js 4.10.38, Apache 2.0, loaded only for this)
- `courius-merge.js`: works out who changed what between two versions
- `courius-review.js`: the screen for choosing between them
- `courius-sync.js`: the shared script behind live co-writing, on `vendor/yjs` (Yjs, MIT). Runs without a browser
- `courius-transport.js`: two of the ways it travels: browser to browser with `vendor/trystero` (Trystero, MIT), or as files in a synced folder
- `courius-mailbox.js`: the third way, through the mailbox, and the scrambling. The mailbox's address is at the top of this file
- `courius-view.js`: view-only links, for the co-writers' side and the readers' side. `View.html` and `view-page.js` are the page readers see
- `mailbox/`: the mailbox itself, a Cloudflare Worker
- `home/`: shows the suite at `dadskeleton.com/courius`, another Worker. See [home/README.md](home/README.md)
- `courius-move.js`: brings saved work from the old address to the new one. The new address is at the top of this file
- `courius-live.js`: sharing, joining, other people's carets, and saving shared scripts
- `courius-history.js`: who changed what, and what changed while you were away
- `courius-check.js`: the connection check and its report
- `courius-writing.js`: the log of words and time, and its panel
- `courius-files.js`: saving to a file on disk, outside changes, and the reminder to keep a copy
- `courius-store.js`, `courius-drafts.js`: scripts in localStorage, drafts in IndexedDB
- `courius-editor.js`: typing, line types, suggestions, undo, find, notes
- `courius-app.js`: modes, workspaces, menus, import and export, the tool frames
- `courius-pro.js`: board, revisions, drafts, reports, table read
- `courius.css`: the whole look, in dark, light, sepia and high contrast
- `synax-twists.js`: the Twists mode in Synax
- `shared-pack.js`: compresses parked scripts when space is short (`vendor/lz-string`, MIT), and makes and restores backups. Read parked scripts with `getDocContent()` or `WTPack.unpack()`, never straight from localStorage
- `shared-embed.js`: how a tool behaves inside Courius (loaded by every tool)
- `shared-courius.js`, `beathive-core.js`: handing work from one tool to another
- `shared-fonts.css`, `shared-icons.js`, `fonts/`: bundled fonts and icons
- `joterie.css`: compiled Tailwind. After changing classes in that page, run `./scripts/build-css.sh`
- `scripts/build-vendor.sh`: rebuilds the bundled co-writing and compression libraries at fixed versions
- `courius.webmanifest`, `manifest.webmanifest`: installing Courius, or the whole suite, as an app
- `sw.js`: offline support. Add new files to its list and bump the cache name

The editor's page is the source of truth: each line is a `div` in `#page` whose class is exactly its type, and everything else about it is a `data-` attribute.

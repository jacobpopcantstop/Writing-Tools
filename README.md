# Writing Tools

Courius, a screenplay editor that runs in the browser, with a set of idea tools built into it. Everything is static files and local storage: no account, no server, no build step, and it works offline once opened.

## Courius

`Courius.html` is the main app. It has two modes, switched at the top of the window.

**Simple** is the page and the formatting keys: Tab and Enter move through line types, names and headings complete themselves, and real page breaks, dual dialogue, notes, find and replace, and export are all there.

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

It opens PDF scripts, Final Draft (`.fdx`) and Fountain, saves the last two, writes RTF for Word, and makes its own PDF with the font embedded, including watermarks, highlighted parts and sides for one character.

**Ideas** holds the other tools. They can fill the window or sit beside the script, and what they make goes into the open script or a new one.

| File | Tab in Courius | What it is for |
| --- | --- | --- |
| `BeatHive.html` | Beats | A premise inbox and beat ladders that become a script |
| `Joterie.html` | Brainstorm | Timed jotting, then keep or toss |
| `Synax.html` | Words | Word, character and situation sparks |
| `ThisButThat.html` | Twists | Trending topics bent into premises |
| `TextToFDX.html` | Text to script | Loose text to a formatted script |
| `FeedbackForm.html` | Feedback | A sketch rubric to fill in and send |

Each file also still opens on its own. `index.html` lists your scripts and recent work, and makes backups.

Links into the app: `Courius.html#new`, `#new/sketch` (or `half`, `hour`, `feature`), `#simple`, `#pro`, `#board`, `#reports`, `#ideas/synax`.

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

Work lives in the browser that made it, so clearing site data erases it. Use **Download backup** on the home page. The file holds every script, saved draft, ladder, jot and note, and **Restore** puts it back on any computer.

## Tests

```bash
node --test tests/*.test.js
```

covers page layout, file formats, and writing and reading PDFs. The browser pass is:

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

## How it is put together

- `courius-layout.js`: the page engine. Line breaks, page breaks, (MORE)/(CONT'D), scene lengths, locked pages, format checks, draft compare
- `courius-format.js`: FDX, Fountain and RTF, plus the plain-text parser
- `courius-pdf.js`: the PDF writer, with font subsetting
- `courius-pdf-import.js`: works out line types from a PDF's margins, using `vendor/pdfjs` (PDF.js 4.10.38, Apache 2.0, loaded only for this)
- `courius-store.js`, `courius-drafts.js`: scripts in localStorage, drafts in IndexedDB
- `courius-editor.js`: typing, line types, suggestions, undo, find, notes
- `courius-app.js`: modes, workspaces, menus, import and export, the tool frames
- `courius-pro.js`: board, revisions, drafts, reports, table read
- `courius.css`: the whole look, in dark, light and sepia
- `shared-embed.js`: how a tool behaves inside Courius (loaded by every tool)
- `shared-courius.js`, `beathive-core.js`: handing work from one tool to another
- `shared-fonts.css`, `shared-icons.js`, `fonts/`: bundled fonts and icons
- `joterie.css`, `thisbutthat.css`: compiled Tailwind. After changing classes in those two pages, run `./scripts/build-css.sh`
- `sw.js`: offline support. Add new files to its list and bump the cache name

The editor's page is the source of truth: each line is a `div` in `#page` whose class is exactly its type, and everything else about it is a `data-` attribute.

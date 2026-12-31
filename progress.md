Original prompt: add the favicons to the index page, remove the writing streak/total words. seems like none of the synax words have definitions so have the definition button auto open the google search for the word definition. have each withernaught ring be fillable with like 1/5 of the current character requirements

- Updated `index.html` to include explicit favicon links (`icon`, `shortcut icon`, `apple-touch-icon`) and removed streak/word metric UI + logic.
- Updated `Synax.html` definition action to open a Google definition search in a new tab directly from the definition button.
- Updated `WitherNaught.html` ring fill scaling to 1/5 of previous requirement by introducing `RING_FILL_FACTOR` and using `getScorePerRing()`.

TODOs / follow-ups:
- Optionally remove now-unused definition modal state in Synax if further cleanup is desired.
- If ring pacing still feels off, tune `RING_FILL_FACTOR` (currently `0.2`).

Recent follow-up:
- Moved the index suite-ops panels (Project Context Bus, Recent Sessions, Export Reliability, Recovery Snapshots) below the tool cards and tightened their visual density.
- Changed Synax -> BeatHive handoff to stage a one-shot `writingtools_beathive_handoff_v1` payload instead of mutating shared context globally before opening the tab.
- BeatHive now consumes that staged handoff once on load, merges it safely into local context, and only adopts the incoming topic as the map name when the current map is still a default shell.
- WitherNaught now hides the standard top header when the end screen is visible so the completion panel no longer overlaps persistent chrome.
- Courius writing alarm button now explicitly uses the same Courier stack as the script UI, and Courius now supports direct `.rtf` export alongside `.fdx`.
- ThisButThat now avoids insta-repeating topics by excluding very recent topics/history/cache entries before choosing fresh Wikipedia prompts.
- BeatHive no longer shows the Momentum / Story Audit / Next Moves layer; the UI now sticks to simple beat counts and lighter start guidance.
- WitherNaught now smooths both the flow bar and ring meter instead of snapping, and its footer no longer shows a version tag.
- BeatHive load path hardened against malformed local state / injected config: persisted cells are now sanitized and capped before render, and empty or invalid `__firebase_config` values no longer crash startup.

## Fable-tier quality pass (July 2026)

Prompt: get the tools to top quality (priority: Courius, then BeatHive/Synax/Joterie) and replace the useless auto Text-to-FDX proxy with a pure copy-paste LLM workflow.

- **TextToFDX** rebuilt around a 3-step copy-paste flow: paste draft → Copy LLM Prompt → paste the model's reply → Format Reply → preview/edit → export FDX or send to Courius. Removed the local proxy (`tools/text_fdx_proxy`), endpoint field, and health check entirely. Reply parsing now tolerates code fences and prose around the JSON. Draft text/hints persist locally across reloads.
- **Courius**: FDX/RTF exports now use the script's title/name for the filename; FDX import confirms + saves a recovery snapshot before replacing and lets the same file be re-imported; Clear Script snapshots first; invalid FDX files are rejected without wiping the draft; Ctrl+S force-saves; Alt+1..6 sets element types; page counter shows current/total pages; ghost-suggestion text can no longer eat typed text.
- **BeatHive**: no longer downloads (or crashes without) the Firebase SDK when no `__firebase_config` is injected; map deletion asks for confirmation and snapshots first; the handoff payload now supports `jots` — incoming ideas land as note cells in a fresh column and the map adopts the topic name; CDN deps pinned (tailwind 3.4.16, react 18.3.1, babel 7.26.4).
- **Joterie**: "Send to BeatHive" now actually stages the kept jots + prompt as a handoff payload (previously it just opened the page); CDN deps pinned (tailwind 3.4.16, lucide 0.263.1).
- **Synax**: restored sessions are no longer clobbered by a fresh generation on load; Space shortcut ignores buttons/selects and open modals; Escape closes settings; removed the dead definition modal; CDN deps pinned.
- Verified: 33 node unit tests pass and `./scripts/smoke-suite.sh` passes; Joterie→BeatHive handoff and the new TextToFDX import/copy-prompt flows exercised in a real browser.

## Print + Enter-behavior follow-up (July 2026)

- **BeatHive print artifact fixed**: the print SVG post-processing regex meant to resize the `<svg>` was instead rewriting the first empty hex's `stroke-width="1"` to `stroke-width="100%"`, painting giant grey blobs / bundles of long diagonal lines on printouts. The SVG is now built with viewBox-only sizing (no regex), cell text is XML-escaped, the print window gets `<meta charset>` (bullets no longer print as "â€¢"), and `@page { margin: 0 }` suppresses the browser's date/URL header/footer.
- **Courius printouts** no longer show the date/time header or "Courius Screenwriter" footer: replaced the unsupported `@page` margin-box rules with `@page { size: letter; margin: 0 }` (the script's own 1in padding is the paper margin). Printing also temporarily sets the document title to the script's name so saved PDFs are named after the script.
- **Courius Enter is no longer presumptive**: pressing Enter on an empty line now opens an element-type menu (Final Draft style) instead of stacking another guessed line — Tab/arrows preview the type live, Enter confirms, Esc closes, and typing any character dismisses it. Shift+Tab now always reverse-cycles the element type even when an autocomplete suggestion is showing. Enter on a line with text keeps the existing flow defaults.
- Verified in-browser: full typing flow (scene heading → action → element menu → character → dialogue), menu navigation, both cycle directions, and clean print PDFs for both tools. Unit tests + smoke suite green.

## Standard print margins (July 2026)

- Courius now paginates the script into real 8.5x11 sheets at print time (beforeprint), so EVERY printed page gets standard screenplay margins: 1in top/bottom/right, 1.5in left. This works together with the header/footer suppression (@page margin 0) instead of fighting it.
- Sheets are measured with ~0.4in slack (Chrome's print layout runs slightly longer than screen measurement) and hard-capped at one paper page, so overflow can never spill onto a margin-less extra page.
- Character cues/parentheticals are never orphaned at the bottom of a page away from their dialogue.
- Standard screenplay page numbers (top right, from page 2; title page unnumbered).
- BeatHive print margin bumped from 0.4in to a standard 0.75in.
- Verified with a 12-page test script rendered to PDF: margins uniform on all pages, numbering sequential, no blank/spill pages, print-sheet holder cleaned up after printing.

## Autocomplete self-suggestion fix (July 2026)

- Typing "EXT" on a fresh scene-heading line was suggesting "INT. EXT": the suggestion pool harvested the line being typed and its normalizer prepends a default INT. to any heading without a prefix. The caret's line is now excluded from harvesting, and prefix-in-progress text (I/IN/INT/E/EX/EXT/INT/EXT) is never treated as a location name.
- Location-core completions now reuse the prefix each location was actually written with (typing "PA" after "EXT. PARK - DAY" suggests "EXT. PARK", not "INT. PARK").

## Suite trim + Courius safety pass (September 2026)

- Removed CharacterForge, Wribbon, WitherNaught, and PaperCut (plus their tests, smoke checks, hub cards, palette commands, recent-session and snapshot entries). PaperCut's "censor" bar only drew a box over the text, which stayed extractable.
- Handoffs can no longer destroy the open script: Text to FDX's "Send to Courius" and every tool's "Replace" mode now create a new Courius script (`WTCourius.createScript`) and ask Courius to open it (immediately in an open tab, otherwise on next load).
- Courius pastes as plain text; multi-line pastes are split into screenplay elements (`WTScreenplay.parsePlainScript`).
- Courius autosaves on every `input` event (right-click paste, drag-drop, menu cut no longer wait for a keystroke).
- Scene-heading time suggestions no longer end in a period (`NIGHT`, not `NIGHT.`).
- Removing an edited title page asks first.
- RTF export: non-ASCII written as `\uN?` (no more mojibake), letter paper with 1.5in/1in margins, no blank line between cue/parenthetical/dialogue, parentheticals no longer italic, title page ends with a page break, cues/headings uppercased.
- Smoke suite's stale `WTContextBus` Courius check rewritten for the new handoff semantics.

## BeatHive rebuilt as game ladders + premise inbox (September 2026)

- Dropped the hex grid (adjacency never meant anything for ordered beats) and the React/Babel/Tailwind CDN stack; BeatHive is now plain JS and works offline.
- **Premise inbox**: jot premises directly; Joterie kept jots, ThisButThat twists ("Topic, but twist"; previously its Send button handed off nothing), and Synax topics arrive through a queued handoff (`WTBeatHive.queueHandoff`), so several sends before opening BeatHive are all kept.
- **Game ladder**: base reality → first unusual thing → the game → numbered heightening rungs (each with a "tops it?" check, reorder, Ctrl+Enter for the next rung) → button, plus notes. A hints box says what the ladder still needs.
- Drag a premise onto any step (or onto "+ New ladder"); buttons do the same for touch.
- Send to Courius creates a new script (or appends) with a placeholder heading and one bracketed action line per beat; Copy outline gives plain text.
- Old hex maps migrate automatically into ladders (tutorial cells dropped; legacy keys left in place). Old-format recovery snapshots still restore.
- Logic lives in `beathive-core.js` with unit tests in `tests/beathive-core.test.js`.

## Courius dual dialogue + sticky notes; suite UI pass (September 2026)

- **Dual dialogue** (Alt+D or the DUAL button): pairs the speech under the cursor with the one before it (or after it) side by side. Enter flows through a column, hops from the left column to the right, and steps out below the pair; Alt+D again splits them. Exports as Final Draft `<Paragraph><DualDialogue>` and re-imports; prints side by side.
- **Sticky notes** (Alt+N or 📝): a note attaches to the current line (`data-note` / `data-note-color`), so it saves, syncs, and switches scripts with the script. Cards sit in the right margin on wide screens and fold into tabs on the page edge on narrow ones; four colours; empty notes are dropped; ✎ count in the status bar hides/shows them. Never exported or printed.
- FDX export now writes a real Final Draft title page (`<TitlePage><Content>` aligned paragraphs), and import reads Final Draft title pages. Title-page placeholder text ("Contact Info") is no longer exported.
- Courius status bar moved to the top (top-left on desktop, a strip on phones) so it no longer collides with the Actions button or element bar; toasts float above the element bar; empty scripts show a first-line hint; a Home button joins the actions bar; scene navigator is Alt+S (browsers reserve Ctrl+N).
- Suite: the Ctrl+K Actions launcher hides on phones (it covered content in every tool); lucide was pinned to a version that doesn't exist (0.263.1 → 0.263.0; ThisButThat's `@latest` pinned too) and icon calls are guarded so a CDN failure can't stop a page; hub merges Structure + Output into one row with sharper tool descriptions; ThisButThat's phone button bar no longer covers the twist input, "Beat" is now "BeatHive", the medal row explains itself; dead "Context · idle" badges removed; Synax footer and word counter fixed.

## Courius: phone Enter fix, auto elements, leaner toolbar, sepia (September 2026)

- **Phone keyboards**: Android-style keyboards report Enter as an "Unidentified" key, so Courius's Enter logic never ran and the browser split the line itself, copying the element (the line typed after a scene heading became a second scene heading, which looked like missing spacing in the installed web app). `beforeinput` insertParagraph/insertLineBreak now go through the same `handleEnter()` as the Enter key.
- **Auto elements**: typing `INT.`/`EXT.`/`INT./EXT.`/`I/E`/`EST.` (then a space or period) in an action or character line turns it into a scene heading as you type; `CUT TO:`, `SMASH CUT TO:`, `DISSOLVE TO:` etc. convert when the colon is typed; `BLACKOUT`, `FADE OUT.`, `CUT TO BLACK.` convert on Enter. The text is uppercased in place with the caret kept.
- **Leaner toolbar**: 7 icon buttons (Home, Scripts, Scenes, Note, Theme, Export ▸, More ▸). Export holds FDX / RTF / Print-PDF; More holds Title page, Import FDX, Imports & snapshots, Keyboard shortcuts, Clear script. Menus open beside the bar on desktop and above it on phones, with arrow-key and Esc support.
- **Dual dialogue** moved off the element bar: tap TALK for dialogue, hold it (~0.45s, with a fill underline) to pair/split dual dialogue; Alt+D still works. TALK shows an underline while the cursor is inside a dual pair.
- **Sepia theme**: Ctrl+D / the theme button cycles dark → light → sepia; the button shows a moon / sun / book for the current theme. Sepia reports "light" to the rest of the suite.
- Tooltips no longer stick after a tap on touch screens; the status bar no longer shows a doubled separator.

## Courius: CONT'D names, split lines at the cursor (October 2026)

- Character names are compared without their extensions, so `BOB (CONT'D)` / `BOB (CONT’D)` / `BOB (V.O.)` from an imported FDX are one character (BOB) for autocomplete and speaker-pair ranking. The script text keeps the extension as written.
- Typing `BOB (` in a character line suggests the standard extensions (CONT'D, V.O., O.S., O.C., PRE-LAP, ON PHONE, FILTERED).
- Enter or Shift+Enter with text after the cursor splits the line there, keeping the element type (Final Draft behaviour), so a speech can be broken up for a parenthetical or an action beat without retyping. Enter at the end of a line keeps the usual next-element flow.

## One app: Courius with Simple and Pro modes (December 2026)

- **Courius** rebuilt from a single file into an app with Write, Board, Ideas and Reports workspaces, a Simple and a Pro mode, three themes and a phone layout. Scripts made in the old version load unchanged.
- The page view now breaks pages where the PDF does. The browser's line breaks and the layout engine agree on every line of the test scripts.
- PDF export no longer goes through the print dialog, though Print still works.
- PDF scripts can be imported. Checked with files from Courius, Chromium's print, LibreOffice and a Final Draft-style layout, not yet with a PDF from Final Draft itself.
- Text to FDX was removed: pasting or opening loose text in Courius does the same job with the same parser.
- All five tools run inside Courius (`shared-embed.js`) and hand work over in place. They share its palette and type.
- Tailwind, Lucide and Google Fonts are bundled. No page loads anything from a CDN.
- ThisButThat falls back to a built-in topic list when Wikipedia is out of reach, instead of offering a topic called "API Error".
- The hub leads with Courius and your scripts. Backups now include saved drafts (format version 2; version 1 files still restore).
- The service worker takes pages, scripts and styles from the network first, so a deploy can never pair a new page with an old script.

## Files, co-writers and accessibility (December 2026)

- Scripts can be saved to a real file as you write (Chrome and Edge), with outside changes noticed and never overwritten. Other browsers get a reminder to download a copy.
- Another writer's version can be reviewed change by change and merged. An exported copy is kept as the common starting point, so each change is credited to a writer.
- Keyboard and screen-reader pass over Courius and every tool, a high-contrast theme, and an easier-to-read page font that keeps the same page breaks. axe-core reports nothing on any screen.
- A first visit offers an example script, a format or a file, instead of only a blank page.
- Synax says when its online dictionary cannot be reached. It used to deal random words under an "Online" badge. ThisButThat's topic cards work from the keyboard.
- Fixed: every Courius dialog (Scripts, Settings, Shortcuts) collapsed to one line in Safari. `flex: 1` inside a dialog with only a maximum height resolves to no height in WebKit. Test dialogs in WebKit as well as Chromium.
- Courius installs as its own app, with PNG icons, and can open `.fdx` and `.fountain` files from the desktop. Opening a script from the desktop has not been tried on a real computer yet.

## Writing together, twists, stats and room (December 2026)

- **Live co-writing without a server.** A live link connects browsers directly (WebRTC, introduced over public Nostr relays); a shared folder in Google Drive, Dropbox, iCloud or OneDrive carries changes as files. Both feed one Yjs document per script. Google's own co-editing service for Drive files closed in 2019, which is why the folder route syncs files instead.
- The page stays the source of truth. A shared script is one entry per line, so moving a scene while someone types in it keeps both. Someone joining never adds their own starting text. If the saved page and the saved shared state disagree after a crash, the shared version wins and the page is kept as a draft.
- Tested with several browsers on one machine, a local relay and a simulated Drive folder. **Not tested:** two real networks, the public relays, a real Drive or Dropbox client, Safari on a Mac or iPhone.
- **ThisButThat is now Synax's Twists mode**, with the same saved data. Every export covers everything ever written there, twists are saved as they are added, and past topics can be opened again.
- **Your writing**: words, cuts, time and sessions per day and script, with goal, streak, chart, table and CSV. The old goal counter forgot words when switching scripts and counted imported text; this one does neither.
- **Storage**: parked scripts and recovery copies are compressed when space gets short. Restoring a backup now either works completely or changes nothing, and no longer hides scripts that were made since the backup.
- Fixed: Gmail drafts could open twice, because `window.open` with `noopener` always answers `null`, which looked like a blocked window.

## Co-writing stress test (December 2026)

Prompt: stress test and bug search the collaboration.

Method: a ledger that follows every typed word through random edits, late and repeated deliveries and undo (`tests/courius-sync.test.js`), and up to six real browsers typing, splitting, moving, pasting, undoing and reloading at random over a local relay.

- **Words could vanish.** A line deleted by one writer while another typed in it took the words along, and so did undoing a line others had written in. Deleting now marks a line with a print of its words (`g` in the line's map); if the words no longer match, the line shows again everywhere. Undo hides lines the same way. Marks older than 45 days are cleared when a script opens.
- Crossing moves and undos could leave a line without a place; `heal()` puts it back.
- The caret decides which of two equal letters is new, so two people typing at one spot no longer mix.
- A second tab is read-only and can take over (`Write here`), also when the first tab closes. Before, what was typed there was overwritten.
- A backup restored on another computer no longer brings this browser's writer id, and a copied id is noticed. Before, both computers wrote the same file in a shared folder.
- The last words before **Stop writing together** reach the folder and the link.
- A word being composed (phone keyboards, Japanese, accents) no longer holds back everyone else's edits.
- Renaming a shared script renames it for everyone. Shared settings are checked before use. Reopening a script with dual dialogue writes nothing.

Known limits: the second half of a line that two people split at the same instant appears twice. Not tried: public relays, two real networks, a real synced folder, real Safari and phones, Firefox.

## A mailbox, change history, a connection check and automatic tests (December 2026)

Prompt: make the collaboration more robust, reliable and legit; set up the mailbox in the user's Cloudflare account.

- **Mailbox** (`mailbox/worker.js`, `courius-mailbox.js`): one Durable Object per script stores scrambled changes until everyone has them. Box name and key both come from the invite key through HKDF, with separate purposes. Changes are kept after 1.5 s of rest and at most every 5 s, sent live every 250 ms, and packed into one entry at 300 entries or 4 MB. The latest words always lie scrambled and ready, because Safari's engine gives a closing page no time to encrypt.
- **Test co-writing by the buttons, with no name saved.** Until 24 December 2026 every box opened from another box answered itself as cancelled, because browsers send a dialog's `close` a moment late. Inviting, joining by pasted link, renaming and stopping did nothing, and the tests missed it because they started with a name. `settleSheet` in `courius-app.js` is the one place that answers a box.
- On an iPhone the keyboard covers the page; `--vh` and `--vt` are set only while it does.
- `COURIUS_MAILBOX` in `courius-mailbox.js` holds its address; empty hides the feature. Tests set `liveMailbox` in the preferences instead.
- **Change history** (`courius-history.js`): every line carries who touched it last (`w`), so changes are signed even when they arrive days later. Moving a scene signs only its heading. Sharing or reopening a script signs nothing.
- **Connection check** (`courius-check.js`) and its report.
- **Tests on GitHub**: unit tests, the smoke suite and `tests/cowriting` (real browsers, Cloudflare's local runtime, exact letter counts).

**Not tested:** the mailbox on Cloudflare itself, two real networks, real Safari and phones, Firefox. Next in line: approving people as they join, view-only links, removing one person, comments with names and replies, suggested changes.

## A home at dadskeleton.com/courius (December 2026)

Prompt: set up dadskeleton.com/courius as the home for Courius.

- `home/worker.js` shows the GitHub Pages site under `/courius`; the rest of the domain is untouched. The domain is on Cloudflare with the proxy on, and its main site is made with ChatGPT. The mailbox moved from `workers.dev` to `/courius/mailbox`.
- `courius-move.js` hands saved work (scripts, drafts, notes, shared scripts) from the old address to the new one, once the person agrees. It never replaces a script that is already there. Links to files on disk and the change history do not come along.
- Both Workers run in the user's Cloudflare account since 23 December 2026. The root DNS record had to become a proxied CNAME to `custom-domains.chatgpt.site`; with the two A records that ChatGPT Sites suggests, Cloudflare skipped the routes.
- The co-writing tests now run everything at `/courius/`, through both Workers.

## View-only links and QR codes (December 2026)

Prompt: keep working on those things (view-only links, the hint that swallowed taps), and a QR code that connects whoever scans it.

- **View-only links** (`courius-view.js`, `View.html`, `view-page.js`, `/show/` boxes in `mailbox/worker.js`). `view` in the shared script's settings is a random word; the box, its writing secret and the reading key come from it and the invite key through HKDF. A new word is a new link, an empty one means off. Every co-writer with the script open and the mailbox connected publishes.
- `snapshot()` in `courius-view.js` is the list of what may leave. **Anything new on a line stays private until it is added there.** It is made from the shared script, never from the screen, so another open script cannot slip in.
- Turning off must empty the box even without a connection: what is still to be emptied waits in `writingtools_courius_view_off`. A publisher that stops because the link is off sends nothing more but the order to empty.
- Leaving or deleting a shared script turns its link off if nobody else ever wrote in it; otherwise the co-writers keep it.
- **QR codes** are drawn by `vendor/qrcode` in the browser. Never use a website for them: the link holds the key.
- The hint on an empty page let no taps through to the page; it does now.

**Deploy the mailbox before the site.** An old mailbox answers `/show/` with 404, and readers would see "cannot be reached".

**Not tested:** scanning with a real phone's camera (the codes are read back from screenshots by `jsqr`), Firefox. Next in line: approving people as they join, removing one person, comments with names and replies, suggested changes.

## Swiping, capitals and a calmer cursor (December 2026)

Prompt: a screen recording from an iPhone. The co-writer's cursor flies around while typing; swiping dialogue to the right should make it a character; sentences should start with a capital, as an option.

- **Cursor.** Where someone is arrives before what they typed there, and an unknown place was read as the start of the line. `resolve()` now says it does not know, and `drawCarets` shows the newest of the last places that has arrived. The direct link's news beats the mailbox's, which comes later but is older. The cursor slides only along a line being typed; the name shows only when that person did something.
- **Swipe** (touch, `SWIPE` in `courius-editor.js`): action, dialogue, character from left to right; a long swipe goes two steps. The outer 24 px belong to the phone. A tip says so once.
- **Capitals** (`prefs.capitals`, on by default, in Settings): action and dialogue. When in doubt no capital: after an ellipsis, "Mr.", `"Stop!" he yells`, or speech that goes on after a parenthetical. Deleting the capital and typing the small letter right away wins.
- **Swallowed letter.** On an empty character line with a suggested name, browsers put the first letter inside the suggestion, and both went away. `makeWay()` clears it first. Safari picks the spot before `beforeinput`, so there the letter is put in by hand.

**Not tested:** the swipe on a real iPhone. WebKitGTK has no touch, so it was tried in Chromium with real touch events only.

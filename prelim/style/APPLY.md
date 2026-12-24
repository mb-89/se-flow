# Bring the style "Signal" in

Nothing is live. This file says what it takes.

## The sheets

| File | Lines | For |
|---|---|---|
| `tokens.css` | 164 | every value, once: 82 values of the style, 47 names of today that point to them |
| `cockpit.css` | 209 | the cockpit |
| `documents.css` | 189 | the documents |
| `obs-html-style-signal/` | 380 | tokens + documents + the cover rules of the generic style, as a finished style component |

The two page sheets hold no colour of their own.

## obs-html: no change in its code

obs-html takes a style as a component of its own (`obs-html --style FOLDER`, or `obs.style` in the manifest).
I built the review and the report with `obs-html-style-signal`: it works. In the review, on a desktop in light, 220 elements have the same colours, sizes and borders as with the sheets put into the page.

1. New repository `obs-html-style-signal`, topic `component`: `style.css`, `component.toml`, README, licence. Release `v1.0.0`.
2. A document takes it with `obs.style: obs-html-style-signal`.
3. To make it the default for all: `DEFAULT_STYLE` in `src/obs_html/styles.py`, `[components...]` in `se.toml`, `test/style_component.py`, `test/test_unchanged_output.py`, and the texts in `spec/` and `docs/` that name the generic style.

Do step 3 later, as a card of its own.

Two things to repair in obs-html, both there today too:
- The numbers of metric cards arrive after the pages are cut for print. A page can be 2 px too full today. The new style keeps their line free, so it fits. The better cure is in `cards.js` or `pages.js`.
- Diagrams and plots bring their own colours. The style uses a grey filter for diagrams and 17 `!important` (15 lines) for plots. The better cure: the build draws them with the tokens. Then the filter and the `!important` go.

## The cockpit

| File | What |
|---|---|
| `se-flow/src/page/index.html` | the `<style>` block, 602 lines: the old look goes, the new look comes |
| `se-flow/src/page/tokens.css` (new) | the tokens; the same file as in the style component |
| `se-flow/build.js` | puts the tokens in and takes the CSS comments out: the build refuses a page that holds `*/` |
| a test (new) | the tokens are the same as in the release of the component |
| `se-flow/test/page/run.cjs` | see below |

- To try it: put the sheets behind the old CSS. 316 lines come (22 kB), none go. This works today.
- To keep it: about 340 of the 602 lines hold a colour, a border, a corner or a type size. They go or change. This is my estimate from a count; I did not do it.

## Tests

- There are no recorded pictures in either repository.
- Cockpit: I ran all 315 page tests with the sheets in the page: 314 pass, 1 fails. The one is T72m (line 2450). It wants a one-line text to fill more than 85 % of the width at 430 px. The text is 337 px wide as before, and nothing is cut. The card is wider inside, 406 px and not 355 px, because the boxes around it are gone. So it is 83 %. This limit needs a new value or a better measure; I did not change the test.
- obs-html has 59 recorded answers of the browser (`test/browser/recordings`). They hold sizes and colours of the default style. A new component beside the default changes none. When the default changes, run `uv run python test/browser/record.py` and read the difference. I did not run the tests of obs-html.
- Contrast: put `rig/contrast.cjs` into CI, so that a new colour cannot fall under 4.5 to 1.

## Time

If I do it:
- The component: about 15 minutes.
- The cockpit card with the old rules taken out: about an hour. One run of the page tests takes 7 minutes, and it needs several.
- The new default in obs-html and the diagrams in the build: I give no time. I did not run those tests.

## Order

1. The component `obs-html-style-signal`, and one real review in it.
2. The cockpit, as one card.
3. Diagrams and plots from the tokens.
4. The new default, with the recordings.

## The owner decides

1. Take the style for both, or only for one of them?
2. Orange in place of purple for "waits for you"?
3. Documents in a sans font, not in Georgia?
4. Diagrams in grey for now? A diagram that uses colours with a meaning loses them until step 3.
5. A choice for each document first (my advice), or the default for all at once?
6. Paged reports on the phone: narrower strips for the arrows give a text of about 334 px, not 256 px. The place to tap gets smaller. This is layout, so it is not in the sheets.

## Must be looked at on real devices

- The font. The pictures show Inter; an iPhone shows SF, Windows shows Segoe UI.
- Print and PDF: I printed two documents, one page was too full, and that is repaired. The print of a figure in full size was not tried.

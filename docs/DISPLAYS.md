# What radio displays can show

Found by looking at the real display. A model gets a profile in `packages/core/src/display.ts`; titles are adjusted to it before they are sent (`DISPLAY_PROFILE`, default `stream94i`) and the stations page preview uses the same rule.

## Roberts Stream 94i (tested 2026-11-30 with "Test: characters" and "Test: line breaks")

**Drawn correctly**
- ASCII letters, digits and punctuation
- Latin-1 letters (À to ÿ), so é ü ñ ç å ø ß and so on
- Most of Latin Extended-A (Polish, Czech, Turkish and similar letters)
- The euro sign €
- The curly apostrophe ’ (drawn as a plain ')

**Drawn as "?"**
- Cyrillic, Asian scripts, arrows and symbols such as ♪ ♥ ★ ✓
- Curly double quotes “ ”, the dashes – —, the ellipsis …, the bullet •, ‹ ›, ™, ‰, ′ ″, the left single quote ‘ and the acute accent ´
- Three letters of Latin Extended-A: Đ, Ţ, ţ

**Not checked (photos missing):** Greek (page 9), emoji (12), ASCII lowercase and punctuation (2, 3; certainly fine), Latin-1 symbols other than ´ (6).

**Line breaks:** a line feed (LF), a carriage return (CR) and two line feeds (a blank line) break the line. CR LF and a form feed show nothing. Entities such as `&#10;` were not seen working. Titles use LF.

**Text area:** about 19 characters wide and 5 lines tall next to the picture, proportional font. The station picture is only fetched when the station is selected.

## What the clean-up does
Look-alikes (“ ” become ", – — become -, … becomes ..., ™ becomes (TM)), Cyrillic and Greek are transliterated, letters with a mark the radio lacks lose the mark (Ţ becomes T), anything else becomes "?", invisible characters are dropped and every line break becomes an LF.

## Adding a model
Look at its display with the two test stations, add a profile function and a `RadioModel` entry in `apps/web/src/lib/radioModels.ts`.

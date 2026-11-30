# Radio model files

A model file says what is special about one kind of radio. Import it on the Settings page, from a file or from a web
address (http or https, a public address, up to 64 KB). One file can hold one model or a list of them. Importing a model
with an id that exists replaces it.

```json
{
  "id": "my-radio",
  "name": "My Radio",
  "match": "my radio",
  "display": {
    "base": "stream94i",
    "allow": ["0416", "0100-017F"],
    "deny": ["00B4"],
    "replace": { "~": "-" },
    "maxChars": 120,
    "maxBytes": 200,
    "textWidthEm": 11,
    "maxLines": 5
  },
  "notes": "Free text about what you found out."
}
```

- `id`: lower case letters, digits and dashes.
- `match`: a regular expression (case does not matter) tested against the radio's name on the radios list, for example
  `DanceHall (Roberts Stream 94i)`. Imported models are tried before the built in ones.
- `display.base`: `stream94i` (the measured Roberts Stream 94i display) or `none` (titles are sent as they are).
- `allow` / `deny`: hex code points or ranges the display draws, or does not draw, on top of the base.
  Characters that are not drawn are replaced by a look-alike (curly quotes, Cyrillic, accents) or `?`.
- `replace`: single characters swapped for something else before anything else is decided.
- `maxChars` / `maxBytes`: the most of a title the display shows; longer titles are cut at a word with `...`.
- `textWidthEm` / `maxLines`: size of the text area, for the preview in the title editor.

Titles sent to a radio are cleaned with the model of the radio that asks for the stream (found from the address it last
used). A radio with no matching model uses the server's default (`DISPLAY_PROFILE`, normally `stream94i`).

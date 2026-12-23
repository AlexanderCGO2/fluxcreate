# The finished picture in a saved copy

**Export → Save a copy** adds a picture of the current frame to the `.fluxini.json` file. Anyone can look at the work with a few lines of code, even without FluxEffects. It uses the size chosen for images and includes the photo and the look.

The optional field `finished` stands beside `project`, never inside it. All studios share the format and its checks, in `FluxCreate/shared/finished.mjs`:

| Field | Meaning |
| --- | --- |
| `version` | 1 |
| `width`, `height` | Size of this picture in pixels |
| `savedAt` | Date and time of saving |
| `exact` | `true` for the unchanged, full-size PNG. `false` when it had to be compressed or made smaller. |
| `time` | The second of the scene that it shows |
| `picture` | A `data:` address with the PNG or WebP |

- The whole file stays under 16 MB, the most that FluxEffects opens. The picture gets the room that the project leaves.
- The project is saved even without a picture: when it cannot be drawn, does not fit, takes longer than 30 seconds, or while an unsaved change is on screen. A message says so. Closing the dialog cancels the copy.
- Opening a file ignores the picture. Older FluxEffects versions open these files too.
- FluxExchange files (`.flux.md`) do not contain it yet.

Check: `node scripts/saved-copy-smoke.mjs --staging`.

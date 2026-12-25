# Tofoola

A small offline-capable PWA: pick a date of birth and see how old your child is and which
developmental phase they are in, from birth to 25 years. Step forward and back through the
phases with the arrows (or swipe / arrow keys). Available in Arabic, English, Swedish,
French and Spanish.

- A date up to a year ahead is treated as a due date and shows a countdown.
- Milestone ages follow the CDC milestone checklists (2 months to 5 years), the WHO motor
  development windows, CDC's Positive Parenting Tips (6 to 17 years), CDC sleep guidance and
  NIMH's "The Teen Brain"; links are in the app under "Sources".
- No build step and no dependencies: plain HTML, CSS and ES modules, served by GitHub Pages.
- Children's names and birth dates are stored only in the browser (`localStorage`).
- Phase definitions: `js/phases.js`. UI strings: `js/i18n.js`. Phase texts: `content/<lang>.json`.

## Run locally

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000. Bump `CACHE` in `sw.js` when shipping a change that must
replace cached files immediately.

## Disclaimer

The texts describe typical development and are general information, not medical advice.

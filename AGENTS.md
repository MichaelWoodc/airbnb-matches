# Match data workflow

- `matches.csv` in the repository root is the user's editable working file. Never regenerate or replace it from other data. Preserve concurrent user edits and any incomplete rows.
- When asked to finalize new matches, incorporate the user's entries into `manual_matches.json` and `licenses/manual_license_audit.json`, then edit only the specific working CSV rows being finalized. Keep original URLs and preserve a backup before changing user-supplied rows.
- `python tools/build_matches_csv.py` writes the generated site download to `bin/matches_export.csv`. It must never write to the root working CSV.
- Do not infer a property match from proximity alone. Preserve address corrections and mark address-only entries clearly.
- The root CSV is a recent-find intake list; the published site data and `bin/matches_export.csv` are the complete catalog. Remove or archive working rows only when the user explicitly requests it, and save a full backup first.
- Listing searches and filters must not hide licensed parcel polygons or change their green appearance. A user may still explicitly turn the parcel layer off using the layer control.
- Locations discovered for potentially unlicensed rentals must stay encrypted. Run `node tools/vault.mjs unlock` before working with the data files and `node tools/vault.mjs lock` before every commit. See "Protected locations" in the README.

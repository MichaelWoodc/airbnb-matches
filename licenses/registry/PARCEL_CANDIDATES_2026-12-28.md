# Parcel-level license candidates — December 28, 2026

`parcel_address_inspection_2026-12-28.csv` documents the individual review of 45 initially unmapped license records. `parcel_candidates_inspected_2026-12-28.csv` contains 44 candidate parcel points for 42 licenses. Three records remain unresolved. The inputs are the saved 2026 Chatham County renewal list, the supplied Savannah license workbook, the 2026-09-08 Tybee license list, the 2026 Pooler license list, and saved SAGIS parcel comparison data.

`potentially_licensed_parcels.json` groups these license records by parcel for a future page. Each parcel and each license has a `license_association_status` field. A source address, parcel address, unit, parcel PIN, method and any `conflict_description` are retained. These are **potentially licensed**, not verified rental-unit associations.

When a license and parcel disagree, the status is `potentially licensed — conflicting record`; neither address is silently rewritten. For 1 Ocean View Court, two distinct parcels have the same source address and owner, so both are candidates for units A and B and neither unit is assigned to a specific parcel. When only one parcel is identifiable for a conflicting source address, no second parcel is invented. Parcel coordinates are representative points, not entrances. Existing registry `map_status` and map layers are unchanged.

-- Read only. Run privately in the Neon SQL editor for the production branch.
WITH recent AS (
  SELECT id, created, status, data FROM requests ORDER BY created DESC LIMIT 50
), decoded AS (
  SELECT id, created, status, jsonb_typeof(data) AS stored_as,
         CASE WHEN jsonb_typeof(data) = 'string' AND (data #>> '{}') ~ '^\s*\{'
              THEN (data #>> '{}')::jsonb ELSE data END AS d
  FROM recent
)
SELECT created AT TIME ZONE 'Africa/Lagos' AS lagos_time, id, status, stored_as,
       d->>'name' AS customer, d->>'phone' AS phone, d->>'email' AS email,
       d->'products' AS items, d->>'chickens' AS chickens, d->>'turkeys' AS turkeys,
       d->>'services' AS services, d->>'preparation' AS preparation,
       d->>'fulfillment' AS fulfillment, d->>'area' AS area, d->>'address' AS address,
       d->>'date' AS preferred_date, d->>'window' AS time_window,
       d->>'instructions' AS instructions, d->'pricing' AS pricing
FROM decoded ORDER BY created DESC;

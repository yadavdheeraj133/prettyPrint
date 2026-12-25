-- Safe check: abort with the affected shops if duplicate UPI IDs already exist.
DO $$
DECLARE
  duplicates TEXT;
BEGIN
  SELECT string_agg(
           format('upi %s used by shops [%s]', upi, shop_ids),
           '; '
         )
  INTO duplicates
  FROM (
    SELECT lower(upi_id) AS upi,
           string_agg(id::text, ', ' ORDER BY id) AS shop_ids
    FROM shops
    WHERE upi_id IS NOT NULL
    GROUP BY lower(upi_id)
    HAVING COUNT(*) > 1
  ) d;

  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION
      'Cannot create unique UPI index. Duplicate UPI IDs found: %',
      duplicates;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS shops_upi_id_lower_unique
  ON shops (lower(upi_id))
  WHERE upi_id IS NOT NULL;

-- Safe check: abort with the affected payments if duplicate normalized transaction IDs exist.
DO $$
DECLARE
  duplicates TEXT;
BEGIN
  SELECT string_agg(
           format(
             'transaction %s used by payment ids [%s] (orders [%s])',
             normalized,
             payment_ids,
             order_ids
           ),
           '; '
         )
  INTO duplicates
  FROM (
    SELECT upper(regexp_replace(transaction_id, '\s+', '', 'g')) AS normalized,
           string_agg(id::text, ', ' ORDER BY id) AS payment_ids,
           string_agg(order_id::text, ', ' ORDER BY id) AS order_ids
    FROM payments
    WHERE transaction_id IS NOT NULL
    GROUP BY upper(regexp_replace(transaction_id, '\s+', '', 'g'))
    HAVING COUNT(*) > 1
  ) d;

  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION
      'Cannot create unique transaction ID index. Duplicate transaction IDs found: %',
      duplicates;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS payments_transaction_id_normalized_unique
  ON payments (upper(regexp_replace(transaction_id, '\s+', '', 'g')))
  WHERE transaction_id IS NOT NULL;

ALTER TABLE orders ALTER COLUMN token_number DROP NOT NULL;

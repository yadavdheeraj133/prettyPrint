BEGIN;

WITH target_shops AS (
    SELECT s.id, s.name
    FROM shops s
    WHERE (
        s.name ILIKE 'PrettyPrint Demo%'
        OR s.name ILIKE 'Demo %'
        OR s.name ILIKE '% demo shop%'
        OR s.name ILIKE '% test shop%'
    )
    AND NOT EXISTS (
        SELECT 1 FROM orders o WHERE o.shop_id = s.id
    )
),
deleted_price_lists AS (
    DELETE FROM price_lists
    WHERE shop_id IN (SELECT id FROM target_shops)
    RETURNING shop_id
)
DELETE FROM shops
WHERE id IN (SELECT id FROM target_shops)
RETURNING id, name;

SELECT s.id, s.name, COUNT(o.id) AS order_count
FROM shops s
JOIN orders o ON o.shop_id = s.id
WHERE (
    s.name ILIKE 'PrettyPrint Demo%'
    OR s.name ILIKE 'Demo %'
    OR s.name ILIKE '% demo shop%'
    OR s.name ILIKE '% test shop%'
)
GROUP BY s.id, s.name;

COMMIT;

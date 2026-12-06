INSERT INTO products (name, price_cents, stock)
SELECT 'product-' || g, (random() * 10000)::int, (random() * 100)::int
FROM generate_series(1, 200000) AS g;
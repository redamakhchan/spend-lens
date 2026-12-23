-- Trigram matching, for the index on invoice_lines.supplier_name (0004) that serves the supplier
-- "contains" filter. Ships with Postgres (contrib); drizzle-kit doesn't generate extensions.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

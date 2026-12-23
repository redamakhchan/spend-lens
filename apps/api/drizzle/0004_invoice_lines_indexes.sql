CREATE INDEX "invoice_lines_date_id_idx" ON "invoice_lines" USING btree ("date","id");--> statement-breakpoint
CREATE INDEX "invoice_lines_uncategorized_description_idx" ON "invoice_lines" USING btree ("description") WHERE "invoice_lines"."category" is null;--> statement-breakpoint
CREATE INDEX "invoice_lines_supplier_name_trgm_idx" ON "invoice_lines" USING gin ("supplier_name" gin_trgm_ops);
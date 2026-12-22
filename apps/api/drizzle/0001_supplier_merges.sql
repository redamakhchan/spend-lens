CREATE TABLE "supplier_merge_lines" (
	"merge_id" integer NOT NULL,
	"line_id" integer NOT NULL,
	"previous_name" text NOT NULL,
	CONSTRAINT "supplier_merge_lines_merge_id_line_id_pk" PRIMARY KEY("merge_id","line_id")
);
--> statement-breakpoint
CREATE TABLE "supplier_merges" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "supplier_merges_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"into_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "supplier_merge_lines" ADD CONSTRAINT "supplier_merge_lines_merge_id_supplier_merges_id_fk" FOREIGN KEY ("merge_id") REFERENCES "public"."supplier_merges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_merge_lines" ADD CONSTRAINT "supplier_merge_lines_line_id_invoice_lines_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."invoice_lines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "supplier_merge_lines_line_id_index" ON "supplier_merge_lines" USING btree ("line_id");
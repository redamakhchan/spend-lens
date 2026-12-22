CREATE TABLE "category_suggestions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "category_suggestions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"description" text NOT NULL,
	"category" text NOT NULL,
	"confidence" numeric(3, 2) NOT NULL,
	"source" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_suggestions_description_unique" UNIQUE("description"),
	CONSTRAINT "category_suggestions_confidence_check" CHECK ("category_suggestions"."confidence" between 0 and 1),
	CONSTRAINT "category_suggestions_source_check" CHECK ("category_suggestions"."source" in ('keywords', 'claude', 'openai')),
	CONSTRAINT "category_suggestions_status_check" CHECK ("category_suggestions"."status" in ('pending', 'accepted', 'rejected'))
);

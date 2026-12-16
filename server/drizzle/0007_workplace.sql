CREATE TABLE "work_updates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "work_remarks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"update_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_updates" ADD CONSTRAINT "work_updates_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_updates" ADD CONSTRAINT "work_updates_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_remarks" ADD CONSTRAINT "work_remarks_update_id_work_updates_id_fk" FOREIGN KEY ("update_id") REFERENCES "public"."work_updates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_remarks" ADD CONSTRAINT "work_remarks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_updates_project_idx" ON "work_updates" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "work_remarks_update_idx" ON "work_remarks" USING btree ("update_id","created_at");
--> statement-breakpoint
ALTER TABLE "work_updates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "work_remarks" ENABLE ROW LEVEL SECURITY;

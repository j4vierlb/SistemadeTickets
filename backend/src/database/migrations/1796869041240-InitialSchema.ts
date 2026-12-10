import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1796869041240 implements MigrationInterface {
  name = 'InitialSchema1796869041240';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "users" (
                "id" uuid NOT NULL DEFAULT gen_random_uuid(),
                "email" character varying(255) NOT NULL,
                "password_hash" character varying(255) NOT NULL,
                "full_name" character varying(120) NOT NULL,
                "role" character varying(20) NOT NULL DEFAULT 'USER',
                "is_active" boolean NOT NULL DEFAULT true,
                "failed_login_attempts" integer NOT NULL DEFAULT '0',
                "locked_until" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"),
                CONSTRAINT "chk_users_failed_attempts" CHECK ("failed_login_attempts" >= 0),
                CONSTRAINT "chk_users_email_lowercase" CHECK ("email" = lower("email")),
                CONSTRAINT "chk_users_role" CHECK ("role" IN ('USER', 'TECHNICIAN', 'ADMIN')),
                CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "refresh_tokens" (
                "id" uuid NOT NULL DEFAULT gen_random_uuid(),
                "user_id" uuid NOT NULL,
                "token_hash" character varying(64) NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "revoked_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_a7838d2ba25be1342091b6695f1" UNIQUE ("token_hash"),
                CONSTRAINT "PK_7d8bee0204106019488c4c50ffa" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_refresh_tokens_user_id" ON "refresh_tokens" ("user_id")
        `);
    await queryRunner.query(`
            CREATE TABLE "tickets" (
                "id" uuid NOT NULL DEFAULT gen_random_uuid(),
                "title" character varying(150) NOT NULL,
                "description" text NOT NULL,
                "category" character varying(20) NOT NULL,
                "priority" character varying(20) NOT NULL DEFAULT 'MEDIUM',
                "status" character varying(20) NOT NULL DEFAULT 'OPEN',
                "created_by" uuid NOT NULL,
                "assigned_to" uuid,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "resolved_at" TIMESTAMP WITH TIME ZONE,
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "chk_tickets_title_not_blank" CHECK (length(btrim("title")) > 0),
                CONSTRAINT "chk_tickets_status" CHECK (
                    "status" IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')
                ),
                CONSTRAINT "chk_tickets_priority" CHECK (
                    "priority" IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')
                ),
                CONSTRAINT "chk_tickets_category" CHECK (
                    "category" IN ('HARDWARE', 'SOFTWARE', 'NETWORK', 'ACCOUNTS')
                ),
                CONSTRAINT "PK_343bc942ae261cf7a1377f48fd0" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_tickets_category" ON "tickets" ("category")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_tickets_priority" ON "tickets" ("priority")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_tickets_status" ON "tickets" ("status")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_tickets_created_by" ON "tickets" ("created_by")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_tickets_assigned_to" ON "tickets" ("assigned_to")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_tickets_created_at" ON "tickets" ("created_at")
        `);
    await queryRunner.query(`
            CREATE TABLE "comments" (
                "id" uuid NOT NULL DEFAULT gen_random_uuid(),
                "ticket_id" uuid NOT NULL,
                "author_id" uuid NOT NULL,
                "body" text NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "chk_comments_body_not_blank" CHECK (length(btrim("body")) > 0),
                CONSTRAINT "PK_8bf68bc960f2b69e818bdb90dcb" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_comments_ticket" ON "comments" ("ticket_id", "created_at")
        `);
    await queryRunner.query(`
            CREATE TABLE "ticket_status_history" (
                "id" uuid NOT NULL DEFAULT gen_random_uuid(),
                "ticket_id" uuid NOT NULL,
                "from_status" character varying(20),
                "to_status" character varying(20) NOT NULL,
                "changed_by" uuid NOT NULL,
                "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "chk_history_to_status" CHECK (
                    "to_status" IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')
                ),
                CONSTRAINT "chk_history_from_status" CHECK (
                    "from_status" IS NULL
                    OR "from_status" IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')
                ),
                CONSTRAINT "PK_d989dae9e6078a6d4ce1aca63f7" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_ticket_status_history_ticket" ON "ticket_status_history" ("ticket_id", "changed_at")
        `);
    await queryRunner.query(`
            ALTER TABLE "refresh_tokens"
            ADD CONSTRAINT "FK_3ddc983c5f7bcf132fd8732c3f4" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "tickets"
            ADD CONSTRAINT "FK_8798a589dc4c71b6d0e8c2b9fc3" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "tickets"
            ADD CONSTRAINT "FK_47c3fba35bfcbb08e3445f57d6e" FOREIGN KEY ("assigned_to") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "comments"
            ADD CONSTRAINT "FK_be8180d9b44a05e449b85f5b773" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "comments"
            ADD CONSTRAINT "FK_e6d38899c31997c45d128a8973b" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "ticket_status_history"
            ADD CONSTRAINT "FK_52fa10cddeab4cf9d490c387a6c" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "ticket_status_history"
            ADD CONSTRAINT "FK_1b80e7fcc35d804f1a7492bfab2" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "ticket_status_history" DROP CONSTRAINT "FK_1b80e7fcc35d804f1a7492bfab2"
        `);
    await queryRunner.query(`
            ALTER TABLE "ticket_status_history" DROP CONSTRAINT "FK_52fa10cddeab4cf9d490c387a6c"
        `);
    await queryRunner.query(`
            ALTER TABLE "comments" DROP CONSTRAINT "FK_e6d38899c31997c45d128a8973b"
        `);
    await queryRunner.query(`
            ALTER TABLE "comments" DROP CONSTRAINT "FK_be8180d9b44a05e449b85f5b773"
        `);
    await queryRunner.query(`
            ALTER TABLE "tickets" DROP CONSTRAINT "FK_47c3fba35bfcbb08e3445f57d6e"
        `);
    await queryRunner.query(`
            ALTER TABLE "tickets" DROP CONSTRAINT "FK_8798a589dc4c71b6d0e8c2b9fc3"
        `);
    await queryRunner.query(`
            ALTER TABLE "refresh_tokens" DROP CONSTRAINT "FK_3ddc983c5f7bcf132fd8732c3f4"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_ticket_status_history_ticket"
        `);
    await queryRunner.query(`
            DROP TABLE "ticket_status_history"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_comments_ticket"
        `);
    await queryRunner.query(`
            DROP TABLE "comments"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_tickets_created_at"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_tickets_assigned_to"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_tickets_created_by"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_tickets_status"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_tickets_priority"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_tickets_category"
        `);
    await queryRunner.query(`
            DROP TABLE "tickets"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_refresh_tokens_user_id"
        `);
    await queryRunner.query(`
            DROP TABLE "refresh_tokens"
        `);
    await queryRunner.query(`
            DROP TABLE "users"
        `);
  }
}

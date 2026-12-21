import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddQuotaRequest1797856793887 implements MigrationInterface {
  name = 'AddQuotaRequest1797856793887';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "quota_request" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "type" varchar NOT NULL, "status" integer NOT NULL DEFAULT (1), "currentLimit" integer NOT NULL DEFAULT (0), "requestedLimit" integer NOT NULL, "approvedLimit" integer, "reason" varchar, "createdAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "updatedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "requestedById" integer, "modifiedById" integer, CONSTRAINT "FK_74fb4a85f673822522ac471fe3e" FOREIGN KEY ("requestedById") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT "FK_ee81fa7a4a7cafa9b7a503026e5" FOREIGN KEY ("modifiedById") REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE NO ACTION)`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_45055d7a8f8d2b8a554df9622d" ON "quota_request" ("status") `
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_74fb4a85f673822522ac471fe3" ON "quota_request" ("requestedById") `
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_74fb4a85f673822522ac471fe3"`);
    await queryRunner.query(`DROP INDEX "IDX_45055d7a8f8d2b8a554df9622d"`);
    await queryRunner.query(`DROP TABLE "quota_request"`);
  }
}

import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ticket_status_history is an audit trail: the application role may read and
 * append rows, but never modify or delete them.
 */
export class RestrictHistoryWrites1796869100000 implements MigrationInterface {
  name = 'RestrictHistoryWrites1796869100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const appUser = appRole();
    await queryRunner.query(
      `REVOKE UPDATE, DELETE ON "ticket_status_history" FROM "${appUser}"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const appUser = appRole();
    await queryRunner.query(
      `GRANT UPDATE, DELETE ON "ticket_status_history" TO "${appUser}"`,
    );
  }
}

/** Reads the app role name from the environment; validated because it is interpolated into SQL. */
function appRole(): string {
  const name = process.env.DB_APP_USER;
  if (!name || !/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new Error('DB_APP_USER is missing or is not a valid role name');
  }
  return name;
}

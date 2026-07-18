import { DatabaseSync } from "node:sqlite";

const databasePath = process.argv[2] ?? process.env.DB_PATH ?? "data/jwt-learning.db";
const database = new DatabaseSync(databasePath, { readOnly: true });

for (const table of ["users", "clients", "authorization_codes", "refresh_tokens", "used_assertions"]) {
  const rows = database.prepare(`SELECT * FROM ${table}`).all();
  console.log(`\n[${table}]`);
  console.table(rows);
}

database.close();

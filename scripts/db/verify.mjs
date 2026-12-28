// npm run db:verify - compares the local database with Neon. Both sides are only read.
import { assertSeesAllRows, databaseName, describeDatabase, majorVersion, readLocalUrl, readUrl, run, withClient, withDatabase } from "./common.mjs";

run(async () => {
  const localUrl = withDatabase(readLocalUrl("LOCAL_ADMIN_DATABASE_URL"), databaseName(readLocalUrl("LOCAL_DATABASE_URL")));
  const read = (url, name) =>
    withClient(url, { readOnly: true }, async (client) => {
      await assertSeesAllRows(client, name);
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      return { major: await majorVersion(client), sections: await describeDatabase(client) };
    });
  const [local, neon] = await Promise.all([
    read(localUrl, "LOCAL_ADMIN_DATABASE_URL"),
    read(readUrl("NEON_ADMIN_DATABASE_URL"), "NEON_ADMIN_DATABASE_URL"),
  ]);
  console.log(`PostgreSQL: local ${local.major}, Neon ${neon.major}\n`);

  let mismatches = 0;
  for (const [section, expected] of Object.entries(local.sections)) {
    const actual = neon.sections[section];
    const names = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort();
    const different = names.filter((name) => expected[name] !== actual[name]);
    mismatches += different.length;
    console.log(`${different.length ? "MISMATCH" : "OK      "} ${section}: ${Object.keys(expected).length} local, ${Object.keys(actual).length} Neon`);
    for (const name of different)
      console.log(`           ${name}\n             local: ${expected[name] ?? "(missing)"}\n             Neon:  ${actual[name] ?? "(missing)"}`);
  }
  const total = Object.values(local.sections["row counts"]).reduce((sum, value) => sum + Number(value), 0);
  console.log(`\nLocal rows in total: ${total}. ${mismatches ? `${mismatches} mismatches found.` : "Both databases match."}`);
  if (mismatches) process.exitCode = 1;
});

// Project CA (#618) tests: the release plans create CLUSTER-wide roles and their baseline fingerprint covers every role, so test files that create
// or inspect those roles take this advisory lock (one connection held for the file's lifetime) and run one after another.
import pg from 'pg'

export async function lockCluster(adminUrl) {
  const client = new pg.Client({ connectionString: adminUrl })
  await client.connect()
  await client.query("select pg_advisory_lock(hashtext('dpg-ca-cluster-roles'))")
  return client
}
export const unlockCluster = async (client) => { if (client) await client.end().catch(() => undefined) }

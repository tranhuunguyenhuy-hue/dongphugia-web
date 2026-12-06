const TEST_REF = 'uybumsnyqpwcidjxmfsv'
export const CA_TEST_READER_BINDING = 'CA_TEST_READ_DATABASE_URL'

/** Accept only a TEST direct host or its Supavisor session endpoint. */
export function testConnection(value) {
  const url = new URL(value)
  const user = decodeURIComponent(url.username)
  const suffix = `.${TEST_REF}`
  const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) && user.endsWith(suffix)
  const direct = url.hostname === `db.${TEST_REF}.supabase.co`
  const login = pooler ? user.slice(0, -suffix.length) : user
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !(direct || pooler)
    || !/^[a-z_][a-z0-9_]*$/.test(login) || /^(postgres|supabase_.*|service_role|anon|authenticated)$/.test(login)
    || url.pathname !== '/postgres' || !url.password || url.search || url.hash
    || !['', '5432'].includes(url.port)) {
    throw new Error('CA_TEST_CONNECTION_REJECTED')
  }
  return {
    login,
    config: {
      host: url.hostname, port: 5432, database: 'postgres', user, password: decodeURIComponent(url.password),
      ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 6000, query_timeout: 7000,
    },
  }
}


export const CA_TEST_READER_BINDING: 'CA_TEST_READ_DATABASE_URL'
export function testConnection(value: string): {
  login: string
  config: {
    host: string; port: number; database: string; user: string; password: string
    ssl: { rejectUnauthorized: true }; connectionTimeoutMillis: number; query_timeout: number
  }
}

export function localTestMongoPort(name = 'MEDIA_TEST_MONGO_PORT', fallback = 27017) {
  const value = process.env[name] ?? String(fallback);
  if (!/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535) throw new Error('Invalid loopback test database port');
  return Number(value);
}

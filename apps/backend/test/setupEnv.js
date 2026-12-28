// Loaded by jest before every test file (jest.config.js → setupFiles).
// Tests must not depend on a running Valkey: with the cache enabled, ioredis keeps
// reconnecting in the background and jest never exits. Override explicitly with
// CACHE_ENABLED=true when a test needs the real cache.
process.env.CACHE_ENABLED ??= "false";

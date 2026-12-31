export default {
    cache: {
        host: process.env.CACHE_HOST || "localhost",
        port: process.env.CACHE_PORT || 6379,
        ttl: 86400, // 24 hours in seconds
        // CACHE_ENABLED=false runs without Valkey (CI, dev container): no response
        // cache, and rate limiters fall back to in-process counters.
        enabled: process.env.CACHE_ENABLED !== "false",
        namespace: process.env.CACHE_NAMESPACE || process.env.NODE_ENV || "dev",
    },
};

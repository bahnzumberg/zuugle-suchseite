#!/usr/bin/env node
// Seeds the configured database with the API test fixture
// (test/fixtures/db/seed.sql.gz, built by scripts/build-test-fixture.mjs) and runs
// the same post-processing as `npm run import-data`, so the API sees a fully
// prepared DB. Destructive: truncates all data tables first.
//
// Usage (from apps/backend):  npm run test:seed-db
// Runs through tsx because it imports the sync.js steps from src/.
import { spawn } from "node:child_process";
import { createReadStream, readFileSync } from "node:fs";
import { createGunzip } from "node:zlib";
import path from "node:path";
import knex from "../src/knex";
import knexConfig from "../src/knexfile";
import {
    truncateAll,
    fixTourCoordinates,
    writeKPIs,
    populateCity2TourFlat,
    refreshSearchSuggestions,
    syncGPX,
} from "../src/jobs/sync.js";
import { checkImportDataAllowed } from "../src/utils/environmentGuard";
import logger from "../src/utils/logger";

const FIXTURE_DIR = path.resolve(__dirname, "../test/fixtures/db");

// GET /api/searchPhrases suggests from logged user searches, which the fixture
// doesn't export. These made-up searches stand in for them. search_time defaults
// to now, inside the endpoint's 12-month window.
const SEARCH_PHRASES = [
    { phrase: "Wienerwald", city_slug: "wien", country_code: "AT", menu_lang: "de" },
    { phrase: "Wienerwald", city_slug: "wien", country_code: "AT", menu_lang: "de" },
    { phrase: "wiener hausberge", city_slug: "wien", country_code: "AT", menu_lang: "de" },
    { phrase: "Schneeberg", city_slug: "wien", country_code: "AT", menu_lang: "de" },
    { phrase: "Nordkette", city_slug: "innsbruck", country_code: "AT", menu_lang: "de" },
    { phrase: "Wendelstein", city_slug: "muenchen", country_code: "DE", menu_lang: "de" },
];

// Date/timestamp columns the API compares against today. The fixture is shifted by
// (today - referenceDate) days so connections, the weather strip and availability
// history keep matching. (sync_state.weather_synced_at is left alone: only the
// overlay job reads it.)
const DATE_COLUMNS: Record<string, string[]> = {
    fahrplan: [
        "calendar_date",
        "connection_departure_datetime",
        "connection_arrival_datetime",
        "connection_lastregular_arrival_datetime",
        "return_departure_datetime",
        "return_arrival_datetime",
        "return_firstregular_departure_datetime",
    ],
    tour_weather_daily: ["weather_date"],
    tour_weather_1h: ["weather_date"],
    overlay_weather_daily: ["weather_date"],
    tour_history_12_months: ["cal_date"],
    tour_inactive: ["last_active"],
};

function loadFixture() {
    const env = (process.env.NODE_ENV || "development") as keyof typeof knexConfig;
    const conn = knexConfig[env].connection;
    const proc = spawn("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1"], {
        stdio: ["pipe", "inherit", "inherit"],
        env: {
            ...process.env,
            PGHOST: conn.host,
            PGPORT: String(conn.port),
            PGUSER: conn.user,
            PGPASSWORD: conn.password || "",
            PGDATABASE: conn.database,
        },
    });
    createReadStream(path.join(FIXTURE_DIR, "seed.sql.gz")).pipe(createGunzip()).pipe(proc.stdin);
    return new Promise<void>((resolve, reject) => {
        proc.on("error", reject);
        proc.on("close", (code) =>
            code === 0 ? resolve() : reject(new Error(`psql exited with code ${code}`)),
        );
    });
}

async function shiftDates(referenceDate: string) {
    const {
        rows: [{ days }],
    } = await knex.raw(`SELECT (current_date - ?::date) AS days`, [referenceDate]);
    logger.info(`Shifting fixture dates by ${days} day(s) (reference ${referenceDate})`);
    if (days === 0) return;
    // Dates are part of unique keys (e.g. tour_weather_daily_pk), and unique checks
    // run per row: shifting in place by one day collides with the neighbouring
    // day's row. Moving everything a century away first, then back, keeps every
    // intermediate state collision-free. For date columns, date + interval yields a
    // timestamp, which the assignment cast truncates back to a date.
    const FAR = 36500;
    for (const [table, cols] of Object.entries(DATE_COLUMNS)) {
        for (const offset of [days + FAR, -FAR]) {
            const sets = cols
                .map((c) => `"${c}" = "${c}" + make_interval(days => ${offset})`)
                .join(", ");
            await knex.raw(`UPDATE ${table} SET ${sets}`);
        }
    }
}

async function main() {
    if (!checkImportDataAllowed()) process.exit(1);

    const meta = JSON.parse(readFileSync(path.join(FIXTURE_DIR, "seed.meta.json"), "utf8"));

    logger.info("Applying migrations");
    await knex.migrate.latest();
    logger.info("Truncating data tables");
    await truncateAll();
    logger.info(`Loading fixture (${meta.tours} tours)`);
    await loadFixture();
    await shiftDates(meta.referenceDate);
    logger.info("Insert search phrases");
    await knex("logsearchphrase").insert(SEARCH_PHRASES);

    logger.info("Fix tour coordinates and stop selector");
    await fixTourCoordinates();
    logger.info("Write KPIs");
    await writeKPIs();
    logger.info("Populate city2tour_flat");
    await populateCity2TourFlat();
    logger.info("Refresh search suggestions");
    await refreshSearchSuggestions();
    // GET /api/tours/:id/gpx serves files from public/gpx, which `import-files`
    // normally writes; existing files are kept. The nightly 23:00–02:00 cutoff
    // would otherwise skip them for PRs pushed at night.
    logger.info("Write GPX files");
    process.env.IGNORE_TIME_CUTOFF = "true";
    await syncGPX();

    logger.info("Test database ready");
    await knex.destroy();
    process.exit(0);
}

main().catch((err) => {
    logger.error("Seeding test database failed:", err);
    process.exit(1);
});

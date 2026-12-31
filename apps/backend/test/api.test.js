import http from "node:http";
import { baseUrl, getHeaders, waitForServer } from "./testConfig.js";

/**
 * Issues a request with an arbitrary Host header, which fetch() forbids.
 * Only usable against a local server — hence the guards on its callers.
 */
const requestAsHost = (host, { method, path, body }) =>
    new Promise((resolve, reject) => {
        const url = new URL(baseUrl);
        const payload = body === undefined ? null : JSON.stringify(body);
        const req = http.request(
            {
                hostname: url.hostname,
                port: url.port,
                method,
                path,
                headers: {
                    ...getHeaders(),
                    Host: host,
                    ...(payload ? { "Content-Type": "application/json" } : {}),
                },
            },
            (res) => {
                let data = "";
                res.on("data", (chunk) => (data += chunk));
                res.on("end", () => {
                    try {
                        resolve({ status: res.statusCode, ...JSON.parse(data || "{}") });
                    } catch {
                        resolve({ status: res.statusCode });
                    }
                });
            },
        );
        req.on("error", reject);
        if (payload) req.write(payload);
        req.end();
    });

const TOURS_API_SEARCH_PARAMS = {
    domain: "www.zuugle.at",
    city: "wien",
    ranges: "true",
    limit: "10",
    currLanguage: "de",
    page: "1",
};
const TOURS_API_FILTER_BODY = {
    difficulties: [1, 3],
    languages: ["fr", "it", "sl"],
    maxAscent: 2800,
    maxDescent: 2300,
    maxDistance: 62,
    maxTransportDuration: 5.5,
    providers: ["bergsteigencom", "bergfexsi", "bergfexat"],
    ranges: ["Bayerischer Wald", "Berchtesgadener Alpen", "Böhmerwald"],
    summerSeason: false,
    types: [
        "Bike & Hike",
        "Klettern",
        "Klettersteig",
        "Langlaufen",
        "Rodeln",
        "Schneeschuh",
        "Skitour",
        "Wandern",
        "Weitwandern",
    ],
};

/** Today in Europe/Vienna as YYYY-MM-DD — the same idiom the frontend uses. */
const todayInVienna = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Vienna" });

const WEATHER_FORECAST_DAYS = 4;

/**
 * The weather strip contract: null, or exactly WEATHER_FORECAST_DAYS ascending
 * entries starting today. Individual entries may carry a null icon/score where
 * the weather import has no data for that day.
 */
function assertValidTourWeather(tour) {
    if (tour.weather === null || tour.weather === undefined) return;

    expect(Array.isArray(tour.weather)).toBe(true);
    expect(tour.weather).toHaveLength(WEATHER_FORECAST_DAYS);
    expect(tour.weather[0].date).toBe(todayInVienna());

    assertValidWeatherDays(tour.weather);
}

/** Shared by the card strip and the detail endpoint: ascending dates, icon 1..22, score 0..100. */
function assertValidWeatherDays(days) {
    let previousDate = null;
    for (const day of days) {
        expect(day.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        if (previousDate !== null) expect(day.date > previousDate).toBe(true);
        previousDate = day.date;

        if (day.icon !== null) {
            expect(Number.isInteger(day.icon)).toBe(true);
            expect(day.icon).toBeGreaterThanOrEqual(1);
            expect(day.icon).toBeLessThanOrEqual(22);
        }
        if (day.score !== null) {
            expect(typeof day.score).toBe("number");
            expect(day.score).toBeGreaterThanOrEqual(0);
            expect(day.score).toBeLessThanOrEqual(100);
        }
    }
}

const TOUR_WEATHER_HOUR_FIELDS = [
    "temp_high_c",
    "temp_low_c",
    "sunshine_h",
    "precipitation_mm",
    "wind_speed_kmh",
    "wind_direction_deg",
    "thunderstorm_pct",
    "freezing_level_m",
];

/**
 * The detail endpoint contract: [] or 1..WEATHER_FORECAST_DAYS days starting
 * today, each with local HH:MM sunrise/sunset and unique ascending local
 * hours 0..23.
 */
function assertValidTourWeatherDetail(days) {
    expect(Array.isArray(days)).toBe(true);
    if (days.length === 0) return;

    expect(days.length).toBeGreaterThanOrEqual(1);
    expect(days.length).toBeLessThanOrEqual(WEATHER_FORECAST_DAYS);
    expect(days[0].date).toBe(todayInVienna());
    assertValidWeatherDays(days);

    for (const day of days) {
        for (const time of [day.sunrise, day.sunset]) {
            if (time !== null) expect(time).toMatch(/^\d{2}:\d{2}$/);
        }

        expect(Array.isArray(day.hours)).toBe(true);
        let previousHour = -1;
        for (const hour of day.hours) {
            expect(Number.isInteger(hour.hour)).toBe(true);
            expect(hour.hour).toBeGreaterThan(previousHour);
            expect(hour.hour).toBeLessThanOrEqual(23);
            previousHour = hour.hour;

            if (hour.icon !== null) {
                expect(hour.icon).toBeGreaterThanOrEqual(1);
                expect(hour.icon).toBeLessThanOrEqual(22);
            }
            for (const field of TOUR_WEATHER_HOUR_FIELDS) {
                expect(hour[field] === null || typeof hour[field] === "number").toBe(true);
            }
        }
    }
}

function assertValidToursResponse({ response, data }) {
    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.tours).toBeDefined();
    expect(Array.isArray(data.tours)).toBe(true);

    // `total` comes from the cached tour-ID list, `tours` from the main search
    // query — so an empty page 1 alongside a non-zero total means that query
    // failed. Without this check a broken join (e.g. tour_weather_daily missing)
    // looks exactly like a search that legitimately matched nothing, and every
    // assertion below passes vacuously over an empty array. Page > 1 is exempt:
    // requesting a page past the end returns [] with the full total by design.
    if (Number(data.page) === 1 && data.total > 0) {
        expect(data.tours.length).toBeGreaterThan(0);
    }

    for (const tour of data.tours) {
        // The list path does not run prepareTourEntry, so nothing strips
        // hashed_url for it — it must never be selected in the first place.
        expect(tour.hashed_url).toBeUndefined();
        assertValidTourWeather(tour);
    }
}

describe("Zuugle API UAT Tests", () => {
    beforeAll(async () => {
        // Wait for server to be ready
        if (baseUrl.startsWith("http")) {
            await waitForServer(`${baseUrl}/api/cities?domain=www.zuugle.at`);
        }
    }, 130000);

    test("GET /api/cities returns 200 and list of cities", async () => {
        const url = `${baseUrl}/api/cities?domain=www.zuugle.at`;
        const response = await fetch(url, { headers: getHeaders() });
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.success).toBe(true);
        expect(Array.isArray(data.cities)).toBe(true);
        expect(data.cities.length).toBeGreaterThan(0);
    });

    test("POST /api/tours returns 200 and list of tours", async () => {
        const url = `${baseUrl}/api/tours?domain=www.zuugle.at&city=wien`;
        const response = await fetch(url, {
            method: "POST",
            headers: getHeaders(),
        });
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.success).toBe(true);
        expect(Array.isArray(data.tours)).toBe(true);
    });

    test("POST /api/tours returns 200 without city parameter (uses stop_selector)", async () => {
        // Test the scenario when no city is set - should use stop_selector='y' logic
        const url = `${baseUrl}/api/tours?domain=www.zuugle.at`;

        const response = await fetch(url, {
            method: "POST",
            headers: getHeaders(),
        });
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.success).toBe(true);
        expect(Array.isArray(data.tours)).toBe(true);
        // Should return at least some tours from the stop_selector='y' filter
        expect(data.tours.length).toBeGreaterThanOrEqual(0);
    });

    test("GET /api/tours/filter returns 200 and filter options", async () => {
        const url = `${baseUrl}/api/tours/filter?domain=www.zuugle.at&city=wien`;

        const response = await fetch(url, { headers: getHeaders() });

        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.success).toBe(true);
        expect(data.filter).toEqual(
            expect.objectContaining({
                types: expect.arrayContaining([expect.any(String)]),
                ranges: expect.arrayContaining([expect.any(String)]),
                providers: expect.arrayContaining([expect.any(String)]),
                languages: expect.arrayContaining([expect.any(String)]),
                countries: expect.arrayContaining([expect.any(String)]),
                isSingleDayTourPossible: expect.any(Boolean),
                isMultipleDayTourPossible: expect.any(Boolean),
                isSummerTourPossible: expect.any(Boolean),
                isWinterTourPossible: expect.any(Boolean),
                maxAscent: expect.any(Number),
                minAscent: expect.any(Number),
                maxDescent: expect.any(Number),
                minDescent: expect.any(Number),
                maxDistance: expect.any(Number),
                minDistance: expect.any(Number),
                isTraversePossible: expect.any(Boolean),
                minTransportDuration: expect.any(Number),
                maxTransportDuration: expect.any(Number),
            }),
        );
    });

    test("POST /api/tours returns a 4-day weather strip", async () => {
        /**
         * tour_weather_daily is filled by the external weather import and is
         * truncated by `npm run import-data`, so a local database legitimately
         * has no weather at all. Warn and skip rather than fail — this suite
         * also runs against environments where the import has not run yet.
         */
        const url = `${baseUrl}/api/tours?${new URLSearchParams(TOURS_API_SEARCH_PARAMS)}`;
        const response = await fetch(url, {
            method: "POST",
            headers: getHeaders(),
        });
        const data = await response.json();

        assertValidToursResponse({ response, data });

        const withWeather = data.tours.filter((tour) => Array.isArray(tour.weather));
        if (withWeather.length === 0) {
            console.warn("No tour on page 1 has weather data — skipping populated-path assertions");
            return;
        }

        const icons = withWeather.flatMap((tour) =>
            tour.weather.map((day) => day.icon).filter((icon) => icon !== null),
        );
        expect(icons.length).toBeGreaterThan(0);
    });

    test("GET /api/tours/:id/weather rejects invalid and unknown ids", async () => {
        for (const id of ["abc", "0", "2147483648"]) {
            const response = await fetch(`${baseUrl}/api/tours/${id}/weather`, {
                headers: getHeaders(),
            });
            expect(response.status).toBe(400);
        }
        const response = await fetch(`${baseUrl}/api/tours/2147483647/weather`, {
            headers: getHeaders(),
        });
        expect(response.status).toBe(404);
    });

    test("GET /api/tours/:id/weather returns the hourly forecast", async () => {
        /**
         * Like the strip test above: the weather import may not have run on
         * this environment, so a missing forecast warns instead of failing.
         */
        const searchUrl = `${baseUrl}/api/tours?${new URLSearchParams(TOURS_API_SEARCH_PARAMS)}`;
        const search = await (
            await fetch(searchUrl, { method: "POST", headers: getHeaders() })
        ).json();
        const tour = search.tours?.find((candidate) => Array.isArray(candidate.weather));
        if (!tour) {
            console.warn("No tour on page 1 has weather data — skipping /weather assertions");
            return;
        }

        const response = await fetch(`${baseUrl}/api/tours/${tour.id}/weather`, {
            headers: getHeaders(),
        });
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.success).toBe(true);
        assertValidTourWeatherDetail(data.days);

        // Same source table as the card strip, so the daily icons must agree
        // for the days the detail endpoint returned. The strip always has
        // WEATHER_FORECAST_DAYS entries, but the detail may have fewer (it
        // filters days with too few hourly slots).
        const detailDates = data.days.map((d) => d.date);
        const stripDaysForDates = tour.weather.filter((d) => detailDates.includes(d.date));
        expect(data.days.map((d) => d.icon)).toEqual(stripDaysForDates.map((d) => d.icon));
        expect(data.days.some((day) => day.hours.length > 0)).toBe(true);
    });

    test("POST /api/tours returns page 1 in a stable order", async () => {
        const url = `${baseUrl}/api/tours?${new URLSearchParams(TOURS_API_SEARCH_PARAMS)}`;
        const fetchIds = async () => {
            const response = await fetch(url, { method: "POST", headers: getHeaders() });
            const data = await response.json();
            assertValidToursResponse({ response, data });
            return data.tours.map((tour) => tour.id);
        };

        const first = await fetchIds();
        expect(first.length).toBeLessThanOrEqual(9);
        expect(await fetchIds()).toEqual(first);
    });

    test("POST /api/tours with ranges=true returns tours and ranges", async () => {
        /**
         * This test verifies that the /tours endpoint works correctly with ranges=true.
         *
         * WHAT THIS TESTS:
         * - The SQL query for ranges must have correct parameter bindings
         * - When a city is provided, the city parameter must be passed to knex.raw()
         *
         * COMMON FAILURE CAUSES:
         * - SQL error "there is no parameter $1": The range_sql query uses placeholders
         *   but knex.raw() is called without passing the binding values.
         *   Fix: Ensure knex.raw(range_sql, [city]) passes the city value.
         * - Location: src/routes/tours.js, around line 824 (range_result = await knex.raw())
         */
        const url = `${baseUrl}/api/tours?domain=www.zuugle.at&city=wien&ranges=true&limit=10&currLanguage=de`;
        const response = await fetch(url, {
            method: "POST",
            headers: getHeaders(),
        });

        // Check HTTP status first
        expect(response.status).toBe(200);

        const data = await response.json();

        // Basic success check
        expect(data.success).toBe(true);

        // Tours array must exist
        expect(Array.isArray(data.tours)).toBe(true);

        // Ranges array must exist when ranges=true is requested
        expect(data.ranges).toBeDefined();
        expect(Array.isArray(data.ranges)).toBe(true);
    });

    test("POST /api/tours with all common parameters returns 200", async () => {
        /**
         * This test covers the most common API call pattern from the frontend.
         *
         * WHAT THIS TESTS:
         * - Combined parameters work together without SQL errors
         * - Parameter binding is correct for all query parts
         *
         * COMMON FAILURE CAUSES:
         * - SQL parameter mismatch: Check that all SQL queries using placeholders
         *   receive the correct bindings in their knex.raw() calls.
         * - Location: src/routes/tours.js, the listWrapper function
         */
        const params = new URLSearchParams({
            domain: "www.zuugle.at",
            city: "wien",
            ranges: "true",
            limit: "10",
            currLanguage: "de",
            page: "1",
        });
        const url = `${baseUrl}/api/tours?${params.toString()}`;
        const response = await fetch(url, { method: "POST", headers: getHeaders() });

        expect(response.status).toBe(200);

        const data = await response.json();
        expect(data.success).toBe(true);
        expect(Array.isArray(data.tours)).toBe(true);
        expect(typeof data.total).toBe("number");
    });

    test("POST /api/tours with search and search_type", async () => {
        const params = new URLSearchParams({
            domain: "www.zuugle.at",
            city: "innsbruck",
            limit: "10",
            currLanguage: "de",
            page: "1",
            search: "Brandjochkreuz",
            search_type: "peak",
        });
        const url = `${baseUrl}/api/tours?${params.toString()}`;
        const response = await fetch(url, { method: "POST", headers: getHeaders() });

        expect(response.status).toBe(200);

        const data = await response.json();
        expect(data.success).toBe(true);
        expect(Array.isArray(data.tours)).toBe(true);
        expect(data.tours.length).toBeGreaterThan(0);
        expect(typeof data.total).toBe("number");
        expect(data.total).toBeGreaterThan(0);
        expect(data.total).toBeLessThan(20);
    });

    describe("POST api/tours with filter body", () => {
        test("should filter tours by countries", async () => {
            const params = new URLSearchParams(TOURS_API_SEARCH_PARAMS);
            const countries = ["Schweiz", "Deutschland"];
            const body = JSON.stringify({ filter: { ...TOURS_API_FILTER_BODY, countries } });
            const headers = {
                ...getHeaders(),
                "Content-Type": "application/json",
            };
            const url = `${baseUrl}/api/tours?${params.toString()}`;

            const response = await fetch(url, { method: "POST", body, headers });
            const data = await response.json();

            assertValidToursResponse({ response, data });
            data.tours.map((tour) => expect(countries).toContain(tour.country));
        });

        test("should work when filter contains empty array", async () => {
            const params = new URLSearchParams(TOURS_API_SEARCH_PARAMS);
            const body = JSON.stringify({
                filter: {
                    ...TOURS_API_FILTER_BODY,
                    countries: [],
                    providers: [],
                    languages: [],
                    difficulties: [],
                    ranges: [],
                    types: [],
                },
            });
            const headers = {
                ...getHeaders(),
                "Content-Type": "application/json",
            };
            const url = `${baseUrl}/api/tours?${params.toString()}`;

            const response = await fetch(url, { method: "POST", body, headers });
            const data = await response.json();

            assertValidToursResponse({ response, data });
        });
    });

    test("GET /api/tours/:id/:city returns 200 (or 404 if not found) with domain=zuugle.de", async () => {
        // Test specifically requested by user to catch regression in getWrapper
        const id = 33456;
        const city = "wien";
        const url = `${baseUrl}/api/tours/${id}/${city}?domain=zuugle.de`;

        const response = await fetch(url, { headers: getHeaders() });

        // Depending on whether the ID exists in the dev dump, we expect 200 or 404.
        // Crucially, we do NOT expect 500.
        expect([200, 404]).toContain(response.status);

        const data = await response.json();
        // If 200, structure must be correct
        if (response.status === 200) {
            expect(data.success).toBe(true);
            expect(data.tour).toBeDefined();
            expect(data.tour.id).toBe(id);
        } else {
            expect(data.success).toBe(false);
        }
    });

    test("GET /api/tours/:id/:city returns 200 (or 404 if not found) with domain=zuugle.at", async () => {
        // Same test but with production domain
        const id = 33456;
        const city = "wien";
        const url = `${baseUrl}/api/tours/${id}/${city}?domain=zuugle.at`;

        const response = await fetch(url, { headers: getHeaders() });
        expect([200, 404]).toContain(response.status);

        const data = await response.json();
        if (response.status === 200) {
            expect(data.success).toBe(true);
            expect(data.tour).toBeDefined();
        }
    });

    describe("GET /api/searchphrase", () => {
        test("returns 200 with valid search term", async () => {
            const url = `${baseUrl}/api/searchphrase?search=wilds&tld=AT`;
            const response = await fetch(url, { headers: getHeaders() });

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.items).toBeDefined();
            expect(Array.isArray(data.items)).toBe(true);
            expect(data.items.length).toBeGreaterThan(0);
        });

        test("returns 200 with city filter applied", async () => {
            const url = `${baseUrl}/api/searchphrase?search=schn&tld=AT&city=wien`;
            const response = await fetch(url, { headers: getHeaders() });

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(Array.isArray(data.items)).toBe(true);
            expect(data.items.length).toBeGreaterThan(0);
        });

        test("returns 200 with error message when search is empty string (not 400)", async () => {
            const url = `${baseUrl}/api/searchphrase?search=&tld=AT`;
            const response = await fetch(url, { headers: getHeaders() });

            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.error).toBe("no search term");
        });

        test("returns 400 when search parameter is missing", async () => {
            const url = `${baseUrl}/api/searchphrase?tld=AT`;
            const response = await fetch(url, { headers: getHeaders() });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.success).toBe(false);
            expect(data.error).toBeDefined();
        });

        test("does not error when tld parameter is omitted (defaults to AT)", async () => {
            const urlWithTld = `${baseUrl}/api/searchphrase?search=Berg&tld=AT`;
            const urlWithoutTld = `${baseUrl}/api/searchphrase?search=Berg`;

            const [responseWith, responseWithout] = await Promise.all([
                fetch(urlWithTld, { headers: getHeaders() }),
                fetch(urlWithoutTld, { headers: getHeaders() }),
            ]);

            expect(responseWith.status).toBe(200);
            expect(responseWithout.status).toBe(200);

            const dataWith = await responseWith.json();
            const dataWithout = await responseWithout.json();

            expect(dataWith.success).toBe(true);
            expect(dataWithout.success).toBe(true);
            // Both should return the same items since the default tld is AT
            expect(dataWithout.items).toEqual(dataWith.items);
        });
    });
});

// ─── User Lists API ───────────────────────────────────────────────
describe("User Lists API", () => {
    // Collect keys created during this test run so we can verify them;
    // there is no delete-list endpoint yet, but the data is harmless.
    const createdKeys = [];

    beforeAll(async () => {
        if (baseUrl.startsWith("http")) {
            await waitForServer(`${baseUrl}/api/cities?domain=www.zuugle.at`);
        }
    }, 130000);

    test("POST /api/lists creates a list with default name", async () => {
        const response = await fetch(`${baseUrl}/api/lists`, {
            method: "POST",
            headers: { ...getHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({}),
        });
        expect(response.status).toBe(201);
        const data = await response.json();
        expect(data.success).toBe(true);
        expect(data.key).toBeDefined();
        expect(data.key.length).toBeGreaterThanOrEqual(40);
        expect(data.name).toBe("Meine Favoriten");
        createdKeys.push(data.key);
    });

    test("POST /api/lists with custom name stores it", async () => {
        const response = await fetch(`${baseUrl}/api/lists`, {
            method: "POST",
            headers: { ...getHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({
                name: "Sommertouren 2026",
                language: "de",
            }),
        });
        expect(response.status).toBe(201);
        const data = await response.json();
        expect(data.name).toBe("Sommertouren 2026");
        createdKeys.push(data.key);
    });

    test("POST /api/lists with language=en uses English default name", async () => {
        const response = await fetch(`${baseUrl}/api/lists`, {
            method: "POST",
            headers: { ...getHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({ language: "en" }),
        });
        expect(response.status).toBe(201);
        const data = await response.json();
        expect(data.name).toBe("My Favourites");
        createdKeys.push(data.key);
    });

    test("GET /api/lists/:key returns the list with empty tours", async () => {
        const key = createdKeys[0];
        const response = await fetch(`${baseUrl}/api/lists/${key}`, {
            headers: getHeaders(),
        });
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.success).toBe(true);
        expect(data.list.key).toBe(key);
        expect(data.list.name).toBe("Meine Favoriten");
        expect(data.tours).toEqual([]);
        expect(data.total).toBe(0);
    });

    test("GET /api/lists/:invalidkey returns 404", async () => {
        const response = await fetch(`${baseUrl}/api/lists/this-key-does-not-exist`, {
            headers: getHeaders(),
        });
        expect(response.status).toBe(404);
    });

    test("POST /api/lists/:key/tours with invalid tour_id returns 404", async () => {
        const key = createdKeys[0];
        const response = await fetch(`${baseUrl}/api/lists/${key}/tours`, {
            method: "POST",
            headers: { ...getHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({ tour_id: 999999999 }),
        });
        expect(response.status).toBe(404);
    });

    test("POST /api/lists/:key/tours with missing tour_id returns 400", async () => {
        const key = createdKeys[0];
        const response = await fetch(`${baseUrl}/api/lists/${key}/tours`, {
            method: "POST",
            headers: { ...getHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({}),
        });
        expect(response.status).toBe(400);
    });

    // Find a valid tour ID dynamically from the search results
    let validTourId;
    test("find a valid tour ID from search", async () => {
        const response = await fetch(`${baseUrl}/api/tours?domain=www.zuugle.at&city=wien`, {
            method: "POST",
            headers: getHeaders(),
        });
        const data = await response.json();
        expect(data.tours.length).toBeGreaterThan(0);
        validTourId = data.tours[0].id;
    });

    test("POST /api/lists/:key/tours adds a valid tour", async () => {
        const key = createdKeys[0];
        const response = await fetch(`${baseUrl}/api/lists/${key}/tours`, {
            method: "POST",
            headers: { ...getHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({ tour_id: validTourId }),
        });
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.success).toBe(true);
    });

    test("POST /api/lists/:key/tours duplicate is idempotent", async () => {
        const key = createdKeys[0];
        const response = await fetch(`${baseUrl}/api/lists/${key}/tours`, {
            method: "POST",
            headers: { ...getHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({ tour_id: validTourId }),
        });
        expect(response.status).toBe(200);
    });

    test("GET /api/lists/:key returns the tour with search-equivalent fields", async () => {
        const key = createdKeys[0];
        const response = await fetch(`${baseUrl}/api/lists/${key}`, {
            headers: getHeaders(),
        });
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.total).toBeGreaterThanOrEqual(1);
        const tour = data.tours[0];
        // Verify search-equivalent fields are present
        expect(tour.id).toBeDefined();
        expect(tour.title).toBeDefined();
        expect(tour.provider).toBeDefined();
        expect(tour.url).toBeDefined();
        // Verify list-specific field
        expect(tour.added_at).toBeDefined();
    });

    test("DELETE /api/lists/:key/tours/:tourId removes the tour", async () => {
        const key = createdKeys[0];
        const response = await fetch(`${baseUrl}/api/lists/${key}/tours/${validTourId}`, {
            method: "DELETE",
            headers: getHeaders(),
        });
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.success).toBe(true);
    });

    test("GET /api/lists/:key after removal returns empty tours", async () => {
        const key = createdKeys[0];
        const response = await fetch(`${baseUrl}/api/lists/${key}`, {
            headers: getHeaders(),
        });
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.total).toBe(0);
    });

    test("DELETE /api/lists/:key/tours/:tourId for missing tour returns 404", async () => {
        const key = createdKeys[0];
        const response = await fetch(`${baseUrl}/api/lists/${key}/tours/999999999`, {
            method: "DELETE",
            headers: getHeaders(),
        });
        expect(response.status).toBe(404);
    });
});

// ─── Favourites device sync (#882) ────────────────────────────────
describe("User Lists sync", () => {
    const json = { "Content-Type": "application/json" };

    const createList = async () => {
        const response = await fetch(`${baseUrl}/api/lists`, {
            method: "POST",
            headers: { ...getHeaders(), ...json },
            body: JSON.stringify({}),
        });
        return (await response.json()).key;
    };

    const issueCode = async (key) => {
        const response = await fetch(`${baseUrl}/api/lists/${key}/pairing-code`, {
            method: "POST",
            headers: { ...getHeaders(), ...json },
        });
        return { status: response.status, ...(await response.json()) };
    };

    const pair = async (code, key) => {
        const response = await fetch(`${baseUrl}/api/lists/pair`, {
            method: "POST",
            headers: { ...getHeaders(), ...json },
            body: JSON.stringify({ code, key }),
        });
        return { status: response.status, ...(await response.json()) };
    };

    const getList = async (key) => {
        const response = await fetch(`${baseUrl}/api/lists/${key}`, { headers: getHeaders() });
        return { status: response.status, ...(await response.json()) };
    };

    const addTour = async (key, tourId) => {
        const response = await fetch(`${baseUrl}/api/lists/${key}/tours`, {
            method: "POST",
            headers: { ...getHeaders(), ...json },
            body: JSON.stringify({ tour_id: tourId }),
        });
        return { status: response.status, ...(await response.json()) };
    };

    // Two real tour IDs, so the merged lists have distinguishable contents.
    let tourA;
    let tourB;

    beforeAll(async () => {
        if (baseUrl.startsWith("http")) {
            await waitForServer(`${baseUrl}/api/cities?domain=www.zuugle.at`);
        }
        const response = await fetch(`${baseUrl}/api/tours?domain=www.zuugle.at&city=wien`, {
            method: "POST",
            headers: getHeaders(),
        });
        const data = await response.json();
        tourA = data.tours[0].id;
        tourB = data.tours[1].id;
    }, 130000);

    test("POST /api/lists/:key/pairing-code issues a typeable code", async () => {
        const key = await createList();
        const result = await issueCode(key);

        expect(result.status).toBe(201);
        expect(result.success).toBe(true);
        expect(result.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
        expect(new Date(result.expires_at).getTime()).toBeGreaterThan(Date.now());
    });

    test("POST /api/lists/:key/pairing-code for an unknown key returns 404", async () => {
        const result = await issueCode("this-key-does-not-exist");
        expect(result.status).toBe(404);
    });

    test("issuing a new code retires the previous one", async () => {
        const key = await createList();
        const first = await issueCode(key);
        await issueCode(key);

        const result = await pair(first.code, await createList());
        expect(result.status).toBe(404);
    });

    test("pairing merges the union into the code-issuing list", async () => {
        const keyB = await createList(); // shows the code, survives
        const keyA = await createList(); // enters the code, migrates
        await addTour(keyB, tourA);
        await addTour(keyA, tourB);

        const { code } = await issueCode(keyB);
        const result = await pair(code, keyA);

        expect(result.status).toBe(200);
        expect(result.success).toBe(true);
        // The device that showed the code keeps its key.
        expect(result.key).toBe(keyB);
        // One tour crossed in each direction.
        expect(result.received).toBe(1);
        expect(result.sent).toBe(1);
        expect(result.total).toBe(2);

        const merged = await getList(keyB);
        expect(merged.tours.map((t) => t.id).sort()).toEqual([tourA, tourB].sort());
    });

    // The counts are reported to the device that entered the code, so they have
    // to be stated from its side — not from the surviving list's.
    test("an empty list entering a code receives that list's tours", async () => {
        const keyB = await createList();
        const keyA = await createList(); // enters the code, has nothing
        await addTour(keyB, tourA);
        await addTour(keyB, tourB);

        const { code } = await issueCode(keyB);
        const result = await pair(code, keyA);

        expect(result.received).toBe(2);
        expect(result.sent).toBe(0);
        expect(result.total).toBe(2);
    });

    test("entering a code with nothing on the other side sends, receives none", async () => {
        const keyB = await createList(); // shows the code, has nothing
        const keyA = await createList();
        await addTour(keyA, tourA);

        const { code } = await issueCode(keyB);
        const result = await pair(code, keyA);

        expect(result.received).toBe(0);
        expect(result.sent).toBe(1);
        expect(result.total).toBe(1);
    });

    test("the absorbed key is tombstoned, not broken", async () => {
        const keyB = await createList();
        const keyA = await createList();
        await addTour(keyA, tourA);

        const { code } = await issueCode(keyB);
        await pair(code, keyA);

        // A device still holding the absorbed key is redirected rather than 404ed.
        const stale = await getList(keyA);
        expect(stale.status).toBe(200);
        expect(stale.moved_to).toBe(keyB);
        expect(stale.list.key).toBe(keyB);
        expect(stale.tours.map((t) => t.id)).toEqual([tourA]);
    });

    test("writes against a tombstoned key land on the surviving list", async () => {
        const keyB = await createList();
        const keyA = await createList();

        const { code } = await issueCode(keyB);
        await pair(code, keyA);

        const added = await addTour(keyA, tourB);
        expect(added.status).toBe(200);
        expect(added.moved_to).toBe(keyB);

        const survivor = await getList(keyB);
        expect(survivor.tours.map((t) => t.id)).toEqual([tourB]);
    });

    test("a third pairing does not strand the devices already sharing a list", async () => {
        // A and B share keyB; then A pairs into C. B must still find its way.
        const keyB = await createList();
        const keyA = await createList();
        const first = await issueCode(keyB);
        await pair(first.code, keyA);

        const keyC = await createList();
        await addTour(keyC, tourA);
        const second = await issueCode(keyC);
        const result = await pair(second.code, keyB);
        expect(result.key).toBe(keyC);

        // B never acted and still holds keyB — one hop behind the chain head.
        const stranded = await getList(keyB);
        expect(stranded.status).toBe(200);
        expect(stranded.moved_to).toBe(keyC);

        // A holds the key it adopted first. The B→C merge repoints A directly
        // at C too (chains are flattened at merge time), not through B.
        const older = await getList(keyA);
        expect(older.status).toBe(200);
        expect(older.moved_to).toBe(keyC);
    });

    test("a tour in both lists keeps the earlier added_at", async () => {
        const keyB = await createList();
        const keyA = await createList();

        await addTour(keyA, tourA); // earlier
        const before = await getList(keyA);
        const earliest = before.tours[0].added_at;

        await new Promise((r) => setTimeout(r, 1100));
        await addTour(keyB, tourA); // later

        const { code } = await issueCode(keyB);
        await pair(code, keyA);

        const merged = await getList(keyB);
        expect(merged.total).toBe(1);
        expect(new Date(merged.tours[0].added_at).getTime()).toBe(new Date(earliest).getTime());
    });

    test("pairing a list with itself is a no-op", async () => {
        const key = await createList();
        await addTour(key, tourA);

        const { code } = await issueCode(key);
        const result = await pair(code, key);

        expect(result.status).toBe(200);
        expect(result.key).toBe(key);
        expect(result.received).toBe(0);
        expect(result.sent).toBe(0);

        const list = await getList(key);
        expect(list.tours.map((t) => t.id)).toEqual([tourA]);
    });

    test("pairing without a list of one's own just adopts the key", async () => {
        const keyB = await createList();
        await addTour(keyB, tourA);

        const { code } = await issueCode(keyB);
        const result = await pair(code, null);

        expect(result.status).toBe(200);
        expect(result.key).toBe(keyB);
        expect(result.received).toBe(1);
        expect(result.sent).toBe(0);
        expect(result.total).toBe(1);
    });

    test("a code cannot be used twice", async () => {
        const keyB = await createList();
        const { code } = await issueCode(keyB);

        expect((await pair(code, await createList())).status).toBe(200);
        expect((await pair(code, await createList())).status).toBe(404);
    });

    test("unknown and malformed codes are indistinguishable", async () => {
        const key = await createList();
        const unknown = await pair("ZZZZZZZZ", key);
        const malformed = await pair("nope", key);
        const empty = await pair("", key);

        expect(unknown.status).toBe(404);
        expect(malformed.status).toBe(404);
        expect(empty.status).toBe(404);
        // Same body, so the endpoint can't be used to probe which codes exist.
        expect(unknown.message).toBe(malformed.message);
        expect(malformed.message).toBe(empty.message);
    });

    test("codes are read case-insensitively and ignore the display separator", async () => {
        const keyB = await createList();
        const { code } = await issueCode(keyB);
        const typed = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();

        const result = await pair(typed, await createList());
        expect(result.status).toBe(200);
        expect(result.key).toBe(keyB);
    });

    // Spoofing Host needs the raw http client, so this only runs locally.
    // Against a deployed host the TLD is fixed by the domain under test.
    const localOnly = baseUrl.startsWith("http://localhost") ? test : test.skip;

    localOnly("lists on different Zuugle domains refuse to pair", async () => {
        const german = await requestAsHost("www.zuugle.de", {
            method: "POST",
            path: "/api/lists",
            body: {},
        });
        expect(german.key).toBeDefined();

        const { code } = await issueCode(german.key);
        // ...entered on an Austrian device.
        const result = await pair(code, await createList());

        expect(result.status).toBe(409);
        expect(result.success).toBe(false);
    });

    test("two devices pairing into each other at once converge on one list", async () => {
        const keyA = await createList();
        const keyB = await createList();
        await addTour(keyA, tourA);
        await addTour(keyB, tourB);

        const codeA = (await issueCode(keyA)).code;
        const codeB = (await issueCode(keyB)).code;

        const [first, second] = await Promise.all([pair(codeB, keyA), pair(codeA, keyB)]);

        expect(first.status).toBe(200);
        expect(second.status).toBe(200);
        // Whichever won, both callers are told the same surviving key...
        expect(first.key).toBe(second.key);

        // ...and both original keys resolve to it with the full union.
        const viaA = await getList(keyA);
        const viaB = await getList(keyB);
        expect(viaA.list.key).toBe(viaB.list.key);
        expect(viaA.tours.map((t) => t.id).sort()).toEqual([tourA, tourB].sort());
    });
});

// ─── Tour detail, filter and metadata endpoints ───────────────────
// These pick a real tour from a search instead of a fixed id, so they hold against
// both the seeded PR database and the live environments after deploy.
describe("Tour detail, filter and metadata endpoints", () => {
    const json = { "Content-Type": "application/json" };

    const getJson = async (path) => {
        const response = await fetch(`${baseUrl}${path}`, { headers: getHeaders() });
        return { status: response.status, ...(await response.json()) };
    };

    let tour; // first search result reachable from wien

    beforeAll(async () => {
        if (baseUrl.startsWith("http")) {
            await waitForServer(`${baseUrl}/api/cities?domain=www.zuugle.at`);
        }
        const response = await fetch(`${baseUrl}/api/tours?domain=www.zuugle.at&city=wien`, {
            method: "POST",
            headers: getHeaders(),
        });
        tour = (await response.json()).tours?.[0];
        if (!tour) throw new Error(`No tour found for wien (HTTP ${response.status})`);
    }, 130000);

    describe("GET /api/tours/:id/:city", () => {
        test("returns the tour with detail fields", async () => {
            const data = await getJson(`/api/tours/${tour.id}/wien?domain=www.zuugle.at`);
            expect(data.status).toBe(200);
            expect(data.success).toBe(true);
            expect(data.tour).toEqual(
                expect.objectContaining({
                    id: tour.id,
                    title: expect.any(String),
                    provider: expect.any(String),
                    provider_name: expect.any(String),
                    gpx_file: expect.stringMatching(/^\/gpx\/\d+\/\d+\.gpx$/),
                    min_connection_duration: expect.any(Number),
                    canonical: expect.any(Array),
                    start_stop_lat: expect.any(Number),
                    start_stop_lon: expect.any(Number),
                }),
            );
        });
    });

    describe("POST /api/tours/filter", () => {
        // The frontend uses POST with { filter } in the body; GET is deprecated.
        test("narrows the filter options to the filtered tours", async () => {
            const response = await fetch(
                `${baseUrl}/api/tours/filter?domain=www.zuugle.at&city=wien`,
                {
                    method: "POST",
                    headers: { ...getHeaders(), ...json },
                    body: JSON.stringify({ filter: { types: ["Wandern"] } }),
                },
            );
            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data.success).toBe(true);
            expect(data.filter.types).toEqual(["Wandern"]);
            expect(data.filter.providers.length).toBeGreaterThan(0);
            expect(data.filter.maxAscent).toBeGreaterThanOrEqual(data.filter.minAscent);
            expect(Array.isArray(data.providers)).toBe(true);
        });

        test("returns the empty filter shape when nothing matches", async () => {
            const response = await fetch(
                `${baseUrl}/api/tours/filter?domain=www.zuugle.at&city=wien`,
                {
                    method: "POST",
                    headers: { ...getHeaders(), ...json },
                    body: JSON.stringify({ filter: { types: ["NoSuchType"] } }),
                },
            );
            expect(response.status).toBe(200);
            const data = await response.json();
            expect(data).toEqual({
                success: true,
                filter: expect.objectContaining({ types: [], providers: [], maxAscent: 0 }),
                providers: [],
            });
        });
    });

    describe("GET /api/tours/total", () => {
        test("returns KPI totals, with a city count when a city is given", async () => {
            const data = await getJson("/api/tours/total?domain=www.zuugle.at&city=wien");
            expect(data.status).toBe(200);
            expect(data.success).toBe(true);
            expect(data.total_tours).toBeGreaterThan(0);
            expect(data.tours_city).toBeGreaterThan(0);
            expect(data.tours_city).toBeLessThanOrEqual(data.total_tours);
            expect(data.tours_country).toBeGreaterThan(0);
            expect(data.total_cities).toBeGreaterThan(0);
            expect(data.total_provider).toBeGreaterThan(0);
        });

        test("returns tours_city 0 without a city", async () => {
            const data = await getJson("/api/tours/total?domain=www.zuugle.at");
            expect(data.status).toBe(200);
            expect(data.tours_city).toBe(0);
            expect(data.total_tours).toBeGreaterThan(0);
        });
    });

    describe("GET /api/tours/provider/:provider", () => {
        test("returns the GPX download permission of a known provider", async () => {
            const data = await getJson(`/api/tours/provider/${tour.provider}`);
            expect(data.status).toBe(200);
            expect(data.success).toBe(true);
            expect(["y", "n"]).toContain(data.allow_gpx_download);
        });

        test("returns 404 for an unknown provider", async () => {
            const data = await getJson("/api/tours/provider/no-such-provider");
            expect(data.status).toBe(404);
            expect(data.success).toBe(false);
        });
    });

    describe("GET /api/tours/:id/gpx", () => {
        test("returns the tour's GPX track", async () => {
            const response = await fetch(`${baseUrl}/api/tours/${tour.id}/gpx`, {
                headers: getHeaders(),
            });
            expect(response.status).toBe(200);
            expect(response.headers.get("content-type")).toContain("application/gpx+xml");
            const body = await response.text();
            expect(body).toMatch(/^<\?xml/);
            expect(body).toContain("<trkpt");
        });

        test("rejects a non-numeric id with 400", async () => {
            const data = await getJson("/api/tours/abc/gpx");
            expect(data.status).toBe(400);
            expect(data.success).toBe(false);
        });
    });

    describe("GET /api/cities", () => {
        test("filters by search term", async () => {
            const data = await getJson("/api/cities?domain=www.zuugle.at&search=Wi");
            expect(data.status).toBe(200);
            expect(data.cities.length).toBeGreaterThan(0);
            for (const city of data.cities) {
                expect(city).toEqual({ value: expect.any(String), label: expect.any(String) });
                expect(city.label.toLowerCase()).toContain("wi");
            }
        });

        test("returns only the domain's country", async () => {
            const at = await getJson("/api/cities?domain=www.zuugle.at&all=true");
            const de = await getJson("/api/cities?domain=www.zuugle.de&all=true");
            expect(at.cities.map((c) => c.value)).toContain("wien");
            expect(de.cities.map((c) => c.value)).not.toContain("wien");
        });
    });

    describe("GET /api/city", () => {
        test("returns the city with coordinates", async () => {
            const data = await getJson("/api/city?city_slug=wien");
            expect(data.status).toBe(200);
            expect(data.city).toEqual({
                city_slug: "wien",
                city_name: "Wien",
                lat: expect.any(Number),
                lon: expect.any(Number),
            });
        });

        test("returns 400 without city_slug and 404 for an unknown city", async () => {
            expect((await getJson("/api/city")).status).toBe(400);
            expect((await getJson("/api/city?city_slug=no-such-city")).status).toBe(404);
        });
    });

    describe("GET /api/cities2tour", () => {
        test("lists the country's cities with reachability for the tour", async () => {
            const data = await getJson(`/api/cities2tour?domain=www.zuugle.at&id=${tour.id}`);
            expect(data.status).toBe(200);
            expect(data.success).toBe(true);
            for (const city of data.cities) {
                expect(city).toEqual({
                    city_slug: expect.any(String),
                    city_name: expect.any(String),
                    reachable: expect.any(Number),
                });
                expect([0, 1]).toContain(city.reachable);
            }
            // The tour came from a wien search, so wien must be reachable.
            expect(data.cities.find((c) => c.city_slug === "wien")?.reachable).toBe(1);
        });

        test("returns 400 without an id", async () => {
            const data = await getJson("/api/cities2tour?domain=www.zuugle.at");
            expect(data.status).toBe(400);
            expect(data.success).toBe(false);
        });
    });

    describe("GET /api/searchPhrases", () => {
        // The seeded PR database has made-up searches for this (SEARCH_PHRASES in
        // scripts/seed-test-db.ts); live environments have real ones.
        test("returns logged searches starting with the search term", async () => {
            const data = await getJson("/api/searchPhrases?search=wien&tld=AT");
            expect(data.status).toBe(200);
            expect(data.success).toBe(true);
            expect(data.items.length).toBeGreaterThan(0);
            for (const item of data.items) {
                expect(item).toEqual({ suggestion: expect.any(String) });
                expect(item.suggestion.trim().toLowerCase()).toMatch(/^wien/);
            }
        });

        test("validates the search term", async () => {
            expect((await getJson("/api/searchPhrases")).status).toBe(400);
            expect((await getJson(`/api/searchPhrases?search=${"a".repeat(129)}`)).status).toBe(
                400,
            );
            const empty = await getJson("/api/searchPhrases?search=");
            expect(empty.status).toBe(200);
            expect(empty.error).toBe("no search term");
        });
    });

    describe("GET /api/seo/tour/:id/:city", () => {
        test("returns an OpenGraph HTML page for the tour", async () => {
            const response = await fetch(`${baseUrl}/api/seo/tour/${tour.id}/wien`, {
                headers: getHeaders(),
            });
            expect(response.status).toBe(200);
            expect(response.headers.get("content-type")).toContain("text/html");
            const html = await response.text();
            expect(html).toContain('<meta property="og:title"');
            expect(html).toContain(`/tour/${tour.id}/wien`);
            expect(html).toContain('"@type": "TouristTrip"');
        });

        test("returns 400 for an invalid id and 404 for an unknown tour", async () => {
            const invalid = await fetch(`${baseUrl}/api/seo/tour/abc`, { headers: getHeaders() });
            expect(invalid.status).toBe(400);
            const unknown = await fetch(`${baseUrl}/api/seo/tour/2147483647`, {
                headers: getHeaders(),
            });
            expect(unknown.status).toBe(404);
        });
    });
});

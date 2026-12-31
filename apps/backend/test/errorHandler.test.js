// Every DB call fails, so routes without their own try/catch exercise the
// shared error handler. Error text must never reach the client.
jest.mock("../src/knex", () => {
    const fail = () => {
        throw new Error("simulated DB failure: password=hunter2");
    };
    const knex = jest.fn(fail);
    knex.raw = jest.fn(fail);
    knex.transaction = jest.fn(fail);
    return { __esModule: true, default: knex };
});
jest.mock("../src/utils/logger", () => ({
    __esModule: true,
    default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import http from "node:http";
import express from "express";
import cors from "cors";
import { getZuugleCors, hostMiddleware } from "../src/utils/zuugleCors";
import errorHandler from "../src/middlewares/errorHandler";
import logger from "../src/utils/logger";
import cities, { cityRouter, cities2tourRouter } from "../src/routes/cities";
import searchPhrases from "../src/routes/searchPhrases";
import tours from "../src/routes/tours";
import lists from "../src/routes/lists";

const buildApp = () => {
    const app = express();
    app.use(express.json({ limit: "1kb" }));
    app.get("/sync-throw", () => {
        throw new Error("sync boom");
    });
    app.get("/async-reject", async () => {
        throw new Error("async boom");
    });
    app.get("/client-error", () => {
        const err = new Error("Nope, bad input");
        err.status = 422;
        err.expose = true;
        throw err;
    });
    app.post("/echo", (req, res) => res.json(req.body));
    app.use("/api/cities", cities);
    app.use("/api/city", cityRouter);
    app.use("/api/cities2tour", cities2tourRouter);
    app.use("/api/searchPhrases", searchPhrases);
    app.use("/api/tours", tours);
    app.use("/api/lists", lists);
    app.get("/guarded", cors(getZuugleCors()), hostMiddleware, (req, res) =>
        res.json({ ok: true }),
    );
    app.use(errorHandler);
    return app;
};

let server;
let base;

beforeAll(async () => {
    server = buildApp().listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

beforeEach(() => jest.clearAllMocks());

const get = async (path, init) => {
    const res = await fetch(base + path, init);
    const text = await res.text();
    return { status: res.status, contentType: res.headers.get("content-type"), text };
};

const expectGeneric500 = ({ status, contentType, text }) => {
    expect(status).toBe(500);
    expect(contentType).toMatch(/application\/json/);
    expect(JSON.parse(text)).toEqual({ success: false, message: "Internal Server Error" });
    expect(text).not.toMatch(/boom|hunter2|at .*\.(js|ts):\d+/);
    expect(logger.error).toHaveBeenCalledTimes(1);
};

describe("errorHandler middleware", () => {
    test("turns a synchronous throw into a generic JSON 500", async () => {
        expectGeneric500(await get("/sync-throw"));
    });

    test("turns a rejected promise into a generic JSON 500", async () => {
        expectGeneric500(await get("/async-reject"));
    });

    test("keeps status and exposed message of client errors without logging", async () => {
        const res = await get("/client-error");
        expect(res.status).toBe(422);
        expect(JSON.parse(res.text)).toEqual({ success: false, message: "Nope, bad input" });
        expect(logger.error).not.toHaveBeenCalled();
    });

    test("answers malformed JSON bodies with a JSON 400", async () => {
        const res = await get("/echo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{not json",
        });
        expect(res.status).toBe(400);
        expect(JSON.parse(res.text).success).toBe(false);
    });

    test("answers oversized bodies with a JSON 413", async () => {
        const res = await get("/echo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ x: "a".repeat(2048) }),
        });
        expect(res.status).toBe(413);
        expect(JSON.parse(res.text).success).toBe(false);
    });
});

describe("routes without their own try/catch", () => {
    test.each([
        "/api/cities?domain=www.zuugle.at",
        "/api/cities?domain=www.zuugle.at&all=true",
        "/api/city?city_slug=wien",
        "/api/cities2tour?domain=www.zuugle.at&id=1",
        "/api/searchPhrases?search=wien",
    ])("GET %s returns a generic JSON 500 on DB failure", async (path) => {
        expectGeneric500(await get(path));
    });
});

describe("routes relying on the shared handler instead of a local catch", () => {
    const json = (method, body) => ({
        method,
        headers: { "Content-Type": "application/json", Host: "www.zuugle.at" },
        body: body === undefined ? undefined : JSON.stringify(body),
    });

    // Rows as objects: with positional args, rows without a body would make
    // Jest treat the callback's third parameter as a `done` callback.
    test.each([
        { method: "GET", path: "/api/tours/1/wien?domain=www.zuugle.at" },
        { method: "GET", path: "/api/tours/1/weather" },
        { method: "POST", path: "/api/lists/pair", body: { code: "ABCD2345", key: "somekey" } },
        { method: "POST", path: "/api/lists", body: { language: "de" } },
        { method: "POST", path: "/api/lists/somekey/pairing-code" },
        { method: "GET", path: "/api/lists/somekey" },
        { method: "POST", path: "/api/lists/somekey/tours", body: { tour_id: 1 } },
        { method: "DELETE", path: "/api/lists/somekey/tours/1" },
    ])("$method $path returns a generic JSON 500 on DB failure", async ({ method, path, body }) => {
        expectGeneric500(await get(path, json(method, body)));
    });
});

describe("host and CORS rejections", () => {
    // fetch() can't set Host, so use http.request.
    const request = (headers) =>
        new Promise((resolve, reject) => {
            const req = http.request(`${base}/guarded`, { headers }, (res) => {
                let text = "";
                res.on("data", (chunk) => (text += chunk));
                res.on("end", () => resolve({ status: res.statusCode, text }));
            });
            req.on("error", reject);
            req.end();
        });

    test("allowed host and origin pass", async () => {
        const res = await request({ Host: "www.zuugle.at", Origin: "https://www.zuugle.at" });
        expect(res.status).toBe(200);
    });

    test.each([
        { name: "unknown host", headers: { Host: "evil.example" } },
        { name: "Postman", headers: { Host: "www.zuugle.at", "User-Agent": "PostmanRuntime/7" } },
        {
            name: "unknown origin",
            headers: { Host: "www.zuugle.at", Origin: "https://evil.example" },
        },
    ])("$name gets a JSON 403 without an error log", async ({ headers }) => {
        const res = await request(headers);
        expect(res.status).toBe(403);
        expect(JSON.parse(res.text)).toEqual({ success: false, message: "Forbidden" });
        expect(logger.error).not.toHaveBeenCalled();
    });
});

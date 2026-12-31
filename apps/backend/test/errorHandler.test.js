// Every DB call fails, so routes without their own try/catch exercise the
// shared error handler.
jest.mock("../src/knex", () => {
    const fail = () => {
        throw new Error("simulated DB failure: password=hunter2");
    };
    const knex = jest.fn(fail);
    knex.raw = jest.fn(fail);
    return { __esModule: true, default: knex };
});
jest.mock("../src/utils/logger", () => ({
    __esModule: true,
    default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import express from "express";
import errorHandler from "../src/middlewares/errorHandler";
import logger from "../src/utils/logger";
import cities, { cityRouter, cities2tourRouter } from "../src/routes/cities";
import searchPhrases from "../src/routes/searchPhrases";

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

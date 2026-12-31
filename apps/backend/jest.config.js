module.exports = {
    testEnvironment: "node",
    setupFiles: ["<rootDir>/test/setupEnv.js"],
    transform: {
        "^.+\\.(js|ts)$": ["ts-jest", { diagnostics: false, tsconfig: "tsconfig.build.json" }],
    },
};

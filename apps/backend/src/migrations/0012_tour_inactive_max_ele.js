/**
 * 0012_tour_inactive_max_ele
 *
 * Adds `max_ele` (highest point in metres) to `tour_inactive`, matching the
 * column on `tour`. The SEO / OpenGraph route (`routes/seo.ts`) selects
 * `tour_inactive.max_ele` when a tour is no longer active; without the column
 * that query fails for every ID that isn't in `tour`.
 *
 * Nullable without a default: the external ETL that fills `tour_inactive`
 * doesn't write it yet, and the OpenGraph description omits the highest point
 * when the value is NULL.
 */

exports.up = async function (knex) {
    await knex.raw(`
ALTER TABLE tour_inactive ADD COLUMN IF NOT EXISTS max_ele INT;
    `);
};

exports.down = async function (knex) {
    await knex.raw(`
ALTER TABLE tour_inactive DROP COLUMN IF EXISTS max_ele;
    `);
};

/**
 * 0011_tour_history_12_months
 *
 * Adds the `public.tour_history_12_months` table and its supporting indexes
 * to store 12-month tour availability history by `hashed_url` and `cal_date`.
 */

exports.up = async function (knex) {
    await knex.raw(`
CREATE TABLE IF NOT EXISTS public.tour_history_12_months (
    tour_id         INTEGER       NOT NULL,
    hashed_url      VARCHAR(100)  NOT NULL,
    cal_date        DATE          NOT NULL,
    available       VARCHAR(1)    NOT NULL,
    data_source     VARCHAR(10)   NOT NULL,
    prob_available  NUMERIC(5,4),
    CONSTRAINT pk_tour_history_12_months PRIMARY KEY (hashed_url, cal_date)
);

CREATE INDEX IF NOT EXISTS idx_tour_history_12_months_tour_id_date
    ON public.tour_history_12_months (tour_id, cal_date);

CREATE INDEX IF NOT EXISTS idx_tour_history_12_months_cal_date
    ON public.tour_history_12_months (cal_date);
    `);
};

exports.down = async function (knex) {
    await knex.raw(`
DROP TABLE IF EXISTS public.tour_history_12_months;
    `);
};

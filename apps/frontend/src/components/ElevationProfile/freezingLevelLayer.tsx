import Box from "@mui/material/Box";
import AcUnitIcon from "@mui/icons-material/AcUnit";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { weatherDayLabelParts } from "../../models/tourWeather";
import { numberLocale } from "../../utils/globals";
import {
  FREEZING_BAND_HOURS,
  FREEZING_LINE_HOUR,
  freezingPlacement,
  type FreezingLevelDay,
} from "../../utils/freezingLevel";
import {
  FREEZING_LEVEL_COLOR,
  freezingLevelTint,
} from "../Weather/weatherStyles";
import type { ProfileChartContext, ProfileLayer } from "./ElevationProfile";

const BAND_FILL = freezingLevelTint(14);
const DASH = "6 4";
const AXIS_TEXT = "#5d6b86";
/** Keeps labels clear of the start and end pins on the plot edges. */
const EDGE_INSET = 22;

/** MUI's `AcUnit` path, the weather table's freezing-level icon; drawn as a path inside the chart's SVG. */
const SNOWFLAKE_PATH =
  "M22 11h-4.17l3.24-3.24-1.41-1.42L15 11h-2V9l4.66-4.66-1.42-1.41L13 6.17V2h-2v4.17L7.76 2.93 6.34 4.34 11 9v2H9L4.34 6.34 2.93 7.76 6.17 11H2v2h4.17l-3.24 3.24 1.41 1.42L9 13h2v2l-4.66 4.66 1.42 1.41L11 17.83V22h2v-4.17l3.24 3.24 1.42-1.41L13 15v-2h2l4.66 4.66 1.41-1.42L17.83 13H22z";
/** Same size as the icon in the weather table. */
const MARK_ICON = 18;
const MARK_R = 10;

/** The snowflake on a white disc, centred on (cx, cy). */
function SnowflakeMark({
  cx,
  cy,
  r = MARK_R,
  size = MARK_ICON,
}: {
  cx: number;
  cy: number;
  r?: number;
  size?: number;
}) {
  return (
    <g aria-hidden>
      <circle cx={cx} cy={cy} r={r} fill="#fff" />
      <path
        d={SNOWFLAKE_PATH}
        fill={FREEZING_LEVEL_COLOR}
        transform={`translate(${cx - size / 2} ${cy - size / 2}) scale(${size / 24})`}
      />
    </g>
  );
}

/**
 * The forecast 0 °C level as a profile layer: dashed line at 12 Uhr and band
 * for 8–17 Uhr, both behind the terrain like a cloud layer, so the part of the
 * tour above the 0 °C level stands out. A snowflake marks the line; the legend
 * names it. No numbers: one value per tour is too coarse for them.
 */
export function useFreezingLevelLayer(
  level: FreezingLevelDay | null,
): ProfileLayer | null {
  const { t } = useTranslation();

  return useMemo(() => {
    if (!level) return null;

    /**
     * Left or right end of the plot for a mark of `width` px at height `cy`:
     * clear of the peak label first, then the end with the lower terrain.
     */
    const placeMark = (
      { x, y, plot, profile, compact }: ProfileChartContext,
      cy: number,
      width: number,
    ) => {
      const peak = profile.samples[profile.peakIndex];
      const peakX = Math.min(
        Math.max(x(peak.d), plot.left + 30),
        plot.right - 30,
      );
      const peakHalf = 36;
      const nearPeakLabel = Math.abs(cy - (y(peak.ele) - 13)) < 16;
      // On mobile the elevation labels sit inside the plot on the left.
      const left = plot.left + (compact ? 56 : EDGE_INSET);
      const right = plot.right - EDGE_INSET;

      const candidates = [
        { from: right - width, to: right },
        { from: left, to: left + width },
      ].map(({ from, to }) => {
        const hitsPeak =
          nearPeakLabel && from < peakX + peakHalf && to > peakX - peakHalf;
        const terrain = Math.max(
          ...profile.samples
            .filter((s) => x(s.d) >= from && x(s.d) <= to)
            .map((s) => s.ele),
        );
        return { from, to, hitsPeak, terrain };
      });
      candidates.sort(
        (a, b) =>
          Number(a.hitsPeak) - Number(b.hitsPeak) || a.terrain - b.terrain,
      );
      return candidates[0];
    };

    return {
      id: "freezing-level",
      back: ({ y, plot }) => {
        const top = Math.max(y(level.band.max), plot.top);
        const bottom = Math.min(y(level.band.min), plot.bottom);
        const inRange = freezingPlacement(level.line, y.domain()) === "in";
        return (
          <g>
            {bottom > top && (
              <rect
                x={plot.left}
                y={top}
                width={plot.right - plot.left}
                height={bottom - top}
                fill={BAND_FILL}
              />
            )}
            {inRange && (
              <line
                x1={plot.left}
                x2={plot.right}
                y1={y(level.line)}
                y2={y(level.line)}
                stroke={FREEZING_LEVEL_COLOR}
                strokeWidth={1.5}
                strokeDasharray={DASH}
              />
            )}
          </g>
        );
      },
      front: (ctx) => {
        const { y, plot, profile } = ctx;
        const placement = freezingPlacement(level.line, y.domain());

        if (placement === "in") {
          const cy = y(level.line);
          const mark = placeMark(ctx, cy, MARK_R * 2);
          return <SnowflakeMark cx={mark.from + MARK_R} cy={cy} />;
        }

        // Off the chart: the mark at the edge, with an arrow and a short note.
        const above = placement === "above";
        const text = `${above ? "↑" : "↓"} ${t(
          above
            ? "details.freezing_level.above"
            : "details.freezing_level.below",
        )}`;
        const width = MARK_R * 2 + 6 + text.length * 7.2;
        let cy = above ? plot.top + MARK_R + 2 : plot.bottom - MARK_R - 3;
        let mark = placeMark(ctx, cy, width);
        if (mark.hitsPeak) {
          cy = y(profile.samples[profile.peakIndex].ele) + 20;
          mark = placeMark(ctx, cy, width);
        }
        return (
          <g>
            <SnowflakeMark cx={mark.from + MARK_R} cy={cy} />
            <text
              x={mark.from + MARK_R * 2 + 6}
              y={cy + 4}
              fontSize={12}
              fontWeight={700}
              fill={FREEZING_LEVEL_COLOR}
              stroke="#fff"
              strokeWidth={3}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {text}
            </text>
          </g>
        );
      },
      tooltipRows: (sample) => (
        <Box sx={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <AcUnitIcon
            aria-hidden
            sx={{ fontSize: 15, color: FREEZING_LEVEL_COLOR }}
          />
          {t(
            sample.ele > level.line
              ? "details.freezing_level.point_above"
              : "details.freezing_level.point_below",
          )}
        </Box>
      ),
    };
  }, [level, t]);
}

/** A slice of the chart: band, line and snowflake, on the plot's white. */
function LegendSwatch() {
  return (
    <svg width={44} height={20} aria-hidden style={{ flex: "none" }}>
      <rect
        x={0.5}
        y={0.5}
        width={43}
        height={19}
        rx={3}
        fill="#fff"
        stroke="rgba(37, 73, 128, 0.25)"
      />
      <rect x={1} y={5} width={42} height={10} fill={BAND_FILL} />
      <line
        x1={1}
        x2={43}
        y1={10}
        y2={10}
        stroke={FREEZING_LEVEL_COLOR}
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      <SnowflakeMark cx={33} cy={10} r={7} size={12} />
    </svg>
  );
}

/** Key and source for the 0 °C layer, below the chart. */
export function FreezingLevelLegend({ date }: { date: string }) {
  const { t, i18n } = useTranslation();
  const day = weatherDayLabelParts(date, t, numberLocale(i18n.language));
  const [from, to] = FREEZING_BAND_HOURS;
  return (
    <Box
      sx={{
        mt: "12px",
        mx: "2px",
        display: "grid",
        gridTemplateColumns: "auto 1fr",
        columnGap: "10px",
        rowGap: "2px",
        alignItems: "center",
      }}
    >
      <LegendSwatch />
      <Box sx={{ fontSize: 14, color: "var(--bzb-bahnblau)" }}>
        {day.date
          ? t("details.freezing_level.legend_line", {
              day: `${day.weekday} ${day.date}`,
              hour: FREEZING_LINE_HOUR,
            })
          : t("details.freezing_level.legend_line_today", {
              hour: FREEZING_LINE_HOUR,
            })}
      </Box>
      <Box
        sx={{ gridColumn: 2, fontSize: 12, lineHeight: 1.4, color: AXIS_TEXT }}
      >
        {t("details.freezing_level.legend_note", { from, to })}
      </Box>
    </Box>
  );
}

import fileDownload from "js-file-download";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Snackbar from "@mui/material/Snackbar";
import Typography from "@mui/material/Typography";
import DownloadIcon from "@mui/icons-material/Download";
import SearchOffIcon from "@mui/icons-material/SearchOff";
import DirectionsTransitIcon from "@mui/icons-material/DirectionsTransit";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useHead } from "@unhead/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useParams } from "react-router";

import DomainMenu from "../components/DomainMenu";
import Footer from "../components/Footer/Footer";
import InteractiveMap from "../components/InteractiveMap";
import Itinerary from "../components/Itinerary/Itinerary";
import TourWeatherPanel from "../components/Weather/TourWeatherPanel";
import TourDetailProperties from "../components/TourDetailProperties";
import ElevationProfile from "../components/ElevationProfile/ElevationProfile";
import {
  FreezingLevelLegend,
  useFreezingLevelLayer,
} from "../components/ElevationProfile/freezingLevelLayer";
import { freezingLevelForDay } from "../utils/freezingLevel";
import {
  buildElevationProfile,
  type ProfileSample,
} from "../utils/elevationProfile";
import { get_currLanguage, parseFileName } from "../utils/globals";
import { absoluteAssetUrl, assetUrl } from "../utils/assetUrl";
import { fetchAsset } from "../utils/fetchAsset";
import {
  useGetCitiesQuery,
  useGetGPXQuery,
  useGetProviderGpxOkQuery,
  useGetTourQuery,
  useGetTourWeatherQuery,
  useLazyGetToursQuery,
} from "../features/apiSlice";
import { getStoredTourDate, setStoredTourDate } from "../utils/tourDateStorage";
import { useStickyTop } from "../hooks/useStickyTop";
import TourCard from "../components/TourCard";
import FavoriteButton from "../components/Favorites/FavoriteButton";
import MobileQuickNav, {
  type QuickNavSection,
} from "../components/MobileQuickNav";
import DirectionsTransitRoundedIcon from "@mui/icons-material/DirectionsTransitRounded";
import MapOutlinedIcon from "@mui/icons-material/MapOutlined";
import WbSunnyRoundedIcon from "@mui/icons-material/WbSunnyRounded";
import TerrainRoundedIcon from "@mui/icons-material/TerrainRounded";

/** Sections the mobile quick-nav scrolls to on the tour detail page. */
const DETAIL_SECTIONS: QuickNavSection[] = [
  {
    id: "fahrplan",
    selector: ".tour-fahrplan-panel",
    icon: <DirectionsTransitRoundedIcon sx={{ fontSize: 26 }} />,
    label: "Fahrplan",
  },
  {
    id: "wetter",
    selector: ".tour-weather-panel",
    icon: <WbSunnyRoundedIcon sx={{ fontSize: 26 }} />,
    label: "Wetter",
  },
  {
    id: "karte",
    selector: ".tour-detail-map-container",
    icon: <MapOutlinedIcon sx={{ fontSize: 26 }} />,
    label: "Karte",
  },
  {
    id: "hoehenprofil",
    selector: ".tour-elevation-panel",
    icon: <TerrainRoundedIcon sx={{ fontSize: 26 }} />,
    label: "Höhenprofil",
  },
];

import { useAppDispatch } from "../hooks";
import { citySlugUpdated, cityUpdated } from "../features/searchSlice";
import { useSelector } from "react-redux";
import { RootState } from "../";
import { CustomIcon } from "../icons/CustomIcon";

/**
 * Whether the search tab that opened this one is still around. Tour cards open
 * this page with `target="_blank"`, so the search tab is our `window.opener`.
 */
function hasOpenSearchTab(): boolean {
  try {
    return !!window.opener && !window.opener.closed;
  } catch {
    // Cross-origin opener: accessing `.closed` throws.
    return false;
  }
}

export default function DetailReworked() {
  const { cityOne } = useParams();
  const { idOne } = useParams();

  // Hovered stop coordinates from the connection timeline
  const [hoveredStop, setHoveredStop] = useState<{
    lat: number;
    lon: number;
  } | null>(null);

  // "YYYY-MM-DD" chosen in the connection search or weather; persisted in localStorage
  const [activityDate, setActivityDate] = useState<string>(() => {
    const stored = getStoredTourDate();
    if (stored) return stored;
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toLocaleDateString("sv-SE", { timeZone: "Europe/Vienna" });
  });

  const { data: tour, isLoading: isTourLoading } = useGetTourQuery({
    id: idOne || "",
    city: cityOne,
  });

  const { data: weatherDays = [] } = useGetTourWeatherQuery(idOne || "", {
    skip: !idOne,
  });

  // Resolve which date the weather panel and map should show given an activityDate
  const resolveWeatherDate = useCallback(
    (targetDate: string, days: Array<{ date: string }>) => {
      if (days.length === 0) return targetDate;
      const exists = days.some((d) => d.date === targetDate);
      if (exists) return targetDate;
      const latest = days[days.length - 1].date;
      if (targetDate > latest) return latest;
      if (targetDate < days[0].date) return days[0].date;
      return targetDate;
    },
    [],
  );

  // The day the weather panel and the map show.
  const [weatherDate, setWeatherDate] = useState(activityDate);

  // Sync weatherDate whenever activityDate or weatherDays change
  useEffect(() => {
    if (weatherDays.length > 0) {
      setWeatherDate(resolveWeatherDate(activityDate, weatherDays));
    }
  }, [activityDate, weatherDays, resolveWeatherDate]);

  // Called when date changes in Diana Widget
  const handleDianaDateChange = useCallback(
    (newDate: string) => {
      setActivityDate(newDate);
      setStoredTourDate(newDate);
      if (weatherDays.length > 0) {
        setWeatherDate(resolveWeatherDate(newDate, weatherDays));
      }
    },
    [weatherDays, resolveWeatherDate],
  );

  // Called when a day is clicked in Wetterbox or Wetterkarte:
  // Jumps on both weather boxes and Diana widget as well.
  const handleWeatherDateSelect = useCallback((newDate: string) => {
    setWeatherDate(newDate);
    setActivityDate(newDate);
    setStoredTourDate(newDate);
  }, []);

  // Whether the last GPX download attempt failed
  const [gpxDownloadFailed, setGpxDownloadFailed] = useState(false);

  const { i18n } = useTranslation();

  // SVG365 availability: one SVG per tour showing 365-day reachability.
  // These files are generated daily on an external server and copied to the
  // production origin at www.zuugle.at.  There are tens of thousands of them
  // (several GB in total), so they cannot be bundled with the frontend or
  // distributed to dev/UAT environments.  Every environment fetches them from
  // the CDN, which pulls from the production origin.
  const [svgMarkup, setSvgMarkup] = useState<string | null>(null);
  const [svgExists, setSvgExists] = useState(false);
  useEffect(() => {
    if (!idOne) return;
    // Only fetch SVG when a tour exists (valid_tour >= 0)
    if (!tour) return;
    const suffix = idOne.slice(-2).padStart(2, "0");
    const url = `https://cdn.zuugle.at/svg365/${suffix}/${idOne}.svg`;
    fetch(url, { redirect: "follow" })
      .then((r) => {
        if (!r.ok) throw new Error("not found");
        // The CDN redirects missing files to a default.webp fallback.
        // fetch() follows 301s transparently and still returns 200, so
        // we must detect this to avoid injecting binary image data as HTML.
        if (r.redirected) throw new Error("redirected to fallback");
        const ct = r.headers.get("content-type") ?? "";
        if (!ct.includes("svg")) throw new Error("not SVG content");
        return r.text();
      })
      .then((text) => {
        // Final sanity-check: the body must be actual SVG markup.
        const trimmed = text.trimStart();
        if (!trimmed.startsWith("<svg") && !trimmed.startsWith("<?xml")) {
          throw new Error("response is not SVG markup");
        }
        setSvgMarkup(text);
        setSvgExists(true);
      })
      .catch(() => {
        setSvgMarkup(null);
        setSvgExists(false);
      });
  }, [idOne, tour]);

  const dispatch = useAppDispatch();
  const { data: allCities = [], isSuccess: areCitiesLoaded } =
    useGetCitiesQuery();
  const city = useSelector((state: RootState) => state.search.city);

  const { data: providerPermit } = useGetProviderGpxOkQuery(
    tour?.provider ?? "",
    { skip: !tour?.provider },
  );

  const { data: track, isLoading: isGpxLoading } = useGetGPXQuery(
    tour?.gpx_file ?? "",
    { skip: !tour?.gpx_file },
  );

  const [setRightColumn, rightColumnTop] = useStickyTop(72);
  const elevationProfile = useMemo(() => buildElevationProfile(track), [track]);
  const [profileHover, setProfileHover] = useState<ProfileSample | null>(null);

  // The tour day, not `weatherDate`: that falls back to the nearest forecast
  // day, and the line must not show another day than the one planned.
  const freezingLevel = useMemo(
    () => freezingLevelForDay(weatherDays.find((d) => d.date === activityDate)),
    [weatherDays, activityDate],
  );
  const freezingLayer = useFreezingLevelLayer(freezingLevel);
  const profileLayers = useMemo(
    () => (freezingLayer ? [freezingLayer] : []),
    [freezingLayer],
  );

  const [
    triggerLoadTours,
    { data: suggestedTours, isFetching: isSuggestionsLoading },
  ] = useLazyGetToursQuery();

  // Sync route param → Redux (URL is source of truth on this page)
  useEffect(() => {
    if (!areCitiesLoaded) return;
    const resolved =
      cityOne && cityOne !== "no-city"
        ? (allCities.find((c) => c.value === cityOne) ?? null)
        : null;
    dispatch(cityUpdated(resolved));
    dispatch(citySlugUpdated(resolved?.value ?? null));
  }, [allCities, areCitiesLoaded, cityOne, dispatch]);

  const providerUrl = () => {
    let url = tour?.url;
    // Bedingung für die spezielle URL-Konstruktion
    if (tour?.provider === "bahnzumberg" && city) {
      url += "ab-" + city.value + "/";
    }
    return url;
  };

  // Translation-related
  const { t } = useTranslation();

  const navigate = useNavigate();

  const goToSearchPage = (options?: { replace?: boolean }) => {
    const langParam = get_currLanguage(i18n);
    const params = new URLSearchParams();
    params.set("lang", langParam);
    if (city) params.set("city", city.value);
    navigate(`/search?${params}`, options);
  };

  const handleCloseTab = (options?: { replace?: boolean }) => {
    // Did the user arrive from our own site (e.g. search results), and is a
    // search page still open right now (it may have been closed since)?
    // If so, close this tab — the search page is still there behind it.
    // Otherwise (WhatsApp, direct URL, search tab closed, …) navigate to
    // /search in this tab instead of stranding the user.
    const cameFromOwnSite =
      document.referrer &&
      new URL(document.referrer).hostname === window.location.hostname;

    if (cameFromOwnSite && hasOpenSearchTab()) {
      window.close();
    }
    // window.close() may be ignored by the browser; always fall through
    if (!window.closed) {
      if (cameFromOwnSite && !hasOpenSearchTab() && window.history.length > 1) {
        navigate(-1);
      } else {
        goToSearchPage(options);
      }
    }
  };

  // When opened in a new tab via target="_blank" with opener (desktop),
  // this tab opens with an empty history, so Back would close it without
  // firing popstate. Push a sentinel entry so Back intercepts and closes the tab.
  // In the same tab (e.g. on mobile), we rely on native browser history so Back
  // returns to the previous search results.
  useEffect(() => {
    if (!hasOpenSearchTab()) return;
    window.history.pushState(null, "", window.location.href);
    const handlePopState = () => handleCloseTab({ replace: true });
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [city, i18n, navigate]);

  const LoadingSpinner = () => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100vh",
      }}
    >
      <CircularProgress size={50} />
    </div>
  );

  useEffect(() => {
    if (!isTourLoading && !tour) {
      triggerLoadTours({
        limit: 3,
        city: cityOne && cityOne !== "no-city" ? cityOne : "",
        currLanguage: get_currLanguage(i18n) || undefined,
      });
    }
  }, [isTourLoading, tour, cityOne, triggerLoadTours]);

  useEffect(() => {
    // @ts-expect-error matomo
    const _mtm = (window._mtm = window._mtm || []);
    if (tour) {
      _mtm.push({ provider: tour.provider_name });
      _mtm.push({ range: tour.range });
      _mtm.push({ pagetitel: tour.title });
    }
  }, [tour]);

  const downloadButtonsDisabled = () => {
    return !tour || !tour.gpx_file;
  };

  async function downloadGpx() {
    if (!tour?.id || !tour?.gpx_file) {
      return;
    }
    try {
      const res = await fetchAsset(tour.gpx_file);
      if (!res.ok) {
        throw new Error(`GPX download failed with status ${res.status}`);
      }
      const gpxData = await res.text();
      fileDownload(
        gpxData,
        parseFileName(tour.title, "zuugle_", ".gpx"),
        "application/gpx+xml",
      );
    } catch {
      setGpxDownloadFailed(true);
    }
  }

  const actionButtonPart = (
    <Box className="tour-detail-action-btns-container">
      <>
        {providerPermit && (
          <Button
            variant="contained"
            startIcon={
              isGpxLoading ? (
                <CircularProgress size={16} sx={{ color: "#fff" }} />
              ) : (
                <DownloadIcon />
              )
            }
            disabled={downloadButtonsDisabled() || isGpxLoading}
            onClick={() => downloadGpx()}
            sx={{
              bgcolor: "var(--bzb-akelei)",
              color: "#fff",
              fontWeight: 600,
              fontSize: "14px",
              borderRadius: "10px",
              textTransform: "none",
              px: "16px",
              whiteSpace: "nowrap",
              "&:hover": { bgcolor: "#5a1d61" },
              "&.Mui-disabled": { bgcolor: "#ccc", color: "#888" },
            }}
          >
            {t("main.gpx_download")}
          </Button>
        )}

        {!!downloadButtonsDisabled() && (
          <div style={{ marginTop: "10px" }}>
            <span
              style={{ fontSize: "12px", color: "#101010", lineHeight: "12px" }}
            >
              {t("Details.gpx_loading_notice")}
            </span>
          </div>
        )}
      </>
    </Box>
  );

  const currLanguage = get_currLanguage(i18n);

  let page_title = "Zuugle";
  let imageUrl = "";
  let description = "";
  if (tour) {
    page_title = "Zuugle: " + tour.title + " (" + tour.provider_name + ")";
    // og:image/twitter:image have to be absolute for social crawlers.
    imageUrl = absoluteAssetUrl(tour.image_url);
    description = tour?.description ?? "";
  }

  useHead({
    title: page_title,
    meta: [
      { "http-equiv": "content-language", content: currLanguage },
      { name: "title", content: page_title },
      { name: "description", content: description },
      {
        property: "og:url",
        content:
          city && idOne
            ? `https://${window.location.host}/tour/${idOne}/${city.value}`
            : "",
      },
      { property: "og:title", content: page_title },
      { property: "og:description", content: "" },
      { property: "og:image", content: imageUrl },
      {
        property: "twitter:url",
        content:
          city && idOne
            ? `https://${window.location.host}/tour/${idOne}/${city.value}`
            : "",
      },
      { property: "twitter:title", content: page_title },
      { property: "twitter:description", content: description },
      { property: "twitter:image", content: imageUrl },
    ],
    link: [
      {
        rel: "alternate",
        href: `https://${window.location.hostname}/tour/${idOne}/no-city`,
      },
      ...(tour?.canonical ?? []).map((entry) =>
        entry.canonical_yn === "y"
          ? {
              key: entry.zuugle_url,
              rel: "canonical" as const,
              href: `https://${entry.zuugle_url}`,
            }
          : {
              key: entry.zuugle_url,
              rel: "alternate" as const,
              href: `https://${entry.zuugle_url}`,
              hreflang: entry.href_lang,
            },
      ),
    ],
  });

  // Derived tour status:
  //  -1 = tour not found (API 404)
  //   0 = inactive tour (from tour_inactive table)
  //   1 = active, reachable from selected city (default)
  //   2 = active, but NOT reachable from selected city
  const validTour: number = !tour ? -1 : (tour.valid_tour ?? 1);

  return (
    <>
      <Box
        sx={{
          position: "sticky",
          top: 0,
          zIndex: 100,
        }}
      >
        <Box
          className="search-result-header-container"
          sx={{ pb: "0 !important" }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              maxWidth: "1400px",
              mx: "auto",
              px: { xs: "15px", sm: "30px" },
              py: "7px",
              boxSizing: "border-box",
              width: "100%",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center" }}>
              <Box
                sx={{ ml: "-3px", mr: "9px", cursor: "pointer" }}
                onClick={() => handleCloseTab()}
              >
                <CustomIcon
                  name="arrowBefore"
                  style={{ stroke: "#fff", width: "34px", height: "34px" }}
                />
              </Box>
              <DomainMenu />
            </Box>
          </Box>
        </Box>
      </Box>
      {isTourLoading ? (
        <LoadingSpinner />
      ) : validTour === -1 ? (
        <Box
          sx={{
            maxWidth: "1400px",
            width: "100%",
            boxSizing: "border-box",
            mx: "auto",
            px: { xs: "15px", sm: "30px" },
            py: "48px",
          }}
        >
          <Box
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              textAlign: "center",
              gap: "16px",
              py: "48px",
              px: "24px",
              mb: "48px",
              borderRadius: "16px",
              bgcolor: "rgba(37, 73, 128, 0.06)",
              border: "1px solid rgba(37, 73, 128, 0.12)",
            }}
          >
            <SearchOffIcon
              sx={{ fontSize: 56, color: "rgba(37, 73, 128, 0.45)" }}
            />
            <Typography variant="h4" sx={{ color: "#101010", fontWeight: 600 }}>
              {t("details.tour_nicht_mehr_verfuegbar")}
            </Typography>
            <Button
              variant="contained"
              size="large"
              onClick={() => navigate("/")}
            >
              {t("start.suche")}
            </Button>
          </Box>
          {/* Show suggestions only when there are results */}
          {isSuggestionsLoading ? (
            <CircularProgress />
          ) : (suggestedTours?.tours ?? []).length > 0 ? (
            <>
              <Typography variant="h6" sx={{ mb: "8px", fontWeight: 600 }}>
                {t(
                  city
                    ? "start.beliebte_bergtouren_nahe"
                    : "start.beliebte_bergtouren",
                )}
              </Typography>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "1fr",
                    sm: "1fr 1fr",
                    lg: "1fr 1fr 1fr",
                  },
                  gap: "30px",
                }}
              >
                {(suggestedTours?.tours ?? []).slice(0, 3).map((st, i) => (
                  <Box key={i} sx={{ display: "flex", minWidth: 0 }}>
                    <TourCard tour={st} city={city?.value ?? ""} />
                  </Box>
                ))}
              </Box>
            </>
          ) : null}
          <Footer />
        </Box>
      ) : (
        <Box>
          {/* ─── Content wrapper (full width, max 1400px) ─── */}
          <Box
            sx={{
              maxWidth: "1400px",
              mx: "auto",
              px: { xs: "15px", sm: "30px" },
            }}
          >
            {/* ─── Title ─── */}
            <Box
              className="tour-detail-header"
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: "16px",
              }}
            >
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Typography
                  variant="title"
                  component="h1"
                  sx={{ color: "#101010" }}
                >
                  {tour?.title}
                </Typography>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    mt: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  {tour?.range && (
                    <Chip
                      label={tour.range}
                      size="small"
                      sx={{
                        bgcolor: "rgba(37, 73, 128, 0.85)",
                        color: "#fff",
                      }}
                    />
                  )}
                  {tour && (
                    <Box
                      sx={{ ml: "auto", display: { xs: "block", md: "none" } }}
                    >
                      <FavoriteButton tourId={tour.id} variant="labeled" />
                    </Box>
                  )}
                </Box>
              </Box>
              {tour && (
                <Box
                  sx={{ display: { xs: "none", md: "block" }, flexShrink: 0 }}
                >
                  <FavoriteButton tourId={tour.id} variant="labeled" />
                </Box>
              )}
            </Box>

            {/* ─── Description (full width, under title) ─── */}
            {tour?.description && (
              <Box sx={{ textAlign: "left", pb: "50px" }}>
                <Typography variant="body1" sx={{ lineHeight: "1.6" }}>
                  {tour.description}
                </Typography>
              </Box>
            )}

            {/* ─── Warning for validTour === 2 ─── */}
            {validTour === 2 && (
              <Alert severity="warning" sx={{ mb: "50px" }}>
                {t("details.tour_andere_city_warnung")}
              </Alert>
            )}

            {/* ─── Info row: KPIs (left) | Provider (right) ─── */}
            <Box
              sx={{
                display: "flex",
                flexDirection: { xs: "column", md: "row" },
                rowGap: "50px",
                columnGap: "16px",
                pb: "50px",
                alignItems: { md: "stretch" },
              }}
            >
              {/* LEFT: KPIs or inactive message */}
              <Box
                sx={{
                  flex: { md: "1 1 50%" },
                  alignSelf: { md: "stretch" },
                  minWidth: 0,
                  bgcolor:
                    validTour === 0
                      ? "rgba(37, 73, 128, 0.06)"
                      : "rgba(170, 181, 215, 0.25)",
                  borderRadius: "12px",
                  px: "16px",
                  py: "12px",
                  ...(validTour === 0 && {
                    display: "flex",
                    alignItems: "center",
                  }),
                }}
              >
                {validTour === 0 ? (
                  <Typography
                    variant="body1"
                    sx={{ color: "#000", fontWeight: 600 }}
                  >
                    {t("details.tour_inaktiv", {
                      provider: tour?.provider_name,
                    })}
                  </Typography>
                ) : (
                  <TourDetailProperties tour={tour} tourDate={activityDate} />
                )}
              </Box>

              {/* RIGHT: Provider info – Lindgrün box – same width as Map column */}
              {!!tour && (
                <Box
                  sx={{
                    flex: { md: "1 1 50%" },
                    alignSelf: { md: "stretch" },
                    display: "flex",
                    alignItems: "center",
                    gap: "12px",
                    bgcolor: "rgba(204, 216, 161, 0.4)",
                    borderRadius: "12px",
                    px: "16px",
                    py: "12px",
                  }}
                >
                  <img
                    src={assetUrl(`icons/provider/logo_${tour.provider}.svg`)}
                    alt={tour.provider_name}
                    style={{
                      borderRadius: "100%",
                      height: "64px",
                      width: "64px",
                      flexShrink: 0,
                    }}
                  />
                  <Box sx={{ textAlign: "left" }}>
                    <Typography
                      sx={{
                        fontWeight: 600,
                        fontSize: "16px",
                        lineHeight: "20px",
                        color: "#101010",
                      }}
                    >
                      {tour.provider_name}
                    </Typography>
                    <a
                      href={providerUrl()}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        fontSize: "14px",
                        lineHeight: "18px",
                        color: "var(--bzb-akelei)",
                        wordBreak: "break-all",
                      }}
                    >
                      {tour.url}
                    </a>
                  </Box>
                </Box>
              )}
            </Box>

            {/* ═══════════════════════════════════════════════ */}
            {/* ─── DOMINANT SECTION: Fahrplan + Map (Cases 1 & 2) ─── */}
            {/* ═══════════════════════════════════════════════ */}
            {validTour !== 0 && (
              /* ─── Cases 1 & 2: Active tour → Fahrplan + Map ─── */
              <Box
                sx={{
                  display: "flex",
                  flexDirection: { xs: "column", md: "row" },
                  alignItems: { md: "flex-start" },
                  rowGap: { xs: "100px", md: "50px" },
                  columnGap: "16px",
                  /* Make these panels fill most of the viewport */
                  minHeight: { md: "calc(100vh - 320px)" },
                }}
              >
                {/* ─── LEFT: Fahrplan (on desktop) / 1st on mobile ─── */}
                <Box
                  sx={{
                    flex: { md: "1 1 0%" },
                    width: { xs: "100%", md: "calc(50% - 8px)" },
                    maxWidth: { md: "calc(50% - 8px)" },
                    minWidth: 0,
                    order: { xs: 1, md: 1 },
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <Box
                    component="section"
                    aria-labelledby="tour-fahrplan-title"
                    className="tour-fahrplan-panel"
                    sx={{
                      bgcolor: "rgba(170, 181, 215, 0.25)",
                      borderRadius: "12px",
                      p: { xs: "10px 8px 8px", sm: "14px 14px 12px" },
                      minWidth: 0,
                    }}
                  >
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        mx: "2px",
                        mb: 1.25,
                      }}
                    >
                      <DirectionsTransitIcon
                        aria-hidden
                        sx={{
                          fontSize: 20,
                          color: "var(--bzb-akelei)",
                          mr: "7px",
                        }}
                      />
                      <Typography
                        id="tour-fahrplan-title"
                        component="h2"
                        sx={{
                          flex: 1,
                          fontSize: 16,
                          fontWeight: 700,
                          color: "var(--bzb-bahnblau)",
                        }}
                      >
                        {t("details.fahrplan_titel")}
                      </Typography>
                    </Box>
                    <Itinerary
                      tour={tour}
                      tourId={idOne}
                      onStopHover={setHoveredStop}
                      onDateChange={handleDianaDateChange}
                      activityDate={activityDate}
                    />
                  </Box>
                  {idOne && (
                    <Box
                      sx={{
                        mt: { xs: "100px", md: "50px" },
                      }}
                      className="tour-weather-panel"
                    >
                      <TourWeatherPanel
                        tourId={idOne}
                        activityDate={activityDate}
                        maxEle={tour?.max_ele}
                        selectedDate={weatherDate}
                        onSelectDate={handleWeatherDateSelect}
                      />
                    </Box>
                  )}
                </Box>

                {/* ─── RIGHT: Map + GPX + profile (on desktop) / 2nd on mobile ─── */}
                <Box
                  ref={setRightColumn}
                  sx={{
                    flex: { md: "1 1 0%" },
                    width: { xs: "100%", md: "calc(50% - 8px)" },
                    maxWidth: { md: "calc(50% - 8px)" },
                    minWidth: 0,
                    order: { xs: 2, md: 2 },
                    display: "flex",
                    flexDirection: "column",
                    gap: "12px",
                    position: { md: "sticky" },
                    top: { md: `${rightColumnTop}px` },
                    alignSelf: { md: "flex-start" },
                  }}
                >
                  {track && (
                    <Box
                      sx={{
                        width: "100%",
                        // Landscape above the equally wide profile; square on
                        // phones, where a tall map traps page scrolling.
                        aspectRatio: { xs: "1 / 1", sm: "4 / 3" },
                        maxHeight: { sm: "50vh" },
                        borderRadius: "12px",
                        overflow: "hidden",
                        position: "relative",
                        isolation: "isolate",
                        minWidth: 0,
                        maxWidth: "100%",
                      }}
                      className="tour-detail-map-container"
                    >
                      <InteractiveMap
                        gpxPositions={track || []}
                        hoveredStop={hoveredStop}
                        hoveredTrackPoint={profileHover}
                        selectedWeatherDate={weatherDate}
                        onSelectWeatherDate={handleWeatherDateSelect}
                      />
                    </Box>
                  )}
                  {elevationProfile && (
                    <ElevationProfile
                      profile={elevationProfile}
                      ascent={tour?.ascent ?? 0}
                      descent={tour?.descent ?? 0}
                      maxEle={tour?.max_ele ?? 0}
                      onHover={setProfileHover}
                      layers={profileLayers}
                      footer={
                        freezingLayer && (
                          <FreezingLevelLegend date={activityDate} />
                        )
                      }
                    />
                  )}
                  {idOne && actionButtonPart}
                </Box>
              </Box>
            )}

            {/* ─── SVG365 Availability bar (all cases with valid_tour >= 0) ─── */}
            {svgExists && svgMarkup && (
              <Box
                component="section"
                aria-labelledby="tour-svg365-title"
                sx={{
                  display: { xs: "none", sm: "block" },
                  mt: "50px",
                  bgcolor: "rgba(170, 181, 215, 0.25)",
                  borderRadius: "12px",
                  p: { xs: "10px 8px 8px", sm: "14px 14px 12px" },
                }}
              >
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    mx: "2px",
                    mb: 1.25,
                  }}
                >
                  <CalendarMonthIcon
                    aria-hidden
                    sx={{
                      fontSize: 20,
                      color: "var(--bzb-akelei)",
                      mr: "7px",
                    }}
                  />
                  <Typography
                    id="tour-svg365-title"
                    component="h2"
                    sx={{
                      flex: 1,
                      fontSize: 16,
                      fontWeight: 700,
                      color: "var(--bzb-bahnblau)",
                    }}
                  >
                    {t("details.svg_ueberschrift")}
                  </Typography>
                </Box>
                <Typography
                  sx={{
                    fontSize: 14,
                    lineHeight: 1.6,
                    color: "#555",
                    mb: "10px",
                    mx: "2px",
                  }}
                >
                  {t("details.svg_beschreibung")}
                </Typography>
                <Box
                  dangerouslySetInnerHTML={{ __html: svgMarkup }}
                  sx={{
                    width: "100%",
                    aspectRatio: "1885 / 31",
                    "& svg": {
                      width: "100%",
                      height: "100%",
                      display: "block",
                    },
                  }}
                />
                <Typography
                  sx={{
                    fontSize: "11px",
                    color: "#666",
                    textAlign: "center",
                    mt: "4px",
                  }}
                >
                  <Box
                    component="span"
                    sx={(t) => ({
                      color: t.palette.lindgruen.main,
                      fontWeight: 600,
                    })}
                  >
                    ■
                  </Box>{" "}
                  {t("details.svg_erreichbar")}&emsp;
                  <Box
                    component="span"
                    sx={{ color: "#712579", fontWeight: 600 }}
                  >
                    ■
                  </Box>{" "}
                  {t("details.svg_nicht_erreichbar")}&emsp;
                  <Box
                    component="span"
                    sx={{ color: "black", fontWeight: 600 }}
                  >
                    ■
                  </Box>{" "}
                  {t("details.svg_nicht_verfuegbar")}
                </Typography>
              </Box>
            )}
          </Box>
          <Footer></Footer>
          {/* Spacer so fixed MobileQuickNav doesn't cover footer on mobile */}
          <Box sx={{ height: { xs: "56px", sm: 0 } }} />
        </Box>
      )}
      <Snackbar
        open={gpxDownloadFailed}
        autoHideDuration={6000}
        onClose={() => setGpxDownloadFailed(false)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          onClose={() => setGpxDownloadFailed(false)}
          severity="error"
          variant="filled"
          sx={{ width: "100%" }}
        >
          {t("Details.gpx_download_error")}
        </Alert>
      </Snackbar>
      <MobileQuickNav sections={DETAIL_SECTIONS} />
    </>
  );
}

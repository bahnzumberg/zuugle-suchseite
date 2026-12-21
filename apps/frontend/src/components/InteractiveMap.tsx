import { useEffect, useState, useRef, useCallback } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  ZoomControl,
  ImageOverlay,
  CircleMarker,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { assetUrl } from "../utils/assetUrl";
import { useWeatherOverlay } from "../hooks/useWeatherOverlay";
import {
  WeatherButtonAndDays,
  WeatherLegend,
  WeatherPane,
  WeatherClassWatcher,
  FullscreenControl,
} from "./Map/WeatherControls";
import { useWeatherOverlayPrefetch } from "../hooks/useWeatherOverlayPrefetch";
import { useMapGestureHandling } from "../hooks/useMapGestureHandling";
import { useTranslation } from "react-i18next";

export interface InteractiveMapProps {
  gpxPositions: L.LatLngExpression[];
  anreiseGpxPositions?: L.LatLngExpression[];
  abreiseGpxPositions?: L.LatLngExpression[];
  hoveredStop?: { lat: number; lon: number } | null;
  hoveredTrackPoint?: { lat: number; lon: number } | null;
  selectedWeatherDate?: string | null;
  onSelectWeatherDate?: (date: string) => void;
}

export default function InteractiveMap({
  gpxPositions,
  anreiseGpxPositions = [],
  abreiseGpxPositions = [],
  hoveredStop,
  hoveredTrackPoint,
  selectedWeatherDate: externalWeatherDate,
  onSelectWeatherDate,
}: InteractiveMapProps) {
  const [map, setMap] = useState<L.Map | null>(null);
  const [poly, setPoly] = useState<L.Polyline | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { t } = useTranslation();
  const gestureHint = useMapGestureHandling(map, containerRef, isFullscreen);

  // --- Weather overlay state ---
  const {
    weatherMetadata,
    selectedWeatherDate: hookWeatherDate,
    setSelectedWeatherDate: setHookWeatherDate,
  } = useWeatherOverlay();
  const [isWeatherActive, setIsWeatherActive] = useState(false);

  // Controlled date from prop, fallback to hook state
  const effectiveWeatherDate = externalWeatherDate ?? hookWeatherDate;

  const handleSelectDate = useCallback(
    (date: string) => {
      setHookWeatherDate(date);
      onSelectWeatherDate?.(date);
    },
    [onSelectWeatherDate, setHookWeatherDate],
  );

  const startIcon = L.icon({
    iconUrl: assetUrl("/img/startpunkt.svg"),
    iconSize: [33, 45],
    iconAnchor: [16, 46],
  });
  const endIcon = L.icon({
    iconUrl: assetUrl("/img/zielpunkt.svg"),
    iconSize: [33, 45],
    iconAnchor: [16, 46],
  });
  const stopIcon = L.icon({
    iconUrl: assetUrl("/img/stopsign.png"),
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });

  const StartMarker = ({ position }: { position: L.LatLngExpression }) => {
    return <Marker position={position} icon={startIcon} zIndexOffset={1000} />;
  };

  const EndMarker = ({ position }: { position: L.LatLngExpression }) => {
    return <Marker position={position} icon={endIcon}></Marker>;
  };

  useEffect(() => {
    if (map && poly) {
      map.fitBounds(poly.getBounds());
    }
  }, [map, poly]);

  // Handle container resizing (e.g. aspect ratio layout calculation)
  useEffect(() => {
    if (!map || !containerRef.current) return;
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [map]);

  const activeDay = weatherMetadata?.days?.find(
    (d) => d.date === effectiveWeatherDate,
  );
  const activeOverlayUrl = activeDay
    ? assetUrl(`weather/${activeDay.file}`)
    : null;

  const { onOverlayLoad } = useWeatherOverlayPrefetch(
    weatherMetadata,
    isWeatherActive,
    activeDay?.file,
  );

  const toggleWeather = useCallback(() => {
    setIsWeatherActive((prev) => !prev);
  }, []);

  // Invalidate map size after fullscreen change
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
      // Leaflet needs to recalculate size after resize
      setTimeout(() => map?.invalidateSize(), 100);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, [map]);

  const toggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      containerRef.current.requestFullscreen();
    }
  }, []);

  // Compare two LatLng positions rounded to 3 decimal places (~111 m).
  // When they match the tour is a round trip and zielpunkt is hidden.
  const isSamePosition = (
    a: L.LatLngExpression,
    b: L.LatLngExpression,
  ): boolean => {
    const toLatLng = (p: L.LatLngExpression): L.LatLng =>
      p instanceof L.LatLng
        ? p
        : Array.isArray(p)
          ? L.latLng(p[0] as number, p[1] as number)
          : L.latLng(p);
    const la = toLatLng(a);
    const lb = toLatLng(b);
    return (
      la.lat.toFixed(3) === lb.lat.toFixed(3) &&
      la.lng.toFixed(3) === lb.lng.toFixed(3)
    );
  };

  const getStartPosition = (): L.LatLngExpression | null => {
    if (anreiseGpxPositions.length > 0) return anreiseGpxPositions[0];
    if (gpxPositions.length > 0) return gpxPositions[0];
    return null;
  };

  const getEndPosition = (): L.LatLngExpression | null => {
    if (abreiseGpxPositions.length > 0)
      return abreiseGpxPositions[abreiseGpxPositions.length - 1];
    if (gpxPositions.length > 0) return gpxPositions[gpxPositions.length - 1];
    return null;
  };

  const startPos = getStartPosition();
  const endPos = getEndPosition();

  // Hide zielpunkt when start and end are at the same position (round trip)
  const isRoundTrip =
    startPos !== null && endPos !== null && isSamePosition(startPos, endPos);

  const getStartMarker = () => {
    if (startPos) return <StartMarker position={startPos} />;
  };
  const getEndMarker = () => {
    if (endPos && !isRoundTrip) return <EndMarker position={endPos} />;
  };

  return (
    <div
      ref={containerRef}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
      }}
    >
      <MapContainer
        ref={setMap}
        className={`leaflet-container ${isWeatherActive ? "weather-active-map" : ""}`}
        maxZoom={15}
        center={[47.800499, 13.04441]}
        zoom={12}
        style={{ height: "100%", width: "100%" }}
        zoomControl={false}
      >
        <WeatherPane />
        <WeatherClassWatcher isActive={isWeatherActive} />
        <TileLayer
          url="https://opentopo.bahnzumberg.at/{z}/{x}/{y}.png"
          maxZoom={17}
          attribution='<a href="https://github.com/sletuffe/OpenTopoMap">&copy; OpenTopoMap-R</a> <a href="https://openmaps.fr/donate">❤️ Donation</a> <a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap</a>'
        />
        {isWeatherActive && activeOverlayUrl && weatherMetadata?.bounds && (
          <ImageOverlay
            key={activeOverlayUrl}
            url={activeOverlayUrl}
            bounds={weatherMetadata.bounds}
            opacity={0.65}
            pane="weatherPane"
            eventHandlers={{
              load: onOverlayLoad,
            }}
          />
        )}
        {!!gpxPositions && gpxPositions.length > 0 && (
          <Polyline
            ref={setPoly}
            pathOptions={{ weight: 5, color: "#001D47" }}
            positions={gpxPositions}
          />
        )}
        {getEndMarker()}
        {getStartMarker()}
        {!!anreiseGpxPositions && anreiseGpxPositions.length > 0 && (
          <Polyline
            pathOptions={{
              weight: 5,
              color: "#001D47",
              dashArray: "5,10",
              dashOffset: "1",
              lineCap: "square",
            }}
            positions={anreiseGpxPositions}
          />
        )}
        {!!abreiseGpxPositions && abreiseGpxPositions.length > 0 && (
          <Polyline
            pathOptions={{
              weight: 5,
              color: "#001D47",
              dashArray: "5,10",
              dashOffset: "0",
              lineCap: "square",
            }}
            positions={abreiseGpxPositions}
          />
        )}
        <ZoomControl position="bottomright" />
        <FullscreenControl
          isFullscreen={isFullscreen}
          onToggle={toggleFullscreen}
        />
        <WeatherButtonAndDays
          metadata={weatherMetadata}
          isActive={isWeatherActive}
          selectedDate={effectiveWeatherDate}
          onToggleActive={toggleWeather}
          onSelectDate={handleSelectDate}
        />
        <WeatherLegend metadata={weatherMetadata} isActive={isWeatherActive} />
        {hoveredTrackPoint && (
          <CircleMarker
            center={[hoveredTrackPoint.lat, hoveredTrackPoint.lon]}
            radius={7}
            interactive={false}
            pathOptions={{
              color: "var(--bzb-bahnblau)",
              weight: 3,
              fillColor: "#fff",
              fillOpacity: 1,
            }}
          />
        )}
        {hoveredStop && (
          <Marker
            position={[hoveredStop.lat, hoveredStop.lon]}
            icon={stopIcon}
          />
        )}
      </MapContainer>
      {gestureHint && (
        <div className="map-gesture-hint" aria-live="polite">
          {gestureHint === "touch"
            ? t("details.map_touch_hint")
            : t("details.map_scroll_hint")}
        </div>
      )}
    </div>
  );
}

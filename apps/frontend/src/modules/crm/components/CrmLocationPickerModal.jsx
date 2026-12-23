import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Search,
  X,
} from 'lucide-react';

// Default map center: Chennai, Tamil Nadu
const DEFAULT_CENTER = [13.0827, 80.2707];
const DEFAULT_ZOOM = 12;

const MAP_LAYER_OPTIONS = [
  { id: 'street', label: 'Street', hint: 'Standard road map', Icon: MapIcon },
  { id: 'satellite', label: 'Satellite', hint: 'High-res aerial imagery', Icon: Globe },
  { id: 'hybrid', label: 'Hybrid', hint: 'Satellite + road & place labels', Icon: Layers },
];

const searchCache = new Map();

function buildTileLayerGroup(mode) {
  if (mode === 'satellite') {
    return L.layerGroup([
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19, pane: 'tilePane', attribution: 'Tiles &copy; Esri' }
      ),
    ]);
  }
  if (mode === 'hybrid') {
    return L.layerGroup([
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19, pane: 'tilePane', attribution: 'Tiles &copy; Esri' }
      ),
      L.tileLayer(
        'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19, pane: 'tilePane', opacity: 0.95 }
      ),
    ]);
  }
  // Default: Street (OpenStreetMap)
  return L.layerGroup([
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      pane: 'tilePane',
      attribution: '&copy; OpenStreetMap contributors',
    }),
  ]);
}

const createPinIcon = (color = '#ef4444') =>
  L.divIcon({
    className: 'crm-leaflet-custom-pin',
    html: `<div style="position:relative;width:30px;height:40px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 4px 6px rgba(15,23,42,0.35));">
      <svg viewBox="0 0 24 32" width="30" height="40" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 0C5.37 0 0 5.37 0 12c0 8.5 12 20 12 20s12-11.5 12-20C24 5.37 18.63 0 12 0z" fill="${color}" stroke="#ffffff" stroke-width="1.8"/>
        <circle cx="12" cy="11.5" r="4.5" fill="#ffffff"/>
      </svg>
    </div>`,
    iconSize: [30, 40],
    iconAnchor: [15, 39],
    popupAnchor: [0, -34],
  });

function parseNominatimAddress(data) {
  const addr = data?.address || {};
  const flatNo = [addr.house_number, addr.building, addr.amenity].filter(Boolean).join(', ');
  const street = [addr.road, addr.neighbourhood, addr.suburb, addr.locality].filter(Boolean).join(', ');
  const city = addr.city || addr.town || addr.village || addr.county || addr.state_district || '';
  const state = addr.state || '';
  const country = addr.country || 'India';
  const zipCode = addr.postcode || '';
  const primary =
    data?.name ||
    addr.amenity ||
    addr.building ||
    addr.suburb ||
    addr.neighbourhood ||
    addr.road ||
    city ||
    String(data?.display_name || '').split(',')[0] ||
    'Selected location';
  const secondary = String(data?.display_name || '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && p.toLowerCase() !== primary.toLowerCase())
    .slice(0, 4)
    .join(', ');
  return {
    id: `nom-${data?.place_id || `${data?.lat}-${data?.lon}`}`,
    primary,
    secondary,
    badge: String(data?.type || data?.class || 'place').replace(/_/g, ' '),
    formattedAddress: data?.display_name || [flatNo, street, city, state, zipCode, country].filter(Boolean).join(', '),
    flatNo,
    street,
    city,
    state,
    country,
    zipCode,
    lat: data?.lat !== undefined ? Number(Number(data.lat).toFixed(6)) : null,
    lng: data?.lon !== undefined ? Number(Number(data.lon).toFixed(6)) : null,
    source: 'nominatim',
  };
}

function parsePhotonFeature(feature) {
  const p = feature?.properties || {};
  const coords = feature?.geometry?.coordinates || [];
  const lng = coords[0];
  const lat = coords[1];
  const street = [p.street, p.district, p.locality].filter(Boolean).join(', ');
  const city = p.city || p.county || '';
  const state = p.state || '';
  const country = p.country || 'India';
  const zipCode = p.postcode || '';
  const primary = p.name || p.street || p.district || city || 'Selected location';
  const secondaryParts = [p.street, p.district, city, state, zipCode, country]
    .filter(Boolean)
    .filter((v, i, arr) => v.toLowerCase() !== primary.toLowerCase() && arr.indexOf(v) === i);
  const formattedAddress = [primary, ...secondaryParts].filter(Boolean).join(', ');
  return {
    id: `pho-${p.osm_id || `${lat}-${lng}`}`,
    primary,
    secondary: secondaryParts.slice(0, 4).join(', '),
    badge: String(p.osm_value || p.type || 'place').replace(/_/g, ' '),
    formattedAddress,
    flatNo: p.housenumber || '',
    street,
    city,
    state,
    country,
    zipCode,
    lat: Number.isFinite(Number(lat)) ? Number(Number(lat).toFixed(6)) : null,
    lng: Number.isFinite(Number(lng)) ? Number(Number(lng).toFixed(6)) : null,
    source: 'photon',
  };
}

function parseCoordInput(text) {
  const m = String(text || '').trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  return { lat, lng };
}

function dedupeSuggestions(items) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    if (it.lat === null || it.lng === null) continue;
    const coordKey = `${Math.round(it.lat * 400)}:${Math.round(it.lng * 400)}:${it.primary.toLowerCase().slice(0, 12)}`;
    if (seen.has(coordKey)) continue;
    seen.add(coordKey);
    out.push(it);
  }
  return out.slice(0, 8);
}

/**
 * Interactive Map Location Picker Modal ("Click to Pick a Location")
 * Default center: Chennai, TN. Supports Street / Satellite / Hybrid layers
 * plus fast Google-Maps-style search (Photon + Nominatim, coordinate paste, keyboard nav).
 */
export function CrmLocationPickerModal({
  title = 'Click to Pick a Location',
  initialValue = null,
  readOnly = false,
  onConfirm,
  onClose,
}) {
  const mapElRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const tileGroupRef = useRef(null);
  const searchBoxRef = useRef(null);
  const abortRef = useRef(null);
  const lastSelectedTextRef = useRef(initialValue?.formattedAddress || '');

  const hasInitCoords =
    initialValue?.lat !== null &&
    initialValue?.lat !== undefined &&
    initialValue?.lat !== '' &&
    initialValue?.lng !== null &&
    initialValue?.lng !== undefined &&
    initialValue?.lng !== '' &&
    Number.isFinite(Number(initialValue.lat)) &&
    Number.isFinite(Number(initialValue.lng));

  const [query, setQuery] = useState(initialValue?.formattedAddress || '');
  const [results, setResults] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [revLoading, setRevLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const [mapMode, setMapMode] = useState('street');
  const [picked, setPicked] = useState(
    hasInitCoords
      ? {
          formattedAddress: initialValue.formattedAddress || '',
          flatNo: initialValue.flatNo || '',
          street: initialValue.street || '',
          city: initialValue.city || '',
          state: initialValue.state || '',
          country: initialValue.country || 'India',
          zipCode: initialValue.zipCode || '',
          lat: Number(initialValue.lat),
          lng: Number(initialValue.lng),
        }
      : null
  );

  const reverseGeocode = useCallback(async (lat, lng) => {
    setRevLoading(true);
    setSearchError('');
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
        { headers: { 'Accept-Language': 'en' } }
      );
      if (!resp.ok) throw new Error('Reverse lookup unavailable');
      const data = await resp.json();
      const parsed = parseNominatimAddress({ ...data, lat, lon: lng });
      setPicked(parsed);
      lastSelectedTextRef.current = parsed.formattedAddress;
      setQuery(parsed.formattedAddress);
    } catch {
      const fallbackAddr = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      setPicked((prev) => ({
        formattedAddress: prev?.formattedAddress || fallbackAddr,
        flatNo: prev?.flatNo || '',
        street: prev?.street || '',
        city: prev?.city || '',
        state: prev?.state || '',
        country: prev?.country || 'India',
        zipCode: prev?.zipCode || '',
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
      }));
      setSearchError('Coordinates picked. Address auto-lookup unavailable offline.');
    } finally {
      setRevLoading(false);
    }
  }, []);

  const placePin = useCallback(
    (lat, lng, shouldReverse = true, zoomTo = null) => {
      const map = mapRef.current;
      if (!map) return;
      if (!markerRef.current) {
        const marker = L.marker([lat, lng], {
          draggable: !readOnly,
          icon: createPinIcon(readOnly ? '#4f46e5' : '#ef4444'),
        }).addTo(map);
        if (!readOnly) {
          marker.on('dragend', () => {
            const pos = marker.getLatLng();
            map.panTo([pos.lat, pos.lng], { animate: true });
            reverseGeocode(pos.lat, pos.lng);
          });
        }
        markerRef.current = marker;
      } else {
        markerRef.current.setLatLng([lat, lng]);
      }
      if (zoomTo) map.setView([lat, lng], zoomTo, { animate: true });
      else map.panTo([lat, lng], { animate: true });

      if (shouldReverse) reverseGeocode(lat, lng);
    },
    [readOnly, reverseGeocode]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return undefined;
    const center = hasInitCoords ? [Number(initialValue.lat), Number(initialValue.lng)] : DEFAULT_CENTER;
    const zoom = hasInitCoords ? 15 : DEFAULT_ZOOM;

    const map = L.map(mapElRef.current, {
      center,
      zoom,
      zoomControl: false,
      attributionControl: true,
    });

    const initialGroup = buildTileLayerGroup('street').addTo(map);
    tileGroupRef.current = initialGroup;
    mapRef.current = map;

    if (hasInitCoords) {
      const marker = L.marker(center, {
        draggable: !readOnly,
        icon: createPinIcon(readOnly ? '#4f46e5' : '#ef4444'),
      }).addTo(map);
      if (!readOnly) {
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          placePin(pos.lat, pos.lng, true);
        });
      }
      markerRef.current = marker;
    } else if (initialValue?.formattedAddress) {
      fetch(
        `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=in&limit=1&q=${encodeURIComponent(initialValue.formattedAddress)}`,
        { headers: { 'Accept-Language': 'en' } }
      )
        .then((r) => (r.ok ? r.json() : []))
        .then((arr) => {
          if (Array.isArray(arr) && arr[0] && mapRef.current) {
            const parsed = parseNominatimAddress(arr[0]);
            if (parsed.lat !== null && parsed.lng !== null) {
              setPicked(parsed);
              placePin(parsed.lat, parsed.lng, false, 15);
            }
          }
        })
        .catch(() => { /* ignore network errors */ });
    }

    if (!readOnly) {
      map.on('click', (e) => {
        setShowDropdown(false);
        placePin(e.latlng.lat, e.latlng.lng, true);
      });
    }

    const t1 = setTimeout(() => map.invalidateSize(), 100);
    const t2 = setTimeout(() => map.invalidateSize(), 350);
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => map.invalidateSize())
      : null;
    if (ro && mapElRef.current) ro.observe(mapElRef.current);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      if (ro) ro.disconnect();
      if (abortRef.current) abortRef.current.abort();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      tileGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch tile layers smoothly without resetting zoom/pan/marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileGroupRef.current) {
      map.removeLayer(tileGroupRef.current);
      tileGroupRef.current = null;
    }
    const nextGroup = buildTileLayerGroup(mapMode).addTo(map);
    tileGroupRef.current = nextGroup;
  }, [mapMode]);

  // Close dropdown on outside click
  useEffect(() => {
    const onDocDown = (e) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  const handleSelectSuggestion = useCallback(
    (item) => {
      setShowDropdown(false);
      setResults([]);
      setActiveIndex(-1);
      setSearchError('');
      lastSelectedTextRef.current = item.formattedAddress;
      setPicked(item);
      setQuery(item.formattedAddress);
      if (item.lat !== null && item.lng !== null) {
        placePin(item.lat, item.lng, false, 16);
      }
    },
    [placePin]
  );

  const runSearch = useCallback(
    async (text, { autoJumpFirst = false } = {}) => {
      const q = String(text ?? query).trim();
      if (q.length < 2) {
        setResults([]);
        setShowDropdown(false);
        return;
      }

      // Support pasting direct "lat, lng" coordinates
      const directCoords = parseCoordInput(q);
      if (directCoords) {
        setShowDropdown(false);
        setResults([]);
        setSearchError('');
        placePin(directCoords.lat, directCoords.lng, true, 16);
        return;
      }

      const cacheKey = q.toLowerCase();
      if (searchCache.has(cacheKey)) {
        const cached = searchCache.get(cacheKey);
        setResults(cached);
        setActiveIndex(cached.length > 0 ? 0 : -1);
        setShowDropdown(true);
        setSearchError(cached.length ? '' : 'No matching places found.');
        if (autoJumpFirst && cached[0]) {
          handleSelectSuggestion(cached[0]);
        }
        return;
      }

      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setSearching(true);
      setSearchError('');
      try {
        // Dual-engine parallel search: Photon (fast, typo-tolerant) + Nominatim (rich Indian postal data), biased to Chennai
        const photonUrl = `https://photon.komoot.io/api/?lat=13.0827&lon=80.2707&limit=6&lang=en&q=${encodeURIComponent(q)}`;
        const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=in&viewbox=79.90,13.40,80.50,12.70&bounded=0&limit=6&q=${encodeURIComponent(q)}`;

        const [phoRes, nomRes] = await Promise.allSettled([
          fetch(photonUrl, { signal: controller.signal }).then((r) => (r.ok ? r.json() : null)),
          fetch(nomUrl, { signal: controller.signal, headers: { 'Accept-Language': 'en' } }).then((r) =>
            r.ok ? r.json() : null
          ),
        ]);

        if (controller.signal.aborted) return;

        const nomItems =
          nomRes.status === 'fulfilled' && Array.isArray(nomRes.value)
            ? nomRes.value.map(parseNominatimAddress)
            : [];
        const phoItems =
          phoRes.status === 'fulfilled' && Array.isArray(phoRes.value?.features)
            ? phoRes.value.features.map(parsePhotonFeature)
            : [];

        const merged = dedupeSuggestions([...nomItems, ...phoItems]);
        if (merged.length > 0) searchCache.set(cacheKey, merged);
        setResults(merged);
        setActiveIndex(merged.length > 0 ? 0 : -1);
        setShowDropdown(true);

        if (autoJumpFirst && merged[0]) {
          handleSelectSuggestion(merged[0]);
        } else if (merged.length === 0) {
          setSearchError('No matching places found. Try an area, PIN code, or "13.0827, 80.2707".');
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setSearchError('Map search unavailable. Click directly on the map to drop a pin.');
        setResults([]);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    },
    [query, placePin, handleSelectSuggestion]
  );

  // Fast debounced autocomplete
  useEffect(() => {
    if (readOnly) return undefined;
    const q = query.trim();
    if (q.length < 3 || q === lastSelectedTextRef.current || parseCoordInput(q)) return undefined;
    const t = setTimeout(() => {
      runSearch(q);
    }, 300);
    return () => clearTimeout(t);
  }, [query, readOnly, runSearch]);

  const handleSearchKeyDown = (e) => {
    if (!showDropdown || results.length === 0) {
      if (e.key === 'Escape') setShowDropdown(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === 'Escape') {
      setShowDropdown(false);
    } else if (e.key === 'Enter' && activeIndex >= 0 && results[activeIndex]) {
      e.preventDefault();
      handleSelectSuggestion(results[activeIndex]);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setSearchError('Geolocation is not supported in this browser.');
      return;
    }
    setRevLoading(true);
    setSearchError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        placePin(pos.coords.latitude, pos.coords.longitude, true, 16);
      },
      () => {
        setRevLoading(false);
        setSearchError('Location permission denied. Search or click on the map instead.');
      },
      { timeout: 8000 }
    );
  };

  const handleRecenterChennai = () => {
    const map = mapRef.current;
    if (!map) return;
    map.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate: true });
  };

  const mapsLink =
    picked?.lat && picked?.lng
      ? `https://www.google.com/maps?q=${picked.lat},${picked.lng}`
      : query
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
        : null;

  const modalContent = (
    <div className="fixed inset-0 z-[1600] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-6xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-7 w-7 rounded-lg bg-rose-50 dark:bg-rose-950/50 flex items-center justify-center shrink-0">
              <MapPin className="h-4 w-4 text-rose-500" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white truncate">
                {title}
              </h3>
              <p className="text-[10.5px] text-slate-400 truncate">
                Chennai default view · {MAP_LAYER_OPTIONS.find((m) => m.id === mapMode)?.hint}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close map modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Interactive Map Container */}
        <div className="relative w-full h-[52vh] sm:h-[64vh] min-h-[280px] sm:min-h-[420px] flex-1 shrink-0 bg-slate-100 dark:bg-slate-800">
          <div
            ref={mapElRef}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 0 }}
          />

          {/* Top-left Google-Maps-style floating search bar with attractive Search button */}
          {!readOnly && (
            <div
              ref={searchBoxRef}
              className="absolute top-3 left-3 right-14 sm:right-auto sm:w-[440px] md:w-[470px] z-[1000]"
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (showDropdown && activeIndex >= 0 && results[activeIndex]) {
                    handleSelectSuggestion(results[activeIndex]);
                  } else {
                    runSearch(query, { autoJumpFirst: true });
                  }
                }}
                className="flex items-center gap-1.5 p-1.5 rounded-xl bg-white/98 backdrop-blur-sm border border-slate-200/90 shadow-xl focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/25 transition-all"
              >
                <div className="relative flex-1 min-w-0 flex items-center">
                  <Search className="h-4 w-4 text-blue-500 ml-2 shrink-0 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onClick={() => setSearchError('')}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setSearchError('');
                      setShowDropdown(true);
                    }}
                    onFocus={() => results.length > 0 && setShowDropdown(true)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder="Search area, street, landmark, PIN, or lat, lng..."
                    className="w-full h-8 pl-2 pr-7 bg-transparent text-slate-900 text-xs sm:text-[13px] font-medium placeholder:text-slate-400 focus:outline-none"
                    autoComplete="off"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        lastSelectedTextRef.current = '';
                        setResults([]);
                        setShowDropdown(false);
                        setSearchError('');
                      }}
                      className="absolute right-1 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={searching || query.trim().length < 2}
                  className="h-8 px-3.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:from-blue-300 disabled:to-indigo-300 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-all cursor-pointer shrink-0"
                >
                  {searching ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span className="hidden sm:inline">Finding</span>
                    </>
                  ) : (
                    <>
                      <Search className="h-3.5 w-3.5" />
                      <span>Search</span>
                    </>
                  )}
                </button>
              </form>

              {showDropdown && results.length > 0 && (
                <div className="mt-1.5 rounded-xl border border-slate-200 bg-white/98 backdrop-blur-sm shadow-2xl max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {results.map((item, idx) => {
                    const isActive = idx === activeIndex;
                    return (
                      <button
                        key={item.id || idx}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => handleSelectSuggestion(item)}
                        className={`w-full text-left px-3 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer ${
                          isActive ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`mt-0.5 h-6 w-6 rounded-full flex items-center justify-center shrink-0 ${
                            isActive ? 'bg-blue-600 text-white' : 'bg-slate-100 text-rose-500'
                          }`}
                        >
                          <MapPin className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {item.primary}
                            </span>
                            {item.badge && (
                              <span className="text-[9.5px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 shrink-0">
                                {item.badge}
                              </span>
                            )}
                          </div>
                          {item.secondary && (
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">
                              {item.secondary}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {searchError && (
                <p className="mt-1.5 px-3 py-1.5 rounded-lg bg-white/95 text-[11px] font-medium text-amber-700 border border-amber-200 shadow-sm">
                  {searchError}
                </p>
              )}
            </div>
          )}

          {/* Bottom-left Map Style Switcher (Street / Satellite / Hybrid) */}
          <div className="absolute bottom-3 left-3 z-[1000]">
            <div className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-white/95 backdrop-blur-sm border border-slate-200 shadow-lg">
              {MAP_LAYER_OPTIONS.map((opt) => {
                const LayerIcon = opt.Icon;
                const active = mapMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMapMode(opt.id)}
                    title={opt.hint}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <LayerIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right-side zoom, Chennai center & GPS controls */}
          <div className="absolute right-3 top-1/2 -translate-y-1/2 z-[1000] flex flex-col gap-1.5">
            <div className="bg-white border border-slate-200 rounded-lg shadow-md overflow-hidden flex flex-col">
              <button
                type="button"
                onClick={() => mapRef.current?.zoomIn()}
                className="h-8 w-8 flex items-center justify-center text-slate-700 hover:bg-slate-100 border-b border-slate-200 cursor-pointer"
                title="Zoom in"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => mapRef.current?.zoomOut()}
                className="h-8 w-8 flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer"
                title="Zoom out"
              >
                <Minus className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={handleRecenterChennai}
              className="h-8 w-8 bg-white border border-slate-200 rounded-lg shadow-md flex items-center justify-center text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 cursor-pointer"
              title="Center on Chennai"
            >
              <Navigation className="h-4 w-4" />
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={handleUseGps}
                className="h-8 w-8 bg-white border border-slate-200 rounded-lg shadow-md flex items-center justify-center text-slate-700 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                title="Use my current location"
              >
                <Crosshair className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Footer with selected address & Confirm button */}
        <div className="px-4 sm:px-5 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            {revLoading ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" /> Fetching address...
              </span>
            ) : picked ? (
              <div className="text-xs">
                <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {picked.formattedAddress || 'Selected pin location'}
                </p>
                <p className="text-[11px] text-slate-500 font-mono">
                  {picked.lat?.toFixed(6)}, {picked.lng?.toFixed(6)}
                  {picked.city ? ` · ${picked.city}` : ''}
                  {picked.zipCode ? ` (${picked.zipCode})` : ''}
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                {readOnly
                  ? 'No pinned coordinates recorded yet.'
                  : 'Search an area in Chennai or anywhere in India, paste coordinates, or click on the map.'}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {mapsLink && (
              <a
                href={mapsLink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Google Maps
              </a>
            )}
            {readOnly ? (
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            ) : (
              <button
                type="button"
                disabled={!picked}
                onClick={() => picked && onConfirm?.(picked)}
                className="h-8 px-5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:from-blue-300 disabled:to-indigo-300 disabled:cursor-not-allowed text-white text-xs font-bold shadow-sm cursor-pointer"
              >
                Confirm Location
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const ENTITY_PIN_COLORS = {
  Lead: '#2563eb',
  Account: '#6366f1',
  Contact: '#ec4899',
  Deal: '#059669',
  Opportunity: '#059669',
};

function buildRichPopupHtml(rec, entityLabel) {
  const safeName = escapeHtml(rec.name || entityLabel);
  const safeSub = escapeHtml(rec.subtitle || '');
  const safeAddr = escapeHtml(rec.address || '');
  const safeAddrLabel = escapeHtml(rec.addressLabel || `${entityLabel} Address`);
  const initials = safeName.slice(0, 2).toUpperCase();
  const safeAvatar = rec.avatar ? escapeHtml(rec.avatar) : '';
  const lat = Number(rec.lat);
  const lng = Number(rec.lng);
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;

  const infoRows = Array.isArray(rec.infoRows) && rec.infoRows.length > 0
    ? rec.infoRows
    : (safeSub ? [{ label: 'Details', value: rec.subtitle }] : []);

  const avatarHtml = safeAvatar
    ? `<img src="${safeAvatar}" alt="${safeName}" style="width:40px;height:40px;border-radius:9999px;object-fit:cover;flex-shrink:0;border:2px solid #e2e8f0;" />`
    : `<div style="width:40px;height:40px;border-radius:9999px;background:#e2e8f0;color:#475569;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;flex-shrink:0;">${initials}</div>`;

  const rowsHtml = infoRows.length > 0
    ? `<div style="margin-top:10px;">
        <div style="font-size:11.5px;font-weight:700;color:#0f172a;margin-bottom:6px;">${escapeHtml(entityLabel)} Info</div>
        <div style="display:flex;flex-direction:column;gap:4px;">
          ${infoRows.map((row) => `
            <div style="display:flex;align-items:flex-start;gap:10px;font-size:11px;line-height:1.35;">
              <span style="width:88px;flex-shrink:0;color:#64748b;text-align:right;font-weight:500;">${escapeHtml(row.label)}</span>
              <span style="flex:1;min-width:0;color:#0f172a;font-weight:600;word-break:break-word;">${escapeHtml(row.value || '—')}</span>
            </div>
          `).join('')}
        </div>
      </div>`
    : '';

  return `<div style="font-family:system-ui,-apple-system,sans-serif;width:270px;padding:4px 2px;">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
      ${avatarHtml}
      <div style="min-width:0;flex:1;">
        <button type="button" data-crm-map-edit="1" style="background:none;border:none;padding:0;margin:0;text-align:left;font-size:13.5px;font-weight:700;color:#2563eb;cursor:pointer;line-height:1.25;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block;">
          ${safeName}
        </button>
        ${safeSub ? `<div style="font-size:10.5px;color:#64748b;margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${safeSub}</div>` : ''}
      </div>
    </div>
    ${safeAddr ? `
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;">
        <div style="font-size:10.5px;font-weight:700;color:#334155;margin-bottom:2px;">${safeAddrLabel}</div>
        <div style="font-size:11px;color:#475569;line-height:1.35;">${safeAddr}</div>
      </div>
    ` : ''}
    ${rowsHtml}
    <div style="margin-top:12px;display:flex;justify-content:flex-end;gap:6px;">
      <a href="${directionsUrl}" target="_blank" rel="noreferrer" style="display:inline-flex;align-items:center;justify-content:center;padding:6px 14px;border-radius:7px;background:#2563eb;color:#ffffff;font-size:11.5px;font-weight:700;text-decoration:none;box-shadow:0 2px 6px rgba(37,99,235,0.3);">
        Get Directions
      </a>
    </div>
  </div>`;
}

/**
 * Embedded Map View plotting all filtered Leads / Contacts / Accounts / Deals with rich Zoho-style popups.
 * Supports Street / Satellite / Hybrid layers, defaulting to Chennai.
 */
export function CrmRecordsMapView({ records = [], entityLabel = 'Lead', onSelect }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileGroupRef = useRef(null);
  const [mapMode, setMapMode] = useState('street');

  const pinned = records.filter(
    (r) =>
      r.lat !== null &&
      r.lat !== undefined &&
      r.lng !== null &&
      r.lng !== undefined &&
      Number.isFinite(Number(r.lat)) &&
      Number.isFinite(Number(r.lng))
  );

  useEffect(() => {
    if (!containerRef.current) return undefined;
    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 11,
    });
    const group = buildTileLayerGroup('street').addTo(map);
    tileGroupRef.current = group;
    mapRef.current = map;

    const pinColor = ENTITY_PIN_COLORS[entityLabel] || '#2563eb';
    const markers = [];
    pinned.forEach((rec) => {
      const m = L.marker([Number(rec.lat), Number(rec.lng)], {
        icon: createPinIcon(pinColor),
      }).addTo(map);
      m.bindPopup(buildRichPopupHtml(rec, entityLabel), {
        maxWidth: 300,
        minWidth: 270,
        closeButton: true,
      });
      if (onSelect) {
        m.on('popupopen', (evt) => {
          const btn = evt.popup.getElement()?.querySelector('[data-crm-map-edit="1"]');
          if (btn) {
            btn.onclick = () => onSelect(rec.raw);
          }
        });
        m.on('dblclick', () => onSelect(rec.raw));
      }
      markers.push(m);
    });

    if (markers.length > 0) {
      const featureGroup = L.featureGroup(markers);
      map.fitBounds(featureGroup.getBounds().pad(0.25), { maxZoom: 14 });
    }

    const t = setTimeout(() => map.invalidateSize(), 150);

    return () => {
      clearTimeout(t);
      map.remove();
      mapRef.current = null;
      tileGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(pinned.map((p) => [p.id, p.lat, p.lng]))]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileGroupRef.current) {
      map.removeLayer(tileGroupRef.current);
      tileGroupRef.current = null;
    }
    tileGroupRef.current = buildTileLayerGroup(mapMode).addTo(map);
  }, [mapMode]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs">
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-rose-500" />
          {entityLabel} Map View ({pinned.length} pinned of {records.length})
        </span>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {MAP_LAYER_OPTIONS.map((opt) => {
              const LayerIcon = opt.Icon;
              const active = mapMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMapMode(opt.id)}
                  title={opt.hint}
                  className={`h-6 px-2 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                  }`}
                >
                  <LayerIcon className="h-3 w-3 shrink-0" />
                  <span className="hidden sm:inline">{opt.label}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-slate-400 hidden md:inline">
            Click any pin for {entityLabel} Info &amp; Directions
          </span>
        </div>
      </div>
      <div ref={containerRef} style={{ width: '100%', height: '560px', zIndex: 0 }} />
    </div>
  );
}

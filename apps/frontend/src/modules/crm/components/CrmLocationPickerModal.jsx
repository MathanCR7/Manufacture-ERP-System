import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react';

const DEFAULT_CENTER = [28.6139, 77.209]; // India default if no pin yet (matches reference map view)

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
  return {
    formattedAddress: data?.display_name || [flatNo, street, city, state, zipCode, country].filter(Boolean).join(', '),
    flatNo,
    street,
    city,
    state,
    country,
    zipCode,
    lat: data?.lat ? Number(Number(data.lat).toFixed(6)) : null,
    lng: data?.lon ? Number(Number(data.lon).toFixed(6)) : null,
  };
}

/**
 * Interactive Map Location Picker Modal ("Click to Pick a Location")
 * powered by Leaflet + OpenStreetMap + Nominatim (no API key required).
 * Works in both edit/pick mode and locate/view mode.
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
  const [searching, setSearching] = useState(false);
  const [revLoading, setRevLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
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

  const reverseGeocode = async (lat, lng) => {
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
      setQuery(parsed.formattedAddress);
    } catch {
      setPicked((prev) => ({
        formattedAddress: prev?.formattedAddress || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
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
  };

  const placePin = (lat, lng, shouldReverse = true, zoomTo = null) => {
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
          placePin(pos.lat, pos.lng, true);
        });
      }
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng([lat, lng]);
    }
    if (zoomTo) map.setView([lat, lng], zoomTo, { animate: true });
    else map.panTo([lat, lng], { animate: true });

    if (shouldReverse) reverseGeocode(lat, lng);
  };

  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const center = hasInitCoords ? [Number(initialValue.lat), Number(initialValue.lng)] : DEFAULT_CENTER;
    const zoom = hasInitCoords ? 15 : 11;

    const map = L.map(mapElRef.current, {
      center,
      zoom,
      zoomControl: false,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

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
      // Geocode text address automatically when viewing a record that has address text without saved lat/lng
      fetch(
        `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=1&q=${encodeURIComponent(initialValue.formattedAddress)}`,
        { headers: { 'Accept-Language': 'en' } }
      )
        .then((r) => (r.ok ? r.json() : []))
        .then((arr) => {
          if (Array.isArray(arr) && arr[0] && mapRef.current) {
            const parsed = parseNominatimAddress(arr[0]);
            if (parsed.lat !== null && parsed.lng !== null) {
              setPicked(parsed);
              placePin(parsed.lat, parsed.lng, false, 14);
            }
          }
        })
        .catch(() => { /* ignore geocoding network failure */ });
    }

    if (!readOnly) {
      map.on('click', (e) => {
        placePin(e.latlng.lat, e.latlng.lng, true);
      });
    }

    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runSearch = async (text) => {
    const q = String(text || query).trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    setSearchError('');
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&q=${encodeURIComponent(q)}`,
        { headers: { 'Accept-Language': 'en' } }
      );
      if (!resp.ok) throw new Error('Search failed');
      const data = await resp.json();
      setResults(Array.isArray(data) ? data : []);
      setShowDropdown(true);
      if (!data?.length) setSearchError('No matching places found.');
    } catch {
      setSearchError('Map search unavailable. Click directly on the map to drop a pin.');
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (readOnly) return undefined;
    const t = setTimeout(() => {
      const q = query.trim();
      if (q.length >= 3 && q !== (picked?.formattedAddress || '')) {
        runSearch(q);
      }
    }, 550);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const handleSelectSuggestion = (item) => {
    const parsed = parseNominatimAddress(item);
    setShowDropdown(false);
    setResults([]);
    setPicked(parsed);
    setQuery(parsed.formattedAddress);
    if (parsed.lat !== null && parsed.lng !== null) {
      placePin(parsed.lat, parsed.lng, false, 16);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setSearchError('Geolocation is not supported in this browser.');
      return;
    }
    setRevLoading(true);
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

  const mapsLink = picked?.lat && picked?.lng
    ? `https://www.google.com/maps?q=${picked.lat},${picked.lng}`
    : query
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
      : null;

  return (
    <div className="fixed inset-0 z-[1200] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-6xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header matching reference screenshot */}
        <div className="px-4 sm:px-5 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="h-4 w-4 text-rose-500 shrink-0" />
            <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white truncate">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close map modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Interactive Map Container */}
        <div className="relative flex-1 min-h-[380px] h-[62vh] bg-slate-100 dark:bg-slate-800">
          <div ref={mapElRef} className="w-full h-full z-0" />

          {/* Top-left floating search box ("Enter Location") */}
          {!readOnly && (
            <div className="absolute top-3 left-3 right-14 sm:right-auto sm:w-80 md:w-96 z-[500]">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runSearch(query);
                }}
                className="relative"
              >
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setShowDropdown(true);
                  }}
                  onFocus={() => results.length > 0 && setShowDropdown(true)}
                  placeholder="Enter Location"
                  className="w-full h-9 pl-8 pr-9 rounded-md border border-blue-400 bg-white text-slate-900 text-xs font-medium shadow-md focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                {searching && (
                  <Loader2 className="h-3.5 w-3.5 text-blue-600 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                )}
              </form>
              {showDropdown && results.length > 0 && (
                <div className="mt-1 rounded-md border border-slate-200 bg-white shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
                  {results.map((item, idx) => (
                    <button
                      key={`${item.place_id || idx}`}
                      type="button"
                      onClick={() => handleSelectSuggestion(item)}
                      className="w-full text-left px-3 py-2 hover:bg-blue-50 text-xs text-slate-700 flex items-start gap-2 cursor-pointer"
                    >
                      <MapPin className="h-3.5 w-3.5 text-rose-500 mt-0.5 shrink-0" />
                      <span className="leading-snug">{item.display_name}</span>
                    </button>
                  ))}
                </div>
              )}
              {searchError && (
                <p className="mt-1 px-2.5 py-1 rounded bg-white/95 text-[11px] font-medium text-amber-700 border border-amber-200 shadow-xs">
                  {searchError}
                </p>
              )}
            </div>
          )}

          {/* Right-side zoom & GPS controls matching reference screenshot */}
          <div className="absolute right-3 top-1/2 -translate-y-1/2 z-[500] flex flex-col gap-1.5">
            <div className="bg-white border border-slate-200 rounded-md shadow-md overflow-hidden flex flex-col">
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
            {!readOnly && (
              <button
                type="button"
                onClick={handleUseGps}
                className="h-8 w-8 bg-white border border-slate-200 rounded-md shadow-md flex items-center justify-center text-slate-700 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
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
                {readOnly ? 'No pinned coordinates recorded yet.' : 'Search a location above or click anywhere on the map to drop a pin.'}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {mapsLink && (
              <a
                href={mapsLink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Google Maps
              </a>
            )}
            {readOnly ? (
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            ) : (
              <button
                type="button"
                disabled={!picked}
                onClick={() => picked && onConfirm?.(picked)}
                className="h-8 px-5 rounded-md bg-blue-500 hover:bg-blue-600 disabled:bg-blue-300 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                Confirm
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Embedded Map View plotting all filtered Leads / Contacts with saved lat/lng pins.
 */
export function CrmRecordsMapView({ records = [], entityLabel = 'Lead', onSelect }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);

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
      zoom: 5,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);
    mapRef.current = map;

    const markers = [];
    pinned.forEach((rec) => {
      const m = L.marker([Number(rec.lat), Number(rec.lng)], {
        icon: createPinIcon(entityLabel === 'Lead' ? '#2563eb' : '#059669'),
      }).addTo(map);
      const safeName = String(rec.name || '').replace(/</g, '&lt;');
      const safeSub = String(rec.subtitle || '').replace(/</g, '&lt;');
      const safeAddr = String(rec.address || '').replace(/</g, '&lt;');
      m.bindPopup(
        `<div style="font-family:system-ui,sans-serif;min-width:170px;">
          <div style="font-weight:700;font-size:12.5px;color:#0f172a;">${safeName}</div>
          ${safeSub ? `<div style="font-size:11px;color:#475569;margin-top:2px;">${safeSub}</div>` : ''}
          ${safeAddr ? `<div style="font-size:10.5px;color:#64748b;margin-top:4px;">${safeAddr}</div>` : ''}
        </div>`
      );
      if (onSelect) {
        m.on('dblclick', () => onSelect(rec.raw));
      }
      markers.push(m);
    });

    if (markers.length > 0) {
      const group = L.featureGroup(markers);
      map.fitBounds(group.getBounds().pad(0.25), { maxZoom: 14 });
    }

    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(pinned.map((p) => [p.id, p.lat, p.lng]))]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
        <span className="font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-rose-500" />
          {entityLabel} Map View ({pinned.length} pinned of {records.length})
        </span>
        <span className="text-[11px] text-slate-400">
          Pick a location inside Edit {entityLabel} to add pins
        </span>
      </div>
      <div ref={containerRef} className="w-full h-[540px] z-0" />
    </div>
  );
}

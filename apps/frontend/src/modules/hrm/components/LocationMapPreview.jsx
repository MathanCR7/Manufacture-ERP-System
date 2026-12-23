import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export default function LocationMapPreview({ lat, lng, label = 'Location', color = '#10B981', height = '160px' }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
      return undefined;
    }

    const numLat = Number(lat);
    const numLng = Number(lng);

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const map = L.map(containerRef.current, {
      center: [numLat, numLng],
      zoom: 16,
      zoomControl: false,
      attributionControl: false,
      dragging: true,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    L.circleMarker([numLat, numLng], {
      radius: 9,
      fillColor: color,
      color: '#ffffff',
      weight: 3,
      opacity: 1,
      fillOpacity: 0.95,
    })
      .addTo(map)
      .bindPopup(label || `${numLat.toFixed(5)}, ${numLng.toFixed(5)}`);

    mapRef.current = map;

    setTimeout(() => {
      try { map.invalidateSize(); } catch {}
    }, 150);

    return () => {
      try { map.remove(); } catch {}
      mapRef.current = null;
    };
  }, [lat, lng, label, color]);

  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className="w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 z-0"
    />
  );
}

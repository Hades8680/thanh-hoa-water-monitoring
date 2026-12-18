import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { formatNumber } from '../api/client';

export interface MapStationItem {
  id: string;
  code: string;
  name: string;
  lat: number;
  lng: number;
  qualityStatus: 'GREEN' | 'YELLOW' | 'RED' | 'NO_DATA';
  stationStatus?: string;
  status?: string;
  wqci?: number | null;
  wqci24h?: number | null;
  utilityName: string;
  plantName: string;
  areaName: string;
}

export interface MapPlantItem {
  id: string;
  code: string;
  name: string;
  capacityM3Day: number;
  lat: number;
  lng: number;
  utilityName: string;
  areaName: string;
}

export interface MapServiceZoneItem {
  id: string;
  code: string;
  name: string;
  estimatedPopulation: number;
  isPopulationEstimated: boolean;
  polygonJson?: [number, number][] | null;
  plantName: string;
  utilityName: string;
  status: 'GREEN' | 'YELLOW' | 'RED' | 'NO_DATA';
}

const STATUS_COLOR: Record<string, string> = {
  GREEN: '#10b981',
  YELLOW: '#f59e0b',
  RED: '#e11d48',
  NO_DATA: '#64748b',
};

const STATUS_LABEL: Record<string, string> = {
  GREEN: 'Đạt chuẩn (Xanh)',
  YELLOW: 'Cảnh báo (Vàng)',
  RED: 'Vượt ngưỡng (Đỏ)',
  NO_DATA: 'Không đủ dữ liệu',
};

export function ThanhHoaMap({
  stations,
  plants = [],
  serviceZones = [],
  showPlants = false,
  showZones = false,
  showStations = true,
  selectedStationId,
  onSelectStation,
  heightClass = 'h-[360px]',
}: {
  stations: MapStationItem[];
  plants?: MapPlantItem[];
  serviceZones?: MapServiceZoneItem[];
  showPlants?: boolean;
  showZones?: boolean;
  showStations?: boolean;
  selectedStationId?: string | null;
  onSelectStation?: (stationId: string) => void;
  heightClass?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    if (mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [19.78, 105.76],
      zoom: 10,
      scrollWheelZoom: false,
    });

    // Allow Ctrl + mouse wheel to zoom the map while keeping normal wheel scroll smooth for the page
    const containerEl = containerRef.current;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (e.deltaY < 0) map.zoomIn();
        else if (e.deltaY > 0) map.zoomOut();
      }
    };
    containerEl.addEventListener('wheel', onWheel, { passive: false });

    const vietnamStreet = L.tileLayer(
      'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=vi',
      {
        attribution: '&copy; Google Maps',
        subdomains: ['0', '1', '2', '3'],
        maxZoom: 20,
      },
    );

    const esriStreet = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
      },
    );

    const esriSatellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 18,
      },
    );

    vietnamStreet.addTo(map);
    L.control
      .layers(
        {
          'Bản đồ Tiếng Việt': vietnamStreet,
          'Bản đồ hành chính (Esri)': esriStreet,
          'Ảnh vệ tinh (Esri)': esriSatellite,
        },
        undefined,
        { position: 'topright' },
      )
      .addTo(map);

    layersRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      containerEl.removeEventListener('wheel', onWheel);
      map.remove();
      mapRef.current = null;
      layersRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layersRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (showZones) {
      for (const z of serviceZones) {
        if (!Array.isArray(z.polygonJson) || z.polygonJson.length < 3) continue;
        const color = STATUS_COLOR[z.status] || STATUS_COLOR.NO_DATA;
        L.polygon(z.polygonJson, {
          color,
          weight: 1.5,
          fillColor: color,
          fillOpacity: 0.16,
        })
          .bindPopup(
            `<div class="text-xs space-y-1">
              <div class="font-semibold text-slate-900">${z.name}</div>
              <div class="text-slate-600">${z.utilityName} · ${z.plantName}</div>
              <div>Dân số phục vụ: <b>${formatNumber(z.estimatedPopulation)}</b> <span class="text-amber-700">(Ước tính)</span></div>
              <div>Trạng thái: <b>${STATUS_LABEL[z.status] || z.status}</b></div>
            </div>`,
          )
          .addTo(group);
      }
    }

    if (showPlants) {
      for (const p of plants) {
        const icon = L.divIcon({
          className: 'custom-plant-icon',
          html: `<div style="background:#0f172a;color:#fff;border:2px solid #fff;border-radius:4px;width:22px;height:22px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,0.3)">NM</div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        });
        L.marker([p.lat, p.lng], { icon })
          .bindPopup(
            `<div class="text-xs space-y-1">
              <div class="font-semibold text-slate-900">${p.name}</div>
              <div class="text-slate-600">${p.utilityName}</div>
              <div>Công suất thiết kế: <b>${formatNumber(p.capacityM3Day)} m³/ngày</b></div>
              <div>Địa bàn: ${p.areaName}</div>
            </div>`,
          )
          .addTo(group);
      }
    }

    if (showStations) {
      for (const st of stations) {
        const color = STATUS_COLOR[st.qualityStatus] || STATUS_COLOR.NO_DATA;
        const isSelected = selectedStationId === st.id;
        const isTouch =
          typeof window !== 'undefined' &&
          ('ontouchstart' in window || navigator.maxTouchPoints > 0);
        const touchBonus = isTouch ? 2.5 : 0;
        const marker = L.circleMarker([st.lat, st.lng], {
          radius: (isSelected ? 11 : st.qualityStatus === 'RED' ? 9 : 7.5) + touchBonus,
          fillColor: color,
          color: isSelected ? '#0f172a' : '#ffffff',
          weight: isSelected ? 3 : 2,
          fillOpacity: 0.92,
        });

        const wqciVal = st.wqci ?? st.wqci24h;
        marker.bindTooltip(
          `<div class="text-xs"><b>${st.code}</b> — ${st.name}<br/>${STATUS_LABEL[st.qualityStatus]} ${
            wqciVal !== null && wqciVal !== undefined ? `· WQCI ${wqciVal}%` : ''
          }</div>`,
          { direction: 'top', offset: [0, -6] },
        );

        marker.on('click', () => {
          onSelectStation?.(st.id);
        });

        marker.addTo(group);
      }
    }
  }, [
    stations,
    plants,
    serviceZones,
    showPlants,
    showZones,
    showStations,
    selectedStationId,
    onSelectStation,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedStationId) return;
    const found = stations.find((s) => s.id === selectedStationId);
    if (found) {
      map.flyTo([found.lat, found.lng], Math.max(map.getZoom(), 12), { duration: 0.5 });
    }
  }, [selectedStationId, stations]);

  return (
    <div className={`relative isolate z-0 w-full overflow-hidden rounded-xl border border-slate-200 ${heightClass}`}>
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute bottom-6 sm:bottom-3 left-2 sm:left-3 z-10 flex flex-wrap gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-white/95 px-2 py-1 sm:px-2.5 sm:py-1.5 text-[10px] sm:text-[11px] font-medium text-slate-700 shadow-sm backdrop-blur max-w-[calc(100%-16px)]">
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Đạt chuẩn
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Cảnh báo
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-600" /> Vượt ngưỡng
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Không đủ DL
        </span>
      </div>
    </div>
  );
}

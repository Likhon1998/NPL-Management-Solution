import { cn } from '../../utils/cn';

/** Schematic (not survey-accurate) outline of Bangladesh as [lng, lat] points. */
const OUTLINE: [number, number][] = [
  [88.45, 26.63], [88.85, 26.45], [89.05, 26.3], [89.55, 26.2], [89.75, 26.05], [89.85, 25.65], [89.8, 25.3], [90.1, 25.2], [90.7, 25.15], [91.05, 25.18],
  [91.5, 25.15], [91.9, 25.1], [92.1, 24.95], [92.25, 24.9], [92.2, 24.55], [92.0, 24.3], [91.85, 24.15], [91.6, 24.05], [91.35, 23.85], [91.25, 23.55],
  [91.35, 23.25], [91.6, 23.05], [91.85, 23.3], [92.2, 23.35], [92.45, 22.8], [92.65, 22.0], [92.5, 21.5], [92.35, 21.1], [92.33, 20.6], [92.05, 21.2],
  [91.95, 21.9], [91.8, 22.35], [91.45, 22.75], [91.0, 22.5], [90.8, 22.2], [90.55, 22.0], [90.3, 21.85], [89.65, 21.8], [89.2, 21.75], [89.05, 21.85],
  [89.05, 22.1], [88.95, 22.35], [88.85, 22.6], [88.75, 22.95], [88.9, 23.2], [88.6, 23.55], [88.7, 23.9], [88.3, 24.3], [88.05, 24.55], [88.1, 24.85],
  [88.2, 25.1], [88.1, 25.35], [88.45, 25.6], [88.3, 25.9], [88.1, 26.2], [88.2, 26.45],
];

const W = 420;
const H = 600;
const LNG0 = 87.9;
const LNG1 = 92.8;
const LAT0 = 20.5;
const LAT1 = 26.8;

export function project(lat: number, lng: number): [number, number] {
  return [((lng - LNG0) / (LNG1 - LNG0)) * W, ((LAT1 - lat) / (LAT1 - LAT0)) * H];
}

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  kind: 'branch' | 'rm' | 'checkin';
  label: string;
  color?: string;
  verified?: boolean;
  selected?: boolean;
}

export interface MapRoute {
  id: string;
  points: { lat: number; lng: number }[];
  color?: string;
  label?: string;
}

/** Major cities shown as reference anchors on the schematic map. */
const CITIES: { name: string; lat: number; lng: number; capital?: boolean }[] = [
  { name: 'Dhaka', lat: 23.81, lng: 90.41, capital: true },
  { name: 'Chattogram', lat: 22.36, lng: 91.78 },
  { name: 'Khulna', lat: 22.85, lng: 89.54 },
  { name: 'Rajshahi', lat: 24.36, lng: 88.64 },
  { name: 'Sylhet', lat: 24.9, lng: 91.87 },
  { name: 'Barishal', lat: 22.7, lng: 90.35 },
  { name: 'Bogura', lat: 24.85, lng: 89.37 },
  { name: 'Rangpur', lat: 25.74, lng: 89.27 },
  { name: 'Cumilla', lat: 23.46, lng: 91.18 },
  { name: 'Mymensingh', lat: 24.75, lng: 90.4 },
];

/** Schematic river courses (Jamuna, Padma, Meghna) as [lat, lng] polylines. */
const RIVERS: [number, number][][] = [
  [[26.1, 89.9], [25.6, 89.8], [25.0, 89.7], [24.4, 89.6], [23.9, 89.8], [23.6, 90.2], [23.3, 90.5], [22.9, 90.8], [22.4, 91.0], [21.9, 91.3]],
  [[24.0, 88.1], [23.9, 88.6], [23.8, 89.2], [23.7, 89.8], [23.6, 90.2]],
  [[25.0, 91.2], [24.5, 91.1], [24.0, 91.0], [23.7, 90.9], [23.3, 90.6], [22.8, 90.9], [22.2, 91.2]],
];

const initialsOf = (label: string) =>
  label
    .replace(/\[.*$/, '')
    .replace(/\(.*$/, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();

export function BangladeshMap({
  markers,
  routes,
  onSelect,
  className,
}: {
  markers: MapMarker[];
  routes?: MapRoute[];
  onSelect?: (id: string) => void;
  className?: string;
}) {
  const path = OUTLINE.map(([lng, lat], i) => `${i === 0 ? 'M' : 'L'}${project(lat, lng).map((n) => n.toFixed(1)).join(',')}`).join(' ') + ' Z';
  const order = { branch: 0, checkin: 1, rm: 2 } as const;
  const selected = markers.find((m) => m.selected);
  const [selX, selY] = selected ? project(selected.lat, selected.lng) : [0, 0];
  const selName = selected ? selected.label.replace(/\[.*$/, '').replace(/\(.*$/, '').trim() : '';
  const selPillW = Math.min(190, Math.max(74, selName.length * 5.6 + 26));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cn('h-full w-full', className)} role="img" aria-label="Schematic map of Bangladesh showing branches, Recovery Managers and simulated GPS routes">
      <defs>
        <pattern id="map-grid" width="30" height="30" patternUnits="userSpaceOnUse">
          <path d="M30 0H0V30" fill="none" stroke="#dbe7f3" strokeWidth="0.5" />
        </pattern>
        <linearGradient id="map-water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f2f8fd" />
          <stop offset="100%" stopColor="#e2eef9" />
        </linearGradient>
        <linearGradient id="map-land" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#e9f2fc" />
          <stop offset="55%" stopColor="#d7e7f7" />
          <stop offset="100%" stopColor="#c3daf2" />
        </linearGradient>
        <filter id="map-land-shadow" x="-8%" y="-8%" width="116%" height="116%">
          <feDropShadow dx="0" dy="3" stdDeviation="5" floodColor="#173a74" floodOpacity="0.28" />
        </filter>
      </defs>
      <rect width={W} height={H} fill="url(#map-water)" />
      <rect width={W} height={H} fill="url(#map-grid)" />
      <path d={path} fill="url(#map-land)" stroke="#1d4e79" strokeWidth="1.6" strokeLinejoin="round" filter="url(#map-land-shadow)" />
      {/* schematic rivers */}
      {RIVERS.map((river, i) => (
        <path key={i} d={river.map(([lat, lng], j) => `${j === 0 ? 'M' : 'L'}${project(lat, lng).map((n) => n.toFixed(1)).join(',')}`).join(' ')} fill="none" stroke="#7fb3e8" strokeWidth={i === 0 ? 5 : 3.5} strokeLinecap="round" opacity={0.55} />
      ))}
      {/* reference cities */}
      {CITIES.map((c) => {
        const [x, y] = project(c.lat, c.lng);
        return (
          <g key={c.name} pointerEvents="none">
            {c.capital ? (
              <>
                <circle cx={x} cy={y} r={5.5} fill="none" stroke="#b91c1c" strokeWidth={1.2} />
                <circle cx={x} cy={y} r={2.2} fill="#b91c1c" />
              </>
            ) : (
              <circle cx={x} cy={y} r={2} fill="#4a6b8a" />
            )}
            <text x={x + 7} y={y + 3} fontSize={c.capital ? 10.5 : 9} fontWeight={c.capital ? 700 : 600} fill={c.capital ? '#7f1d1d' : '#3c5a76'}>
              {c.name}
            </text>
          </g>
        );
      })}
      {/* compass */}
      <g transform={`translate(${W - 34},38)`} pointerEvents="none">
        <circle r={15} fill="#ffffff" fillOpacity={0.88} stroke="#b7cbe3" />
        <polygon points="0,-10 3.5,2 0,-0.5 -3.5,2" fill="#ce1f25" />
        <polygon points="0,10 3.5,-2 0,0.5 -3.5,-2" fill="#173a74" opacity={0.65} />
        <text y={-19} textAnchor="middle" fontSize={9} fontWeight={700} fill="#173a74">N</text>
      </g>
      {/* scale bar (approx: 100 km across mid-latitudes) */}
      <g transform="translate(14,578)" pointerEvents="none">
        <rect x={0} y={0} width={43} height={4} fill="#173a74" />
        <rect x={43} y={0} width={43} height={4} fill="#ffffff" stroke="#173a74" strokeWidth={0.6} />
        <text x={0} y={-4} fontSize={8} fill="#47617e">0</text>
        <text x={43} y={-4} textAnchor="middle" fontSize={8} fill="#47617e">50</text>
        <text x={86} y={-4} textAnchor="end" fontSize={8} fill="#47617e">100 km</text>
      </g>
      <text x={W - 10} y={H - 10} textAnchor="end" fontSize={9} fill="#7d94ad">Fictional coordinates · Schematic map (not to scale)</text>

      {routes?.map((rt) => {
        if (rt.points.length < 2) return null;
        const pts = rt.points.map((p) => project(p.lat, p.lng).map((n) => n.toFixed(1)).join(',')).join(' ');
        return (
          <g key={rt.id}>
            {rt.label && <title>{rt.label}</title>}
            <polyline fill="none" stroke={rt.color ?? '#0284c7'} strokeWidth="2.5" strokeDasharray="5 3" strokeLinecap="round" strokeLinejoin="round" points={pts} />
          </g>
        );
      })}

      {[...markers].sort((a, b) => order[a.kind] - order[b.kind]).map((m) => {
        const [x, y] = project(m.lat, m.lng);
        const common = { onClick: () => onSelect?.(m.id), style: { cursor: onSelect ? 'pointer' : 'default' } };
        if (m.kind === 'branch')
          return (
            <g key={m.id} {...common}>
              <title>{m.label}</title>
              <rect x={x - 5} y={y - 5} width={10} height={10} fill="#5b7a99" stroke="#fff" strokeWidth="1.4" rx={2} />
              <circle cx={x} cy={y} r={1.8} fill="#fff" />
            </g>
          );
        if (m.kind === 'checkin')
          return (
            <g key={m.id} {...common}>
              <title>{m.label}</title>
              <circle cx={x} cy={y} r={m.selected ? 7 : 4.5} fill={m.verified === false ? '#ef4444' : m.verified ? '#10b981' : m.color ?? '#0284c7'} fillOpacity={0.92} stroke="#fff" strokeWidth="1.4" />
            </g>
          );
        const color = m.color ?? '#173a74';
        return (
          <g key={m.id} {...common}>
            <title>{m.label}</title>
            {m.selected && (
              <>
                <circle cx={x} cy={y} r={30} fill="none" stroke={color} strokeWidth={1.2} strokeDasharray="4 3" strokeOpacity={0.65} />
                <circle cx={x} cy={y} r={14} fill="none" stroke={color} strokeWidth={1.4} strokeOpacity={0.5}>
                  <animate attributeName="r" values="12;22" dur="1.8s" repeatCount="indefinite" />
                  <animate attributeName="stroke-opacity" values="0.55;0" dur="1.8s" repeatCount="indefinite" />
                </circle>
              </>
            )}
            <circle cx={x} cy={y} r={m.selected ? 12 : 9} fill="none" stroke={color} strokeOpacity={0.35} strokeWidth={5} />
            <circle cx={x} cy={y} r={m.selected ? 10.5 : 8} fill={color} stroke="#fff" strokeWidth="2" />
            <text x={x} y={y + 2.6} textAnchor="middle" fontSize={m.selected ? 7.5 : 6.5} fontWeight={700} fill="#fff" pointerEvents="none">
              {initialsOf(m.label)}
            </text>
          </g>
        );
      })}

      {/* selected RM name pill, kept inside the map bounds */}
      {selected && (
        <g pointerEvents="none">
          <rect x={Math.max(6, Math.min(selX - selPillW / 2, W - selPillW - 6))} y={Math.max(6, selY - 52)} width={selPillW} height={19} rx={9.5} fill="#0f2c52" fillOpacity={0.94} stroke="#ffffff" strokeWidth={1} />
          <circle cx={Math.max(6, Math.min(selX - selPillW / 2, W - selPillW - 6)) + 11} cy={Math.max(6, selY - 52) + 9.5} r={3.4} fill={selected.color ?? '#38bdf8'} stroke="#fff" strokeWidth={1} />
          <text x={Math.max(6, Math.min(selX - selPillW / 2, W - selPillW - 6)) + 18} y={Math.max(6, selY - 52) + 13} fontSize={9} fontWeight={700} fill="#ffffff">
            {selName.length > 26 ? `${selName.slice(0, 25)}…` : selName}
          </text>
        </g>
      )}
    </svg>
  );
}

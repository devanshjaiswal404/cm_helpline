import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Map as LeafletMap } from 'leaflet';
import {
  ArrowUpRight,
  Filter,
  MapPin,
  RotateCcw,
} from 'lucide-react';
import { CircleMarker, MapContainer, TileLayer, Tooltip } from 'react-leaflet';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Cluster, Grievance, Intervention } from '../types';

export interface OverviewTabProps {
  clusters: Cluster[];
  grievances: Grievance[];
  interventions: Intervention[];
  loading: boolean;
  lastSyncedAt: string | null;
  onSelectCluster: (clusterId: string) => void;
}

const DEFAULT_DISTRICTS = ['Bhopal', 'Indore', 'Jabalpur', 'Ujjain'] as const;
const MP_CENTER: [number, number] = [23.2599, 77.4126];
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

interface MarkerColors {
  stroke: string;
  fill: string;
  badgeClass: string;
  label: string;
}

function getClusterRiskStyle(cluster: Cluster): MarkerColors {
  if (cluster.false_closure_flag || cluster.risk_score >= 85) {
    return {
      stroke: '#b91c1c',
      fill: '#ef4444',
      badgeClass: 'bg-rose-50 text-rose-700 ring-rose-200',
      label: cluster.false_closure_flag ? 'Force-Closure Signal' : 'Critical Risk',
    };
  }
  if (cluster.risk_score >= 70) {
    return {
      stroke: '#b45309',
      fill: '#f59e0b',
      badgeClass: 'bg-amber-50 text-amber-700 ring-amber-200',
      label: 'Elevated Risk',
    };
  }
  return {
    stroke: '#1d4ed8',
    fill: '#3b82f6',
    badgeClass: 'bg-sky-50 text-sky-700 ring-sky-200',
    label: 'Watchlist',
  };
}

export function OverviewTab({
  clusters,
  grievances,
  interventions,
  loading,
  lastSyncedAt,
  onSelectCluster,
}: OverviewTabProps) {
  const [selectedDistrict, setSelectedDistrict] = useState<string>('All');
  const [selectedDepartment, setSelectedDepartment] = useState<string>('All');
  const [mountNow] = useState<number>(() => Date.now());
  const mapInstanceRef = useRef<LeafletMap | null>(null);

  useEffect(() => {
    return () => {
      const map = mapInstanceRef.current;
      mapInstanceRef.current = null;
      if (map) {
        try {
          map.remove();
        } catch {
          // react-leaflet may already tear down the map container on unmount
        }
      }
    };
  }, []);

  const handleResetFilters = useCallback(() => {
    setSelectedDistrict('All');
    setSelectedDepartment('All');
  }, []);

  const referenceNow = useMemo(() => {
    if (lastSyncedAt) {
      const parsed = Date.parse(lastSyncedAt);
      if (!Number.isNaN(parsed)) {
        return parsed;
      }
    }
    return mountNow;
  }, [lastSyncedAt, mountNow]);

  const districtOptions = useMemo(() => {
    const set = new Set<string>(DEFAULT_DISTRICTS);
    clusters.forEach((c) => {
      if (c.district) set.add(c.district);
    });
    grievances.forEach((g) => {
      if (g.district) set.add(g.district);
    });
    return ['All', ...Array.from(set)];
  }, [clusters, grievances]);

  const departmentOptions = useMemo(() => {
    const set = new Set<string>();
    clusters.forEach((c) => {
      if (c.department) set.add(c.department);
    });
    grievances.forEach((g) => {
      if (g.department) set.add(g.department);
    });
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [clusters, grievances]);

  const filteredClusters = useMemo(
    () =>
      clusters.filter((cluster) => {
        const matchDistrict =
          selectedDistrict === 'All' || cluster.district === selectedDistrict;
        const matchDept =
          selectedDepartment === 'All' || cluster.department === selectedDepartment;
        return matchDistrict && matchDept;
      }),
    [clusters, selectedDistrict, selectedDepartment]
  );

  const filteredGrievances = useMemo(
    () =>
      grievances.filter((grievance) => {
        const matchDistrict =
          selectedDistrict === 'All' || grievance.district === selectedDistrict;
        const matchDept =
          selectedDepartment === 'All' || grievance.department === selectedDepartment;
        return matchDistrict && matchDept;
      }),
    [grievances, selectedDistrict, selectedDepartment]
  );

  const filteredInterventions = useMemo(() => {
    if (selectedDistrict === 'All' && selectedDepartment === 'All') {
      return interventions;
    }
    const clusterIds = new Set(filteredClusters.map((c) => c.id));
    return interventions.filter((intervention) =>
      clusterIds.has(intervention.cluster_id)
    );
  }, [filteredClusters, interventions, selectedDepartment, selectedDistrict]);

  const kpis = useMemo(() => {
    const totalGrievances = filteredGrievances.length;
    const reopenedTickets = filteredGrievances.filter(
      (g) => g.reopen_count > 0 || g.status.toLowerCase() === 'reopened'
    ).length;
    const unassignedTickets = filteredGrievances.filter(
      (g) => g.cluster_id === null
    ).length;

    const avgRepeatRate =
      filteredClusters.length > 0
        ? filteredClusters.reduce((acc, c) => acc + c.repeat_rate, 0) /
          filteredClusters.length
        : totalGrievances > 0
          ? (reopenedTickets / totalGrievances) * 100
          : 0;

    const activeClusters = filteredClusters.length;
    const forceClosureCount = filteredClusters.filter(
      (c) => c.false_closure_flag
    ).length;

    const totalInterventions = filteredInterventions.length;
    const inProgressInterventions = filteredInterventions.filter(
      (i) => i.status.toLowerCase() === 'in_progress'
    ).length;

    return {
      totalGrievances,
      reopenedTickets,
      unassignedTickets,
      avgRepeatRate,
      activeClusters,
      forceClosureCount,
      totalInterventions,
      inProgressInterventions,
    };
  }, [filteredClusters, filteredGrievances, filteredInterventions]);

  const sortedTrendAlerts = useMemo(
    () => [...filteredClusters].sort((a, b) => b.spike_pct - a.spike_pct),
    [filteredClusters]
  );

  const volumeChartData = useMemo(() => {
    const targetDistricts =
      selectedDistrict === 'All'
        ? Array.from(
            new Set<string>([
              ...DEFAULT_DISTRICTS,
              ...filteredGrievances.map((g) => g.district).filter(Boolean),
            ])
          )
        : [selectedDistrict];

    return targetDistricts.map((district) => {
      let prev23Days = 0;
      let last7Days = 0;

      for (const grievance of filteredGrievances) {
        if (grievance.district !== district) continue;
        const createdMs = Date.parse(grievance.created_at);
        if (Number.isNaN(createdMs)) continue;
        const ageMs = Math.max(0, referenceNow - createdMs);
        if (ageMs <= SEVEN_DAYS_MS) {
          last7Days += 1;
        } else if (ageMs <= THIRTY_DAYS_MS) {
          prev23Days += 1;
        }
      }

      return {
        district,
        prev23Days,
        last7Days,
      };
    });
  }, [filteredGrievances, referenceNow, selectedDistrict]);

  const filtersActive = selectedDistrict !== 'All' || selectedDepartment !== 'All';

  return (
    <div className="space-y-6">
      {/* 4-Column Flat Hairline Stat Row */}
      <section
        aria-label="Key telemetry indicators"
        className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4"
      >
        <div className="p-6">
          <div className="text-3xl font-semibold tracking-tight text-slate-900">
            {loading ? '—' : kpis.totalGrievances}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-700">
            Total Grievances
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {kpis.reopenedTickets} reopened • {kpis.unassignedTickets} unassigned
          </div>
        </div>

        <div className="p-6 sm:border-t sm:border-slate-200 xl:border-t-0">
          <div className="text-3xl font-semibold tracking-tight text-slate-900">
            {loading ? '—' : `${kpis.avgRepeatRate.toFixed(1)}%`}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-700">
            Avg Repeat-Complaint Rate
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Cluster repeat incidence
          </div>
        </div>

        <div className="p-6 sm:border-t sm:border-slate-200 xl:border-t-0">
          <div className="text-3xl font-semibold tracking-tight text-slate-900">
            {loading ? '—' : kpis.activeClusters}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-700">
            Active Root-Cause Clusters
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {kpis.forceClosureCount} force-closure signal{kpis.forceClosureCount === 1 ? '' : 's'}
          </div>
        </div>

        <div className="p-6 sm:border-t sm:border-slate-200 xl:border-t-0">
          <div className="text-3xl font-semibold tracking-tight text-slate-900">
            {loading ? '—' : kpis.totalInterventions}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-700">
            Preventive Interventions
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {kpis.inProgressInterventions} in progress
          </div>
        </div>
      </section>

      {/* Crisp Filter Bar */}
      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <Filter className="h-4 w-4 text-slate-500" aria-hidden="true" />
          <span>Jurisdiction &amp; Department Filters</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label
              htmlFor="overview-district-filter"
              className="text-xs font-medium text-slate-600"
            >
              District
            </label>
            <select
              id="overview-district-filter"
              value={selectedDistrict}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
            >
              {districtOptions.map((district) => (
                <option key={district} value={district}>
                  {district === 'All' ? 'All Districts' : district}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="overview-dept-filter"
              className="text-xs font-medium text-slate-600"
            >
              Department
            </label>
            <select
              id="overview-dept-filter"
              value={selectedDepartment}
              onChange={(e) => setSelectedDepartment(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
            >
              {departmentOptions.map((dept) => (
                <option key={dept} value={dept}>
                  {dept === 'All' ? 'All Departments' : dept}
                </option>
              ))}
            </select>
          </div>

          {filtersActive && (
            <button
              type="button"
              onClick={handleResetFilters}
              aria-label="Reset jurisdiction and department filters"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </section>

      {/* Main Split: Leaflet Command Map (left 7 cols) + Cluster List & Chart (right 5 cols) */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Interactive Leaflet Map */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-6 xl:col-span-7">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-slate-700" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">
                  Madhya Pradesh Hotspot Map
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Circle size reflects risk score. Click any marker to open its workspace.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-red-500" />
                Risk &ge; 85 / Force-Closure
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Risk 70–84
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-blue-500" />
                Risk &lt; 70
              </span>
            </div>
          </div>

          <div className="relative overflow-hidden rounded-lg border border-slate-200">
            <MapContainer
              ref={mapInstanceRef}
              center={MP_CENTER}
              zoom={7}
              scrollWheelZoom
              className="z-0 h-[440px] w-full"
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              {filteredClusters
                .filter(
                  (cluster) =>
                    Number.isFinite(cluster.lat) && Number.isFinite(cluster.lon)
                )
                .map((cluster) => {
                  const style = getClusterRiskStyle(cluster);
                  const radius = Math.max(
                    9,
                    Math.min(24, Math.round((cluster.risk_score / 100) * 22))
                  );
                  return (
                    <CircleMarker
                      key={cluster.id}
                      center={[cluster.lat, cluster.lon]}
                      radius={radius}
                      pathOptions={{
                        color: style.stroke,
                        fillColor: style.fill,
                        fillOpacity: 0.72,
                        weight: 2,
                      }}
                      eventHandlers={{
                        click: () => onSelectCluster(cluster.id),
                      }}
                    >
                      <Tooltip direction="top" offset={[0, -8]} opacity={0.97}>
                        <div className="min-w-[200px] space-y-1 text-xs">
                          <div className="font-semibold text-slate-900">
                            {cluster.district} — {cluster.block_ward}
                          </div>
                          <div className="text-slate-700">{cluster.title}</div>
                          <div className="flex items-center justify-between gap-3 pt-1 text-[11px] font-medium text-slate-600">
                            <span>Repeat: {cluster.repeat_rate}%</span>
                            <span className="text-red-700">
                              Spike: +{cluster.spike_pct}%
                            </span>
                          </div>
                          <div className="pt-0.5 text-[10px] font-medium text-blue-600">
                            Click marker to inspect in Workspace
                          </div>
                        </div>
                      </Tooltip>
                    </CircleMarker>
                  );
                })}
            </MapContainer>

            {!loading && filteredClusters.length === 0 && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-900/5">
                <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-700">
                  {!filtersActive && clusters.length === 0
                    ? 'No live grievances or clusters recorded yet.'
                    : 'No root-cause clusters match the selected filters.'}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Cluster Alerts + Volume Comparison Chart */}
        <div className="flex flex-col gap-6 xl:col-span-5">
          {/* Emerging Trend Alerts */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Emerging Trend Alerts
              </h2>
              <span className="text-xs text-slate-500">
                Sorted by 7-day spike
              </span>
            </div>

            {loading ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-16 animate-pulse rounded-lg bg-slate-100"
                  />
                ))}
              </div>
            ) : sortedTrendAlerts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                {!filtersActive && clusters.length === 0
                  ? 'No live grievances recorded yet.'
                  : 'No trend alerts for current filter selection.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border-t border-slate-200">
                {sortedTrendAlerts.map((cluster) => (
                  <button
                    key={cluster.id}
                    type="button"
                    onClick={() => onSelectCluster(cluster.id)}
                    aria-label={`Inspect ${cluster.district} ${cluster.block_ward}: ${cluster.title}`}
                    className="group flex w-full items-start justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {cluster.district} — {cluster.block_ward}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                          +{cluster.spike_pct}% spike
                        </span>
                        {cluster.false_closure_flag && (
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                            Force-Closure
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-600">
                        {cluster.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>{cluster.department}</span>
                        <span>•</span>
                        <span>Risk {cluster.risk_score}</span>
                        <span>•</span>
                        <span>Repeat {cluster.repeat_rate}%</span>
                      </div>
                    </div>
                    <ArrowUpRight
                      className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-colors group-hover:text-blue-600"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 23-day vs Last-7-day Volume Comparison Chart */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="mb-3">
              <h2 className="text-base font-semibold text-slate-900">
                District Grievance Surge (Prev 23d vs Last 7d)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Complaint intake shift comparing baseline 23-day window to the most recent 7 days.
              </p>
            </div>

            {!loading && filteredGrievances.length === 0 ? (
              <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                {!filtersActive && grievances.length === 0
                  ? 'No live grievances recorded yet.'
                  : 'No grievances match the selected filters.'}
              </div>
            ) : (
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={volumeChartData}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis
                      dataKey="district"
                      tick={{ fill: '#475569', fontSize: 12 }}
                      axisLine={{ stroke: '#cbd5e1' }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#475569', fontSize: 12 }}
                      axisLine={{ stroke: '#cbd5e1' }}
                    />
                    <RechartsTooltip
                      contentStyle={{
                        borderRadius: '0.5rem',
                        borderColor: '#e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      dataKey="prev23Days"
                      name="Previous 23 Days"
                      fill="#94a3b8"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="last7Days"
                      name="Last 7 Days"
                      fill="#2563eb"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

export default OverviewTab;

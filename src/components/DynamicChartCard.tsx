import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bookmark, BookmarkCheck, Download } from 'lucide-react';
import type { DynamicChartSpec } from '../types/scivision';
import { exportRowsToCsv } from '../services/api';

interface DynamicChartCardProps {
  chart: DynamicChartSpec;
  height?: number;
  isSaved?: boolean;
  onSave?: (chart: DynamicChartSpec) => void;
  onInspectPoint?: (point: Record<string, string | number | null>, chartId: string) => void;
}

const TOOLTIP_STYLE = {
  backgroundColor: '#04070D',
  border: '1px solid #1E293B',
  borderRadius: '8px',
  color: '#F1F5F9',
  fontSize: '12px',
  fontFamily: 'Source Code Pro, monospace',
};

export function DynamicChartCard({
  chart,
  height = 290,
  isSaved = false,
  onSave,
  onInspectPoint,
}: DynamicChartCardProps) {
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => new Set());
  const hasData = Array.isArray(chart.data) && chart.data.length > 0;
  const showBrush = hasData && chart.data.length > 14 && chart.kind !== 'scatter';

  const toggleSeries = (dataKey: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(dataKey)) {
        next.delete(dataKey);
      } else if (next.size < Math.max(1, chart.series.length - 1)) {
        next.add(dataKey);
      }
      return next;
    });
  };

  const handleLegendClick = (entry: unknown) => {
    const e = entry as { dataKey?: string } | undefined;
    if (e?.dataKey && typeof e.dataKey === 'string') {
      toggleSeries(e.dataKey);
    }
  };

  const handleChartClick = (state: unknown) => {
    if (!onInspectPoint) return;
    const s = state as {
      activePayload?: Array<{ payload?: Record<string, string | number | null> }>;
    } | null;
    const row = s?.activePayload?.[0]?.payload;
    if (row) onInspectPoint(row, chart.id);
  };

  const handleExport = () => {
    if (!hasData) return;
    const keySet = new Set<string>();
    for (const row of chart.data) {
      for (const k of Object.keys(row)) keySet.add(k);
    }
    const cols = Array.from(keySet).map((k) => ({ key: k, label: k }));
    exportRowsToCsv(chart.id, cols, chart.data);
  };

  return (
    <section className="flex flex-col gap-3 border border-dark-outline-variant bg-dark-surface-container-low p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-title text-[15px] font-semibold text-dark-on-surface">
              {chart.title}
            </h3>
            {chart.provenance && (
              <span className="border border-dark-primary/30 bg-dark-primary-container/15 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-dark-primary">
                {chart.provenance}
              </span>
            )}
          </div>
          <p className="max-w-[68ch] font-body text-[12px] leading-relaxed text-dark-on-surface-variant">
            {chart.description}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {hasData && (
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1 whitespace-nowrap border border-dark-outline-variant bg-dark-surface-container px-2.5 py-1 font-label text-[11px] text-dark-on-surface-variant transition-colors hover:border-dark-primary hover:text-dark-on-surface"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>
          )}
          {onSave && hasData && (
            <button
              type="button"
              onClick={() => onSave(chart)}
              className={`inline-flex items-center gap-1 whitespace-nowrap border px-2.5 py-1 font-label text-[11px] transition-colors ${
                isSaved
                  ? 'border-dark-primary/50 bg-dark-primary-container/25 text-dark-primary'
                  : 'border-dark-outline-variant bg-dark-surface-container text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface'
              }`}
            >
              {isSaved ? (
                <BookmarkCheck className="h-3.5 w-3.5" />
              ) : (
                <Bookmark className="h-3.5 w-3.5" />
              )}
              <span>{isSaved ? 'Saved' : 'Save'}</span>
            </button>
          )}
        </div>
      </div>

      {!hasData ? (
        <div className="flex h-44 items-center justify-center border-y border-dark-outline-variant bg-dark-surface-container-lowest/60 p-4 text-center">
          <p className="font-body text-[13px] text-dark-on-surface-variant">
            No verified numeric observations were returned for this visualisation.
          </p>
        </div>
      ) : (
        <div
          className="w-full border-t border-dark-outline-variant bg-dark-surface-container-lowest/55 pt-3 pr-1"
          style={{ height: showBrush ? height + 28 : height }}
        >
          <ResponsiveContainer width="100%" height="100%">
            {chart.kind === 'line' ? (
              <LineChart
                data={chart.data}
                margin={{ top: 10, right: 18, left: 6, bottom: showBrush ? 8 : 20 }}
                onClick={handleChartClick}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis
                  dataKey={chart.xKey}
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'Source Code Pro, monospace' }}
                  label={
                    showBrush
                      ? undefined
                      : {
                          value: `${chart.xLabel}${chart.xUnit ? ` (${chart.xUnit})` : ''}`,
                          position: 'insideBottom',
                          offset: -12,
                          fill: '#94A3B8',
                          fontSize: 11,
                        }
                  }
                />
                <YAxis
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'Source Code Pro, monospace' }}
                  label={{
                    value: `${chart.yLabel}${chart.yUnit ? ` (${chart.yUnit})` : ''}`,
                    angle: -90,
                    position: 'insideLeft',
                    fill: '#94A3B8',
                    fontSize: 11,
                  }}
                />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '6px', cursor: 'pointer' }}
                  onClick={handleLegendClick}
                />
                {chart.series.map((s) => (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2}
                    dot={chart.data.length <= 24 ? { r: 2.5 } : false}
                    activeDot={{ r: 5 }}
                    connectNulls
                    hide={hiddenKeys.has(s.key)}
                  />
                ))}
                {showBrush && (
                  <Brush
                    dataKey={chart.xKey}
                    height={22}
                    stroke="#22D3EE"
                    fill="#081224"
                    travellerWidth={8}
                  />
                )}
              </LineChart>
            ) : chart.kind === 'area' ? (
              <AreaChart
                data={chart.data}
                margin={{ top: 10, right: 18, left: 6, bottom: showBrush ? 8 : 20 }}
                onClick={handleChartClick}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis
                  dataKey={chart.xKey}
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'Source Code Pro, monospace' }}
                  label={
                    showBrush
                      ? undefined
                      : {
                          value: `${chart.xLabel}${chart.xUnit ? ` (${chart.xUnit})` : ''}`,
                          position: 'insideBottom',
                          offset: -12,
                          fill: '#94A3B8',
                          fontSize: 11,
                        }
                  }
                />
                <YAxis
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'Source Code Pro, monospace' }}
                  label={{
                    value: `${chart.yLabel}${chart.yUnit ? ` (${chart.yUnit})` : ''}`,
                    angle: -90,
                    position: 'insideLeft',
                    fill: '#94A3B8',
                    fontSize: 11,
                  }}
                />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '6px', cursor: 'pointer' }}
                  onClick={handleLegendClick}
                />
                {chart.series.map((s) => (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    fill={s.color}
                    fillOpacity={0.14}
                    strokeWidth={2}
                    connectNulls
                    hide={hiddenKeys.has(s.key)}
                  />
                ))}
                {showBrush && (
                  <Brush
                    dataKey={chart.xKey}
                    height={22}
                    stroke="#22D3EE"
                    fill="#081224"
                    travellerWidth={8}
                  />
                )}
              </AreaChart>
            ) : chart.kind === 'scatter' ? (
              <ScatterChart margin={{ top: 10, right: 18, left: 6, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis
                  type="number"
                  dataKey={chart.xKey}
                  name={chart.xLabel}
                  unit={chart.xUnit ? ` ${chart.xUnit}` : ''}
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'Source Code Pro, monospace' }}
                  label={{
                    value: `${chart.xLabel}${chart.xUnit ? ` (${chart.xUnit})` : ''}`,
                    position: 'insideBottom',
                    offset: -12,
                    fill: '#94A3B8',
                    fontSize: 11,
                  }}
                />
                <YAxis
                  type="number"
                  dataKey={chart.yKey || chart.series[0]?.key}
                  name={chart.yLabel}
                  unit={chart.yUnit ? ` ${chart.yUnit}` : ''}
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'Source Code Pro, monospace' }}
                  label={{
                    value: `${chart.yLabel}${chart.yUnit ? ` (${chart.yUnit})` : ''}`,
                    angle: -90,
                    position: 'insideLeft',
                    fill: '#94A3B8',
                    fontSize: 11,
                  }}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: '#475569' }}
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value: unknown, name: unknown) => [String(value), String(name)]}
                  labelFormatter={(_label, payload) => {
                    const row = payload?.[0]?.payload as Record<string, unknown> | undefined;
                    return row && typeof row.name === 'string' ? row.name : '';
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Scatter
                  name={chart.series[0]?.label || chart.yLabel}
                  data={chart.data}
                  fill={chart.series[0]?.color || '#22D3EE'}
                  fillOpacity={0.82}
                  onClick={(point) => {
                    if (onInspectPoint && point?.payload) {
                      onInspectPoint(point.payload as Record<string, string | number | null>, chart.id);
                    }
                  }}
                />
              </ScatterChart>
            ) : (
              <BarChart
                data={chart.data}
                margin={{ top: 10, right: 18, left: 6, bottom: showBrush ? 8 : 20 }}
                onClick={handleChartClick}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis
                  dataKey={chart.xKey}
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'Source Code Pro, monospace' }}
                  label={
                    showBrush
                      ? undefined
                      : {
                          value: `${chart.xLabel}${chart.xUnit ? ` (${chart.xUnit})` : ''}`,
                          position: 'insideBottom',
                          offset: -12,
                          fill: '#94A3B8',
                          fontSize: 11,
                        }
                  }
                />
                <YAxis
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'Source Code Pro, monospace' }}
                  allowDecimals={chart.yUnit !== 'count'}
                  label={{
                    value: `${chart.yLabel}${chart.yUnit ? ` (${chart.yUnit})` : ''}`,
                    angle: -90,
                    position: 'insideLeft',
                    fill: '#94A3B8',
                    fontSize: 11,
                  }}
                />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '6px', cursor: 'pointer' }}
                  onClick={handleLegendClick}
                />
                {chart.series.map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    fill={s.color}
                    radius={[4, 4, 0, 0]}
                    hide={hiddenKeys.has(s.key)}
                  />
                ))}
                {showBrush && (
                  <Brush
                    dataKey={chart.xKey}
                    height={22}
                    stroke="#22D3EE"
                    fill="#081224"
                    travellerWidth={8}
                  />
                )}
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dark-outline-variant/60 pt-2.5 text-[11px] text-dark-on-surface-variant">
        <span className="font-mono">
          Source: {chart.source}
          {chart.dateRange ? ` · ${chart.dateRange}` : ''}
        </span>
        <span className="font-mono tabular-nums">
          {hasData
            ? `${chart.data.length} observations${
                chart.series.length > 1 ? ' · click legend to toggle' : ''
              }${onInspectPoint ? ' · click point to inspect' : ''}`
            : 'No points'}
        </span>
      </div>
    </section>
  );
}

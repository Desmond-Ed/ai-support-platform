import type { ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AnalyticsTimeseries } from '../../services/api';

const COLORS = {
  cyan: '#67e8f9',
  amber: '#fcd34d',
  emerald: '#6ee7b7',
  violet: '#c4b5fd',
  rose: '#fda4af',
  grid: '#1e293b',
  axis: '#94a3b8',
};

const tooltipStyle = {
  backgroundColor: '#020617',
  border: '1px solid #1e293b',
  borderRadius: '0.5rem',
  color: '#e2e8f0',
  fontSize: '0.75rem',
};

const axisTick = { fill: COLORS.axis, fontSize: 11 };

function shortDate(value: string): string {
  return value.slice(5);
}

function ChartCard({
  title,
  subtitle,
  children,
  testId,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  testId: string;
}) {
  return (
    <section data-testid={testId} className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
      <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
      <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
      <div className="mt-4 h-56 w-full">{children}</div>
    </section>
  );
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center text-sm text-slate-500">{message}</div>
  );
}

export function AnalyticsCharts({ data }: { data: AnalyticsTimeseries }) {
  const { satisfaction } = data;
  const averageRating = satisfaction.averageRating;

  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-2" data-testid="analytics-charts">
      <ChartCard testId="chart-daily-conversations" title="Daily conversations" subtitle="New conversations per UTC day">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data.series} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
            <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" />
            <XAxis dataKey="date" minTickGap={24} tick={axisTick} tickFormatter={shortDate} />
            <YAxis allowDecimals={false} tick={axisTick} />
            <Tooltip contentStyle={tooltipStyle} />
            <Line
              dataKey="conversationsCreated"
              dot={false}
              name="Conversations"
              stroke={COLORS.cyan}
              strokeWidth={2}
              type="monotone"
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard testId="chart-ticket-volume" title="Ticket volume" subtitle="Tickets created vs resolved per UTC day">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data.series} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
            <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" />
            <XAxis dataKey="date" minTickGap={24} tick={axisTick} tickFormatter={shortDate} />
            <YAxis allowDecimals={false} tick={axisTick} />
            <Tooltip contentStyle={tooltipStyle} />
            <Legend wrapperStyle={{ fontSize: '0.75rem' }} />
            <Line
              dataKey="ticketsCreated"
              dot={false}
              name="Created"
              stroke={COLORS.amber}
              strokeWidth={2}
              type="monotone"
            />
            <Line
              dataKey="ticketsResolved"
              dot={false}
              name="Resolved"
              stroke={COLORS.emerald}
              strokeWidth={2}
              type="monotone"
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        testId="chart-ai-resolution-rate"
        title="AI resolution rate"
        subtitle="Share of conversations resolved without a human"
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data.series} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" />
            <XAxis dataKey="date" minTickGap={24} tick={axisTick} tickFormatter={shortDate} />
            <YAxis domain={[0, 100]} tick={axisTick} tickFormatter={(value) => `${value}%`} />
            <Tooltip contentStyle={tooltipStyle} formatter={(value) => `${value}%`} />
            <Line
              dataKey="aiResolutionRate"
              dot={false}
              name="AI resolution rate"
              stroke={COLORS.violet}
              strokeWidth={2}
              type="monotone"
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        testId="chart-weekly-conversations"
        title="Weekly activity"
        subtitle="Conversations and tickets grouped by week (Monday start)"
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.weekly} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
            <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="weekStart" minTickGap={16} tick={axisTick} tickFormatter={shortDate} />
            <YAxis allowDecimals={false} tick={axisTick} />
            <Tooltip contentStyle={tooltipStyle} />
            <Legend wrapperStyle={{ fontSize: '0.75rem' }} />
            <Bar
              dataKey="conversationsCreated"
              fill={COLORS.cyan}
              name="Conversations"
              radius={[3, 3, 0, 0]}
            />
            <Bar dataKey="ticketsCreated" fill={COLORS.amber} name="Tickets" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard testId="chart-popular-topics" title="Popular topics" subtitle="Closed-topic classification; null means unclassified">
        {data.topics.length === 0 ? (
          <EmptyChart message="No customer messages in this range." />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data.topics}
              layout="vertical"
              margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
            >
              <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" horizontal={false} />
              <XAxis allowDecimals={false} tick={axisTick} type="number" />
              <YAxis dataKey="topic" tick={axisTick} type="category" width={92} />
              <Tooltip contentStyle={tooltipStyle} />
              <Bar dataKey="count" fill={COLORS.rose} name="Mentions" radius={[0, 3, 3, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      <ChartCard
        testId="chart-customer-satisfaction"
        title="Customer satisfaction"
        subtitle={
          averageRating === null
            ? 'No feedback in this range'
            : `Average ${averageRating.toFixed(2)} / 5 from ${satisfaction.totalFeedback} responses`
        }
      >
        {satisfaction.totalFeedback === 0 ? (
          <EmptyChart message="No feedback in this range." />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={satisfaction.distribution}
              margin={{ top: 4, right: 8, left: -24, bottom: 0 }}
            >
              <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="rating" tick={axisTick} tickFormatter={(value) => `${value}★`} />
              <YAxis allowDecimals={false} tick={axisTick} />
              <Tooltip contentStyle={tooltipStyle} />
              <Bar dataKey="count" fill={COLORS.emerald} name="Responses" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </ChartCard>
    </div>
  );
}

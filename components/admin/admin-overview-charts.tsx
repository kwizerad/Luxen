"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export function DailyVisitRateChart({ data }: { data: Array<Record<string, any>> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
        <defs>
          <linearGradient id="colorVisitRate" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.35} />
            <stop offset="95%" stopColor="#06B6D4" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--admin-border)" vertical={false} />
        <XAxis dataKey="date" stroke="var(--admin-muted)" fontSize={11} tickLine={false} />
        <YAxis
          stroke="var(--admin-muted)"
          fontSize={11}
          tickLine={false}
          unit="%"
          domain={[0, 100]}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: "var(--admin-card-bg)",
            borderColor: "var(--admin-border)",
            borderRadius: "12px",
            fontSize: "12px",
          }}
          formatter={(value: any, name: any) => {
            if (name === "ratePercent") return [`${value}%`, "Daily Visit Rate"];
            return [value, name];
          }}
        />
        <Area
          type="monotone"
          dataKey="ratePercent"
          name="ratePercent"
          stroke="#06B6D4"
          strokeWidth={2}
          fillOpacity={1}
          fill="url(#colorVisitRate)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function TrafficActivityChart({ data }: { data: Array<Record<string, any>> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id="colorUsers" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#6366F1" stopOpacity={0.4} />
            <stop offset="95%" stopColor="#6366F1" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="colorAttempts" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#22C55E" stopOpacity={0.4} />
            <stop offset="95%" stopColor="#22C55E" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--admin-border)" vertical={false} />
        <XAxis dataKey="name" stroke="var(--admin-muted)" fontSize={11} tickLine={false} />
        <YAxis stroke="var(--admin-muted)" fontSize={11} tickLine={false} />
        <Tooltip
          contentStyle={{
            backgroundColor: "var(--admin-card-bg)",
            borderColor: "var(--admin-border)",
            borderRadius: "12px",
            fontSize: "12px",
          }}
        />
        <Area
          type="monotone"
          dataKey="users"
          stroke="#6366F1"
          strokeWidth={2}
          fillOpacity={1}
          fill="url(#colorUsers)"
        />
        <Area
          type="monotone"
          dataKey="attempts"
          stroke="#22C55E"
          strokeWidth={2}
          fillOpacity={1}
          fill="url(#colorAttempts)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function RegistrationVelocityChart({ data }: { data: Array<Record<string, any>> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--admin-border)" vertical={false} />
        <XAxis dataKey="day" stroke="var(--admin-muted)" fontSize={11} tickLine={false} />
        <YAxis stroke="var(--admin-muted)" fontSize={11} tickLine={false} />
        <Tooltip
          contentStyle={{
            backgroundColor: "var(--admin-card-bg)",
            borderColor: "var(--admin-border)",
            borderRadius: "12px",
            fontSize: "12px",
          }}
        />
        <Bar dataKey="students" fill="#38BDF8" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

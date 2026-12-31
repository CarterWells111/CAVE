import { Ionicons } from "@expo/vector-icons";
import { memo, useMemo, useRef, useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";

import { darkTheme, lightTheme } from "../../core/design/theme";
import { useTheme } from "../../core/design/theme-provider";
import { BottomSheet } from "../../core/ui/bottom-sheet";
import { Card } from "../../core/ui/Card";
import { buildGrowthSeries, type GrowthData, type GrowthMetric, type GrowthRange, type GrowthSeries } from "./growth-records";

export const GROWTH_METRICS: ReadonlyArray<{ key: GrowthMetric; label: string; unit: string }> = [
  { key: "journal", label: "记录手记", unit: "篇" },
  { key: "review", label: "阶段回顾", unit: "次" },
  { key: "journey", label: "学习旅程", unit: "次" },
  { key: "ai", label: "使用 AI", unit: "次" },
];
export const GROWTH_RANGES: ReadonlyArray<{ key: GrowthRange; label: string }> = [
  { key: "week", label: "1周" }, { key: "month", label: "一个月" },
  { key: "halfYear", label: "半年" }, { key: "all", label: "所有" },
];

const chartColors = {
  dark: { journal: "#65ADFF", review: "#FFB45B", journey: darkTheme.color.primary, ai: "#BB9AFF" },
  light: { journal: "#1B69B2", review: "#B45A00", journey: lightTheme.color.primary, ai: "#814AB7" },
};

export function GrowthChart({ data, now }: { data: GrowthData; now?: Date }) {
  const theme = useTheme();
  const [range, setRange] = useState<GrowthRange>("week");
  const [choosing, setChoosing] = useState(false);
  const [details, setDetails] = useState(false);
  const detailsTrigger = useRef<View>(null);
  const series = useMemo(() => buildGrowthSeries(data, range, now ?? new Date()), [data, range, now]);
  const empty = GROWTH_METRICS.every(metric => series.totals[metric.key] === 0);
  const rangeLabel = GROWTH_RANGES.find(item => item.key === range)!.label;
  return <Card accessible={false} style={{ padding: theme.space.md }}>
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm }}>
      <Text accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.color.text, flexShrink: 1 }}>我的成长记录</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={"选择成长记录显示区间，当前" + rangeLabel}
        accessibilityState={{ expanded: choosing }} onPress={() => setChoosing(value => !value)}
        style={({ pressed }) => ({ minHeight: theme.size.minimumTouchTarget, flexDirection: "row", alignItems: "center", gap: theme.space.xs,
          paddingHorizontal: theme.space.compact, borderRadius: theme.radius.pill, backgroundColor: pressed ? theme.color.surfacePressed : theme.color.surfaceAccent })}>
        <Text style={{ ...theme.typography.caption, color: theme.color.text }}>{rangeLabel}</Text>
        <Ionicons name={choosing ? "chevron-up" : "chevron-down"} color={theme.color.textSecondary} size={15} />
      </Pressable>
    </View>
    {choosing ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space.xs }}>
      {GROWTH_RANGES.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={"显示" + item.label + "的成长记录"}
        accessibilityState={{ selected: range === item.key }} onPress={() => { setRange(item.key); setChoosing(false); }}
        style={({ pressed }) => ({ minHeight: theme.size.minimumTouchTarget, flexGrow: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: theme.space.compact,
          borderRadius: theme.radius.pill, backgroundColor: range === item.key
            ? pressed ? theme.color.primaryPressed : theme.color.primary
            : pressed ? theme.color.surfacePressed : theme.color.surfaceAccent })}>
        <Text style={{ ...theme.typography.caption, color: range === item.key ? theme.color.onPrimary : theme.color.text }}>{item.label}</Text>
      </Pressable>)}
    </View> : null}
    <Text style={{ ...theme.typography.caption, color: theme.color.textSecondary }}>把走过的每一步，慢慢连成线。</Text>
    <GrowthPlot series={series} rangeLabel={rangeLabel} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space.sm }}>
      {GROWTH_METRICS.map(metric => <View key={metric.key} style={{
        flexDirection: "row", alignItems: "center", flexGrow: 1, minWidth: "45%", maxWidth: "100%", gap: theme.space.sm,
        backgroundColor: theme.color.surfaceMuted, borderRadius: theme.radius.sm, padding: theme.space.sm,
      }}>
        <View style={{ width: theme.space.sm, height: theme.space.sm, borderRadius: theme.radius.pill, backgroundColor: chartColors[theme.name][metric.key] }} />
        <Text selectable style={{ ...theme.typography.caption, color: theme.color.textSecondary, flexGrow: 1, flexShrink: 1 }}>{metric.label}</Text>
        <Text selectable style={{ ...theme.typography.cardTitle, color: theme.color.text, fontVariant: ["tabular-nums"] }}>{series.totals[metric.key]}</Text>
      </View>)}
    </View>
    <Pressable ref={detailsTrigger} accessibilityRole="button" accessibilityLabel="查看按时间的活动明细"
      accessibilityState={{ expanded: details }} onPress={() => setDetails(true)}
      style={({ pressed }) => ({ minHeight: theme.size.minimumTouchTarget, flexDirection: "row", alignItems: "center",
        justifyContent: "space-between", paddingHorizontal: theme.space.sm, borderRadius: theme.radius.sm,
        backgroundColor: pressed ? theme.color.surfacePressed : "transparent" })}>
      <Text style={{ ...theme.typography.button, color: theme.color.primary, flexShrink: 1 }}>查看时间明细</Text>
      <Ionicons name="chevron-forward" color={theme.color.primary} size={theme.size.iconSmall} />
    </Pressable>
    <BottomSheet title="成长记录时间明细" visible={details} onClose={() => setDetails(false)} returnFocusRef={detailsTrigger}>
      <GrowthDetails series={series} rangeLabel={rangeLabel} />
    </BottomSheet>
    {empty ? <Text style={{ ...theme.typography.caption, color: theme.color.textTertiary }}>这段时间还没有可显示的活动，按自己的节奏慢慢开始。</Text> : null}
  </Card>;
}

type GrowthChartSectionProps = { series: GrowthSeries; rangeLabel: string };

const GrowthPlot = memo(function GrowthPlot({ series, rangeLabel }: GrowthChartSectionProps) {
  const theme = useTheme();
  const colors = chartColors[theme.name];
  const [width, setWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const maximum = Math.max(4, Math.ceil(Math.max(0, ...series.buckets.flatMap(bucket =>
    GROWTH_METRICS.map(metric => bucket.counts[metric.key]))) / 4) * 4);
  const label = { ...theme.typography.numericLabel, color: theme.color.textTertiary, fontVariant: ["tabular-nums" as const] };
  const tickHeight = Math.ceil(label.lineHeight * fontScale);
  const plotHeight = Math.max(142, 3 * tickHeight);
  const x = (index: number) => width * index / Math.max(1, series.buckets.length - 1);
  const y = (value: number) => plotHeight * (1 - value / maximum);
  const ticks = [maximum, maximum / 2, 0];
  const last = series.buckets.length - 1;
  const labels = [...new Set([0, Math.floor(last / 2), last])];
  return <View accessible accessibilityRole="image"
    accessibilityLabel={rangeLabel + "活动折线图，" + GROWTH_METRICS.map(metric => metric.label + series.totals[metric.key] + metric.unit).join("，")}
    style={{ flexDirection: "row", gap: theme.space.sm, width: "100%" }}>
    <View style={{ height: plotHeight + tickHeight, alignItems: "flex-end", justifyContent: "space-between" }}>
      {ticks.map(value => <Text key={value} style={label}>{value}</Text>)}
    </View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <View testID="growth-plot-area" onLayout={event => setWidth(event.nativeEvent.layout.width)}
        style={{ marginHorizontal: theme.space.xs, marginVertical: tickHeight / 2, height: plotHeight }}>
        {ticks.map(value => <View key={value} style={{
          position: "absolute", left: 0, right: 0, top: y(value), height: 1, backgroundColor: theme.color.borderSoft,
        }} />)}
        {width > 0 && GROWTH_METRICS.map(metric => <View key={metric.key} accessible={false}>
          {series.buckets.slice(1).map((bucket, index) => {
            const x1 = x(index), x2 = x(index + 1), y1 = y(series.buckets[index]!.counts[metric.key]), y2 = y(bucket.counts[metric.key]);
            const length = Math.hypot(x2 - x1, y2 - y1);
            return <View key={bucket.key} style={{ position: "absolute", left: (x1 + x2) / 2 - length / 2,
              top: (y1 + y2) / 2 - 1, height: 2, width: length, borderRadius: 1, backgroundColor: colors[metric.key],
              transform: [{ rotate: Math.atan2(y2 - y1, x2 - x1) + "rad" }] }} />;
          })}
          {series.buckets.map((bucket, index) => bucket.counts[metric.key] > 0 ? <View key={bucket.key}
            style={{ position: "absolute", left: x(index) - 3, top: y(bucket.counts[metric.key]) - 3,
              width: 6, height: 6, borderRadius: 3, backgroundColor: colors[metric.key] }} /> : null)}
        </View>)}
      </View>
      <View style={{ flexDirection: "row", gap: theme.space.xs }}>
        {labels.map(index => <Text key={index} style={{
          ...label, flex: 1, textAlign: index === 0 ? "left" : index === last ? "right" : "center",
        }}>{series.buckets[index]?.label}</Text>)}
      </View>
    </View>
  </View>;
});

function GrowthDetails({ series, rangeLabel }: GrowthChartSectionProps) {
  const theme = useTheme();
  const date = (value: Date) => `${value.getFullYear()}年${value.getMonth() + 1}月${value.getDate()}日`;
  return <>
    <Text style={{ ...theme.typography.caption, color: theme.color.textSecondary }}>{rangeLabel}</Text>
    {series.buckets.map(bucket => {
      const last = new Date(bucket.end.getTime() - 1);
      const firstDate = date(bucket.start), lastDate = date(last);
      return <View key={bucket.key} style={{ gap: theme.space.xs }}>
        <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.text }}>
          {firstDate === lastDate ? firstDate : firstDate + " — " + lastDate}
        </Text>
        <Text selectable style={{ ...theme.typography.caption, color: theme.color.textSecondary }}>
          {GROWTH_METRICS.map(metric => metric.label + bucket.counts[metric.key] + metric.unit).join("，")}
        </Text>
      </View>;
    })}
  </>;
}

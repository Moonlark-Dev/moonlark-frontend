<script setup lang="ts">
import { useDark } from "@vueuse/core";
import {
    CandlestickSeries,
    ColorType,
    CrosshairMode,
    HistogramSeries,
    LineStyle,
    TickMarkType,
    createChart,
    type IChartApi,
    type IPriceLine,
    type ISeriesApi,
    type MouseEventParams,
    type Time,
    type UTCTimestamp,
} from "lightweight-charts";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import type { TradeCandle, TradeTimeframe } from "../utils/trade";

const props = withDefaults(
    defineProps<{
        candles: TradeCandle[];
        timeframe: TradeTimeframe;
        dayOpen?: number;
        loading?: boolean;
    }>(),
    {
        dayOpen: undefined,
        loading: false,
    },
);

const UTC8_OFFSET_SECONDS = 8 * 3600;
const UP_COLOR = "#E74C3C";
const DOWN_COLOR = "#2ECC71";
const UP_VOLUME_COLOR = "rgba(231, 76, 60, 0.45)";
const DOWN_VOLUME_COLOR = "rgba(46, 204, 113, 0.45)";

const darkMode = useDark();
const chartContainerRef = ref<HTMLElement | null>(null);
const hoveredCandle = ref<TradeCandle | null>(null);

let chart: IChartApi | null = null;
let candleSeries: ISeriesApi<"Candlestick", Time> | null = null;
let volumeSeries: ISeriesApi<"Histogram", Time> | null = null;
let dayOpenLine: IPriceLine | null = null;
let resizeObserver: ResizeObserver | null = null;
let candleByTime = new Map<number, TradeCandle>();
let lastTimeframe: TradeTimeframe | null = null;
let hadCandlesBefore = false;

function pad2(n: number): string {
    return String(n).padStart(2, "0");
}

function toUtc8Parts(time: Time): { year: number; month: number; day: number; hour: number; minute: number } | null {
    if (typeof time === "number") {
        const d = new Date((time + UTC8_OFFSET_SECONDS) * 1000);
        return {
            year: d.getUTCFullYear(),
            month: d.getUTCMonth() + 1,
            day: d.getUTCDate(),
            hour: d.getUTCHours(),
            minute: d.getUTCMinutes(),
        };
    }
    if (typeof time === "string") {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(time);
        if (!match) return null;
        return {
            year: Number(match[1]),
            month: Number(match[2]),
            day: Number(match[3]),
            hour: 0,
            minute: 0,
        };
    }
    if (time && typeof time === "object" && "year" in time) {
        return {
            year: time.year,
            month: time.month,
            day: time.day,
            hour: 0,
            minute: 0,
        };
    }
    return null;
}

function formatCrosshairTime(time: Time): string {
    const p = toUtc8Parts(time);
    if (!p) return "";
    if (props.timeframe === "1d") {
        return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
    }
    return `${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

function formatTickMark(time: Time, tickMarkType: TickMarkType): string {
    const p = toUtc8Parts(time);
    if (!p) return "";
    if (props.timeframe === "1d") {
        if (tickMarkType === TickMarkType.Year) return `${p.year}`;
        if (tickMarkType === TickMarkType.Month) return `${p.year}-${pad2(p.month)}`;
        return `${pad2(p.month)}-${pad2(p.day)}`;
    }
    if (
        tickMarkType === TickMarkType.DayOfMonth ||
        tickMarkType === TickMarkType.Month ||
        tickMarkType === TickMarkType.Year
    ) {
        return `${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`;
    }
    return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

function buildThemeOptions(isDark: boolean) {
    return {
        layout: {
            background: { type: ColorType.Solid, color: "transparent" },
            textColor: isDark ? "#cbd5e1" : "#334155",
            attributionLogo: false,
        },
        grid: {
            vertLines: { color: isDark ? "rgba(148, 163, 184, 0.1)" : "rgba(100, 116, 139, 0.12)" },
            horzLines: { color: isDark ? "rgba(148, 163, 184, 0.1)" : "rgba(100, 116, 139, 0.12)" },
        },
        rightPriceScale: {
            borderColor: isDark ? "rgba(148, 163, 184, 0.24)" : "rgba(100, 116, 139, 0.24)",
        },
        timeScale: {
            borderColor: isDark ? "rgba(148, 163, 184, 0.24)" : "rgba(100, 116, 139, 0.24)",
        },
        crosshair: {
            mode: CrosshairMode.Normal,
            vertLine: {
                color: isDark ? "rgba(148, 163, 184, 0.45)" : "rgba(71, 85, 105, 0.4)",
                labelBackgroundColor: isDark ? "#334155" : "#475569",
            },
            horzLine: {
                color: isDark ? "rgba(148, 163, 184, 0.45)" : "rgba(71, 85, 105, 0.4)",
                labelBackgroundColor: isDark ? "#334155" : "#475569",
            },
        },
    };
}

function updateDayOpenLine() {
    if (!candleSeries) return;
    if (dayOpenLine) {
        candleSeries.removePriceLine(dayOpenLine);
        dayOpenLine = null;
    }
    if (props.dayOpen != null && Number.isFinite(props.dayOpen) && props.dayOpen > 0 && props.candles.length > 0) {
        dayOpenLine = candleSeries.createPriceLine({
            price: props.dayOpen,
            color: darkMode.value ? "rgba(148, 163, 184, 0.78)" : "rgba(100, 116, 139, 0.78)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: "今开",
        });
    }
}

function syncChartData() {
    if (!chart || !candleSeries || !volumeSeries) return;

    const sortedMap = new Map<number, TradeCandle>();
    for (const c of props.candles) {
        if (Number.isFinite(c.time)) {
            sortedMap.set(c.time, c);
        }
    }
    const sorted = Array.from(sortedMap.values()).sort((a, b) => a.time - b.time);
    candleByTime = sortedMap;

    candleSeries.setData(
        sorted.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
        })),
    );
    volumeSeries.setData(
        sorted.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.volume,
            color: c.close >= c.open ? UP_VOLUME_COLOR : DOWN_VOLUME_COLOR,
        })),
    );

    updateDayOpenLine();

    const shouldFit = sorted.length > 0 && (!hadCandlesBefore || lastTimeframe !== props.timeframe);
    if (shouldFit) {
        chart.timeScale().fitContent();
    }
    hadCandlesBefore = sorted.length > 0;
    lastTimeframe = props.timeframe;
}

const activeCandle = computed<TradeCandle | null>(() => {
    if (hoveredCandle.value) return hoveredCandle.value;
    if (props.candles.length === 0) return null;
    return props.candles[props.candles.length - 1] ?? null;
});

const isCandleUp = computed(() => {
    if (!activeCandle.value) return true;
    return activeCandle.value.close >= activeCandle.value.open;
});

function formatPrice(val: number): string {
    return val.toFixed(2);
}

function formatVolume(val: number): string {
    return Number.isInteger(val) ? String(val) : val.toFixed(0);
}

onMounted(() => {
    const container = chartContainerRef.value;
    if (!container) return;

    const width = Math.max(container.clientWidth, 240);
    const height = Math.max(container.clientHeight, 160);

    chart = createChart(container, {
        width,
        height,
        ...buildThemeOptions(darkMode.value),
        localization: {
            locale: "zh-CN",
            timeFormatter: formatCrosshairTime,
        },
        timeScale: {
            ...buildThemeOptions(darkMode.value).timeScale,
            timeVisible: props.timeframe === "5m",
            secondsVisible: false,
            rightOffset: 3,
            barSpacing: props.timeframe === "5m" ? 8 : 12,
            minBarSpacing: 3,
            tickMarkFormatter: formatTickMark,
        },
        handleScroll: {
            mouseWheel: true,
            pressedMouseMove: true,
            horzTouchDrag: true,
            vertTouchDrag: false,
        },
        handleScale: {
            axisPressedMouseMove: true,
            mouseWheel: true,
            pinch: true,
        },
    });

    candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: UP_COLOR,
        downColor: DOWN_COLOR,
        borderUpColor: UP_COLOR,
        borderDownColor: DOWN_COLOR,
        wickUpColor: UP_COLOR,
        wickDownColor: DOWN_COLOR,
        priceFormat: {
            type: "price",
            precision: 2,
            minMove: 0.01,
        },
    });

    volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: "volume" },
        priceScaleId: "volume",
        lastValueVisible: false,
        priceLineVisible: false,
    });

    chart.priceScale("right").applyOptions({
        scaleMargins: { top: 0.08, bottom: 0.25 },
    });
    chart.priceScale("volume").applyOptions({
        scaleMargins: { top: 0.78, bottom: 0 },
    });

    chart.subscribeCrosshairMove((param: MouseEventParams<Time>) => {
        if (typeof param.time === "number") {
            hoveredCandle.value = candleByTime.get(param.time) ?? null;
        } else {
            hoveredCandle.value = null;
        }
    });

    resizeObserver = new ResizeObserver((entries) => {
        if (!chart) return;
        const entry = entries[0];
        if (!entry) return;
        const nextWidth = Math.floor(entry.contentRect.width);
        const nextHeight = Math.floor(entry.contentRect.height);
        if (nextWidth > 0 && nextHeight > 0) {
            chart.applyOptions({ width: nextWidth, height: nextHeight });
        }
    });
    resizeObserver.observe(container);

    syncChartData();
});

watch(
    () => props.candles,
    () => {
        hoveredCandle.value = null;
        syncChartData();
    },
    { deep: false },
);

watch(
    () => props.dayOpen,
    () => {
        updateDayOpenLine();
    },
);

watch(
    () => props.timeframe,
    (tf) => {
        if (!chart) return;
        chart.applyOptions({
            timeScale: {
                timeVisible: tf === "5m",
                secondsVisible: false,
                barSpacing: tf === "5m" ? 8 : 12,
                tickMarkFormatter: formatTickMark,
            },
        });
    },
);

watch(darkMode, (isDark) => {
    if (!chart) return;
    chart.applyOptions(buildThemeOptions(isDark));
    updateDayOpenLine();
});

onUnmounted(() => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (chart) {
        chart.remove();
        chart = null;
    }
    candleSeries = null;
    volumeSeries = null;
    dayOpenLine = null;
});
</script>

<template>
    <div class="kline-wrapper" data-testid="kline-chart">
        <div class="ohlcv-bar">
            <template v-if="activeCandle">
                <span class="ohlcv-time">{{ activeCandle.label }}</span>
                <span class="ohlcv-item">
                    <span class="ohlcv-label">开</span>
                    <span class="ohlcv-val" :class="isCandleUp ? 'up' : 'down'">{{ formatPrice(activeCandle.open) }}</span>
                </span>
                <span class="ohlcv-item">
                    <span class="ohlcv-label">高</span>
                    <span class="ohlcv-val" :class="isCandleUp ? 'up' : 'down'">{{ formatPrice(activeCandle.high) }}</span>
                </span>
                <span class="ohlcv-item">
                    <span class="ohlcv-label">低</span>
                    <span class="ohlcv-val" :class="isCandleUp ? 'up' : 'down'">{{ formatPrice(activeCandle.low) }}</span>
                </span>
                <span class="ohlcv-item">
                    <span class="ohlcv-label">收</span>
                    <span class="ohlcv-val" :class="isCandleUp ? 'up' : 'down'">{{ formatPrice(activeCandle.close) }}</span>
                </span>
                <span class="ohlcv-item">
                    <span class="ohlcv-label">量</span>
                    <span class="ohlcv-val">{{ formatVolume(activeCandle.volume) }}</span>
                </span>
            </template>
            <span v-else class="ohlcv-empty">暂无 K 线数据</span>
        </div>

        <div class="chart-stage">
            <div ref="chartContainerRef" class="chart-canvas"></div>
            <div v-if="candles.length === 0" class="chart-overlay">
                <mdui-circular-progress v-if="loading"></mdui-circular-progress>
                <template v-else>
                    <svg class="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M7 4v3m0 8v5M5 7h4v8H5z" />
                        <path d="M17 3v5m0 7v6M15 8h4v7h-4z" />
                    </svg>
                    <span>当前周期暂无 K 线数据</span>
                </template>
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.kline-wrapper {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
}

.ohlcv-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
    min-height: 24px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    padding: 4px 8px;
    border-radius: 8px;
    background: rgba(var(--mdui-color-surface-variant), 0.35);
}

.ohlcv-time {
    font-weight: 600;
    color: rgb(var(--mdui-color-on-surface));
}

.ohlcv-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

.ohlcv-label {
    color: rgb(var(--mdui-color-on-surface-variant));
}

.ohlcv-val {
    font-weight: 600;
}

.ohlcv-val.up {
    color: #e74c3c;
}

.ohlcv-val.down {
    color: #2ecc71;
}

.ohlcv-empty {
    color: rgb(var(--mdui-color-on-surface-variant));
}

.chart-stage {
    position: relative;
    width: 100%;
    height: 360px;
    overflow: hidden;
}

.chart-canvas {
    width: 100%;
    height: 100%;
}

.chart-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: rgb(var(--mdui-color-on-surface-variant));
    font-size: 14px;
    pointer-events: none;
}

.empty-icon {
    width: 36px;
    height: 36px;
    opacity: 0.65;
}

@media (max-width: 767px) {
    .kline-wrapper {
        flex: 1;
        min-height: 0;
        gap: 6px;
    }

    .ohlcv-bar {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
        gap: 8px;
        min-height: 22px;
        padding: 3px 8px;
        font-size: 11px;
        white-space: nowrap;

        &::-webkit-scrollbar {
            display: none;
        }
    }

    .chart-stage {
        flex: 1;
        min-height: 140px;
        height: auto;
    }
}
</style>

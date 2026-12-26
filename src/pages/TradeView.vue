<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import KlineChart from "../components/KlineChart.vue";
import { ApiError, isAbortError } from "../utils/api";
import { showToast } from "../utils/toast";
import {
    fetchTradeMarket,
    submitBuyOrder,
    submitSellOrder,
    type TradeMarketResponse,
    type TradeTimeframe,
} from "../utils/trade";
import { authVersion, isLoggedIn, loginWithCode, notifyAuthChanged } from "../utils/user";

type ParsedOrderAmount =
    | { kind: "empty" }
    | { kind: "all" }
    | { kind: "shares"; shares: number }
    | { kind: "ratio"; ratio: number }
    | { kind: "invalid"; reason: string };

type OrderSide = "buy" | "sell";

const route = useRoute();
const router = useRouter();
const isMobile = useMediaQuery("(max-width: 767px)");

const timeframe = ref<TradeTimeframe>("5m");
const marketData = ref<TradeMarketResponse | null>(null);
const initialLoading = ref(true);
const refreshing = ref(false);
const loggingIn = ref(false);
const loginError = ref("");
const marketError = ref("");
const orderError = ref("");
const orderAmount = ref("10");
const submitting = ref<OrderSide | null>(null);

// 手机端底部弹窗下单状态
const orderSheetOpen = ref(false);
const orderSheetSide = ref<OrderSide>("buy");
const sheetAmount = ref("");
const sheetInputRef = ref<HTMLInputElement | null>(null);

let pollTimer: number | undefined;
let activeAbort: AbortController | null = null;
let lastFetchedAt = 0;
let isUnmounted = false;
let mountedInitialized = false;

const market = computed(() => marketData.value?.market ?? null);
const candles = computed(() => marketData.value?.candles ?? []);
const account = computed(() => marketData.value?.account ?? null);
const assetSymbol = computed(() => market.value?.symbol ?? "MOOK");
const assetCurrency = computed(() => market.value?.currency ?? "VimCoin");

const priceDirection = computed<"up" | "down" | "flat">(() => {
    const change = market.value?.change ?? 0;
    if (change > 0) return "up";
    if (change < 0) return "down";
    return "flat";
});

const profitDirection = computed<"up" | "down" | "flat">(() => {
    const profit = account.value?.profit ?? 0;
    if (profit > 0) return "up";
    if (profit < 0) return "down";
    return "flat";
});

function parseOrderAmount(raw: string): ParsedOrderAmount {
    const trimmed = raw.trim();
    if (!trimmed) return { kind: "empty" };
    if (/^all$/i.test(trimmed)) return { kind: "all" };
    if (/^\d+$/.test(trimmed)) {
        const shares = Number(trimmed);
        if (Number.isSafeInteger(shares) && shares > 0) {
            return { kind: "shares", shares };
        }
        return { kind: "invalid", reason: "股数须为正整数" };
    }
    const pctMatch = /^(\d+(?:\.\d+)?)%$/.exec(trimmed);
    if (pctMatch) {
        const pct = Number(pctMatch[1]);
        if (Number.isFinite(pct) && pct > 0 && pct <= 100) {
            return { kind: "ratio", ratio: pct / 100 };
        }
        return { kind: "invalid", reason: "百分比须大于 0% 且不超过 100%" };
    }
    if (/^(?:0?\.\d+|1(?:\.0+)?)$/.test(trimmed)) {
        const ratio = Number(trimmed);
        if (Number.isFinite(ratio) && ratio > 0 && ratio <= 1) {
            return { kind: "ratio", ratio };
        }
        return { kind: "invalid", reason: "比例须大于 0 且不超过 1" };
    }
    return { kind: "invalid", reason: "请输入正整数股数（如 100）、买入比例（如 50% / 0.5）或 all" };
}

function computeBuyEstimate(p: ParsedOrderAmount): string {
    const m = market.value;
    if (!m) return "—";
    const price = m.price;
    const feeRate = m.fee_rate ?? 0.01;

    if (p.kind === "shares") {
        const gross = p.shares * price;
        const fee = gross * feeRate;
        const total = gross + fee;
        return `${p.shares} 股 · ${total.toFixed(2)} ${m.currency}（含手续费 ${fee.toFixed(2)}）`;
    }
    if (p.kind === "ratio") {
        if (!account.value || price <= 0) return `按余额 ${(p.ratio * 100).toFixed(0)}% 估算`;
        const budget = account.value.balance * p.ratio;
        const estShares = Math.min(
            account.value.daily_buy_remaining,
            Math.floor(budget / (price * (1 + feeRate))),
        );
        const gross = estShares * price;
        const fee = gross * feeRate;
        const total = gross + fee;
        return `约 ${estShares} 股 · ${total.toFixed(2)} ${m.currency}（含手续费 ${fee.toFixed(2)}）`;
    }
    if (p.kind === "all") {
        if (!account.value || price <= 0) return "按可用余额全仓估算";
        const estShares = Math.min(
            account.value.daily_buy_remaining,
            Math.floor(account.value.balance / (price * (1 + feeRate))),
        );
        const gross = estShares * price;
        const fee = gross * feeRate;
        const total = gross + fee;
        return `约 ${estShares} 股 · ${total.toFixed(2)} ${m.currency}（含手续费 ${fee.toFixed(2)}）`;
    }
    return "—";
}

function computeSellEstimate(p: ParsedOrderAmount): string {
    const m = market.value;
    if (!m) return "—";
    const price = m.price;
    const feeRate = m.fee_rate ?? 0.01;

    if (p.kind === "shares") {
        const gross = p.shares * price;
        const fee = gross * feeRate;
        const net = gross - fee;
        return `${p.shares} 股 · ${net.toFixed(2)} ${m.currency}（扣手续费 ${fee.toFixed(2)}）`;
    }
    if (p.kind === "all") {
        if (!account.value) return "按可卖持仓全部估算";
        const estShares = Math.min(account.value.sellable, account.value.daily_sell_remaining);
        const gross = estShares * price;
        const fee = gross * feeRate;
        const net = gross - fee;
        return `约 ${estShares} 股 · ${net.toFixed(2)} ${m.currency}（扣手续费 ${fee.toFixed(2)}）`;
    }
    return "—";
}

const parsedAmount = computed(() => parseOrderAmount(orderAmount.value));
const isRatioInput = computed(() => parsedAmount.value.kind === "ratio");

const buyDisabled = computed(() => {
    const p = parsedAmount.value;
    return (
        submitting.value !== null ||
        loggingIn.value ||
        !account.value ||
        !market.value?.trading ||
        p.kind === "empty" ||
        p.kind === "invalid"
    );
});

const sellDisabled = computed(() => {
    const p = parsedAmount.value;
    return (
        submitting.value !== null ||
        loggingIn.value ||
        !account.value ||
        !market.value?.trading ||
        p.kind === "empty" ||
        p.kind === "invalid" ||
        p.kind === "ratio"
    );
});

const inputHint = computed(() => {
    if (parsedAmount.value.kind === "invalid") return parsedAmount.value.reason;
    if (parsedAmount.value.kind === "ratio") return "百分比/小数仅支持买入；卖出请填正整数股数或 all";
    if (!account.value) return "登录后即可下单买入或卖出";
    if (market.value && !market.value.trading) return "当前休市（每日 08:00–24:00 UTC+8 开市），暂不可下单";
    return "";
});

const buyEstimateText = computed(() => computeBuyEstimate(parsedAmount.value));
const sellEstimateText = computed(() => computeSellEstimate(parsedAmount.value));

// 手机端弹窗输入与校验
const parsedSheetAmount = computed(() => parseOrderAmount(sheetAmount.value));

const sheetPresets = computed<string[]>(() =>
    orderSheetSide.value === "buy" ? ["10", "50", "100", "25%", "50%", "all"] : ["10", "50", "100", "all"],
);

const sheetSubmitDisabled = computed(() => {
    const p = parsedSheetAmount.value;
    if (
        submitting.value !== null ||
        loggingIn.value ||
        !account.value ||
        !market.value?.trading ||
        p.kind === "empty" ||
        p.kind === "invalid"
    ) {
        return true;
    }
    if (orderSheetSide.value === "sell" && p.kind === "ratio") {
        return true;
    }
    return false;
});

const sheetEstimateText = computed(() =>
    orderSheetSide.value === "buy"
        ? computeBuyEstimate(parsedSheetAmount.value)
        : computeSellEstimate(parsedSheetAmount.value),
);

const sheetInputHint = computed(() => {
    const p = parsedSheetAmount.value;
    if (p.kind === "invalid") return p.reason;
    if (orderSheetSide.value === "sell" && p.kind === "ratio") {
        return "卖出仅支持正整数股数或 all";
    }
    if (!account.value) return "登录后即可下单买入或卖出";
    if (market.value && !market.value.trading) return "当前休市（每日 08:00–24:00 开市），暂不可下单";
    return "";
});

const isSheetHintWarn = computed(() => {
    const p = parsedSheetAmount.value;
    return p.kind === "invalid" || (orderSheetSide.value === "sell" && p.kind === "ratio");
});

function formatNumber(val: number | undefined | null, digits = 2): string {
    if (val == null || !Number.isFinite(val)) return "--";
    return val.toFixed(digits);
}

function formatSignedNumber(val: number | undefined | null, digits = 2): string {
    if (val == null || !Number.isFinite(val)) return "--";
    const prefix = val > 0 ? "+" : "";
    return `${prefix}${val.toFixed(digits)}`;
}

function clearPollTimer() {
    if (pollTimer !== undefined) {
        window.clearTimeout(pollTimer);
        pollTimer = undefined;
    }
}

function scheduleNextPoll() {
    clearPollTimer();
    if (isUnmounted) return;
    const intervalMs = marketData.value?.market.trading ? 15_000 : 60_000;
    pollTimer = window.setTimeout(() => {
        if (!isUnmounted && !loggingIn.value) {
            void loadMarket({ silent: true });
        }
    }, intervalMs);
}

async function loadMarket(options: { silent?: boolean } = {}) {
    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;

    if (!marketData.value) {
        initialLoading.value = true;
    } else if (!options.silent) {
        refreshing.value = true;
    }

    try {
        const res = await fetchTradeMarket(timeframe.value, undefined, controller.signal);
        if (controller.signal.aborted || isUnmounted) return;
        marketData.value = res;
        marketError.value = "";
        lastFetchedAt = Date.now();
    } catch (error) {
        if (isAbortError(error) || controller.signal.aborted || isUnmounted) return;
        const msg = error instanceof ApiError && error.detail ? error.detail : "行情加载失败，请稍后重试";
        if (!marketData.value) {
            marketError.value = msg;
        } else if (!options.silent) {
            showToast(msg, "error");
        }
    } finally {
        if (activeAbort === controller) {
            activeAbort = null;
        }
        initialLoading.value = false;
        refreshing.value = false;
        scheduleNextPoll();
    }
}

function switchTimeframe(next: TradeTimeframe) {
    if (timeframe.value === next) return;
    timeframe.value = next;
    void loadMarket();
}

function applyPreset(preset: string) {
    orderAmount.value = preset;
    orderError.value = "";
}

function applySheetPreset(preset: string) {
    sheetAmount.value = preset;
    orderError.value = "";
}

function openOrderSheet(side: OrderSide) {
    orderSheetSide.value = side;
    sheetAmount.value = "";
    orderError.value = "";
    orderSheetOpen.value = true;
    void nextTick(() => {
        sheetInputRef.value?.focus();
    });
}

function switchOrderSheetSide(side: OrderSide) {
    if (orderSheetSide.value === side) return;
    orderSheetSide.value = side;
    orderError.value = "";
    if (side === "sell" && parsedSheetAmount.value.kind === "ratio") {
        sheetAmount.value = "";
    }
    void nextTick(() => {
        sheetInputRef.value?.focus();
    });
}

function closeOrderSheet() {
    if (submitting.value !== null) return;
    orderSheetOpen.value = false;
    orderError.value = "";
}

async function executeOrder(side: OrderSide, rawAmount: string): Promise<boolean> {
    const trimmed = rawAmount.trim();
    if (!trimmed || submitting.value !== null) return false;

    submitting.value = side;
    orderError.value = "";
    try {
        const res = side === "buy" ? await submitBuyOrder(trimmed) : await submitSellOrder(trimmed);
        showToast(res.message || (side === "buy" ? "买入成功" : "卖出成功"), "success");
        await loadMarket({ silent: true });
        return true;
    } catch (error) {
        if (isAbortError(error)) return false;
        const msg =
            error instanceof ApiError && error.detail
                ? error.detail
                : error instanceof Error
                    ? error.message
                    : "下单失败，请稍后重试";
        orderError.value = msg;
        showToast(msg, "error");
        return false;
    } finally {
        submitting.value = null;
    }
}

async function handleOrder(side: OrderSide) {
    if (side === "buy" && buyDisabled.value) return;
    if (side === "sell" && sellDisabled.value) return;
    await executeOrder(side, orderAmount.value);
}

async function handleSheetSubmit() {
    if (sheetSubmitDisabled.value) return;
    const ok = await executeOrder(orderSheetSide.value, sheetAmount.value);
    if (ok) {
        orderSheetOpen.value = false;
        sheetAmount.value = "";
    }
}

function extractAndStripCode(): string {
    const queryCode = route.query.code;
    const fromRoute =
        typeof queryCode === "string"
            ? queryCode.trim()
            : Array.isArray(queryCode) && typeof queryCode[0] === "string"
                ? queryCode[0].trim()
                : "";

    const searchParams = new URLSearchParams(window.location.search);
    const fromSearch = (searchParams.get("code") ?? "").trim();
    const code = fromRoute || fromSearch;

    if (route.query.code !== undefined) {
        const nextQuery = { ...route.query };
        delete nextQuery.code;
        void router.replace({ path: route.path, query: nextQuery, hash: route.hash });
    }
    if (searchParams.has("code")) {
        const url = new URL(window.location.href);
        url.searchParams.delete("code");
        window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }

    return code;
}

function goToLogin() {
    orderSheetOpen.value = false;
    void router.push({ path: "/login", query: { redirect: "/trade" } });
}

function onVisibilityChange() {
    if (document.visibilityState === "visible" && Date.now() - lastFetchedAt > 5_000 && !loggingIn.value) {
        void loadMarket({ silent: true });
    }
}

function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && orderSheetOpen.value) {
        closeOrderSheet();
    }
}

watch(authVersion, () => {
    if (!mountedInitialized || loggingIn.value || isUnmounted) return;
    void loadMarket({ silent: true });
});

watch(isMobile, (mobile) => {
    if (!mobile && orderSheetOpen.value) {
        orderSheetOpen.value = false;
    }
});

onMounted(async () => {
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("keydown", onKeyDown);
    const code = extractAndStripCode();

    if (code) {
        loggingIn.value = true;
        try {
            await loginWithCode(code);
            showToast("一键登录成功", "success");
        } catch (error) {
            const alreadyLoggedIn = await isLoggedIn();
            if (alreadyLoggedIn) {
                notifyAuthChanged();
                showToast("登录验证码已失效，继续使用当前会话", "info");
            } else {
                loginError.value =
                    error instanceof ApiError && error.detail
                        ? `${error.detail}，请重新在私聊发送 /trade 或前往登录页`
                        : "一键登录验证码无效或已过期，请重新在私聊发送 /trade 或前往登录页";
            }
        } finally {
            loggingIn.value = false;
        }
    }

    mountedInitialized = true;
    await loadMarket();
});

onUnmounted(() => {
    isUnmounted = true;
    clearPollTimer();
    activeAbort?.abort();
    activeAbort = null;
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("keydown", onKeyDown);
});
</script>

<template>
    <div class="trade-page" :class="{ 'is-mobile-layout': isMobile }">
        <div v-if="loggingIn" class="status-banner info-banner">
            <mdui-circular-progress class="banner-spinner"></mdui-circular-progress>
            <span>正在通过私聊验证码一键登录…</span>
        </div>

        <div v-if="loginError" class="status-banner error-banner">
            <div class="banner-text">
                <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <span class="banner-msg">{{ loginError }}</span>
            </div>
            <button type="button" class="banner-link-btn" @click="goToLogin">前往登录</button>
        </div>

        <!-- Upper Section: Market Summary & K-line Chart -->
        <section class="exchange-card market-section" data-testid="market-section">
            <div class="market-header">
                <div class="asset-title-group">
                    <div class="asset-title-row">
                        <h1 class="asset-pair">{{ assetSymbol }} / {{ assetCurrency }}</h1>
                        <span
                            class="trading-badge"
                            :class="market?.trading ? 'is-open' : 'is-closed'"
                        >
                            <template v-if="isMobile">
                                {{ market?.trading ? "交易中" : "休市" }}
                            </template>
                            <template v-else>
                                {{ market?.trading ? "交易中 · 08:00–24:00" : "休市 · 每日 08:00 开市" }}
                            </template>
                        </span>
                    </div>
                    <div v-if="!isMobile" class="asset-subtitle">{{ market?.name ?? "Moonlark 证券交易所" }}</div>
                </div>

                <div class="price-block">
                    <div class="latest-price" :class="priceDirection" data-testid="market-price">
                        {{ formatNumber(market?.price) }}
                    </div>
                    <div class="price-change" :class="priceDirection">
                        <span>{{ formatSignedNumber(market?.change) }}</span>
                        <span>({{ formatSignedNumber(market?.change_pct) }}%)</span>
                    </div>
                </div>
            </div>

            <div class="stats-toolbar">
                <div class="stats-strip">
                    <div class="stat-item">
                        <span class="stat-label">今开</span>
                        <span class="stat-value">
                            {{ formatNumber(market?.day_open) }}
                            <small v-if="!isMobile" :class="(market?.gap_pct ?? 0) >= 0 ? 'up' : 'down'">
                                ({{ formatSignedNumber(market?.gap_pct) }}%)
                            </small>
                        </span>
                    </div>
                    <div class="stat-item">
                        <span class="stat-label">昨收</span>
                        <span class="stat-value">{{ formatNumber(market?.prev_close) }}</span>
                    </div>
                    <div class="stat-item">
                        <span class="stat-label">手续费</span>
                        <span class="stat-value">{{ ((market?.fee_rate ?? 0.01) * 100).toFixed(0) }}%</span>
                    </div>
                    <div class="stat-item">
                        <span class="stat-label">{{ isMobile ? "日限" : "日限额" }}</span>
                        <span class="stat-value">{{ market?.daily_limit ?? 1000 }} 股</span>
                    </div>
                </div>

                <div class="chart-controls">
                    <div class="timeframe-group" role="group" aria-label="K线周期">
                        <button
                            type="button"
                            class="tf-btn"
                            :class="{ active: timeframe === '5m' }"
                            data-testid="tf-5m"
                            @click="switchTimeframe('5m')"
                        >
                            5分K
                        </button>
                        <button
                            type="button"
                            class="tf-btn"
                            :class="{ active: timeframe === '1d' }"
                            data-testid="tf-1d"
                            @click="switchTimeframe('1d')"
                        >
                            日K
                        </button>
                    </div>
                    <span v-if="isMobile && account" class="mobile-quota-note">
                        今日买 {{ account.daily_bought }} / 卖 {{ account.daily_sold }}
                    </span>
                    <button
                        type="button"
                        class="refresh-btn"
                        :disabled="initialLoading || refreshing"
                        aria-label="刷新行情"
                        title="刷新行情"
                        @click="loadMarket()"
                    >
                        <svg class="btn-icon" :class="{ spinning: refreshing }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                            <polyline points="21 3 21 9 15 9" />
                        </svg>
                    </button>
                </div>
            </div>

            <div v-if="marketError && !marketData" class="market-error-box">
                <p>{{ marketError }}</p>
                <button type="button" class="retry-btn" @click="loadMarket()">重新加载</button>
            </div>

            <KlineChart
                v-else
                :candles="candles"
                :timeframe="timeframe"
                :day-open="market?.day_open"
                :loading="initialLoading"
            />
        </section>

        <!-- Desktop Lower Section: Full Account Summary + Inline Order Form -->
        <section v-if="!isMobile" class="exchange-card trade-controls" data-testid="trade-controls">
            <div v-if="account" class="account-grid">
                <div class="account-cell">
                    <span class="cell-label">账户 ({{ account.nickname }})</span>
                    <span class="cell-value">{{ formatNumber(account.balance) }} {{ assetCurrency }}</span>
                </div>
                <div class="account-cell">
                    <span class="cell-label">持有股数</span>
                    <span class="cell-value">
                        {{ account.shares }} 股
                        <small class="sub-note">可卖 {{ account.sellable }} / 冻结 {{ account.frozen }}</small>
                    </span>
                </div>
                <div class="account-cell">
                    <span class="cell-label">持仓均价</span>
                    <span class="cell-value">{{ formatNumber(account.average_cost) }}</span>
                </div>
                <div class="account-cell">
                    <span class="cell-label">浮动盈亏</span>
                    <span class="cell-value" :class="profitDirection">
                        {{ formatSignedNumber(account.profit) }} ({{ formatSignedNumber(account.profit_rate) }}%)
                    </span>
                </div>
                <div class="account-cell">
                    <span class="cell-label">今日买/卖</span>
                    <span class="cell-value">
                        {{ account.daily_bought }} / {{ account.daily_sold }}
                        <small class="sub-note">余买 {{ account.daily_buy_remaining }} · 余卖 {{ account.daily_sell_remaining }}</small>
                    </span>
                </div>
            </div>

            <div v-else class="login-prompt-card">
                <div class="login-prompt-text">
                    <strong>登录后即可下单交易</strong>
                    <span>可使用私聊 /trade 获取一键登录链接，或前往登录页登录账号。</span>
                </div>
                <button type="button" class="login-prompt-btn" @click="goToLogin">前往登录</button>
            </div>

            <div class="order-form">
                <div class="input-header">
                    <label for="order-amount-input" class="input-label">委托数量</label>
                    <span class="input-tip">支持正整数股数、买入比例（如 50% / 0.5）或 all</span>
                </div>

                <div class="input-row">
                    <input
                        id="order-amount-input"
                        v-model="orderAmount"
                        type="text"
                        class="amount-input"
                        data-testid="order-amount-input"
                        placeholder="输入股数（如 100）、50% 或 all"
                        autocomplete="off"
                        @input="orderError = ''"
                    />
                </div>

                <div class="preset-row">
                    <button type="button" class="preset-chip" @click="applyPreset('10')">10</button>
                    <button type="button" class="preset-chip" @click="applyPreset('50')">50</button>
                    <button type="button" class="preset-chip" @click="applyPreset('100')">100</button>
                    <button type="button" class="preset-chip" @click="applyPreset('50%')">50% (仅买入)</button>
                    <button type="button" class="preset-chip" @click="applyPreset('all')">全部 (all)</button>
                </div>

                <div class="estimate-grid">
                    <div class="estimate-item">
                        <span class="estimate-label">买入预计支出</span>
                        <span class="estimate-value">{{ buyEstimateText }}</span>
                    </div>
                    <div class="estimate-item">
                        <span class="estimate-label">卖出预计到账</span>
                        <span class="estimate-value">{{ sellEstimateText }}</span>
                    </div>
                </div>

                <p v-if="inputHint" class="helper-hint" :class="{ warn: isRatioInput || parsedAmount.kind === 'invalid' }">
                    {{ inputHint }}
                </p>
                <p v-if="orderError" class="helper-hint error">
                    {{ orderError }}
                </p>

                <div class="action-buttons">
                    <button
                        type="button"
                        class="trade-btn buy-btn"
                        data-testid="buy-button"
                        :disabled="buyDisabled"
                        @click="handleOrder('buy')"
                    >
                        {{ submitting === "buy" ? "买入中…" : "买入" }}
                    </button>
                    <button
                        type="button"
                        class="trade-btn sell-btn"
                        data-testid="sell-button"
                        :disabled="sellDisabled"
                        @click="handleOrder('sell')"
                    >
                        {{ submitting === "sell" ? "卖出中…" : "卖出" }}
                    </button>
                </div>
            </div>
        </section>

        <!-- Mobile Lower Section: Compact Account Strip + Fixed Buy/Sell Action Bar -->
        <section v-else class="mobile-bottom-dock" data-testid="trade-controls">
            <div v-if="account" class="mobile-account-strip">
                <div class="mobile-acc-item">
                    <span class="mobile-acc-label">余额</span>
                    <span class="mobile-acc-value">{{ formatNumber(account.balance) }}</span>
                </div>
                <div class="mobile-acc-item">
                    <span class="mobile-acc-label">持仓/可卖</span>
                    <span class="mobile-acc-value">{{ account.shares }}/{{ account.sellable }}</span>
                </div>
                <div class="mobile-acc-item">
                    <span class="mobile-acc-label">均价</span>
                    <span class="mobile-acc-value">{{ formatNumber(account.average_cost) }}</span>
                </div>
                <div class="mobile-acc-item">
                    <span class="mobile-acc-label">盈亏</span>
                    <span class="mobile-acc-value" :class="profitDirection">
                        {{ formatSignedNumber(account.profit) }}
                    </span>
                </div>
            </div>

            <div v-else class="mobile-login-strip">
                <span class="mobile-login-hint">登录后即可下单交易</span>
                <button type="button" class="banner-link-btn" @click="goToLogin">前往登录</button>
            </div>

            <div class="mobile-action-bar">
                <button
                    type="button"
                    class="trade-btn buy-btn mobile-trade-btn"
                    data-testid="buy-button"
                    :disabled="loggingIn || submitting !== null"
                    @click="openOrderSheet('buy')"
                >
                    买入
                </button>
                <button
                    type="button"
                    class="trade-btn sell-btn mobile-trade-btn"
                    data-testid="sell-button"
                    :disabled="loggingIn || submitting !== null"
                    @click="openOrderSheet('sell')"
                >
                    卖出
                </button>
            </div>
        </section>

        <!-- Mobile Order Bottom Sheet -->
        <Teleport to="body">
            <Transition name="sheet-fade">
                <div
                    v-if="orderSheetOpen"
                    class="order-sheet-backdrop"
                    data-testid="order-sheet-backdrop"
                    @click.self="closeOrderSheet"
                >
                    <div
                        class="order-sheet"
                        role="dialog"
                        aria-modal="true"
                        :aria-label="orderSheetSide === 'buy' ? `买入 ${assetSymbol}` : `卖出 ${assetSymbol}`"
                        data-testid="order-sheet"
                    >
                        <div class="sheet-handle"></div>

                        <div class="sheet-header">
                            <div class="sheet-side-tabs" role="tablist">
                                <button
                                    type="button"
                                    role="tab"
                                    class="sheet-tab"
                                    :class="{ 'active-buy': orderSheetSide === 'buy' }"
                                    :aria-selected="orderSheetSide === 'buy'"
                                    data-testid="sheet-tab-buy"
                                    @click="switchOrderSheetSide('buy')"
                                >
                                    买入 {{ assetSymbol }}
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    class="sheet-tab"
                                    :class="{ 'active-sell': orderSheetSide === 'sell' }"
                                    :aria-selected="orderSheetSide === 'sell'"
                                    data-testid="sheet-tab-sell"
                                    @click="switchOrderSheetSide('sell')"
                                >
                                    卖出 {{ assetSymbol }}
                                </button>
                            </div>

                            <div class="sheet-header-right">
                                <span class="sheet-price" :class="priceDirection">
                                    {{ formatNumber(market?.price) }}
                                </span>
                                <button
                                    type="button"
                                    class="sheet-close-btn"
                                    aria-label="关闭下单弹窗"
                                    @click="closeOrderSheet"
                                >
                                    <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                        <line x1="18" y1="6" x2="6" y2="18" />
                                        <line x1="6" y1="6" x2="18" y2="18" />
                                    </svg>
                                </button>
                            </div>
                        </div>

                        <div v-if="account" class="sheet-account-bar">
                            <template v-if="orderSheetSide === 'buy'">
                                <span>可用余额 <strong>{{ formatNumber(account.balance) }} {{ assetCurrency }}</strong></span>
                                <span>今日余买 <strong>{{ account.daily_buy_remaining }} 股</strong></span>
                            </template>
                            <template v-else>
                                <span>可卖 <strong>{{ account.sellable }} 股</strong>（冻结 {{ account.frozen }}）</span>
                                <span>今日余卖 <strong>{{ account.daily_sell_remaining }} 股</strong></span>
                            </template>
                        </div>
                        <div v-else class="sheet-login-bar">
                            <span>请先登录后再进行交易</span>
                            <button type="button" class="banner-link-btn" @click="goToLogin">前往登录</button>
                        </div>

                        <div class="sheet-input-group">
                            <div class="input-header">
                                <label for="mobile-order-amount-input" class="input-label">
                                    {{ orderSheetSide === "buy" ? "买入数量" : "卖出数量" }}
                                </label>
                                <span class="input-tip">
                                    {{ orderSheetSide === "buy" ? "股数 / 比例（50%）/ all" : "正整数股数 / all" }}
                                </span>
                            </div>

                            <div class="sheet-input-wrap">
                                <input
                                    id="mobile-order-amount-input"
                                    ref="sheetInputRef"
                                    v-model="sheetAmount"
                                    type="text"
                                    class="amount-input sheet-amount-input"
                                    data-testid="order-amount-input"
                                    :placeholder="
                                        orderSheetSide === 'buy'
                                            ? '输入股数（如 100）、50% 或 all'
                                            : '输入股数（如 100）或 all'
                                    "
                                    autocomplete="off"
                                    @input="orderError = ''"
                                    @keydown.enter.prevent="handleSheetSubmit()"
                                />
                                <button
                                    v-if="sheetAmount"
                                    type="button"
                                    class="input-clear-btn"
                                    aria-label="清空数量"
                                    @click="sheetAmount = ''; orderError = ''"
                                >
                                    <svg class="btn-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                        <circle cx="12" cy="12" r="9" />
                                        <line x1="15" y1="9" x2="9" y2="15" />
                                        <line x1="9" y1="9" x2="15" y2="15" />
                                    </svg>
                                </button>
                            </div>

                            <div class="preset-row sheet-preset-row">
                                <button
                                    v-for="preset in sheetPresets"
                                    :key="preset"
                                    type="button"
                                    class="preset-chip sheet-chip"
                                    :class="{ active: sheetAmount.trim().toLowerCase() === preset.toLowerCase() }"
                                    @click="applySheetPreset(preset)"
                                >
                                    {{ preset === "all" ? "全部 (all)" : preset }}
                                </button>
                            </div>
                        </div>

                        <div class="sheet-estimate-bar">
                            <span class="estimate-label">
                                {{ orderSheetSide === "buy" ? "预计支出" : "预计到账" }}
                            </span>
                            <span class="estimate-value">{{ sheetEstimateText }}</span>
                        </div>

                        <p v-if="sheetInputHint" class="helper-hint" :class="{ warn: isSheetHintWarn }">
                            {{ sheetInputHint }}
                        </p>
                        <p v-if="orderError" class="helper-hint error">
                            {{ orderError }}
                        </p>

                        <button
                            type="button"
                            class="trade-btn sheet-submit-btn"
                            :class="orderSheetSide === 'buy' ? 'buy-btn' : 'sell-btn'"
                            data-testid="confirm-order-button"
                            :disabled="sheetSubmitDisabled"
                            @click="handleSheetSubmit()"
                        >
                            <template v-if="orderSheetSide === 'buy'">
                                {{ submitting === "buy" ? "买入中…" : `确认买入 ${assetSymbol}` }}
                            </template>
                            <template v-else>
                                {{ submitting === "sell" ? "卖出中…" : `确认卖出 ${assetSymbol}` }}
                            </template>
                        </button>
                    </div>
                </div>
            </Transition>
        </Teleport>
    </div>
</template>

<style scoped lang="scss">
.trade-page {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
    max-width: 1080px;
    margin: 0 auto;
    padding-bottom: 24px;
}

.exchange-card {
    background: rgb(var(--mdui-color-surface-container-low));
    border: 1px solid rgba(var(--mdui-color-outline-variant), 0.7);
    border-radius: 14px;
    padding: 16px;
    box-sizing: border-box;
}

.status-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    border-radius: 10px;
    font-size: 14px;
    flex-shrink: 0;
}

.info-banner {
    justify-content: flex-start;
    background: rgba(var(--mdui-color-primary-container), 0.65);
    color: rgb(var(--mdui-color-on-primary-container));
}

.error-banner {
    background: rgba(var(--mdui-color-error-container), 0.85);
    color: rgb(var(--mdui-color-on-error-container));
}

.banner-text {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.banner-msg {
    overflow: hidden;
    text-overflow: ellipsis;
}

.banner-spinner {
    width: 18px;
    height: 18px;
}

.banner-link-btn,
.login-prompt-btn,
.retry-btn {
    border: none;
    border-radius: 8px;
    padding: 8px 14px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    background: rgb(var(--mdui-color-primary));
    color: rgb(var(--mdui-color-on-primary));
    white-space: nowrap;
}

.market-section {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.market-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
}

.asset-title-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}

.asset-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
}

.asset-pair {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 0.01em;
}

.asset-subtitle {
    font-size: 12px;
    color: rgb(var(--mdui-color-on-surface-variant));
}

.trading-badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;

    &.is-open {
        background: rgba(22, 163, 74, 0.14);
        color: #16a34a;
    }

    &.is-closed {
        background: rgba(var(--mdui-color-surface-variant), 0.7);
        color: rgb(var(--mdui-color-on-surface-variant));
    }
}

.price-block {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.latest-price {
    font-size: 28px;
    font-weight: 700;
    line-height: 1.15;
}

.price-change {
    display: flex;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
}

.up {
    color: #e74c3c;
}

.down {
    color: #2ecc71;
}

.flat {
    color: rgb(var(--mdui-color-on-surface-variant));
}

.stats-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-top: 8px;
    border-top: 1px solid rgba(var(--mdui-color-outline-variant), 0.45);
}

.stats-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 20px;
    font-variant-numeric: tabular-nums;
}

.stat-item {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 13px;
}

.stat-label {
    color: rgb(var(--mdui-color-on-surface-variant));
}

.stat-value {
    font-weight: 600;
}

.chart-controls {
    display: flex;
    align-items: center;
    gap: 8px;
}

.mobile-quota-note {
    margin-left: auto;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: rgb(var(--mdui-color-on-surface-variant));
    white-space: nowrap;
}

.timeframe-group {
    display: inline-flex;
    padding: 2px;
    border-radius: 8px;
    background: rgba(var(--mdui-color-surface-variant), 0.45);
}

.tf-btn {
    border: none;
    background: transparent;
    color: rgb(var(--mdui-color-on-surface-variant));
    padding: 5px 12px;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;

    &.active {
        background: rgb(var(--mdui-color-primary));
        color: rgb(var(--mdui-color-on-primary));
    }
}

.refresh-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border-radius: 8px;
    border: 1px solid rgba(var(--mdui-color-outline-variant), 0.7);
    background: transparent;
    color: rgb(var(--mdui-color-on-surface));
    cursor: pointer;

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
}

.btn-icon {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
}

.btn-icon-sm {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
}

.spinning {
    animation: spin 1s linear infinite;
}

@keyframes spin {
    from {
        transform: rotate(0deg);
    }
    to {
        transform: rotate(360deg);
    }
}

.market-error-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    flex: 1;
    min-height: 160px;
    color: rgb(var(--mdui-color-on-surface-variant));
}

.trade-controls {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.account-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
    gap: 10px 14px;
    padding: 12px;
    border-radius: 10px;
    background: rgba(var(--mdui-color-surface-variant), 0.3);
    font-variant-numeric: tabular-nums;
}

.account-cell {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.cell-label {
    font-size: 12px;
    color: rgb(var(--mdui-color-on-surface-variant));
}

.cell-value {
    font-size: 14px;
    font-weight: 600;
}

.sub-note {
    display: block;
    font-size: 11px;
    font-weight: 400;
    color: rgb(var(--mdui-color-on-surface-variant));
}

.login-prompt-card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 10px;
    background: rgba(var(--mdui-color-surface-variant), 0.35);
}

.login-prompt-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 13px;

    span {
        color: rgb(var(--mdui-color-on-surface-variant));
    }
}

.order-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.input-header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
}

.input-label {
    font-size: 14px;
    font-weight: 600;
}

.input-tip {
    font-size: 12px;
    color: rgb(var(--mdui-color-on-surface-variant));
}

.amount-input {
    width: 100%;
    box-sizing: border-box;
    padding: 11px 14px;
    border-radius: 10px;
    border: 1px solid rgba(var(--mdui-color-outline), 0.7);
    background: rgb(var(--mdui-color-surface));
    color: rgb(var(--mdui-color-on-surface));
    font-size: 16px;
    font-variant-numeric: tabular-nums;
    outline: none;

    &:focus {
        border-color: rgb(var(--mdui-color-primary));
        box-shadow: 0 0 0 2px rgba(var(--mdui-color-primary), 0.2);
    }
}

.preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

.preset-chip {
    border: 1px solid rgba(var(--mdui-color-outline-variant), 0.9);
    background: transparent;
    color: rgb(var(--mdui-color-on-surface));
    border-radius: 8px;
    padding: 5px 12px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;

    &:hover {
        background: rgba(var(--mdui-color-surface-variant), 0.45);
    }

    &.active {
        border-color: rgb(var(--mdui-color-primary));
        background: rgba(var(--mdui-color-primary-container), 0.6);
        color: rgb(var(--mdui-color-on-primary-container));
        font-weight: 600;
    }
}

.estimate-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    background: rgba(var(--mdui-color-surface-variant), 0.25);
    font-variant-numeric: tabular-nums;
}

.estimate-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.estimate-label {
    font-size: 12px;
    color: rgb(var(--mdui-color-on-surface-variant));
}

.estimate-value {
    font-size: 13px;
    font-weight: 600;
}

.helper-hint {
    margin: 0;
    font-size: 13px;
    color: rgb(var(--mdui-color-on-surface-variant));

    &.warn {
        color: #d97706;
    }

    &.error {
        color: #dc2626;
        font-weight: 600;
    }
}

.action-buttons {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
}

.trade-btn {
    border: none;
    border-radius: 10px;
    padding: 13px 16px;
    font-size: 16px;
    font-weight: 700;
    color: #ffffff;
    cursor: pointer;
    transition: opacity 0.15s ease, transform 0.08s ease;

    &:active:not(:disabled) {
        transform: scale(0.985);
    }

    &:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }
}

.buy-btn {
    background-color: #16a34a;
}

.sell-btn {
    background-color: #dc2626;
}

/* Mobile Single-Screen No-Scroll Layout */
.trade-page.is-mobile-layout {
    flex: 1;
    min-height: 0;
    height: 100%;
    max-width: none;
    gap: 8px;
    padding-bottom: 0;
    overflow: hidden;

    .status-banner {
        padding: 6px 10px;
        font-size: 12px;
        border-radius: 8px;
    }

    .banner-link-btn {
        padding: 5px 10px;
        font-size: 12px;
    }

    .market-section {
        flex: 1;
        min-height: 0;
        overflow: hidden;
        padding: 10px 12px;
        gap: 8px;
        border-radius: 12px;
    }

    .market-header {
        flex-wrap: nowrap;
        align-items: center;
        gap: 8px;
    }

    .asset-title-row {
        flex-wrap: nowrap;
        gap: 6px;
    }

    .asset-pair {
        font-size: 17px;
        white-space: nowrap;
    }

    .trading-badge {
        padding: 2px 7px;
        font-size: 11px;
    }

    .latest-price {
        font-size: 22px;
        line-height: 1.1;
    }

    .price-change {
        font-size: 11px;
        gap: 4px;
    }

    .stats-toolbar {
        flex-direction: column;
        align-items: stretch;
        gap: 6px;
        padding-top: 6px;
    }

    .stats-strip {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 4px;
        width: 100%;
    }

    .stat-item {
        flex-direction: column;
        align-items: flex-start;
        gap: 1px;
        font-size: 11px;
    }

    .stat-value {
        font-size: 12px;
        white-space: nowrap;
    }

    .chart-controls {
        width: 100%;
        justify-content: space-between;
    }

    .tf-btn {
        padding: 4px 10px;
        font-size: 12px;
    }

    .refresh-btn {
        width: 30px;
        height: 30px;
    }
}

.mobile-bottom-dock {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.mobile-account-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    padding: 8px 10px;
    border-radius: 12px;
    background: rgb(var(--mdui-color-surface-container-low));
    border: 1px solid rgba(var(--mdui-color-outline-variant), 0.7);
    font-variant-numeric: tabular-nums;
}

.mobile-acc-item {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    min-width: 0;
}

.mobile-acc-label {
    font-size: 11px;
    color: rgb(var(--mdui-color-on-surface-variant));
    white-space: nowrap;
}

.mobile-acc-value {
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
}

.mobile-login-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 12px;
    border-radius: 12px;
    background: rgb(var(--mdui-color-surface-container-low));
    border: 1px solid rgba(var(--mdui-color-outline-variant), 0.7);
}

.mobile-login-hint {
    font-size: 13px;
    font-weight: 600;
    color: rgb(var(--mdui-color-on-surface-variant));
}

.mobile-action-bar {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
}

.mobile-trade-btn {
    height: 44px;
    padding: 0 12px;
    font-size: 16px;
    border-radius: 10px;
}

/* Mobile Order Input Bottom Sheet */
.order-sheet-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2500;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    background: rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(2px);
}

.order-sheet {
    width: 100%;
    max-width: 520px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 10px 16px calc(18px + env(safe-area-inset-bottom, 0px));
    border-radius: 18px 18px 0 0;
    background: rgb(var(--mdui-color-surface-container));
    border-top: 1px solid rgba(var(--mdui-color-outline-variant), 0.8);
    box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.35);
    color: rgb(var(--mdui-color-on-surface));
}

.sheet-handle {
    width: 36px;
    height: 4px;
    border-radius: 999px;
    background: rgba(var(--mdui-color-on-surface-variant), 0.35);
    margin: 0 auto 2px;
}

.sheet-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.sheet-side-tabs {
    display: inline-flex;
    padding: 3px;
    border-radius: 10px;
    background: rgba(var(--mdui-color-surface-variant), 0.5);
    gap: 4px;
}

.sheet-tab {
    border: none;
    border-radius: 8px;
    padding: 6px 14px;
    font-size: 14px;
    font-weight: 700;
    background: transparent;
    color: rgb(var(--mdui-color-on-surface-variant));
    cursor: pointer;

    &.active-buy {
        background: #16a34a;
        color: #ffffff;
    }

    &.active-sell {
        background: #dc2626;
        color: #ffffff;
    }
}

.sheet-header-right {
    display: flex;
    align-items: center;
    gap: 8px;
}

.sheet-price {
    font-size: 15px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
}

.sheet-close-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border: none;
    border-radius: 999px;
    background: rgba(var(--mdui-color-surface-variant), 0.5);
    color: rgb(var(--mdui-color-on-surface));
    cursor: pointer;
}

.sheet-account-bar,
.sheet-login-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-radius: 10px;
    background: rgba(var(--mdui-color-surface-variant), 0.35);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: rgb(var(--mdui-color-on-surface-variant));

    strong {
        color: rgb(var(--mdui-color-on-surface));
    }
}

.sheet-input-group {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.sheet-input-wrap {
    position: relative;
    display: flex;
    align-items: center;
}

.sheet-amount-input {
    padding-right: 38px;
}

.input-clear-btn {
    position: absolute;
    right: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: none;
    background: transparent;
    color: rgb(var(--mdui-color-on-surface-variant));
    cursor: pointer;
}

.sheet-preset-row {
    gap: 6px;
}

.sheet-chip {
    flex: 1 0 auto;
    text-align: center;
    padding: 6px 10px;
    font-size: 13px;
}

.sheet-estimate-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 12px;
    border-radius: 10px;
    background: rgba(var(--mdui-color-surface-variant), 0.28);
    font-variant-numeric: tabular-nums;
}

.sheet-submit-btn {
    width: 100%;
    height: 46px;
    padding: 0 16px;
    font-size: 16px;
}

.sheet-fade-enter-active,
.sheet-fade-leave-active {
    transition: opacity 0.2s ease;

    .order-sheet {
        transition: transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1);
    }
}

.sheet-fade-enter-from,
.sheet-fade-leave-to {
    opacity: 0;

    .order-sheet {
        transform: translateY(100%);
    }
}
</style>

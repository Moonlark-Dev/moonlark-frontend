import { ApiError, apiRequest, getSessionIDOrNull, logout as apiLogout } from "./api";
import { getAuthEpoch, invalidateSessionCache } from "./user";

export type TradeTimeframe = "5m" | "1d";

export interface TradeCandle {
    time: number;
    label: string;
    day: string;
    slot: number | null;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

export interface TradeMarketInfo {
    symbol: string;
    name: string;
    currency: string;
    trading: boolean;
    price: number;
    day_open: number;
    prev_close: number;
    change: number;
    change_pct: number;
    gap_pct: number;
    day: string | null;
    daily_limit: number;
    fee_rate: number;
    server_time: number;
}

export interface TradeAccountInfo {
    user_id: string;
    nickname: string;
    balance: number;
    shares: number;
    sellable: number;
    frozen: number;
    average_cost: number;
    cost_basis: number;
    profit: number;
    profit_rate: number;
    daily_bought: number;
    daily_sold: number;
    daily_buy_remaining: number;
    daily_sell_remaining: number;
}

export interface TradeMarketResponse {
    timeframe: TradeTimeframe;
    market: TradeMarketInfo;
    candles: TradeCandle[];
    account: TradeAccountInfo | null;
}

export interface TradeOrderResponse {
    success: boolean;
    side: "buy" | "sell";
    shares: number;
    price: number;
    gross: number;
    fee: number;
    amount: number;
    impact: number;
    new_price: number;
    shares_after: number;
    frozen_after: number;
    sellable_after: number;
    average_cost_after: number;
    daily_bought: number;
    daily_sold: number;
    daily_limit: number;
    balance_after: number;
    capped_reason: "daily" | "float" | null;
    message: string;
}

/**
 * 获取行情、K 线与当前用户持仓/余额。
 * 若本地存在已失效的 sessionID 引发 401，则静默清理过期 Cookie 并降级为匿名请求一次，
 * 保证公共行情和 K 线图始终可见且不劫持跳转登录页。
 */
export async function fetchTradeMarket(
    timeframe: TradeTimeframe = "5m",
    limit?: number,
    signal?: AbortSignal,
): Promise<TradeMarketResponse> {
    const params = new URLSearchParams({ timeframe });
    if (limit != null && Number.isFinite(limit) && limit > 0) {
        params.set("limit", String(Math.floor(limit)));
    }
    const path = `/trade/market?${params.toString()}`;
    const hadSession = Boolean(getSessionIDOrNull());
    const epochBefore = getAuthEpoch();

    try {
        return await apiRequest<TradeMarketResponse>(path, {
            auth: hadSession,
            silent: true,
            signal,
        });
    } catch (error) {
        if (error instanceof ApiError && error.status === 401 && hadSession) {
            if (getAuthEpoch() === epochBefore) {
                apiLogout();
                invalidateSessionCache();
            }
            return await apiRequest<TradeMarketResponse>(path, {
                auth: false,
                silent: true,
                signal,
            });
        }
        throw error;
    }
}

export function submitBuyOrder(amount: string, signal?: AbortSignal): Promise<TradeOrderResponse> {
    return apiRequest<TradeOrderResponse>("/trade/buy", {
        method: "POST",
        body: { amount },
        signal,
    });
}

export function submitSellOrder(amount: string, signal?: AbortSignal): Promise<TradeOrderResponse> {
    return apiRequest<TradeOrderResponse>("/trade/sell", {
        method: "POST",
        body: { amount },
        signal,
    });
}

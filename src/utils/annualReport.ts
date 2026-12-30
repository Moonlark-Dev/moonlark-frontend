import { ApiError, apiRequest, getSessionIDOrNull } from "./api";
import { API_URL } from "./utils";

export type RenderMode = "public" | "private" | "card";
export type DataTier = "L0" | "L1" | "L2" | "L3";

export interface AnnualReportTheme {
    accent: string;
    accent_soft?: string;
    secondary: string;
    bg_start: string;
    bg_mid: string;
    bg_end: string;
    dawn?: string;
    blush?: string;
    paper?: string;
    ink?: string;
    paper_accent?: string;
    seal?: string;
}

export interface AnnualReportPersona {
    code: string;
    title: string;
    sub_tags: string[];
    illustration: string;
    summary_line: string;
    theme: AnnualReportTheme;
}

export interface AnnualReportBond {
    nickname: string;
    is_master?: boolean;
    register_date: string;
    days_known: number;
    is_new_this_year: boolean;
    level: number;
    vimcoin: number;
    fav_raw?: number;
    fav_display: number;
    fav_level_key: string;
    fav_level_name: string;
    fav_rank: number;
    fav_percentile: number;
    total_registered: number;
    death_count?: number;
}

export interface AnnualReportChatPublic {
    rua_count: number;
    rua_rank: number;
    rua_action_name: string;
    proactive_count: number;
    fav_judge_total: number;
    fav_judge_pos: number;
    fav_judge_neg: number;
    fav_judge_net_display: number;
    best_fav_public_reason: string;
    session_event_count: number;
    daily_stat_msg_count: number;
    daily_stat_private_msgs: number;
    daily_stat_group_msgs: number;
    daily_stat_char_count: number;
    daily_stat_bot_replies: number;
    daily_stat_mentions: number;
    top_tools: Array<{ name: string; count: number }>;
    diary_mentions: number;
    blog_mentions: number;
}

export interface AnnualReportTimeline {
    monthly_activity: number[];
    active_months: number;
    peak_month: number;
}

export interface AnnualReportClock {
    hourly_counts: number[];
    total_samples: number;
    peak_hour: number;
    clock_label: string;
    night_owl_ratio: number;
    latest_night: { date: string; time: string } | null;
}

export interface AnnualReportCommands {
    total_calls: number;
    unique_commands: number;
    top_commands: Array<{ name: string; count: number }>;
}

export interface AnnualReportCommunity {
    chatterbox_messages?: number;
    chatterbox_active_days?: number;
    chatterbox_peak_day?: { date: string; count: number } | null;
    egg_thrown?: number;
    egg_received?: number;
    egg_top_target?: { name: string; count: number } | null;
    egg_top_attacker?: { name: string; count: number } | null;
    wife_count?: number;
    top_wife?: { name: string; count: number } | null;
    wakeup_days?: number;
    wakeup_avg?: string | null;
    wakeup_earliest?: { time: string; date: string } | null;
    cave_posts?: number;
    cave_comments?: number;
    mvp_count?: number;
}

export interface AnnualReportLuck {
    days_recorded: number;
    average: number;
    perfect_count: number;
    reroll_total: number;
    best: { date: string; value: number } | null;
    worst: { date: string; value: number } | null;
    sparkline: number[];
}

export interface AnnualReportEconomy {
    total_sign_count: number;
    sign_streak: number;
    auto_sign_count: number;
    trade_active: boolean;
    trade_roi: number;
    trade_profit: number;
    minigame_points?: number;
    minigame_success: number;
    quick_math_max: number;
    turtle_soup_count: number;
    sweet_potato_holds: number;
    achievement_count: number;
}

export interface AnnualReportChatPrivate {
    private_event_count?: number;
    top_topics?: string[];
    best_fav_moment?: { date: string; message: string; reason?: string } | null;
    proactive_samples?: Array<{ date: string; content: string }>;
    memories?: string[];
}

export interface AnnualReportPayload {
    meta: {
        user_id?: string;
        year: number;
        is_registered: boolean;
        letter_eligible: boolean;
        data_tier: DataTier;
    };
    persona: AnnualReportPersona;
    public: {
        bond: AnnualReportBond;
        chat: AnnualReportChatPublic;
        timeline: AnnualReportTimeline;
        clock: AnnualReportClock;
        commands: AnnualReportCommands;
        community: AnnualReportCommunity;
        luck: AnnualReportLuck;
        economy: AnnualReportEconomy;
        global: {
            total_users: number;
            total_diaries: number;
            total_blogs: number;
        };
        yoy: {
            baseline_year: number;
            fav_delta_display: number;
        } | null;
    };
    private?: {
        chat?: AnnualReportChatPrivate;
    };
}

export interface AnnualReportKeyword {
    keyword: string;
    subtitle: string;
    source?: string;
    identify?: string;
}

export interface AnnualReportLetter {
    private_letter: string;
    public_quote: string;
    new_year_wish: string;
    source?: string;
    identify?: string;
}

export interface AnnualReportResponse {
    user_id: string;
    year: number;
    schema_version: number;
    data_tier: DataTier;
    payload: AnnualReportPayload;
    keyword: AnnualReportKeyword;
    letter: AnnualReportLetter | null;
    claimed_reward: boolean;
    generated_at: string;
}

export interface CommunityHighlightCard {
    tag: string;
    value: string;
    desc: string;
}

export interface ShareCardKpi {
    label: string;
    num: string;
    unit: string;
    value: string;
    sub: string;
}

export const MIN_REPORT_YEAR = 2023;
export const MAX_REPORT_YEAR = 2100;

export function resolveDefaultReportYear(): number {
    return new Date().getFullYear();
}

export function fetchAnnualReport(year: number, signal?: AbortSignal): Promise<AnnualReportResponse> {
    return apiRequest<AnnualReportResponse>(`/annual-report/${year}`, { signal });
}

export function claimAnnualReportReward(year: number): Promise<{ claimed: boolean }> {
    return apiRequest<{ claimed: boolean }>(`/annual-report/${year}/claim`, {
        method: "POST",
    });
}

export async function downloadAnnualReportImage(year: number, mode: RenderMode): Promise<void> {
    const headers: Record<string, string> = {};
    const sessionId = getSessionIDOrNull();
    if (sessionId) {
        headers["Authorization"] = `Bearer ${sessionId}`;
    }
    const response = await fetch(`${API_URL}/annual-report/${year}/image?mode=${mode}`, {
        method: "GET",
        headers,
    });
    if (!response.ok) {
        let detail: string | undefined;
        try {
            const parsed = (await response.json()) as { detail?: unknown };
            if (typeof parsed.detail === "string") detail = parsed.detail;
        } catch {
            // 非 JSON 错误体忽略
        }
        throw new ApiError(response.status, detail ?? response.statusText, detail);
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = `moonlark-${year}-${mode}.webp`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    } finally {
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    }
}

export function buildCommunityCards(comm: AnnualReportCommunity): CommunityHighlightCard[] {
    const cards: CommunityHighlightCard[] = [];

    const cbMsgs = Number(comm.chatterbox_messages ?? 0);
    if (cbMsgs > 0) {
        let sub = `活跃 ${comm.chatterbox_active_days ?? 0} 天`;
        if (comm.chatterbox_peak_day) {
            sub += ` · 单日最高 ${comm.chatterbox_peak_day.count} 条（${comm.chatterbox_peak_day.date}）`;
        }
        cards.push({ tag: "群聊话痨", value: `${cbMsgs.toLocaleString("en-US")} 条`, desc: sub });
    }

    const eggOut = Number(comm.egg_thrown ?? 0);
    const eggIn = Number(comm.egg_received ?? 0);
    if (eggOut + eggIn > 0) {
        const parts: string[] = [];
        if (comm.egg_top_target) {
            parts.push(`最爱砸 ${comm.egg_top_target.name}（${comm.egg_top_target.count} 颗）`);
        }
        if (comm.egg_top_attacker) {
            parts.push(`被 ${comm.egg_top_attacker.name} 砸最多（${comm.egg_top_attacker.count} 颗）`);
        }
        cards.push({
            tag: "鸡蛋江湖",
            value: `砸 ${eggOut} / 挨 ${eggIn}`,
            desc: parts.join(" · ") || "蛋飞蛋打，群聊名场面！",
        });
    }

    const wifeCnt = Number(comm.wife_count ?? 0);
    if (wifeCnt > 0) {
        const desc = comm.top_wife
            ? `最有缘的是 ${comm.top_wife.name}（抽中 ${comm.top_wife.count} 次）`
            : "每日群老婆缘分记录";
        cards.push({ tag: "今日群老婆", value: `${wifeCnt} 次`, desc });
    }

    const wakeupDays = Number(comm.wakeup_days ?? 0);
    if (wakeupDays > 0) {
        const parts: string[] = [];
        if (comm.wakeup_avg) parts.push(`均起 ${comm.wakeup_avg}`);
        if (comm.wakeup_earliest) {
            parts.push(`最早 ${comm.wakeup_earliest.time}（${comm.wakeup_earliest.date}）`);
        }
        cards.push({ tag: "早起打卡", value: `${wakeupDays} 天`, desc: parts.join(" · ") });
    }

    const cavePosts = Number(comm.cave_posts ?? 0);
    const caveComments = Number(comm.cave_comments ?? 0);
    if (cavePosts + caveComments > 0) {
        cards.push({
            tag: "回声洞印记",
            value: `投稿 ${cavePosts} / 评 ${caveComments}`,
            desc: "把有趣的瞬间留给了全服伙伴",
        });
    }

    const mvpCnt = Number(comm.mvp_count ?? 0);
    if (mvpCnt > 0) {
        cards.push({
            tag: "群聊 MVP",
            value: `${mvpCnt} 次`,
            desc: "多次入选每日群聊总结焦点人物",
        });
    }

    return cards.slice(0, 4);
}

export function buildCardKpis(report: AnnualReportResponse): ShareCardKpi[] {
    const pub = report.payload.public;
    const { bond, chat, commands, community, luck, economy } = pub;

    const kpis: ShareCardKpi[] = [
        {
            label: "相识陪伴",
            num: `${bond.days_known}`,
            unit: "天",
            value: `${bond.days_known} 天`,
            sub: `始于 ${bond.register_date}`,
        },
        {
            label: `羁绊 · ${bond.fav_level_name}`,
            num: `${bond.fav_display}`,
            unit: "点",
            value: `${bond.fav_display} 点`,
            sub: `超越全服 ${bond.fav_percentile}% 伙伴`,
        },
    ];

    if (chat.daily_stat_msg_count > 0) {
        const formatted = chat.daily_stat_msg_count.toLocaleString("en-US");
        kpis.push({
            label: "Chat 畅聊",
            num: formatted,
            unit: "条",
            value: `${formatted} 条`,
            sub: `主动私聊 ${chat.proactive_count} 次 · rua ${chat.rua_count} 次`,
        });
    } else if (chat.rua_count > 0 || chat.proactive_count > 0) {
        kpis.push({
            label: "猫娘亲密互动",
            num: `${chat.rua_count}`,
            unit: "次",
            value: `rua ${chat.rua_count} 次`,
            sub: `最爱「${chat.rua_action_name}」· 主动找你 ${chat.proactive_count} 次`,
        });
    } else if ((community.chatterbox_messages ?? 0) > 0) {
        const formatted = (community.chatterbox_messages ?? 0).toLocaleString("en-US");
        kpis.push({
            label: "群聊发言",
            num: formatted,
            unit: "条",
            value: `${formatted} 条`,
            sub: `活跃 ${community.chatterbox_active_days ?? 0} 天`,
        });
    } else {
        kpis.push({
            label: "累计签到",
            num: `${economy.total_sign_count}`,
            unit: "天",
            value: `${economy.total_sign_count} 天`,
            sub: `当前 Lv.${bond.level}`,
        });
    }

    if (commands.total_calls > 0) {
        const formatted = commands.total_calls.toLocaleString("en-US");
        const topHint = commands.top_commands.length
            ? `最爱 /${commands.top_commands[0].name}`
            : `解锁 ${commands.unique_commands} 种玩法`;
        kpis.push({
            label: "唤起 Moonlark",
            num: formatted,
            unit: "次",
            value: `${formatted} 次`,
            sub: `探索 ${commands.unique_commands} 项功能 · ${topHint}`,
        });
    } else if (luck.days_recorded > 0) {
        kpis.push({
            label: "年度平均人品",
            num: `${luck.average}`,
            unit: "分",
            value: `${luck.average}`,
            sub: `测了 ${luck.days_recorded} 天 · 满值 ${luck.perfect_count} 次`,
        });
    } else {
        kpis.push({
            label: "成长档案",
            num: `Lv.${bond.level}`,
            unit: "",
            value: `Lv.${bond.level}`,
            sub: `${bond.vimcoin} vi · ${economy.achievement_count} 枚成就`,
        });
    }

    return kpis.slice(0, 4);
}

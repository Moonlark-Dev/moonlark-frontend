<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import heroArtUrl from "@/assets/annual-report/hero.webp";
import letterArtUrl from "@/assets/annual-report/letter.webp";
import moonlarkAvatarUrl from "@/assets/annual-report/moonlark-avatar.webp";
import postcardArtUrl from "@/assets/annual-report/postcard.webp";
import AnnualReportCardModal from "@/components/AnnualReportCardModal.vue";
import { ApiError, isAbortError } from "@/utils/api";
import {
    buildCommunityCards,
    claimAnnualReportReward,
    downloadAnnualReportImage,
    fetchAnnualReport,
    MAX_REPORT_YEAR,
    MIN_REPORT_YEAR,
    resolveDefaultReportYear,
    type AnnualReportResponse,
    type RenderMode,
} from "@/utils/annualReport";
import {
    buildBokeh,
    buildBondConstellation,
    buildFireworks,
    buildLuckMountains,
    buildMoonSky,
    buildPolarClock,
    buildStarfield,
    buildTopicCloud,
    CN_CHAPTERS,
    star4Path,
    toChineseSealYear,
    toRomanYear,
    type MoonPoint,
    type PolarPetal,
} from "@/utils/annualReportGeometry";
import { showToast } from "@/utils/toast";
import {
    authVersion,
    getCurrentUser,
    isLoggedIn,
    loginWithCode,
    notifyAuthChanged,
    type UserData,
} from "@/utils/user";

type PageState = "loading" | "unauthenticated" | "unregistered" | "error" | "ready";

const route = useRoute();
const router = useRouter();

const pageState = ref<PageState>("loading");
const errorMessage = ref("");
const report = ref<AnnualReportResponse | null>(null);
const currentUser = ref<UserData | null>(null);
const isPrivate = ref(true);
const cardModalOpen = ref(false);
const downloadingMode = ref<RenderMode | null>(null);
const claiming = ref(false);

// 交互态：悬停/点击月相、花瓣时钟、烟花查看具体数值
const activeMoon = ref<MoonPoint | null>(null);
const activePetal = ref<PolarPetal | null>(null);
const activeFirework = ref<string | null>(null);

let activeAbort: AbortController | null = null;
let isUnmounted = false;

const currentYear = computed(() => {
    const raw = route.params.year;
    if (typeof raw === "string" && /^\d{4}$/.test(raw)) {
        const parsed = Number(raw);
        if (parsed >= MIN_REPORT_YEAR && parsed <= MAX_REPORT_YEAR) return parsed;
    }
    return resolveDefaultReportYear();
});

const selectableYears = computed(() => {
    const nowYear = resolveDefaultReportYear();
    const list: number[] = [];
    for (let y = nowYear; y >= Math.max(2025, MIN_REPORT_YEAR); y -= 1) {
        list.push(y);
    }
    if (!list.includes(currentYear.value)) {
        list.unshift(currentYear.value);
    }
    return list;
});

const avatarUri = computed(() =>
    currentUser.value?.avatar ? `data:image/png;base64,${currentUser.value.avatar}` : "",
);

const theme = computed(() => report.value?.payload.persona.theme ?? {
    accent: "#F0CF8E",
    secondary: "#A9C8EC",
    bg_start: "#0A0F24",
    bg_mid: "#141B3C",
    bg_end: "#0D1330",
    dawn: "#4B3F6E",
    blush: "#E9BCA2",
    paper: "#F5EEE2",
    ink: "#232637",
    paper_accent: "#A0702C",
    seal: "#B8412F",
});

const cGold = computed(() => theme.value.accent || "#F0CF8E");
const cIce = computed(() => theme.value.secondary || "#A9C8EC");
const cN0 = computed(() => theme.value.bg_start || "#0A0F24");
const cN1 = computed(() => theme.value.bg_mid || "#141B3C");
const cN2 = computed(() => theme.value.bg_end || "#0D1330");
const cDawn = computed(() => theme.value.dawn || "#4B3F6E");
const cBlush = computed(() => theme.value.blush || "#E9BCA2");
const cPaper = computed(() => theme.value.paper || "#F5EEE2");
const cInk = computed(() => theme.value.ink || "#232637");
const cPa = computed(() => theme.value.paper_accent || "#A0702C");
const cSeal = computed(() => theme.value.seal || "#B8412F");
const cBlue = "#3C5A80";

const cssVars = computed(() => ({
    "--gold": cGold.value,
    "--ice": cIce.value,
    "--n0": cN0.value,
    "--n1": cN1.value,
    "--n2": cN2.value,
    "--dawn": cDawn.value,
    "--blush": cBlush.value,
    "--paper": cPaper.value,
    "--ink": cInk.value,
    "--pa": cPa.value,
    "--seal": cSeal.value,
    "--blue": cBlue,
}));

const pub = computed(() => report.value?.payload.public ?? null);
const privChat = computed(() => report.value?.payload.private?.chat ?? null);
const persona = computed(() => report.value?.payload.persona ?? null);
const bond = computed(() => pub.value?.bond ?? null);
const chat = computed(() => pub.value?.chat ?? null);
const clock = computed(() => pub.value?.clock ?? null);
const commands = computed(() => pub.value?.commands ?? null);
const luck = computed(() => pub.value?.luck ?? null);
const economy = computed(() => pub.value?.economy ?? null);
const globalStats = computed(() => pub.value?.global ?? null);
const yoy = computed(() => pub.value?.yoy ?? null);

const yearRoman = computed(() => toRomanYear(report.value?.year ?? currentYear.value));
const yearSeal = computed(() => toChineseSealYear(report.value?.year ?? currentYear.value));
const nextYear = computed(() => (report.value?.year ?? currentYear.value) + 1);

const heroSrc = computed(() =>
    persona.value?.illustration === "postcard" ? postcardArtUrl : heroArtUrl,
);

const starsCover = computed(() => {
    const seed = `${report.value?.user_id ?? "guest"}-${currentYear.value}`;
    return buildStarfield(`${seed}-cover`, 56, 840, 1100, 1.5);
});

const starsNight = computed(() => {
    const seed = `${report.value?.user_id ?? "guest"}-${currentYear.value}`;
    return buildStarfield(`${seed}-night`, 110, 840, 2400, 1.7);
});

const bokehCover = computed(() => {
    const seed = `${report.value?.user_id ?? "guest"}-${currentYear.value}`;
    return buildBokeh(`${seed}-cover`, 12, 840, 1000);
});

const moonSky = computed(() => {
    const tl = pub.value?.timeline;
    return buildMoonSky(tl?.monthly_activity ?? [], tl?.peak_month ?? 1);
});

const activeMonths = computed(() => pub.value?.timeline.active_months ?? 0);
const peakMonth = computed(() => pub.value?.timeline.peak_month ?? 1);

const bondConstellation = computed(() =>
    buildBondConstellation(bond.value?.fav_level_key ?? "stranger"),
);

const polarClock = computed(() =>
    buildPolarClock(clock.value?.hourly_counts ?? [], clock.value?.peak_hour ?? 21),
);

const topicCloud = computed(() =>
    isPrivate.value ? buildTopicCloud(privChat.value?.top_topics ?? []) : [],
);

const fireworks = computed(() => {
    if (!commands.value) return null;
    const seed = `${report.value?.user_id ?? "guest"}-${currentYear.value}`;
    return buildFireworks(commands.value.top_commands ?? [], seed);
});

const communityCards = computed(() =>
    pub.value ? buildCommunityCards(pub.value.community) : [],
);

const luckMountains = computed(() =>
    luck.value ? buildLuckMountains(luck.value.sparkline ?? []) : null,
);

const hasPrivateScrapbook = computed(() => {
    if (!isPrivate.value || !chat.value) return false;
    const pc = privChat.value;
    return Boolean(
        (pc?.top_topics && pc.top_topics.length > 0) ||
            pc?.best_fav_moment ||
            (pc?.proactive_samples && pc.proactive_samples.length > 0) ||
            (pc?.memories && pc.memories.length > 0) ||
            chat.value.diary_mentions > 0 ||
            chat.value.blog_mentions > 0,
    );
});

const hasPublicSealed = computed(() => {
    if (isPrivate.value || !chat.value) return false;
    return Boolean(
        chat.value.diary_mentions > 0 ||
            chat.value.blog_mentions > 0 ||
            chat.value.best_fav_public_reason ||
            chat.value.session_event_count > 0 ||
            chat.value.proactive_count > 0,
    );
});

const hasCommunitySection = computed(() =>
    Boolean((commands.value?.total_calls ?? 0) > 0 || communityCards.value.length > 0),
);

const hasLuckSection = computed(() => {
    if (!luck.value || !economy.value) return false;
    return Boolean(
        luck.value.days_recorded > 0 ||
            economy.value.total_sign_count > 0 ||
            economy.value.trade_active ||
            economy.value.minigame_success > 0 ||
            economy.value.turtle_soup_count > 0 ||
            economy.value.sweet_potato_holds > 0,
    );
});

// 动态连续中文大写章节编号（壹、贰、叁…），缺省板块绝不跳号
const chapters = computed(() => {
    let idx = 0;
    const next = (): string => {
        const ch = CN_CHAPTERS[idx] ?? String(idx + 1);
        idx += 1;
        return ch;
    };
    const moons = activeMonths.value > 0 ? next() : "";
    const bondCh = next();
    const clockCh = (clock.value?.total_samples ?? 0) > 0 ? next() : "";
    const memoryCh = hasPrivateScrapbook.value || hasPublicSealed.value ? next() : "";
    const fireCh = hasCommunitySection.value ? next() : "";
    const luckCh = hasLuckSection.value ? next() : "";
    const finaleCh = next();
    return { moons, bond: bondCh, clock: clockCh, memory: memoryCh, fire: fireCh, luck: luckCh, finale: finaleCh };
});

const lastProactiveSample = computed(() => {
    const list = privChat.value?.proactive_samples;
    if (!list || !list.length) return null;
    return list[list.length - 1];
});

const activeLetterMode = computed<"full" | "public" | "postcard">(() => {
    if (!report.value?.letter) return "postcard";
    return isPrivate.value ? "full" : "public";
});

function fireworkColor(colorKey: string): string {
    if (colorKey === "seal") return cSeal.value;
    if (colorKey === "paper_accent") return cPa.value;
    return colorKey;
}

function formatNumber(n: number | undefined): string {
    return Number(n ?? 0).toLocaleString("en-US");
}

function padHour(h: number): string {
    return String(h).padStart(2, "0");
}

function goLogin(): void {
    void router.push({ path: "/login", query: { redirect: route.fullPath } });
}

function switchYear(year: number): void {
    if (year === currentYear.value) return;
    void router.push(`/annual-report/${year}`);
}

function togglePrivacyMode(): void {
    isPrivate.value = !isPrivate.value;
    showToast(
        isPrivate.value
            ? "已切换至「私密典藏版」，展示完整剪贴簿与亲笔信"
            : "已切换至「群聊脱敏模式」，可安心截屏分享",
    );
}

function unsealEnvelope(): void {
    isPrivate.value = true;
    showToast("已为你拆开私密记忆剪贴簿");
}

async function handleDownload(mode: RenderMode): Promise<void> {
    if (!report.value || downloadingMode.value) return;
    downloadingMode.value = mode;
    try {
        await downloadAnnualReportImage(report.value.year, mode);
        showToast(mode === "card" ? "已保存 9:16 艺术海报" : "已保存完整年度报告长图");
    } catch (err) {
        const msg = err instanceof ApiError ? err.detail || err.message : "图片导出失败，请稍后重试";
        showToast(msg);
    } finally {
        downloadingMode.value = null;
    }
}

async function handleClaimReward(): Promise<void> {
    if (!report.value || report.value.claimed_reward || claiming.value) return;
    claiming.value = true;
    try {
        await claimAnnualReportReward(report.value.year);
        report.value = { ...report.value, claimed_reward: true };
        showToast(`已解锁 ${report.value.year} 年度纪念成就！`);
    } catch (err) {
        const msg = err instanceof ApiError ? err.detail || err.message : "领取成就失败，请稍后重试";
        showToast(msg);
    } finally {
        claiming.value = false;
    }
}

function extractOneClickCode(): string | null {
    const qCode = route.query.code;
    if (typeof qCode === "string" && qCode.trim()) return qCode.trim();
    const searchCode = new URLSearchParams(window.location.search).get("code");
    return searchCode?.trim() || null;
}

async function loadAnnualReport(): Promise<void> {
    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;

    pageState.value = "loading";
    errorMessage.value = "";
    activeMoon.value = null;
    activePetal.value = null;
    activeFirework.value = null;

    try {
        const oneClickCode = extractOneClickCode();
        if (oneClickCode) {
            try {
                await loginWithCode(oneClickCode);
                notifyAuthChanged();
                const cleanedQuery = { ...route.query };
                delete cleanedQuery.code;
                await router.replace({ path: route.path, query: cleanedQuery });
            } catch {
                // 一次性登录码失效时继续按现有会话状态检查
            }
        }

        const logged = await isLoggedIn();
        if (isUnmounted || controller.signal.aborted) return;
        if (!logged) {
            pageState.value = "unauthenticated";
            return;
        }

        const [userData, annualData] = await Promise.all([
            getCurrentUser().catch(() => null),
            fetchAnnualReport(currentYear.value, controller.signal),
        ]);
        if (isUnmounted || controller.signal.aborted) return;

        currentUser.value = userData;
        report.value = annualData;
        pageState.value = "ready";
    } catch (err) {
        if (isUnmounted || isAbortError(err)) return;
        if (err instanceof ApiError) {
            if (err.status === 401) {
                pageState.value = "unauthenticated";
                return;
            }
            if (err.status === 403) {
                pageState.value = "unregistered";
                return;
            }
            errorMessage.value = err.detail || err.message;
        } else {
            errorMessage.value = "网络开小差了，请稍后再试";
        }
        pageState.value = "error";
    }
}

watch(
    () => route.params.year,
    () => {
        void loadAnnualReport();
    },
);

watch(authVersion, () => {
    void loadAnnualReport();
});

onMounted(() => {
    void loadAnnualReport();
});

onUnmounted(() => {
    isUnmounted = true;
    activeAbort?.abort();
});
</script>

<template>
    <div class="annual-root" :style="cssVars">
        <!-- ================= 加载中 / 未登录 / 未注册 / 异常状态 ================= -->
        <section v-if="pageState !== 'ready'" class="state-stage">
            <img class="state-bg" :src="heroArtUrl" alt="Moonlark" />
            <div class="state-veil" />
            <div class="state-card">
                <div class="state-kicker">MOONLARK OBSERVATORY · {{ yearRoman }}</div>

                <template v-if="pageState === 'loading'">
                    <div class="moon-loader" aria-hidden="true" />
                    <h1 class="state-title">正在翻开你的 {{ currentYear }} 月光备忘录…</h1>
                    <p class="state-desc">月月正在整理这一年的聊天星轨与记忆碎片，请稍候片刻。</p>
                </template>

                <template v-else-if="pageState === 'unauthenticated'">
                    <h1 class="state-title">{{ currentYear }}《月光备忘录》</h1>
                    <p class="state-desc">
                        记录你与 Moonlark 这一年的星夜对话、羁绊温度、群聊烟火与专属亲笔信。<br />
                        请先登录你的 Moonlark 账号，拆封只属于你的个人年度画卷。
                    </p>
                    <button type="button" class="gold-btn" @click="goLogin">
                        前往登录 · 拆封我的年度报告
                    </button>
                </template>

                <template v-else-if="pageState === 'unregistered'">
                    <h1 class="state-title">还没有找到你的月光档案</h1>
                    <p class="state-desc">
                        年度报告仅面向已注册的 Moonlark 伙伴生成。<br />
                        请先在 QQ 中向 Moonlark 发送 <code>/reg</code> 完成注册，再回来开启你的故事喵～
                    </p>
                    <button type="button" class="ghost-btn" @click="router.push('/')">返回主页</button>
                </template>

                <template v-else>
                    <h1 class="state-title">暂时未能打开这份备忘录</h1>
                    <p class="state-desc">{{ errorMessage || "请检查网络连接后重试。" }}</p>
                    <div class="state-actions">
                        <button type="button" class="gold-btn" @click="loadAnnualReport">重新加载</button>
                        <button type="button" class="ghost-btn" @click="router.push('/')">返回主页</button>
                    </div>
                </template>
            </div>
        </section>

        <!-- ================= 正文：从长夜、破晓到白昼手帐 ================= -->
        <template v-else-if="report && pub && bond && chat && clock && commands && luck && economy && persona && globalStats">
            <!-- 悬浮磨砂控制条（Apple 材质透光层次） -->
            <div class="floating-dock-wrap">
                <div class="floating-dock">
                    <div class="dock-years">
                        <button
                            v-for="y in selectableYears"
                            :key="y"
                            type="button"
                            class="dock-chip"
                            :class="{ active: y === report.year }"
                            @click="switchYear(y)"
                        >
                            {{ y }}
                        </button>
                    </div>

                    <div class="dock-sep" />

                    <button
                        type="button"
                        class="dock-btn"
                        :class="{ 'is-private': isPrivate }"
                        @click="togglePrivacyMode"
                    >
                        <span class="dot" />
                        {{ isPrivate ? "私密典藏版" : "脱敏分享模式" }}
                    </button>

                    <button
                        type="button"
                        class="dock-btn"
                        @click="cardModalOpen = true"
                    >
                        9:16 分享海报
                    </button>

                    <button
                        type="button"
                        class="dock-btn accent"
                        :disabled="downloadingMode !== null"
                        @click="handleDownload(isPrivate ? 'private' : 'public')"
                    >
                        {{ downloadingMode && downloadingMode !== 'card' ? "导出中…" : "保存长图" }}
                    </button>
                </div>
            </div>

            <!-- ==================================== 长夜 ==================================== -->
            <section class="night">
                <div class="story-inner">
                    <svg class="starfield" viewBox="0 0 840 2400" preserveAspectRatio="xMidYMin slice">
                        <template v-for="(s, idx) in starsNight" :key="idx">
                            <path
                                v-if="s.sparkle"
                                class="twinkle"
                                :style="{ animationDelay: s.delay }"
                                :d="star4Path(s.x, s.y, s.r * 4.2)"
                                fill="#FFF6E0"
                                :opacity="s.o"
                            />
                            <circle v-else :cx="s.x" :cy="s.y" :r="s.r" fill="#F4F1FF" :opacity="s.o" />
                        </template>
                    </svg>

                    <!-- —— 封面：全出血插画 × 竖排巨字 × 轨道手绘线 —— -->
                    <header class="cover">
                        <svg class="cover-fx" viewBox="0 0 840 1100" preserveAspectRatio="xMidYMin slice">
                            <template v-for="(s, idx) in starsCover" :key="idx">
                                <circle v-if="s.y > 560" :cx="s.x" :cy="s.y" :r="s.r" fill="#F4F1FF" :opacity="s.o" />
                            </template>
                        </svg>
                        <img class="cover-art" :src="heroSrc" alt="Moonlark" />
                        <div class="cover-veil" />
                        <div class="ghost-year">{{ report.year }}</div>
                        <svg class="cover-fx" viewBox="0 0 840 1100" preserveAspectRatio="xMidYMin slice">
                            <defs>
                                <radialGradient id="webBokehG" cx="50%" cy="50%" r="50%">
                                    <stop offset="0%" :stop-color="cGold" stop-opacity="0.9" />
                                    <stop offset="100%" :stop-color="cGold" stop-opacity="0" />
                                </radialGradient>
                            </defs>
                            <ellipse
                                cx="430"
                                cy="820"
                                rx="560"
                                ry="118"
                                transform="rotate(-8 430 820)"
                                fill="none"
                                :stroke="cGold"
                                stroke-opacity="0.34"
                                stroke-width="0.9"
                            />
                            <ellipse
                                cx="452"
                                cy="834"
                                rx="600"
                                ry="146"
                                transform="rotate(-10 452 834)"
                                fill="none"
                                :stroke="cIce"
                                stroke-opacity="0.16"
                                stroke-width="0.7"
                                stroke-dasharray="2 6"
                            />
                            <path :d="star4Path(118, 905, 7)" :fill="cGold" opacity="0.9" />
                            <path :d="star4Path(762, 700, 5)" fill="#FFF6E0" opacity="0.85" />
                            <circle cx="606" cy="734" r="2.2" :fill="cGold" />
                            <template v-for="(b, idx) in bokehCover" :key="idx">
                                <circle
                                    v-if="b.x < 160 || b.x > 690"
                                    :cx="b.x"
                                    :cy="b.y"
                                    :r="b.r"
                                    fill="url(#webBokehG)"
                                    :opacity="Math.min(1, b.o * 2.2)"
                                />
                            </template>
                        </svg>

                        <div class="spine">MOONLARK <b>✦</b> 月光备忘录 <b>✦</b> {{ yearRoman }}</div>
                        <div class="edition">
                            № {{ String(bond.fav_rank).padStart(3, "0") }} —
                            {{ isPrivate ? "Private Edition" : "Shared Edition" }}
                            <em>{{ isPrivate ? "私藏典藏版" : "群聊分享版" }}</em>
                        </div>

                        <div class="kw-block">
                            <div class="kw-halo" />
                            <div class="kw-main">{{ report.keyword.keyword }}</div>
                            <div class="kw-aside">
                                <div class="kw-kicker">{{ report.year }} · 年度关键词</div>
                                <div class="hanko">{{ yearSeal }}</div>
                            </div>
                        </div>

                        <div class="cover-name">
                            <div class="who">
                                <div class="avatar">
                                    <img v-if="avatarUri" :src="avatarUri" alt="avatar" />
                                    <div v-else class="avatar-fb">{{ bond.nickname.slice(0, 1) }}</div>
                                </div>
                                <div class="to-kicker">A Year Under the Moon — for</div>
                            </div>
                            <div class="nickname">{{ bond.nickname }}</div>
                            <div class="since">
                                <template v-if="bond.is_new_this_year">
                                    初遇于 {{ bond.register_date }}，今年已相伴<span class="num">{{ bond.days_known }}</span>天
                                </template>
                                <template v-else>
                                    始于 {{ bond.register_date }}，与 Moonlark 相识<span class="num">{{ bond.days_known }}</span>天
                                </template>
                            </div>
                        </div>

                        <div class="cover-poem">
                            <svg width="120" height="16" viewBox="0 0 120 16">
                                <path
                                    d="M2 10 C 22 2, 38 15, 58 8 S 96 3, 118 9"
                                    fill="none"
                                    :stroke="cGold"
                                    stroke-width="1.1"
                                    stroke-linecap="round"
                                    opacity="0.8"
                                />
                            </svg>
                            <p>{{ report.keyword.subtitle }}</p>
                            <div class="persona-line">
                                <span class="p-title">✦ {{ persona.title }}</span>
                                <span class="p-tags">{{ persona.sub_tags.join(" / ") }}</span>
                            </div>
                        </div>
                    </header>

                    <!-- —— 壹 · 十二轮月亮（交互式月相曲线） —— -->
                    <section v-if="activeMonths > 0" class="scene-moons">
                        <div class="mark mark-v"><span class="cn">{{ chapters.moons }}</span>月相星轨</div>
                        <div class="moons-head">
                            <span class="lead">这一年，你点亮了</span>
                            <span class="num big">{{ activeMonths }}</span>
                            <span class="tail">轮月亮</span>
                        </div>
                        <div class="moons-sub">
                            月份挂得越高，你们聊得越多；最圆的那一轮，挂在 <b>{{ peakMonth }} 月</b> 的夜空。
                            <span v-if="activeMoon" class="interactive-tip">
                                · {{ activeMoon.month }}月：{{ activeMoon.value }} 次互动（{{ activeMoon.phaseName }}）
                            </span>
                        </div>

                        <svg
                            class="moons-sky responsive-svg"
                            :viewBox="`0 0 ${moonSky.width} ${moonSky.height}`"
                            @mouseleave="activeMoon = null"
                        >
                            <defs>
                                <radialGradient id="webMoonFull" cx="38%" cy="34%" r="70%">
                                    <stop offset="0%" stop-color="#FFFBEE" />
                                    <stop offset="62%" :stop-color="cGold" />
                                    <stop offset="100%" stop-color="#B48743" />
                                </radialGradient>
                                <radialGradient id="webMoonHalo" cx="50%" cy="50%" r="50%">
                                    <stop offset="0%" :stop-color="cGold" stop-opacity="0.45" />
                                    <stop offset="100%" :stop-color="cGold" stop-opacity="0" />
                                </radialGradient>
                            </defs>
                            <path
                                :d="moonSky.trail"
                                fill="none"
                                :stroke="cGold"
                                stroke-opacity="0.32"
                                stroke-width="1"
                                stroke-dasharray="1.5 5"
                                stroke-linecap="round"
                            />
                            <g
                                v-for="m in moonSky.moons"
                                :key="m.month"
                                class="moon-hit"
                                @mouseenter="activeMoon = m"
                                @click="activeMoon = m"
                            >
                                <circle :cx="m.cx" :cy="m.cy" :r="Math.max(20, m.r + 10)" fill="transparent" />
                                <circle
                                    v-if="m.phase > 0"
                                    :cx="m.cx"
                                    :cy="m.cy"
                                    :r="m.r * (activeMoon?.month === m.month ? 3 : 2.4)"
                                    fill="url(#webMoonHalo)"
                                    :opacity="m.opacity"
                                />
                                <circle
                                    v-if="m.phase === 0"
                                    :cx="m.cx"
                                    :cy="m.cy"
                                    :r="m.r"
                                    fill="none"
                                    stroke="rgba(220,226,246,0.32)"
                                    stroke-width="0.8"
                                    stroke-dasharray="1.6 2.4"
                                />
                                <template v-else-if="m.phase === 1">
                                    <circle :cx="m.cx" :cy="m.cy" :r="m.r" fill="#1A2246" stroke="rgba(240,207,142,0.3)" stroke-width="0.6" />
                                    <path
                                        :d="`M ${m.cx},${m.cy - m.r} A ${m.r},${m.r} 0 0,1 ${m.cx},${m.cy + m.r} A ${m.r * 0.55},${m.r} 0 0,0 ${m.cx},${m.cy - m.r} Z`"
                                        :fill="cGold"
                                        opacity="0.9"
                                    />
                                </template>
                                <template v-else-if="m.phase === 2">
                                    <circle :cx="m.cx" :cy="m.cy" :r="m.r" fill="#1A2246" stroke="rgba(240,207,142,0.36)" stroke-width="0.6" />
                                    <path
                                        :d="`M ${m.cx},${m.cy - m.r} A ${m.r},${m.r} 0 0,1 ${m.cx},${m.cy + m.r} Z`"
                                        :fill="cGold"
                                        opacity="0.95"
                                    />
                                </template>
                                <template v-else-if="m.phase === 3">
                                    <circle :cx="m.cx" :cy="m.cy" :r="m.r" fill="#1A2246" />
                                    <path
                                        :d="`M ${m.cx},${m.cy - m.r} A ${m.r},${m.r} 0 0,1 ${m.cx},${m.cy + m.r} A ${m.r * 0.48},${m.r} 0 0,1 ${m.cx},${m.cy - m.r} Z`"
                                        fill="url(#webMoonFull)"
                                    />
                                </template>
                                <template v-else>
                                    <circle :cx="m.cx" :cy="m.cy" :r="m.r" fill="url(#webMoonFull)" />
                                    <circle :cx="m.cx - m.r * 0.3" :cy="m.cy - m.r * 0.15" :r="m.r * 0.16" fill="#C99C55" opacity="0.28" />
                                    <circle :cx="m.cx + m.r * 0.25" :cy="m.cy + m.r * 0.3" :r="m.r * 0.1" fill="#C99C55" opacity="0.25" />
                                </template>

                                <template v-if="m.isPeak || activeMoon?.month === m.month">
                                    <circle
                                        :cx="m.cx"
                                        :cy="m.cy"
                                        :r="m.r + 8"
                                        fill="none"
                                        :stroke="cGold"
                                        stroke-width="0.7"
                                        stroke-dasharray="2 3"
                                        opacity="0.85"
                                    />
                                </template>
                                <text
                                    v-if="m.isPeak"
                                    :x="m.cx"
                                    :y="m.cy - m.r - 18"
                                    :text-anchor="m.cx > 680 ? 'end' : 'middle'"
                                    font-family="Bitstream Charter, Georgia, serif"
                                    font-style="italic"
                                    font-size="13"
                                    :fill="cGold"
                                    letter-spacing="1"
                                >
                                    {{ m.roman }} · full moon
                                </text>
                                <text
                                    :x="m.cx"
                                    :y="m.labelY"
                                    text-anchor="middle"
                                    font-family="Noto Serif CJK SC, Songti SC, serif"
                                    :font-size="m.isPeak || activeMoon?.month === m.month ? 13 : 10.5"
                                    :font-weight="m.isPeak || activeMoon?.month === m.month ? 700 : 400"
                                    :fill="m.isPeak || activeMoon?.month === m.month ? cGold : 'rgba(214,220,238,0.58)'"
                                >
                                    {{ m.month }}月
                                </text>
                            </g>
                        </svg>
                    </section>

                    <!-- —— 贰 · 羁绊（情感核心） —— -->
                    <section class="scene-bond">
                        <div class="ghost-cn">羁绊</div>
                        <div class="mark"><span class="cn">{{ chapters.bond }}</span>你与月月的羁绊</div>
                        <div class="affinity">
                            <div class="aff-num">{{ bond.fav_display }}</div>
                            <div class="aff-side">
                                <div class="k">affinity · 好感度</div>
                                <div class="lv">{{ bond.fav_level_name }}</div>
                                <div v-if="yoy && yoy.fav_delta_display !== 0" class="yoy">
                                    较 {{ yoy.baseline_year }} 年末 {{ yoy.fav_delta_display > 0 ? "+" : "" }}{{ yoy.fav_delta_display }}
                                </div>
                            </div>
                        </div>

                        <div class="rank-note">
                            <svg width="58" height="58" viewBox="0 0 58 58">
                                <path d="M50 46 C 30 46, 14 36, 10 10" fill="none" :stroke="cGold" stroke-width="1" stroke-linecap="round" opacity="0.75" />
                                <path d="M5 16 L10 8 L15 15" fill="none" :stroke="cGold" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" opacity="0.75" />
                            </svg>
                            <div class="r1">
                                全服第<span class="num">{{ bond.fav_rank }}</span>/ {{ bond.total_registered }} 位
                            </div>
                            <div class="r2">比 {{ bond.fav_percentile }}% 的伙伴，离月月更近一点。</div>
                        </div>

                        <svg
                            class="constellation responsive-svg"
                            :viewBox="`0 0 ${bondConstellation.width} ${bondConstellation.height}`"
                        >
                            <defs>
                                <radialGradient id="webNodeHalo" cx="50%" cy="50%" r="50%">
                                    <stop offset="0%" :stop-color="cGold" stop-opacity="0.55" />
                                    <stop offset="100%" :stop-color="cGold" stop-opacity="0" />
                                </radialGradient>
                            </defs>
                            <path d="M 700,14 a 16,16 0 1 0 12,26 a 12.5,12.5 0 1 1 -12,-26 Z" :fill="cGold" opacity="0.85" />
                            <path d="M 626,50 Q 660,30 688,28" fill="none" :stroke="cGold" stroke-opacity="0.35" stroke-width="0.8" stroke-dasharray="1.5 4" />
                            <line
                                v-for="(seg, idx) in bondConstellation.segments"
                                :key="idx"
                                :x1="seg.x1"
                                :y1="seg.y1"
                                :x2="seg.x2"
                                :y2="seg.y2"
                                :stroke="seg.lit ? cGold : 'rgba(214,220,238,0.28)'"
                                :stroke-width="seg.lit ? 1.3 : 0.8"
                                :stroke-dasharray="seg.lit ? undefined : '2 5'"
                                stroke-linecap="round"
                            />
                            <g v-for="(node, idx) in bondConstellation.nodes" :key="node.name">
                                <template v-if="node.state === 'current'">
                                    <circle :cx="node.x" :cy="node.y" r="30" fill="url(#webNodeHalo)" />
                                    <circle :cx="node.x" :cy="node.y" r="15" fill="none" :stroke="cGold" stroke-width="0.8" opacity="0.7" />
                                    <path :d="star4Path(node.x, node.y, 11)" fill="#FFF6E0" />
                                    <text
                                        :x="node.x > 560 ? node.x - 24 : node.x + 22"
                                        :y="node.y - 16"
                                        :text-anchor="node.x > 560 ? 'end' : 'start'"
                                        font-family="Bitstream Charter, Georgia, serif"
                                        font-style="italic"
                                        font-size="12"
                                        :fill="cGold"
                                        opacity="0.9"
                                    >
                                        you are here
                                    </text>
                                </template>
                                <template v-else-if="node.state === 'passed'">
                                    <circle :cx="node.x" :cy="node.y" r="10" fill="url(#webNodeHalo)" opacity="0.7" />
                                    <circle :cx="node.x" :cy="node.y" r="4.2" :fill="cGold" />
                                </template>
                                <circle v-else :cx="node.x" :cy="node.y" r="3.6" :fill="cN1" stroke="rgba(214,220,238,0.45)" stroke-width="0.9" />
                                <text
                                    :x="node.x"
                                    :y="node.labelY"
                                    :text-anchor="idx === 0 ? 'start' : 'middle'"
                                    font-family="Noto Serif CJK SC, Songti SC, serif"
                                    :font-size="node.state === 'current' ? 16 : 12.5"
                                    :font-weight="node.state === 'current' ? 700 : 400"
                                    letter-spacing="1.5"
                                    :fill="node.state === 'current' ? cGold : node.state === 'passed' ? '#E6E2EE' : 'rgba(214,220,238,0.42)'"
                                >
                                    {{ node.name }}
                                </text>
                            </g>
                        </svg>

                        <!-- 错落的心动碎片 -->
                        <div class="frags">
                            <div class="frag-row">
                                <div class="frag frag-rua">
                                    <div class="fk">/RUA · 摸摸头</div>
                                    <template v-if="chat.rua_count > 0">
                                        <div class="fv"><span class="num">{{ chat.rua_count }}</span><span class="u">次</span></div>
                                        <div class="fd">
                                            最偏爱「{{ chat.rua_action_name }}」<template v-if="chat.rua_rank > 0">，在全服排第 {{ chat.rua_rank }} 位</template>。
                                        </div>
                                    </template>
                                    <template v-else>
                                        <div class="fv poetic">初次见面</div>
                                        <div class="fd">试试发送 /rua，摸摸她的头喵～</div>
                                    </template>
                                </div>

                                <div class="frag frag-pro">
                                    <div class="fk">月月主动想起你</div>
                                    <template v-if="chat.proactive_count > 0">
                                        <div class="fv"><span class="num">{{ chat.proactive_count }}</span><span class="u">次</span></div>
                                        <div class="fd">发呆的时候，她总忍不住<br />跑去敲你的私聊。</div>
                                    </template>
                                    <template v-else>
                                        <div class="fv poetic">蓄势待发</div>
                                        <div class="fd">多来私聊混熟一点，<br />就会收到月月的突袭喵。</div>
                                    </template>
                                </div>
                            </div>

                            <div class="frag-row">
                                <div class="frag frag-judge">
                                    <div class="fk">心动评判</div>
                                    <template v-if="chat.fav_judge_total > 0">
                                        <div class="fv"><span class="num">+{{ chat.fav_judge_pos }}</span><span class="u">/ −{{ chat.fav_judge_neg }}</span></div>
                                        <div class="fd">
                                            让她心头一暖 {{ chat.fav_judge_pos }} 次，好感净变动
                                            {{ chat.fav_judge_net_display >= 0 ? "+" : "" }}{{ chat.fav_judge_net_display }}。
                                        </div>
                                    </template>
                                    <template v-else-if="chat.session_event_count > 0">
                                        <div class="fv"><span class="num">{{ chat.session_event_count }}</span><span class="u">段记忆</span></div>
                                        <div class="fd">被她悄悄收藏起来的私聊片段。</div>
                                    </template>
                                    <template v-else>
                                        <div class="fv poetic">故事待续</div>
                                        <div class="fd">明年和她多聊聊，把小本本写满吧。</div>
                                    </template>
                                </div>

                                <div v-if="chat.daily_stat_msg_count > 0" class="frag frag-msg">
                                    <div class="fk">CHAT · 畅聊</div>
                                    <div class="fv"><span class="num">{{ formatNumber(chat.daily_stat_msg_count) }}</span><span class="u">条</span></div>
                                    <div class="fd">私聊 {{ chat.daily_stat_private_msgs }} · 群聊 {{ chat.daily_stat_group_msgs }}</div>
                                </div>
                            </div>
                        </div>

                        <div v-if="chat.daily_stat_msg_count > 0 && chat.daily_stat_char_count > 0" class="words">
                            <div class="ghost">{{ formatNumber(chat.daily_stat_char_count) }}</div>
                            <div class="say">
                                <div class="s1">
                                    你对月月倾诉了<span class="num">{{ formatNumber(chat.daily_stat_char_count) }}</span>个字
                                </div>
                                <div class="s2">
                                    她认真回了你 <b>{{ chat.daily_stat_bot_replies }}</b> 次<template v-if="chat.daily_stat_mentions > 0">，还被你 @ 了 <b>{{ chat.daily_stat_mentions }}</b> 次</template>。<br />
                                    每一句，她都有好好放在心上。
                                </div>
                            </div>
                        </div>
                    </section>

                    <!-- —— 叁 · 星夜钟摆（交互式 24 小时夜之花） —— -->
                    <section v-if="clock.total_samples > 0" class="scene-clock">
                        <div class="clock-text">
                            <div class="mark"><span class="cn">{{ chapters.clock }}</span>星夜钟摆</div>
                            <div class="num big">
                                {{ activePetal ? `${padHour(activePetal.hour)}:00` : `${padHour(clock.peak_hour)}:00` }}
                            </div>
                            <div class="hint">
                                <template v-if="activePetal">
                                    —— 这一小时里，你们共有 {{ activePetal.count }} 次星夜交汇
                                </template>
                                <template v-else>
                                    —— 你们最常在这个时刻相遇（轻触花瓣查看各时段）
                                </template>
                            </div>
                            <div class="label">{{ clock.clock_label }}</div>
                            <div class="desc">
                                <template v-if="clock.latest_night">
                                    当城市渐渐睡去，你的消息还会准时亮起。这一年最晚的一次陪聊，月月一直醒着等你。
                                </template>
                                <template v-else>
                                    每一次准时冒泡的钟摆，都被这朵夜之花一瓣一瓣记了下来。
                                </template>
                            </div>

                            <div v-if="clock.latest_night" class="ticket">
                                <svg width="16" height="16" viewBox="0 0 16 16">
                                    <path d="M9.5 1.5a6.5 6.5 0 1 0 5 10.6A5.2 5.2 0 0 1 9.5 1.5Z" :fill="cIce" />
                                </svg>
                                <span>最晚的一夜 · {{ clock.latest_night.date }}</span>
                                <span class="num">{{ clock.latest_night.time }}</span>
                            </div>

                            <div v-if="chat.top_tools.length" class="spells">
                                <div class="sk">little spells she cast for you</div>
                                <div class="sl">
                                    <template v-for="(t, idx) in chat.top_tools.slice(0, 4)" :key="t.name">
                                        <span class="sp">{{ t.name }}<i>×{{ t.count }}</i></span>
                                        <span v-if="idx < Math.min(chat.top_tools.length, 4) - 1" class="dot">✦</span>
                                    </template>
                                </div>
                            </div>
                        </div>

                        <svg
                            class="astrolabe"
                            :viewBox="`0 0 ${polarClock.size} ${polarClock.size}`"
                            @mouseleave="activePetal = null"
                        >
                            <defs>
                                <radialGradient id="webPetalG" cx="50%" cy="50%" r="50%">
                                    <stop offset="12%" stop-color="#FFFFFF" stop-opacity="0.06" />
                                    <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.56" />
                                </radialGradient>
                                <radialGradient id="webCoreG" cx="50%" cy="50%" r="50%">
                                    <stop offset="0%" :stop-color="cGold" stop-opacity="0.35" />
                                    <stop offset="100%" :stop-color="cGold" stop-opacity="0" />
                                </radialGradient>
                                <path id="webNightArc" :d="polarClock.nightArc" />
                            </defs>
                            <circle :cx="polarClock.cx" :cy="polarClock.cy" :r="polarClock.rRing + 30" fill="url(#webCoreG)" opacity="0.35" />
                            <path :d="polarClock.nightSector" :fill="cIce" opacity="0.07" />
                            <circle :cx="polarClock.cx" :cy="polarClock.cy" :r="polarClock.rRing" fill="none" :stroke="cGold" stroke-opacity="0.38" stroke-width="0.8" />
                            <circle :cx="polarClock.cx" :cy="polarClock.cy" :r="polarClock.rMid" fill="none" :stroke="cGold" stroke-opacity="0.14" stroke-width="0.6" stroke-dasharray="1.5 4" />
                            <line
                                v-for="(t, idx) in polarClock.ticks"
                                :key="idx"
                                :x1="t.x1"
                                :y1="t.y1"
                                :x2="t.x2"
                                :y2="t.y2"
                                :stroke="cGold"
                                :stroke-opacity="t.isCardinal ? 0.9 : 0.38"
                                :stroke-width="t.isCardinal ? 1.3 : 0.7"
                            />
                            <g
                                v-for="p in polarClock.petals"
                                :key="p.hour"
                                class="petal-hit"
                                @mouseenter="activePetal = p"
                                @click="activePetal = p"
                            >
                                <path
                                    :d="p.d"
                                    :fill="p.isPeak || activePetal?.hour === p.hour ? cGold : p.isNight ? cIce : 'url(#webPetalG)'"
                                    :fill-opacity="p.isPeak || activePetal?.hour === p.hour ? 0.96 : p.isNight ? 0.35 + p.ratio * 0.5 : 0.9"
                                    :stroke="p.isPeak || activePetal?.hour === p.hour ? '#FFF4D6' : 'rgba(255,255,255,0.35)'"
                                    stroke-width="0.65"
                                />
                                <circle
                                    :cx="p.tipX"
                                    :cy="p.tipY"
                                    :r="p.isPeak || activePetal?.hour === p.hour ? 3.8 : 1.5"
                                    :fill="p.isPeak || activePetal?.hour === p.hour ? '#FFF6DE' : cGold"
                                    opacity="0.95"
                                />
                            </g>
                            <circle :cx="polarClock.cx" :cy="polarClock.cy" :r="polarClock.rInner - 4" :fill="cN0" :stroke="cGold" stroke-opacity="0.5" stroke-width="0.8" />
                            <path :d="`M ${polarClock.cx + 6},${polarClock.cy - 16} a 15,15 0 1 0 10,24 a 11.5,11.5 0 1 1 -10,-24 Z`" :fill="cGold" opacity="0.9" />
                            <text font-family="Noto Serif CJK SC, serif" font-size="11" :fill="cIce" letter-spacing="3" opacity="0.85">
                                <textPath href="#webNightArc" startOffset="4%">深 夜 · 22:00 — 05:00</textPath>
                            </text>
                            <text :x="polarClock.cx" :y="polarClock.cy - polarClock.rRing + 24" text-anchor="middle" font-family="Noto Serif CJK SC, serif" font-size="11" :fill="cGold" opacity="0.85">子</text>
                            <text :x="polarClock.cx + polarClock.rRing - 20" :y="polarClock.cy + 4" text-anchor="middle" font-family="Noto Serif CJK SC, serif" font-size="11" fill="rgba(214,220,238,0.6)">卯</text>
                            <text :x="polarClock.cx" :y="polarClock.cy + polarClock.rRing - 16" text-anchor="middle" font-family="Noto Serif CJK SC, serif" font-size="11" fill="rgba(214,220,238,0.6)">午</text>
                            <text :x="polarClock.cx - polarClock.rRing + 20" :y="polarClock.cy + 4" text-anchor="middle" font-family="Noto Serif CJK SC, serif" font-size="11" fill="rgba(214,220,238,0.6)">酉</text>
                        </svg>
                    </section>
                </div>
            </section>

            <!-- ==================================== 破晓 ==================================== -->
            <section class="dawn">
                <svg class="dawn-svg" viewBox="0 0 840 360" preserveAspectRatio="none">
                    <defs>
                        <radialGradient id="webSunrise" cx="50%" cy="50%" r="50%">
                            <stop offset="0%" stop-color="#FFF4E2" stop-opacity="0.9" />
                            <stop offset="100%" stop-color="#FFF4E2" stop-opacity="0" />
                        </radialGradient>
                    </defs>
                    <circle
                        v-for="(s, idx) in starsCover.slice(0, 26)"
                        :key="idx"
                        :cx="s.x"
                        :cy="s.y * 0.12"
                        :r="s.r"
                        fill="#FFFFFF"
                        :opacity="s.o * 0.6"
                    />
                    <circle cx="690" cy="210" r="120" fill="url(#webSunrise)" opacity="0.55" />
                    <path d="M 700,92 a 26,26 0 1 0 20,42 a 20,20 0 1 1 -20,-42 Z" fill="#FFF6E8" opacity="0.7" />
                    <path d="M0,262 C 90,236 170,250 250,232 S 420,206 520,228 S 700,214 840,236 L840,360 L0,360 Z" :fill="cPaper" opacity="0.28" />
                    <path d="M0,292 C 120,270 210,290 330,272 S 540,258 640,280 S 780,268 840,276 L840,360 L0,360 Z" :fill="cPaper" opacity="0.5" />
                    <path d="M0,326 C 140,306 260,326 400,312 S 640,300 840,318 L840,360 L0,360 Z" :fill="cPaper" />
                    <path d="M 60,228 q 10,-8 20,0 q 10,-8 20,0" fill="none" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="1" />
                    <path d="M 118,212 q 7,-6 14,0 q 7,-6 14,0" fill="none" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="0.9" />
                </svg>
                <div class="story-inner dawn-inner">
                    <div class="dawn-text">
                        <div class="d1">— dawn —</div>
                        <div class="d2">长夜将尽，翻开白昼的手帐</div>
                    </div>
                </div>
            </section>

            <!-- ==================================== 白昼手帐 ==================================== -->
            <section class="paper">
                <div class="story-inner">
                    <!-- —— 肆 · 月月的脑内剪贴簿（私密模式） —— -->
                    <section v-if="hasPrivateScrapbook" class="scene-scrap">
                        <div class="ghost-num">{{ chapters.memory }}</div>
                        <div class="p-mark" style="padding-left: 14px;"><span class="cn">{{ chapters.memory }}</span>只给你看的</div>
                        <div class="scrap-title">
                            <div class="tape" />
                            <h2>月月的脑内剪贴簿</h2>
                            <div class="aside">for your eyes only ✦ 私藏手记</div>
                        </div>

                        <template v-if="topicCloud.length">
                            <div class="cloud-cap">↘ 这一年，你们聊过的那些事</div>
                            <div class="cloud">
                                <span
                                    v-for="t in topicCloud"
                                    :key="t.text"
                                    :class="`t-${t.tone}`"
                                    :style="{
                                        fontSize: `${t.size}px`,
                                        transform: `rotate(${t.tilt}deg) translateY(${t.lift}px)`,
                                    }"
                                >
                                    {{ t.text }}
                                </span>
                            </div>
                        </template>

                        <div v-if="privChat?.best_fav_moment" class="clip-a">
                            <div class="tape" />
                            <div class="q-glyph">“</div>
                            <div class="ck">她最心动的一句话 · {{ privChat.best_fav_moment.date }}</div>
                            <div class="cq">{{ privChat.best_fav_moment.message }}</div>
                            <div v-if="privChat.best_fav_moment.reason" class="os">
                                <b>Moonlark OS</b>{{ privChat.best_fav_moment.reason }}
                            </div>
                        </div>

                        <div
                            v-if="lastProactiveSample"
                            class="clip-b"
                            :class="{ overlap: Boolean(privChat?.best_fav_moment) }"
                        >
                            <div class="pin" />
                            <svg class="postmark" width="62" height="40" viewBox="0 0 62 40">
                                <circle cx="20" cy="20" r="16" fill="none" :stroke="cBlue" stroke-opacity="0.5" stroke-width="1" />
                                <text x="20" y="23" text-anchor="middle" font-family="Bitstream Charter, serif" font-size="7.5" :fill="cBlue" fill-opacity="0.7">{{ report.year }}</text>
                                <path d="M34 12 q 7,-4 14,0 t 14,0 M34 20 q 7,-4 14,0 t 14,0 M34 28 q 7,-4 14,0 t 14,0" fill="none" :stroke="cBlue" stroke-opacity="0.4" stroke-width="0.9" />
                            </svg>
                            <div class="ck">她主动敲你的那一刻 · {{ lastProactiveSample.date }}</div>
                            <div class="cq">「{{ lastProactiveSample.content }}」</div>
                            <div class="cf">— 今年，她主动来找了你 {{ chat.proactive_count }} 次</div>
                        </div>

                        <div v-if="privChat?.memories && privChat.memories.length" class="notebook">
                            <div class="holes" />
                            <div class="nh">Moonlark's little notebook — 她一直记得</div>
                            <div v-for="(mem, idx) in privChat.memories.slice(0, 3)" :key="idx" class="nl">
                                <b>{{ idx + 1 }}.</b>{{ mem }}
                            </div>
                        </div>

                        <div v-if="chat.diary_mentions > 0 || chat.blog_mentions > 0" class="diary-stamp">
                            <svg width="104" height="104" viewBox="0 0 104 104">
                                <defs><path id="webRingTxt" d="M52,52 m-37,0 a37,37 0 1,1 74,0 a37,37 0 1,1 -74,0" /></defs>
                                <circle cx="52" cy="52" r="48" fill="none" :stroke="cSeal" stroke-width="2.2" opacity="0.85" />
                                <circle cx="52" cy="52" r="44" fill="none" :stroke="cSeal" stroke-width="0.8" opacity="0.7" />
                                <circle cx="52" cy="52" r="27" :fill="cSeal" opacity="0.88" />
                                <text x="52" y="61" text-anchor="middle" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="26" fill="#FBEDE4">秘</text>
                                <text font-family="Bitstream Charter, serif" font-size="9" letter-spacing="2.4" :fill="cSeal" opacity="0.9">
                                    <textPath href="#webRingTxt">MOONLARK · SECRET DIARY · {{ report.year }} ·</textPath>
                                </text>
                            </svg>
                            <div class="dt">
                                今年，你被她悄悄写进了<span class="num">{{ chat.diary_mentions }}</span>篇日记<template v-if="chat.blog_mentions > 0">，<br />和<span class="num">{{ chat.blog_mentions }}</span>篇博客里</template>。
                            </div>
                        </div>
                    </section>

                    <!-- —— 肆 · 封缄的记忆（脱敏分享模式，点击可拆封） —— -->
                    <section v-else-if="hasPublicSealed" class="scene-sealed">
                        <button type="button" class="env-btn" title="点击拆封私密记忆剪贴簿" @click="unsealEnvelope">
                            <svg class="env" width="250" height="180" viewBox="0 0 250 180">
                                <rect x="4" y="12" width="242" height="160" rx="4" fill="#FFFCF4" :stroke="cPa" stroke-opacity="0.35" />
                                <path d="M4 16 L125 104 L246 16" fill="none" :stroke="cPa" stroke-opacity="0.45" stroke-width="1.2" />
                                <path d="M4 172 L98 92 M246 172 L152 92" fill="none" :stroke="cPa" stroke-opacity="0.25" stroke-width="1" />
                                <circle cx="125" cy="104" r="24" :fill="cSeal" />
                                <circle cx="125" cy="104" r="18" fill="none" stroke="#FBE9DF" stroke-opacity="0.45" stroke-width="1" />
                                <path d="M 128,92 a 12,12 0 1 0 8,19 a 9.5,9.5 0 1 1 -8,-19 Z" fill="#FBE9DF" opacity="0.9" />
                                <rect x="196" y="24" width="38" height="44" fill="none" :stroke="cPa" stroke-opacity="0.5" stroke-dasharray="3 2" />
                                <text x="215" y="51" text-anchor="middle" font-family="Bitstream Charter, serif" font-size="10" font-style="italic" :fill="cPa">{{ nextYear }}</text>
                            </svg>
                        </button>
                        <div class="st">
                            <div class="p-mark"><span class="cn">{{ chapters.memory }}</span>封缄的记忆</div>
                            <h2>有些记忆，<br />月月只想说给你一个人听。</h2>
                            <div v-if="chat.best_fav_public_reason" class="sq">
                                她这样评价你：<em>「{{ chat.best_fav_public_reason }}」</em>
                            </div>
                            <div v-if="chat.diary_mentions > 0 || chat.blog_mentions > 0" class="sd">
                                你出现在她的<span class="num">{{ chat.diary_mentions }}</span>篇日记<template v-if="chat.blog_mentions > 0">与<span class="num">{{ chat.blog_mentions }}</span>篇博客</template>里。
                            </div>
                            <div class="teaser">
                                当前处于「脱敏分享模式」 ·
                                <button type="button" class="inline-unseal" @click="unsealEnvelope">点击火漆拆封完整剪贴簿</button>
                            </div>
                        </div>
                    </section>

                    <!-- —— 伍 · 群聊烟火 —— -->
                    <section v-if="hasCommunitySection" class="scene-fire">
                        <div class="fire-head">
                            <div class="p-mark"><span class="cn">{{ chapters.fire }}</span>人间烟火</div>
                            <template v-if="commands.total_calls > 0">
                                <div class="l1">这一年，你唤起月月<span class="num big">{{ formatNumber(commands.total_calls) }}</span>次</div>
                                <div class="l2">
                                    解锁了 <b>{{ commands.unique_commands }}</b> 种玩法，每一次都在群里炸开一朵小烟花
                                </div>
                            </template>
                            <div v-else class="l1" style="font-size: 30px; margin-top: 18px;">群聊里的烟火气</div>
                        </div>

                        <svg
                            v-if="fireworks"
                            class="fireworks responsive-svg"
                            :viewBox="`0 0 ${fireworks.width} ${fireworks.height}`"
                            @mouseleave="activeFirework = null"
                        >
                            <path
                                d="M0,372 L0,350 L40,350 L58,336 L76,350 L120,350 L120,342 L150,342 L172,326 L194,342 L230,342 L230,356 L300,356 L322,340 L344,356 L420,356 L420,346 L470,346 L490,330 L510,346 L560,346 L560,354 L640,354 L660,338 L680,354 L720,354 L740,342 L760,350 L760,372 Z"
                                :fill="cInk"
                                opacity="0.05"
                            />
                            <g
                                v-for="b in fireworks.bursts"
                                :key="b.name"
                                class="fw-burst"
                                :class="{ active: activeFirework === b.name }"
                                @mouseenter="activeFirework = b.name"
                                @click="activeFirework = b.name"
                            >
                                <path
                                    :d="b.trail"
                                    fill="none"
                                    :stroke="fireworkColor(b.colorKey)"
                                    stroke-opacity="0.22"
                                    stroke-width="1"
                                    stroke-dasharray="1 4"
                                    stroke-linecap="round"
                                />
                                <template v-for="(r, rIdx) in b.rays" :key="rIdx">
                                    <line
                                        :x1="r.x1"
                                        :y1="r.y1"
                                        :x2="r.x2"
                                        :y2="r.y2"
                                        :stroke="fireworkColor(b.colorKey)"
                                        :stroke-opacity="activeFirework === b.name ? 0.85 : 0.55"
                                        :stroke-width="activeFirework === b.name ? 1.2 : 0.9"
                                        stroke-linecap="round"
                                    />
                                    <circle :cx="r.x2" :cy="r.y2" :r="r.dotR" :fill="fireworkColor(b.colorKey)" opacity="0.85" />
                                </template>
                                <circle
                                    v-for="(s, sIdx) in b.sparks"
                                    :key="sIdx"
                                    :cx="s.x"
                                    :cy="s.y"
                                    :r="s.r"
                                    :fill="fireworkColor(b.colorKey)"
                                    opacity="0.45"
                                />
                                <circle :cx="b.cx" :cy="b.cy" :r="b.core" :fill="cPaper" />
                                <circle :cx="b.cx" :cy="b.cy" :r="b.core" fill="none" :stroke="fireworkColor(b.colorKey)" stroke-opacity="0.38" stroke-width="0.9" />
                                <text
                                    :x="b.cx"
                                    :y="b.cy + 1"
                                    text-anchor="middle"
                                    font-family="Bitstream Charter, Georgia, serif"
                                    font-style="italic"
                                    font-weight="700"
                                    :font-size="b.fontSize"
                                    :fill="cInk"
                                >
                                    /{{ b.name }}
                                </text>
                                <text
                                    :x="b.cx"
                                    :y="b.cy + b.fontSize * 0.95"
                                    text-anchor="middle"
                                    font-family="Noto Serif CJK SC, serif"
                                    font-size="10.5"
                                    :fill="fireworkColor(b.colorKey)"
                                >
                                    {{ b.count }} 次
                                </text>
                            </g>
                        </svg>

                        <div v-if="communityCards.length" class="zine">
                            <div v-for="card in communityCards" :key="card.tag" class="zi">
                                <svg width="70" height="10" viewBox="0 0 70 10">
                                    <path d="M1 6 q 6,-6 12,0 t 12,0 t 12,0 t 12,0 t 12,0" fill="none" :stroke="cSeal" stroke-opacity="0.55" stroke-width="1.1" stroke-linecap="round" />
                                </svg>
                                <div class="zt">{{ card.tag }}</div>
                                <div class="zv">{{ card.value }}</div>
                                <div class="zd">{{ card.desc }}</div>
                            </div>
                        </div>
                        <div v-if="communityCards.length > 1" class="zine-pad" />
                    </section>

                    <!-- —— 陆 · 人品山水 —— -->
                    <section v-if="hasLuckSection" class="scene-luck">
                        <div class="ghost-num" style="right: 34px; top: 30px; font-size: 200px;">{{ chapters.luck }}</div>
                        <div class="p-mark"><span class="cn">{{ chapters.luck }}</span>人品山水 · 日常游历</div>
                        <div class="luck-prose">
                            <template v-if="economy.total_sign_count > 0">
                                这一年你签到了<span class="num">{{ economy.total_sign_count }}</span>天<template v-if="economy.sign_streak > 1">，当前连签<span class="num seal">{{ economy.sign_streak }}</span>天</template>。<br />
                            </template>
                            <template v-if="luck.days_recorded > 0">
                                测了 {{ luck.days_recorded }} 天人品，平均<span class="num">{{ luck.average }}</span><template v-if="luck.perfect_count > 0">，满分<span class="num seal">{{ luck.perfect_count }}</span>次</template>。<br />
                            </template>
                            <template v-if="economy.trade_active">
                                在股市里浮沉，收益率<span class="num" :class="economy.trade_roi >= 0 ? 'seal' : 'blue'">{{ economy.trade_roi >= 0 ? "+" : "" }}{{ economy.trade_roi }}%</span><span class="soft">（{{ economy.trade_profit >= 0 ? "+" : "" }}{{ economy.trade_profit }} vi）</span><br />
                            </template>
                            <template v-if="economy.minigame_success > 0 || economy.turtle_soup_count > 0 || economy.sweet_potato_holds > 0">
                                <span class="soft">
                                    游乐场里：<template v-if="economy.minigame_success > 0">小游戏胜利 {{ economy.minigame_success }} 次</template><template v-if="economy.turtle_soup_count > 0"> · 海龟汤 {{ economy.turtle_soup_count }} 局</template><template v-if="economy.sweet_potato_holds > 0"> · 捂热山芋 {{ economy.sweet_potato_holds }} 次</template><template v-if="economy.quick_math_max > 0"> · 速算最高 {{ economy.quick_math_max }}</template>
                                </span><br />
                            </template>
                            <span class="soft">Lv.{{ bond.level }} · 持有 {{ bond.vimcoin }} vi · {{ economy.achievement_count }} 枚成就</span>
                        </div>

                        <template v-if="luckMountains">
                            <svg class="mountains responsive-svg" :viewBox="`0 0 ${luckMountains.width} ${luckMountains.height}`">
                                <defs>
                                    <linearGradient id="webInkWash" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" :stop-color="cBlue" stop-opacity="0.34" />
                                        <stop offset="65%" :stop-color="cBlue" stop-opacity="0.07" />
                                        <stop offset="100%" :stop-color="cInk" stop-opacity="0" />
                                    </linearGradient>
                                    <linearGradient id="webBackWash" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" :stop-color="cPa" stop-opacity="0.22" />
                                        <stop offset="100%" :stop-color="cPa" stop-opacity="0" />
                                    </linearGradient>
                                    <linearGradient id="webMistG" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1" />
                                        <stop offset="62%" stop-color="#FFFFFF" stop-opacity="0.85" />
                                        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
                                    </linearGradient>
                                    <mask id="webMistMask" maskUnits="userSpaceOnUse" x="0" y="0" :width="luckMountains.width" :height="luckMountains.height">
                                        <rect x="0" y="0" :width="luckMountains.width" :height="luckMountains.height" fill="url(#webMistG)" />
                                    </mask>
                                    <radialGradient id="webSunG" cx="50%" cy="50%" r="50%">
                                        <stop offset="0%" :stop-color="cSeal" stop-opacity="0.35" />
                                        <stop offset="100%" :stop-color="cSeal" stop-opacity="0" />
                                    </radialGradient>
                                </defs>
                                <g mask="url(#webMistMask)">
                                    <path :d="luckMountains.backArea" fill="url(#webBackWash)" />
                                    <path :d="luckMountains.backLine" fill="none" :stroke="cPa" stroke-opacity="0.3" stroke-width="0.9" />
                                    <path :d="luckMountains.areaPath" fill="url(#webInkWash)" />
                                    <path :d="luckMountains.linePath" fill="none" :stroke="cInk" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
                                </g>
                                <circle :cx="luckMountains.maxPt.x" :cy="luckMountains.maxPt.y - 26" r="24" fill="url(#webSunG)" />
                                <circle :cx="luckMountains.maxPt.x" :cy="luckMountains.maxPt.y - 26" r="8" :fill="cSeal" />
                                <text
                                    :x="luckMountains.maxPt.x + (luckMountains.maxPt.anchor === 'start' ? 12 : luckMountains.maxPt.anchor === 'end' ? -12 : 0)"
                                    :y="luckMountains.maxPt.y - 44"
                                    :text-anchor="luckMountains.maxPt.anchor"
                                    font-family="Noto Serif CJK SC, serif"
                                    font-size="12"
                                    :fill="cSeal"
                                >
                                    {{ luck.best ? `欧皇日 ${luck.best.date} · ${luck.best.value}` : `最高 ${luckMountains.maxPt.v}` }}
                                </text>
                                <circle :cx="luckMountains.minPt.x" :cy="luckMountains.minPt.y" r="4.5" :fill="cPaper" :stroke="cBlue" stroke-width="1.4" />
                                <text
                                    :x="luckMountains.minPt.x + (luckMountains.minPt.anchor === 'start' ? 10 : luckMountains.minPt.anchor === 'end' ? -10 : 0)"
                                    :y="luckMountains.minPt.y + 22"
                                    :text-anchor="luckMountains.minPt.anchor"
                                    font-family="Noto Serif CJK SC, serif"
                                    font-size="12"
                                    :fill="cBlue"
                                >
                                    {{ luck.worst ? `非酋日 ${luck.worst.date} · ${luck.worst.value}` : `最低 ${luckMountains.minPt.v}` }}
                                </text>
                            </svg>
                            <div class="luck-cap">fortune landscape — 每一次 /jrrp，都是这座山的一处起伏</div>
                        </template>
                    </section>

                    <!-- —— 柒 · 亲笔信 / 公开赠言 / 复古明信片 —— -->
                    <section v-if="activeLetterMode === 'full' && report.letter" class="scene-letter">
                        <div class="letter-photo">
                            <div class="tape blue" />
                            <img :src="letterArtUrl" alt="Moonlark writing" />
                            <div class="cap">台灯下写信的月月 · {{ report.year }}</div>
                        </div>
                        <div class="letter-head">
                            <div class="p-mark"><span class="cn">{{ chapters.finale }}</span>一封信</div>
                            <div class="lk">Correspondence · {{ yearRoman }}</div>
                            <h2>月月写给你的<br />{{ report.year }} 年度亲笔信</h2>
                            <div class="lt">致 {{ bond.nickname }} · {{ bond.fav_level_name }}专属信笺</div>
                        </div>
                        <div class="letter-sheet">
                            <svg class="postmark" width="128" height="62" viewBox="0 0 128 62">
                                <path d="M2 18 q 8,-5 16,0 t 16,0 t 16,0 t 16,0 M2 28 q 8,-5 16,0 t 16,0 t 16,0 t 16,0 M2 38 q 8,-5 16,0 t 16,0 t 16,0 t 16,0" fill="none" :stroke="cInk" stroke-opacity="0.22" stroke-width="1" />
                                <circle cx="96" cy="30" r="26" fill="none" :stroke="cSeal" stroke-opacity="0.55" stroke-width="1.3" />
                                <circle cx="96" cy="30" r="21" fill="none" :stroke="cSeal" stroke-opacity="0.35" stroke-width="0.7" />
                                <text x="96" y="27" text-anchor="middle" font-family="Bitstream Charter, serif" font-size="8" letter-spacing="1" :fill="cSeal" fill-opacity="0.8">MOONLARK</text>
                                <text x="96" y="39" text-anchor="middle" font-family="Bitstream Charter, serif" font-style="italic" font-size="9" :fill="cSeal" fill-opacity="0.8">{{ report.year }}.12</text>
                            </svg>
                            <div class="salute">亲爱的 {{ bond.nickname }}：</div>
                            <div class="prose">{{ report.letter.private_letter }}</div>
                            <div v-if="report.letter.new_year_wish" class="ps">
                                <b>P.S.</b>{{ nextYear }} 年的小约定 —— {{ report.letter.new_year_wish }}
                            </div>
                            <div class="sign">
                                <div class="s1">永远在月光下等你的<span class="num">Moonlark</span></div>
                                <div class="sig-avatar"><img :src="moonlarkAvatarUrl" alt="Moonlark" /></div>
                            </div>
                        </div>
                    </section>

                    <section v-else-if="activeLetterMode === 'public' && report.letter" class="pull">
                        <div class="polaroid"><img :src="letterArtUrl" alt="Moonlark" /></div>
                        <div class="q-glyph">“</div>
                        <div class="p-mark" style="position: relative;"><span class="cn">{{ chapters.finale }}</span>月月想对你说</div>
                        <div class="pq">{{ report.letter.public_quote }}</div>
                        <div class="pf">
                            — Moonlark
                            <div class="sig-avatar sm"><img :src="moonlarkAvatarUrl" alt="Moonlark" /></div>
                        </div>
                        <div v-if="report.letter.new_year_wish" class="ps">
                            <b>P.S.</b>{{ nextYear }} 年的小约定 —— {{ report.letter.new_year_wish }}
                        </div>
                        <div class="teaser">
                            完整的亲笔信已封进信封 ·
                            <button type="button" class="inline-unseal" @click="unsealEnvelope">切换私密版拆开它</button>
                        </div>
                    </section>

                    <section v-else class="scene-postcard">
                        <div class="p-mark"><span class="cn">{{ chapters.finale }}</span>一张明信片</div>
                        <div class="pc-front">
                            <img :src="postcardArtUrl" alt="Moonlark postcard" />
                            <svg class="stamp" width="88" height="104" viewBox="0 0 88 104">
                                <rect x="2" y="2" width="84" height="100" fill="#FFFDF7" stroke="#FFFDF7" stroke-width="4" stroke-dasharray="4 3" />
                                <rect x="9" y="9" width="70" height="86" fill="none" :stroke="cPa" stroke-width="1" />
                                <path d="M 48,26 a 16,16 0 1 0 12,26 a 12.5,12.5 0 1 1 -12,-26 Z" :fill="cPa" />
                                <text x="44" y="80" text-anchor="middle" font-family="Bitstream Charter, serif" font-style="italic" font-weight="700" font-size="15" :fill="cPa">{{ nextYear }}</text>
                            </svg>
                        </div>
                        <div class="pc-back">
                            <div class="msg">
                                <h3>{{ nextYear }}，一起看月亮吧</h3>
                                {{ persona.summary_line }} 等好感度升到「点头之交」，月月就会在窗边的台灯下，为你写一封真正的亲笔信喵～
                            </div>
                            <div class="addr">
                                <div class="al k">To —</div>
                                <div class="al">{{ bond.nickname }}</div>
                                <div class="al k">From —</div>
                                <div class="al">Moonlark · 月光邮局</div>
                            </div>
                        </div>
                    </section>

                    <!-- 年度纪念成就领取条 -->
                    <div class="reward-ribbon">
                        <button
                            v-if="!report.claimed_reward"
                            type="button"
                            class="claim-btn"
                            :disabled="claiming"
                            @click="handleClaimReward"
                        >
                            ✦ {{ claiming ? "正在写入成就馆…" : `收下 ${report.year} 年度纪念成就` }}
                        </button>
                        <div v-else class="claimed-pill">
                            ✦ 已收入你的 {{ report.year }} 年度纪念成就
                        </div>
                        <button type="button" class="share-outline-btn" @click="cardModalOpen = true">
                            预览 / 导出 9:16 分享海报
                        </button>
                    </div>

                    <!-- —— 尾声 —— -->
                    <footer class="coda">
                        <svg class="responsive-svg" viewBox="0 0 760 20" style="display: block; margin-bottom: 24px;">
                            <path d="M0 10 C 120 2, 220 18, 360 9 S 600 4, 720 11" fill="none" :stroke="cPa" stroke-opacity="0.35" stroke-width="1" />
                            <path d="M 742,2 a 8,8 0 1 0 6,13 a 6.2,6.2 0 1 1 -6,-13 Z" :fill="cPa" opacity="0.6" />
                        </svg>
                        <div class="cl">
                            {{ report.year }} 年，Moonlark 陪伴了<span class="num">{{ globalStats.total_users }}</span>位伙伴，写下<span class="num">{{ globalStats.total_diaries }}</span>篇日记与<span class="num">{{ globalStats.total_blogs }}</span>篇博客。<br />
                            谢谢你，成为其中温柔的一页。
                        </div>
                        <div class="cta">
                            <span class="c1">MOONLARK OBSERVATORY · {{ yearRoman }}</span>
                            <span class="c2">在 QQ 发送 <b>/annual</b> 亦可随时拆封</span>
                        </div>
                    </footer>
                </div>
            </section>

            <AnnualReportCardModal
                :open="cardModalOpen"
                :report="report"
                :avatar-uri="avatarUri"
                :downloading="downloadingMode === 'card'"
                @close="cardModalOpen = false"
                @download="handleDownload('card')"
            />
        </template>
    </div>
</template>

<style scoped lang="scss">
.annual-root {
    --serif: "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", Georgia, serif;
    --sans: "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif;
    --latin: "Bitstream Charter", "Liberation Serif", Georgia, "Noto Serif CJK SC", serif;
    position: relative;
    width: 100%;
    min-height: 100vh;
    background: var(--n0);
    color: #edeaf2;
    font-family: var(--sans);
    overflow-x: hidden;
    -webkit-font-smoothing: antialiased;
}

.story-inner {
    position: relative;
    width: 100%;
    max-width: 840px;
    margin: 0 auto;
}

.responsive-svg {
    width: 100%;
    height: auto;
    display: block;
}

.num {
    font-family: var(--latin);
    font-style: italic;
    font-weight: 700;
    letter-spacing: -0.01em;
}

/* ================= 状态舞台（加载/登录/未注册） ================= */
.state-stage {
    position: relative;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 32px 20px 96px;
    overflow: hidden;
}

.state-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 22%;
    opacity: 0.42;
    filter: blur(2px) saturate(1.05);
}

.state-veil {
    position: absolute;
    inset: 0;
    background: radial-gradient(ellipse 75% 65% at 50% 42%, rgba(10, 15, 36, 0.56), rgba(10, 15, 36, 0.94));
}

.state-card {
    position: relative;
    z-index: 2;
    max-width: 520px;
    text-align: center;
    padding: 40px 32px;
    border-radius: 20px;
    background: rgba(12, 18, 40, 0.68);
    backdrop-filter: blur(20px) saturate(150%);
    border: 1px solid rgba(240, 207, 142, 0.22);
    box-shadow: 0 28px 64px rgba(0, 0, 0, 0.45);
}

.state-kicker {
    font-family: var(--latin);
    font-size: 11px;
    letter-spacing: 0.36em;
    color: var(--gold);
    margin-bottom: 16px;
}

.state-title {
    font-family: var(--serif);
    font-size: clamp(24px, 4vw, 32px);
    font-weight: 700;
    line-height: 1.35;
    color: #fff7e6;
    margin: 0 0 14px;
}

.state-desc {
    font-family: var(--serif);
    font-size: 15px;
    line-height: 1.9;
    color: rgba(232, 234, 246, 0.8);
    margin: 0 0 26px;

    code {
        padding: 2px 7px;
        border-radius: 5px;
        background: rgba(240, 207, 142, 0.16);
        color: var(--gold);
    }
}

.state-actions {
    display: flex;
    gap: 12px;
    justify-content: center;
    flex-wrap: wrap;
}

.moon-loader {
    width: 44px;
    height: 44px;
    margin: 0 auto 20px;
    border-radius: 50%;
    box-shadow: inset -14px 0 0 0 var(--gold);
    animation: moonPulse 1.8s ease-in-out infinite;
}

@keyframes moonPulse {
    0%,
    100% {
        opacity: 0.45;
        transform: scale(0.94);
    }
    50% {
        opacity: 1;
        transform: scale(1.04);
    }
}

.gold-btn,
.ghost-btn {
    border: none;
    cursor: pointer;
    border-radius: 999px;
    padding: 11px 26px;
    font-size: 14px;
    letter-spacing: 0.06em;
    transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1), opacity 160ms ease;

    &:active {
        transform: scale(0.97);
    }
}

.gold-btn {
    background: linear-gradient(135deg, #f3d79e, #d5a354);
    color: #1c1306;
    font-weight: 600;
}

.ghost-btn {
    background: rgba(255, 255, 255, 0.08);
    color: #f4efe6;
    border: 1px solid rgba(255, 255, 255, 0.2);
}

/* ================= 悬浮磨砂操作坞 ================= */
.floating-dock-wrap {
    position: fixed;
    top: 14px;
    left: 80px;
    right: 0;
    z-index: 900;
    display: flex;
    justify-content: center;
    padding: 0 14px;
    pointer-events: none;
}

.floating-dock {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: nowrap;
    justify-content: center;
    padding: 6px 10px;
    border-radius: 999px;
    background: rgba(12, 17, 36, 0.74);
    backdrop-filter: blur(18px) saturate(160%);
    border: 1px solid rgba(240, 207, 142, 0.22);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.36);
    max-width: 100%;
}

.dock-years {
    display: inline-flex;
    gap: 4px;
}

.dock-chip {
    border: none;
    cursor: pointer;
    padding: 5px 11px;
    border-radius: 999px;
    font-family: var(--latin);
    font-size: 13px;
    background: transparent;
    color: rgba(236, 234, 246, 0.7);
    transition: background 150ms ease, color 150ms ease;

    &.active {
        background: rgba(240, 207, 142, 0.2);
        color: var(--gold);
        font-weight: 700;
    }
}

.dock-sep {
    width: 1px;
    height: 16px;
    background: rgba(255, 255, 255, 0.16);
}

.dock-btn {
    border: 1px solid rgba(255, 255, 255, 0.14);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 13px;
    border-radius: 999px;
    font-size: 12.5px;
    letter-spacing: 0.04em;
    white-space: nowrap;
    background: rgba(255, 255, 255, 0.06);
    color: #f3efe6;
    transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background 160ms ease;

    &:active {
        transform: scale(0.97);
    }

    &:disabled {
        opacity: 0.6;
        cursor: wait;
    }

    .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #9bc4e2;
        flex-shrink: 0;
    }

    &.is-private .dot {
        background: var(--gold);
        box-shadow: 0 0 8px var(--gold);
    }

    &.accent {
        border-color: transparent;
        background: linear-gradient(135deg, #f3d79e, #d5a354);
        color: #1c1306;
        font-weight: 600;
    }
}

/* ================= 长夜 ================= */
.night {
    position: relative;
    width: 100%;
    overflow: hidden;
    background:
        radial-gradient(ellipse 70% 30% at 88% 38%, color-mix(in srgb, var(--dawn) 38%, transparent), transparent 70%),
        radial-gradient(ellipse 60% 26% at 6% 58%, color-mix(in srgb, var(--ice) 10%, transparent), transparent 70%),
        radial-gradient(ellipse 80% 22% at 70% 86%, color-mix(in srgb, var(--dawn) 30%, transparent), transparent 70%),
        linear-gradient(180deg, var(--n0) 0%, var(--n1) 34%, var(--n2) 70%, var(--n1) 100%);
}

.starfield {
    position: absolute;
    left: 0;
    top: 640px;
    width: 100%;
    height: 2400px;
    pointer-events: none;
}

.twinkle {
    animation: starTwinkle 4.5s ease-in-out infinite;
}

@keyframes starTwinkle {
    0%,
    100% {
        opacity: 0.35;
    }
    50% {
        opacity: 0.95;
    }
}

/* —— 封面 —— */
.cover {
    position: relative;
    padding: 680px 0 40px;
}

.cover-art {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 900px;
    object-fit: cover;
    object-position: 74% 26%;
    -webkit-mask-image: linear-gradient(180deg, #000 0%, #000 54%, rgba(0, 0, 0, 0.55) 74%, transparent 97%);
    mask-image: linear-gradient(180deg, #000 0%, #000 54%, rgba(0, 0, 0, 0.55) 74%, transparent 97%);
}

.cover-veil {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 900px;
    background:
        linear-gradient(180deg, color-mix(in srgb, var(--n0) 62%, transparent) 0%, transparent 18%),
        linear-gradient(90deg, var(--n0) 0%, transparent 10%, transparent 90%, var(--n0) 100%),
        radial-gradient(ellipse 40% 55% at 100% 22%, color-mix(in srgb, var(--n0) 58%, transparent), transparent 72%);
}

.cover-fx {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 1100px;
    pointer-events: none;
}

.spine {
    position: absolute;
    left: 24px;
    top: 76px;
    writing-mode: vertical-rl;
    font-family: var(--latin);
    font-size: 10.5px;
    letter-spacing: 0.46em;
    color: rgba(255, 250, 238, 0.7);

    b {
        color: var(--gold);
        font-weight: 400;
    }
}

.edition {
    position: absolute;
    left: 58px;
    top: 74px;
    font-family: var(--latin);
    font-style: italic;
    font-size: 13px;
    letter-spacing: 0.08em;
    color: rgba(255, 250, 238, 0.78);

    em {
        display: block;
        font-style: normal;
        font-family: var(--sans);
        font-size: 10px;
        letter-spacing: 0.4em;
        color: rgba(255, 250, 238, 0.55);
        margin-top: 6px;
    }
}

.kw-block {
    position: absolute;
    right: 30px;
    top: 76px;
    display: flex;
    flex-direction: row-reverse;
    align-items: flex-start;
    gap: 10px;
}

.kw-halo {
    position: absolute;
    right: -40px;
    top: -30px;
    width: 260px;
    height: 560px;
    background: radial-gradient(ellipse 50% 50% at 60% 50%, color-mix(in srgb, var(--n0) 70%, transparent), transparent 72%);
    filter: blur(6px);
}

.kw-main {
    position: relative;
    writing-mode: vertical-rl;
    font-family: var(--serif);
    font-weight: 700;
    font-size: clamp(56px, 11vw, 100px);
    line-height: 1;
    letter-spacing: 0.08em;
    color: #fff7e6;
    text-shadow:
        0 0 2px rgba(0, 0, 0, 0.25),
        0 0 28px color-mix(in srgb, var(--n0) 85%, transparent),
        0 0 70px color-mix(in srgb, var(--gold) 30%, transparent);
}

.kw-aside {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    padding-top: 10px;
}

.kw-kicker {
    writing-mode: vertical-rl;
    font-family: var(--serif);
    font-size: 12.5px;
    letter-spacing: 0.5em;
    color: var(--gold);
    text-shadow: 0 0 10px var(--n0);
}

.hanko {
    width: 34px;
    height: 34px;
    border-radius: 5px;
    background: var(--seal);
    color: #fbefe2;
    font-family: var(--serif);
    font-weight: 700;
    font-size: 12px;
    line-height: 1.05;
    display: flex;
    align-items: center;
    justify-content: center;
    writing-mode: vertical-rl;
    box-shadow: inset 0 0 0 2px rgba(255, 240, 225, 0.25), 0 4px 14px rgba(0, 0, 0, 0.35);
    transform: rotate(-5deg);
}

.ghost-year {
    position: absolute;
    right: -34px;
    top: 576px;
    font-family: var(--latin);
    font-style: italic;
    font-weight: 700;
    font-size: clamp(136px, 28vw, 262px);
    line-height: 1;
    letter-spacing: -0.03em;
    color: transparent;
    -webkit-text-stroke: 1.1px color-mix(in srgb, var(--gold) 38%, transparent);
    pointer-events: none;
}

.cover-name {
    position: relative;
    padding: 0 60px;
}

.who {
    display: flex;
    align-items: center;
    gap: 16px;
}

.avatar {
    position: relative;
    width: 46px;
    height: 46px;
    flex: 0 0 auto;

    img,
    .avatar-fb {
        width: 46px;
        height: 46px;
        border-radius: 50%;
        object-fit: cover;
        display: block;
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--gold) 80%, transparent), 0 8px 26px rgba(0, 0, 0, 0.45);
    }

    .avatar-fb {
        background: radial-gradient(circle at 35% 30%, #2a3360, var(--n0));
        color: var(--gold);
        font-family: var(--serif);
        font-size: 20px;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    &::after {
        content: "";
        position: absolute;
        left: -6px;
        top: -3px;
        width: 58px;
        height: 56px;
        border-radius: 50%;
        border: 0.8px solid color-mix(in srgb, var(--gold) 45%, transparent);
        transform: rotate(-18deg) scaleY(0.9);
    }
}

.to-kicker {
    font-family: var(--latin);
    font-style: italic;
    font-size: 14px;
    letter-spacing: 0.14em;
    color: var(--gold);
}

.nickname {
    margin-top: 6px;
    font-family: var(--serif);
    font-weight: 700;
    font-size: clamp(36px, 7vw, 60px);
    line-height: 1.12;
    letter-spacing: 0.04em;
    color: #fff8ea;
    text-shadow: 0 6px 30px rgba(0, 0, 0, 0.45);
    max-width: 640px;
    word-break: break-word;
}

.since {
    margin-top: 14px;
    font-size: 14.5px;
    color: rgba(232, 234, 246, 0.74);
    letter-spacing: 0.06em;

    .num {
        font-size: 22px;
        color: var(--gold);
        margin: 0 3px;
    }
}

.cover-poem {
    position: relative;
    margin: 40px 60px 0 auto;
    max-width: 400px;

    svg {
        display: block;
        margin-bottom: 12px;
    }

    p {
        font-family: var(--serif);
        font-size: 17px;
        line-height: 1.95;
        color: rgba(246, 241, 230, 0.9);
        letter-spacing: 0.04em;
    }
}

.persona-line {
    margin-top: 18px;
    display: flex;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;

    .p-title {
        font-family: var(--serif);
        font-weight: 700;
        font-size: 18px;
        color: var(--gold);
        letter-spacing: 0.16em;
    }

    .p-tags {
        font-family: var(--latin);
        font-style: italic;
        font-size: 13px;
        color: rgba(220, 226, 242, 0.6);
        letter-spacing: 0.06em;
    }
}

/* —— 通用章节记号 —— */
.mark {
    font-family: var(--serif);
    font-size: 12.5px;
    letter-spacing: 0.42em;
    color: color-mix(in srgb, var(--gold) 85%, transparent);

    .cn {
        font-size: 15px;
        font-weight: 700;
        margin-right: 6px;
        letter-spacing: 0.1em;
    }
}

.mark-v {
    writing-mode: vertical-rl;
    position: absolute;

    &::after {
        content: "";
        display: block;
        width: 1px;
        height: 64px;
        margin: 14px auto 0;
        background: linear-gradient(180deg, color-mix(in srgb, var(--gold) 60%, transparent), transparent);
    }
}

/* —— 壹 · 十二轮月亮 —— */
.scene-moons {
    position: relative;
    padding: 40px 0 10px;

    .mark-v {
        left: 26px;
        top: 46px;
    }
}

.moons-head {
    padding: 0 60px 0 92px;
    display: flex;
    align-items: flex-end;
    gap: 14px;
    flex-wrap: wrap;

    .lead {
        font-family: var(--serif);
        font-size: 20px;
        color: rgba(236, 234, 246, 0.85);
        padding-bottom: 22px;
        letter-spacing: 0.06em;
    }

    .big {
        font-size: clamp(92px, 16vw, 150px);
        line-height: 0.82;
        color: var(--gold);
        text-shadow: 0 0 50px color-mix(in srgb, var(--gold) 35%, transparent);
    }

    .tail {
        font-family: var(--serif);
        font-size: 26px;
        color: #fff6e4;
        padding-bottom: 20px;
        letter-spacing: 0.08em;
    }
}

.moons-sub {
    padding: 14px 60px 0 92px;
    font-size: 14.5px;
    color: rgba(214, 220, 238, 0.66);
    letter-spacing: 0.08em;
    line-height: 1.7;

    b {
        color: var(--gold);
        font-weight: 400;
        font-family: var(--serif);
    }
}

.interactive-tip {
    color: var(--ice);
    font-family: var(--serif);
}

.moons-sky {
    margin-top: -6px;
}

.moon-hit {
    cursor: pointer;
}

/* —— 贰 · 羁绊 —— */
.scene-bond {
    position: relative;
    padding: 24px 0 30px;

    .ghost-cn {
        position: absolute;
        right: -24px;
        top: 30px;
        writing-mode: vertical-rl;
        font-family: var(--serif);
        font-weight: 700;
        font-size: 250px;
        line-height: 1;
        color: rgba(255, 255, 255, 0.024);
        pointer-events: none;
    }

    .mark {
        padding: 0 60px;
    }
}

.affinity {
    position: relative;
    display: flex;
    align-items: flex-end;
    flex-wrap: wrap;
    padding: 18px 24px 0 46px;
}

.aff-num {
    font-family: var(--latin);
    font-style: italic;
    font-weight: 700;
    font-size: clamp(118px, 24vw, 236px);
    line-height: 0.8;
    letter-spacing: -0.045em;
    background: linear-gradient(172deg, #fff8e8 8%, var(--gold) 52%, color-mix(in srgb, var(--gold) 55%, #6b4a1e) 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    filter: drop-shadow(0 0 36px color-mix(in srgb, var(--gold) 26%, transparent));
    padding-right: 18px;
}

.aff-side {
    padding: 0 0 14px 22px;

    .k {
        font-family: var(--latin);
        font-style: italic;
        font-size: 13px;
        letter-spacing: 0.2em;
        color: rgba(220, 226, 242, 0.6);
    }

    .lv {
        margin-top: 6px;
        font-family: var(--serif);
        font-weight: 700;
        font-size: clamp(28px, 5vw, 42px);
        color: #fff6e4;
        letter-spacing: 0.12em;
        line-height: 1.15;
    }

    .yoy {
        margin-top: 8px;
        font-family: var(--latin);
        font-style: italic;
        font-size: 15px;
        color: var(--gold);
    }
}

.rank-note {
    position: relative;
    margin: 26px 60px 0 auto;
    max-width: 380px;
    padding-left: 64px;

    svg {
        position: absolute;
        left: 0;
        top: -26px;
    }

    .r1 {
        font-family: var(--serif);
        font-size: 19px;
        color: #f4efe4;
        letter-spacing: 0.06em;

        .num {
            font-size: 34px;
            color: var(--gold);
            margin: 0 4px;
        }
    }

    .r2 {
        margin-top: 4px;
        font-family: var(--serif);
        font-size: 14px;
        color: rgba(214, 220, 238, 0.66);
        letter-spacing: 0.05em;
    }
}

.constellation {
    margin: 18px 0 0 24px;
    max-width: calc(100% - 24px);
}

.frags {
    position: relative;
    padding: 30px 56px 0;
}

.frag-row {
    display: flex;
    align-items: flex-start;
    gap: 24px;
}

.frag {
    .fk {
        font-size: 12px;
        letter-spacing: 0.34em;
        color: rgba(214, 220, 238, 0.58);
    }

    .fv {
        margin-top: 8px;
        display: flex;
        align-items: baseline;
        gap: 8px;
        color: #fff7ea;

        .num {
            line-height: 0.95;
        }

        .u {
            font-family: var(--serif);
            font-size: 18px;
            color: rgba(236, 234, 246, 0.8);
        }

        &.poetic {
            font-family: var(--serif);
            font-weight: 700;
            font-size: 36px;
            letter-spacing: 0.14em;
            color: var(--gold);
        }
    }

    .fd {
        margin-top: 10px;
        font-family: var(--serif);
        font-size: 14.5px;
        line-height: 1.75;
        color: rgba(222, 226, 240, 0.72);
        letter-spacing: 0.03em;
    }
}

.frag-rua {
    width: 52%;

    .fv .num {
        font-size: clamp(68px, 11vw, 108px);
        color: var(--gold);
    }
}

.frag-pro {
    width: 44%;
    margin: 84px 0 0 auto;
    padding-left: 24px;
    border-left: 1px solid color-mix(in srgb, var(--ice) 35%, transparent);

    .fv .num {
        font-size: clamp(54px, 8vw, 76px);
        color: var(--ice);
    }
}

.frag-judge {
    width: 42%;
    margin: 40px 0 0 6%;

    .fv .num {
        font-size: clamp(38px, 6vw, 50px);
    }
}

.frag-msg {
    width: 42%;
    margin: 44px 0 0 auto;
    text-align: right;

    .fv {
        justify-content: flex-end;

        .num {
            font-size: clamp(58px, 9vw, 84px);
        }
    }
}

.words {
    position: relative;
    margin: 54px 0 0;
    min-height: 210px;

    .ghost {
        position: absolute;
        left: 22px;
        top: 0;
        font-family: var(--latin);
        font-style: italic;
        font-weight: 700;
        font-size: clamp(86px, 20vw, 196px);
        line-height: 1;
        letter-spacing: -0.03em;
        color: transparent;
        -webkit-text-stroke: 1px color-mix(in srgb, var(--gold) 30%, transparent);
        pointer-events: none;
    }

    .say {
        position: relative;
        z-index: 2;
        margin: 0 60px 0 auto;
        padding-top: 66px;
        max-width: 470px;
        text-align: right;

        .s1 {
            font-family: var(--serif);
            font-size: clamp(20px, 3vw, 25px);
            color: #fff6e4;
            letter-spacing: 0.06em;

            .num {
                font-size: clamp(28px, 4.5vw, 36px);
                color: var(--gold);
                margin: 0 4px;
            }
        }

        .s2 {
            margin-top: 12px;
            font-family: var(--serif);
            font-size: 15px;
            color: rgba(222, 226, 240, 0.7);
            letter-spacing: 0.05em;
            line-height: 1.8;

            b {
                color: var(--ice);
                font-family: var(--latin);
                font-style: italic;
                font-size: 19px;
            }
        }
    }
}

/* —— 叁 · 星夜钟摆 —— */
.scene-clock {
    position: relative;
    padding: 80px 0 110px;
    min-height: 580px;
}

.astrolabe {
    position: absolute;
    right: -78px;
    top: 60px;
    width: 470px;
    height: 470px;
}

.petal-hit {
    cursor: pointer;

    path {
        transition: fill-opacity 150ms ease;
    }
}

.clock-text {
    position: relative;
    z-index: 2;
    max-width: 390px;
    margin-left: 56px;

    .big {
        margin-top: 22px;
        font-size: clamp(78px, 14vw, 128px);
        line-height: 0.9;
        color: #fff7e8;
        text-shadow: 0 0 46px color-mix(in srgb, var(--ice) 40%, transparent);
    }

    .hint {
        margin-top: 10px;
        font-family: var(--serif);
        font-size: 14.5px;
        color: rgba(214, 220, 238, 0.74);
        letter-spacing: 0.06em;
        min-height: 22px;
    }

    .label {
        margin-top: 26px;
        font-family: var(--serif);
        font-weight: 700;
        font-size: clamp(28px, 4.5vw, 36px);
        color: var(--gold);
        letter-spacing: 0.16em;
    }

    .desc {
        margin-top: 12px;
        font-family: var(--serif);
        font-size: 15.5px;
        line-height: 1.95;
        color: rgba(228, 230, 242, 0.8);
    }
}

.ticket {
    margin-top: 22px;
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 18px 10px 14px;
    border-radius: 999px;
    border: 1px dashed color-mix(in srgb, var(--ice) 50%, transparent);
    font-size: 13px;
    letter-spacing: 0.08em;
    color: rgba(222, 230, 246, 0.82);
    transform: rotate(-2deg);

    .num {
        font-size: 20px;
        color: var(--ice);
    }
}

.spells {
    margin-top: 30px;

    .sk {
        font-family: var(--latin);
        font-style: italic;
        font-size: 13px;
        letter-spacing: 0.12em;
        color: rgba(214, 220, 238, 0.55);
    }

    .sl {
        margin-top: 8px;
        font-family: var(--serif);
        font-size: 15.5px;
        line-height: 2;
        color: rgba(240, 236, 228, 0.9);

        i {
            font-family: var(--latin);
            font-style: italic;
            color: var(--gold);
            margin: 0 2px;
        }

        .sp {
            white-space: nowrap;
        }

        .dot {
            color: color-mix(in srgb, var(--gold) 55%, transparent);
            margin: 0 9px;
        }
    }
}

/* ================= 破晓 ================= */
.dawn {
    position: relative;
    width: 100%;
    height: 360px;
    background: linear-gradient(180deg, var(--n1) 0%, var(--dawn) 34%, color-mix(in srgb, var(--blush) 80%, var(--dawn)) 62%, var(--blush) 78%, var(--paper) 100%);
    overflow: hidden;
}

.dawn-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
}

.dawn-inner {
    height: 100%;
}

.dawn-text {
    position: absolute;
    left: 60px;
    top: 112px;

    .d1 {
        font-family: var(--latin);
        font-style: italic;
        font-size: 15px;
        letter-spacing: 0.3em;
        color: rgba(255, 246, 236, 0.8);
    }

    .d2 {
        margin-top: 10px;
        font-family: var(--serif);
        font-size: clamp(18px, 3vw, 22px);
        letter-spacing: 0.24em;
        color: #fff8ee;
        text-shadow: 0 2px 18px rgba(60, 30, 60, 0.35);
    }
}

/* ================= 白昼手帐 ================= */
.paper {
    position: relative;
    width: 100%;
    background: var(--paper);
    color: var(--ink);
    padding-bottom: 36px;

    &::before {
        content: "";
        position: absolute;
        inset: 0;
        pointer-events: none;
        opacity: 0.5;
        background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.42  0 0 0 0 0.33  0 0 0 0 0.22  0 0 0 0.16 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
    }

    &::after {
        content: "";
        position: absolute;
        inset: 0;
        pointer-events: none;
        background:
            radial-gradient(ellipse 60% 18% at 100% 30%, color-mix(in srgb, var(--blush) 26%, transparent), transparent 70%),
            radial-gradient(ellipse 50% 14% at 0% 66%, color-mix(in srgb, var(--pa) 8%, transparent), transparent 70%);
    }

    > * {
        position: relative;
        z-index: 1;
    }
}

.p-mark {
    font-family: var(--serif);
    font-size: 12.5px;
    letter-spacing: 0.42em;
    color: var(--pa);

    .cn {
        font-size: 15px;
        font-weight: 700;
        margin-right: 6px;
        letter-spacing: 0.1em;
        color: var(--seal);
    }
}

.tape {
    position: absolute;
    height: 26px;
    width: 118px;
    background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--gold) 52%, transparent) 0 8px, color-mix(in srgb, var(--gold) 38%, transparent) 8px 16px);
    opacity: 0.85;
    box-shadow: 0 1px 2px rgba(80, 60, 30, 0.12);

    &.blue {
        background: repeating-linear-gradient(-45deg, rgba(120, 150, 190, 0.42) 0 7px, rgba(120, 150, 190, 0.28) 7px 14px);
    }
}

.ghost-num {
    position: absolute;
    font-family: var(--serif);
    font-weight: 700;
    line-height: 1;
    color: color-mix(in srgb, var(--ink) 4%, transparent);
    pointer-events: none;
}

/* —— 肆 · 剪贴簿 —— */
.scene-scrap {
    position: relative;
    padding: 30px 46px 40px;

    .ghost-num {
        right: 26px;
        top: -10px;
        font-size: 210px;
    }
}

.scrap-title {
    position: relative;
    display: inline-block;
    margin: 26px 0 0 14px;
    transform: rotate(-2deg);

    .tape {
        left: -24px;
        top: -14px;
        transform: rotate(-8deg);
    }

    h2 {
        font-family: var(--serif);
        font-weight: 700;
        font-size: clamp(28px, 5vw, 40px);
        letter-spacing: 0.08em;
        color: var(--ink);
        margin: 0;
    }

    .aside {
        margin-top: 6px;
        font-family: var(--latin);
        font-style: italic;
        font-size: 14px;
        color: var(--seal);
        letter-spacing: 0.08em;
    }
}

.cloud-cap {
    margin: 34px 0 0 30px;
    font-family: var(--latin);
    font-style: italic;
    font-size: 13px;
    color: color-mix(in srgb, var(--ink) 50%, transparent);
    letter-spacing: 0.1em;
}

.cloud {
    padding: 12px 20px 0;
    text-align: center;
    line-height: 1.7;

    span {
        display: inline-block;
        margin: 6px 14px;
        font-family: var(--serif);
        white-space: nowrap;
    }

    .t-ink {
        color: var(--ink);
    }

    .t-accent {
        color: var(--pa);
        background: linear-gradient(180deg, transparent 62%, color-mix(in srgb, var(--gold) 40%, transparent) 62%, color-mix(in srgb, var(--gold) 40%, transparent) 92%, transparent 92%);
        padding: 0 4px;
    }

    .t-seal {
        color: var(--seal);
    }

    .t-blue {
        color: var(--blue);
        font-style: italic;
    }
}

.clip-a {
    position: relative;
    max-width: 560px;
    margin: 56px 0 0 4px;
    padding: 40px 40px 56px;
    background: #fffdf7;
    transform: rotate(-1.6deg);
    box-shadow: 0 18px 34px -16px rgba(70, 48, 24, 0.38), 0 1px 0 rgba(70, 48, 24, 0.06);

    .tape {
        left: 36%;
        top: -13px;
        transform: rotate(3deg);
    }

    .q-glyph {
        position: absolute;
        left: -22px;
        top: -58px;
        font-family: var(--latin);
        font-weight: 700;
        font-size: 150px;
        line-height: 1;
        color: color-mix(in srgb, var(--seal) 70%, transparent);
    }

    .ck {
        position: relative;
        font-size: 12.5px;
        letter-spacing: 0.24em;
        color: var(--seal);
    }

    .cq {
        position: relative;
        margin-top: 14px;
        font-family: var(--serif);
        font-size: clamp(18px, 3vw, 23px);
        line-height: 1.72;
        color: var(--ink);
        letter-spacing: 0.03em;
    }

    .os {
        margin-top: 18px;
        padding-top: 14px;
        border-top: 1px dashed color-mix(in srgb, var(--ink) 18%, transparent);
        font-family: var(--serif);
        font-size: 14.5px;
        line-height: 1.8;
        color: var(--blue);

        b {
            font-family: var(--latin);
            font-style: italic;
            font-weight: 700;
            margin-right: 6px;
        }
    }
}

.clip-b {
    position: relative;
    max-width: 360px;
    margin: 26px 10px 0 auto;
    padding: 34px 28px 24px;
    background: repeating-linear-gradient(180deg, #f2f5f8 0 31px, rgba(60, 90, 128, 0.14) 31px 32px);
    transform: rotate(2.4deg);
    box-shadow: 0 16px 30px -16px rgba(40, 56, 80, 0.4);

    &.overlap {
        margin-top: -34px;
    }

    .pin {
        position: absolute;
        left: 50%;
        top: -9px;
        width: 18px;
        height: 18px;
        margin-left: -9px;
        border-radius: 50%;
        background: radial-gradient(circle at 35% 30%, #f09a86, var(--seal) 60%, #6e1f14);
        box-shadow: 0 3px 6px rgba(0, 0, 0, 0.3);
    }

    .postmark {
        position: absolute;
        right: 14px;
        top: 10px;
    }

    .ck {
        font-size: 12px;
        letter-spacing: 0.2em;
        color: var(--blue);
    }

    .cq {
        margin-top: 10px;
        font-family: var(--serif);
        font-size: 17px;
        line-height: 1.9;
        color: var(--ink);
    }

    .cf {
        margin-top: 12px;
        font-family: var(--latin);
        font-style: italic;
        font-size: 13px;
        color: color-mix(in srgb, var(--ink) 60%, transparent);
    }
}

.notebook {
    position: relative;
    margin: 46px 40px 0 64px;
    padding: 34px 32px 22px 74px;
    background:
        linear-gradient(90deg, transparent 52px, color-mix(in srgb, var(--seal) 45%, transparent) 52px, color-mix(in srgb, var(--seal) 45%, transparent) 53px, transparent 53px),
        repeating-linear-gradient(180deg, #fffef8 0 35px, rgba(60, 90, 128, 0.16) 35px 36px);
    transform: rotate(-0.9deg);
    box-shadow: 0 14px 28px -16px rgba(70, 48, 24, 0.35);

    .holes {
        position: absolute;
        left: 18px;
        top: 22px;
        bottom: 22px;
        width: 14px;
        background: radial-gradient(circle, color-mix(in srgb, var(--paper) 100%, #000 12%) 4.5px, transparent 5px) 0 0 / 14px 36px repeat-y;
    }

    .nh {
        font-family: var(--latin);
        font-style: italic;
        font-size: 13px;
        letter-spacing: 0.1em;
        color: var(--seal);
        line-height: 36px;
        margin-top: -32px;
    }

    .nl {
        font-family: var(--serif);
        font-size: 16.5px;
        line-height: 36px;
        color: var(--ink);

        b {
            color: var(--pa);
            font-weight: 400;
            margin-right: 6px;
        }
    }
}

.diary-stamp {
    position: relative;
    display: flex;
    align-items: center;
    gap: 22px;
    margin: 44px 30px 0 auto;
    max-width: 470px;

    svg {
        flex: 0 0 auto;
        transform: rotate(-14deg);
    }

    .dt {
        font-family: var(--serif);
        font-size: 16px;
        line-height: 1.9;
        color: var(--ink);

        .num {
            font-size: 30px;
            color: var(--seal);
            margin: 0 3px;
        }
    }
}

/* —— 肆 · 封缄 —— */
.scene-sealed {
    position: relative;
    display: flex;
    align-items: center;
    gap: 34px;
    padding: 40px 56px 50px 40px;

    .env-btn {
        background: none;
        border: none;
        padding: 0;
        cursor: pointer;
        flex: 0 0 auto;
        transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1);

        &:hover {
            transform: scale(1.03);
        }

        &:active {
            transform: scale(0.98);
        }
    }

    .env {
        transform: rotate(-5deg);
        filter: drop-shadow(0 16px 20px rgba(70, 48, 24, 0.25));
    }

    .st {
        flex: 1;
    }

    h2 {
        margin: 12px 0 0;
        font-family: var(--serif);
        font-weight: 700;
        font-size: clamp(22px, 3.6vw, 28px);
        line-height: 1.5;
        letter-spacing: 0.06em;
    }

    .sq {
        margin-top: 14px;
        font-family: var(--serif);
        font-size: 16px;
        line-height: 1.85;
        color: color-mix(in srgb, var(--ink) 78%, transparent);

        em {
            font-style: normal;
            color: var(--pa);
        }
    }

    .sd {
        margin-top: 10px;
        font-family: var(--serif);
        font-size: 15px;
        color: var(--ink);

        .num {
            font-size: 24px;
            color: var(--seal);
            margin: 0 2px;
        }
    }

    .teaser {
        margin-top: 16px;
        font-size: 13px;
        letter-spacing: 0.06em;
        color: color-mix(in srgb, var(--ink) 60%, transparent);
    }
}

.inline-unseal {
    background: none;
    border: none;
    border-bottom: 1px dashed var(--seal);
    padding: 0 2px;
    cursor: pointer;
    font-family: var(--serif);
    font-size: 13.5px;
    color: var(--seal);
    font-weight: 600;
}

/* —— 伍 · 群聊烟火 —— */
.scene-fire {
    position: relative;
    padding: 50px 0 20px;
}

.fire-head {
    padding: 0 56px;
    text-align: right;

    .l1 {
        margin-top: 14px;
        font-family: var(--serif);
        font-size: 19px;
        letter-spacing: 0.1em;
        color: color-mix(in srgb, var(--ink) 82%, transparent);
    }

    .big {
        font-size: clamp(74px, 14vw, 128px);
        line-height: 0.86;
        color: var(--seal);
        margin: 0 6px;
    }

    .l2 {
        margin-top: 6px;
        font-family: var(--serif);
        font-size: 15px;
        letter-spacing: 0.08em;
        color: color-mix(in srgb, var(--ink) 60%, transparent);

        b {
            font-family: var(--latin);
            font-style: italic;
            color: var(--pa);
            font-size: 20px;
            margin: 0 2px;
        }
    }
}

.fireworks {
    margin-top: 14px;
}

.fw-burst {
    cursor: pointer;
    transition: opacity 160ms ease;
}

.zine {
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: 70px;
    row-gap: 26px;
    padding: 30px 64px;

    .zi {
        position: relative;
        padding-top: 18px;

        &:nth-child(even) {
            transform: translateY(46px);
            text-align: right;

            svg {
                right: 0;
            }
        }

        &:nth-child(odd) svg {
            left: 0;
        }

        svg {
            position: absolute;
            top: 0;
        }
    }

    .zt {
        font-size: 12.5px;
        letter-spacing: 0.3em;
        color: var(--seal);
    }

    .zv {
        margin-top: 8px;
        font-family: var(--serif);
        font-weight: 700;
        font-size: clamp(24px, 4vw, 32px);
        letter-spacing: 0.02em;
        color: var(--ink);
    }

    .zd {
        margin-top: 6px;
        font-family: var(--serif);
        font-size: 13.5px;
        line-height: 1.75;
        color: color-mix(in srgb, var(--ink) 62%, transparent);
    }
}

.zine-pad {
    height: 46px;
}

/* —— 陆 · 人品山水 —— */
.scene-luck {
    position: relative;
    padding: 60px 0 10px;

    .p-mark {
        padding: 0 60px;
    }
}

.luck-prose {
    padding: 26px 60px 0;
    font-family: var(--serif);
    font-size: clamp(16.5px, 2.5vw, 20px);
    line-height: 2.25;
    letter-spacing: 0.04em;
    color: var(--ink);

    .num {
        font-size: clamp(28px, 5vw, 42px);
        color: var(--pa);
        margin: 0 5px;
        line-height: 1;

        &.seal {
            color: var(--seal);
        }

        &.blue {
            color: var(--blue);
        }
    }

    .soft {
        color: color-mix(in srgb, var(--ink) 58%, transparent);
        font-size: 15.5px;
    }
}

.mountains {
    margin-top: 18px;
}

.luck-cap {
    padding: 6px 60px 0;
    text-align: right;
    font-family: var(--latin);
    font-style: italic;
    font-size: 13px;
    letter-spacing: 0.08em;
    color: color-mix(in srgb, var(--ink) 48%, transparent);
}

/* —— 柒 · 信 / 公开赠言 / 明信片 —— */
.scene-letter {
    position: relative;
    padding: 70px 0 40px;
}

.letter-photo {
    position: absolute;
    right: 38px;
    top: 54px;
    width: 292px;
    padding: 12px 12px 48px;
    background: #ffffff;
    transform: rotate(4.5deg);
    box-shadow: 0 22px 40px -18px rgba(60, 40, 20, 0.45);

    img {
        display: block;
        width: 268px;
        height: 268px;
        object-fit: cover;
    }

    .cap {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 14px;
        text-align: center;
        font-family: var(--latin);
        font-style: italic;
        font-size: 13px;
        color: color-mix(in srgb, var(--ink) 60%, transparent);
    }

    .tape {
        left: 92px;
        top: -14px;
        transform: rotate(-4deg);
    }
}

.letter-head {
    position: relative;
    padding: 0 0 0 60px;
    max-width: 470px;

    .lk {
        margin-top: 24px;
        font-family: var(--latin);
        font-style: italic;
        font-size: 14px;
        letter-spacing: 0.2em;
        color: var(--pa);
    }

    h2 {
        margin: 6px 0 0;
        font-family: var(--serif);
        font-weight: 700;
        font-size: clamp(30px, 5.2vw, 44px);
        line-height: 1.3;
        letter-spacing: 0.06em;
    }

    .lt {
        margin-top: 10px;
        font-size: 13.5px;
        letter-spacing: 0.1em;
        color: color-mix(in srgb, var(--ink) 58%, transparent);
    }
}

.letter-sheet {
    position: relative;
    z-index: 2;
    max-width: 700px;
    margin: 118px 0 0 40px;
    padding: 60px 58px 46px;
    background:
        repeating-linear-gradient(180deg, transparent 0 37px, color-mix(in srgb, var(--pa) 16%, transparent) 37px 38px) 0 60px / 100% calc(100% - 150px) no-repeat,
        #fffcf5;
    transform: rotate(-0.8deg);
    box-shadow: 0 30px 50px -24px rgba(60, 40, 20, 0.45), 0 2px 0 rgba(60, 40, 20, 0.05);

    .postmark {
        position: absolute;
        right: 30px;
        top: 22px;
    }

    .salute {
        font-family: var(--serif);
        font-size: 18px;
        color: var(--ink);
        line-height: 38px;
    }

    .prose {
        font-family: var(--serif);
        font-size: 17.5px;
        line-height: 38px;
        color: var(--ink);
        text-indent: 2em;
        letter-spacing: 0.02em;
        white-space: pre-wrap;
    }

    .ps {
        font-family: var(--serif);
        font-size: 16px;
        line-height: 38px;
        color: color-mix(in srgb, var(--ink) 80%, transparent);

        b {
            font-family: var(--latin);
            font-style: italic;
            color: var(--seal);
            margin-right: 8px;
        }
    }

    .sign {
        margin-top: 26px;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 14px;

        .s1 {
            font-family: var(--serif);
            font-size: 14.5px;
            color: color-mix(in srgb, var(--ink) 66%, transparent);
            text-align: right;
            line-height: 1.6;

            .num {
                display: block;
                font-size: 30px;
                color: var(--ink);
                letter-spacing: 0.02em;
            }
        }
    }
}

.sig-avatar {
    position: relative;
    width: 52px;
    height: 52px;
    flex: 0 0 auto;

    img {
        display: block;
        width: 52px;
        height: 52px;
        border-radius: 50%;
        object-fit: cover;
        background: #fffdf7;
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--pa) 45%, transparent), 0 6px 14px -6px rgba(60, 40, 20, 0.35);
    }

    &::after {
        content: "";
        position: absolute;
        left: -5px;
        top: -4px;
        width: 60px;
        height: 58px;
        border-radius: 50%;
        border: 0.8px solid color-mix(in srgb, var(--pa) 40%, transparent);
        transform: rotate(-16deg);
    }

    &.sm {
        width: 40px;
        height: 40px;

        img {
            width: 40px;
            height: 40px;
        }

        &::after {
            left: -4px;
            top: -3px;
            width: 47px;
            height: 45px;
        }
    }
}

.pull {
    position: relative;
    padding: 76px 60px 50px;

    .q-glyph {
        position: absolute;
        left: 30px;
        top: 40px;
        font-family: var(--latin);
        font-weight: 700;
        font-size: 260px;
        line-height: 1;
        color: color-mix(in srgb, var(--gold) 45%, transparent);
        pointer-events: none;
    }

    .pq {
        position: relative;
        margin: 56px 0 0 70px;
        max-width: 480px;
        font-family: var(--serif);
        font-size: clamp(20px, 3.6vw, 28px);
        line-height: 1.75;
        letter-spacing: 0.04em;
        color: var(--ink);
    }

    .pf {
        position: relative;
        margin-top: 28px;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 14px;
        font-family: var(--latin);
        font-style: italic;
        font-size: 20px;
        color: color-mix(in srgb, var(--ink) 75%, transparent);
    }

    .ps {
        position: relative;
        margin: 30px 0 0 70px;
        max-width: 600px;
        font-family: var(--serif);
        font-size: 15px;
        line-height: 1.9;
        color: color-mix(in srgb, var(--ink) 70%, transparent);

        b {
            font-family: var(--latin);
            font-style: italic;
            color: var(--seal);
            margin-right: 8px;
        }
    }

    .polaroid {
        position: absolute;
        right: 46px;
        top: 40px;
        width: 168px;
        padding: 8px 8px 30px;
        background: #fff;
        transform: rotate(7deg);
        box-shadow: 0 16px 28px -14px rgba(60, 40, 20, 0.45);

        img {
            display: block;
            width: 152px;
            height: 152px;
            object-fit: cover;
        }
    }

    .teaser {
        position: relative;
        margin: 28px 0 0 70px;
        font-size: 13px;
        letter-spacing: 0.06em;
        color: color-mix(in srgb, var(--ink) 55%, transparent);
    }
}

.scene-postcard {
    position: relative;
    padding: 64px 0 40px;

    .p-mark {
        padding: 0 60px;
    }
}

.pc-front {
    position: relative;
    max-width: 740px;
    margin: 30px 44px 0;
    padding: 14px;
    background: #ffffff;
    transform: rotate(-1.4deg);
    box-shadow: 0 26px 46px -22px rgba(60, 40, 20, 0.5);

    img {
        display: block;
        width: 100%;
        aspect-ratio: 712 / 430;
        object-fit: cover;
        object-position: 50% 40%;
    }

    .stamp {
        position: absolute;
        right: 26px;
        top: 26px;
        transform: rotate(5deg);
    }
}

.pc-back {
    position: relative;
    z-index: 2;
    max-width: 610px;
    margin: -70px 40px 0 auto;
    padding: 34px 36px 30px;
    background: #fffdf7;
    transform: rotate(1.2deg);
    box-shadow: 0 22px 40px -20px rgba(60, 40, 20, 0.45);
    display: flex;
    gap: 26px;

    .msg {
        flex: 1.4;
        font-family: var(--serif);
        font-size: 15.5px;
        line-height: 1.95;
        color: var(--ink);

        h3 {
            font-family: var(--serif);
            font-size: 24px;
            font-weight: 700;
            letter-spacing: 0.06em;
            margin: 0 0 10px;
        }
    }

    .addr {
        flex: 1;
        border-left: 1px solid color-mix(in srgb, var(--ink) 16%, transparent);
        padding-left: 22px;

        .al {
            border-bottom: 1px solid color-mix(in srgb, var(--ink) 18%, transparent);
            font-family: var(--serif);
            font-size: 15px;
            line-height: 40px;
            color: var(--ink);

            &.k {
                font-family: var(--latin);
                font-style: italic;
                font-size: 13px;
                color: var(--pa);
            }
        }
    }
}

/* —— 成就领取与海报导出操作带 —— */
.reward-ribbon {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    flex-wrap: wrap;
    padding: 24px 32px 10px;
}

.claim-btn {
    border: none;
    cursor: pointer;
    padding: 12px 28px;
    border-radius: 999px;
    background: var(--seal);
    color: #fff6ed;
    font-family: var(--serif);
    font-size: 15px;
    letter-spacing: 0.08em;
    box-shadow: 0 10px 24px -8px color-mix(in srgb, var(--seal) 55%, transparent);
    transition: transform 150ms cubic-bezier(0.23, 1, 0.32, 1), opacity 150ms ease;

    &:active {
        transform: scale(0.97);
    }

    &:disabled {
        opacity: 0.65;
        cursor: wait;
    }
}

.claimed-pill {
    padding: 10px 22px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--pa) 45%, transparent);
    background: color-mix(in srgb, var(--gold) 18%, transparent);
    color: var(--pa);
    font-family: var(--serif);
    font-size: 14px;
    letter-spacing: 0.08em;
}

.share-outline-btn {
    cursor: pointer;
    padding: 11px 24px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--ink) 28%, transparent);
    background: transparent;
    color: var(--ink);
    font-family: var(--serif);
    font-size: 14px;
    letter-spacing: 0.06em;
    transition: transform 150ms cubic-bezier(0.23, 1, 0.32, 1), background 160ms ease;

    &:hover {
        background: color-mix(in srgb, var(--ink) 6%, transparent);
    }

    &:active {
        transform: scale(0.97);
    }
}

/* —— 尾声 —— */
.coda {
    position: relative;
    padding: 46px 60px 64px;

    .cl {
        font-family: var(--serif);
        font-size: 15px;
        line-height: 2;
        color: color-mix(in srgb, var(--ink) 72%, transparent);
        max-width: 520px;

        .num {
            font-size: 22px;
            color: var(--pa);
            margin: 0 2px;
        }
    }

    .cta {
        margin-top: 18px;
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        flex-wrap: wrap;
        gap: 10px;

        .c1 {
            font-family: var(--latin);
            font-size: 11px;
            letter-spacing: 0.4em;
            color: color-mix(in srgb, var(--ink) 45%, transparent);
        }

        .c2 {
            font-size: 13.5px;
            letter-spacing: 0.08em;
            color: color-mix(in srgb, var(--ink) 70%, transparent);

            b {
                color: var(--seal);
                font-family: var(--latin);
                font-size: 15px;
            }
        }
    }
}

/* ================= 移动端自适应（768px 以下） ================= */
@media (max-width: 767px) {
    .floating-dock-wrap {
        left: 0;
        top: 8px;
        padding: 0 8px;
    }

    .floating-dock {
        border-radius: 999px;
        padding: 5px 8px;
        gap: 5px;
        overflow-x: auto;
        scrollbar-width: none;

        &::-webkit-scrollbar {
            display: none;
        }
    }

    .dock-chip {
        padding: 4px 8px;
        font-size: 11.5px;
    }

    .dock-btn {
        padding: 5px 10px;
        font-size: 11.5px;
    }

    .dock-sep {
        display: none;
    }

    .cover {
        padding: 520px 0 32px;
    }

    .cover-art {
        top: 52px;
        height: 590px;
        object-position: 54% 16%;
    }

    .cover-veil {
        top: 52px;
        height: 590px;
        background:
            linear-gradient(180deg, var(--n0) 0%, transparent 16%),
            radial-gradient(ellipse 46% 55% at 100% 24%, color-mix(in srgb, var(--n0) 64%, transparent), transparent 74%);
    }

    .spine {
        display: none;
    }

    .edition {
        left: 16px;
        top: 64px;
        font-size: 11px;
    }

    .kw-block {
        right: 12px;
        top: 64px;
    }

    .ghost-year {
        top: 430px;
        right: -10px;
    }

    .cover-name {
        padding: 0 22px;
    }

    .cover-poem {
        margin: 28px 22px 0;
        max-width: none;
    }

    .scene-moons {
        .mark-v {
            position: static;
            writing-mode: horizontal-tb;
            padding: 0 22px 10px;

            &::after {
                display: none;
            }
        }
    }

    .moons-head,
    .moons-sub {
        padding-left: 22px;
        padding-right: 22px;
    }

    .scene-bond {
        .mark {
            padding: 0 22px;
        }
    }

    .affinity {
        padding: 16px 22px 0;
    }

    .rank-note {
        margin: 22px 22px 0;
        padding-left: 0;

        svg {
            display: none;
        }
    }

    .constellation {
        margin: 14px 0 0;
        max-width: 100%;
    }

    .frags {
        padding: 24px 22px 0;
    }

    .frag-row {
        flex-direction: column;
        gap: 28px;
    }

    .frag-rua,
    .frag-pro,
    .frag-judge,
    .frag-msg {
        width: 100%;
        margin: 0;
        text-align: left;
    }

    .frag-msg .fv {
        justify-content: flex-start;
    }

    .words {
        min-height: 150px;
        margin-top: 34px;

        .say {
            margin: 0 22px;
            padding-top: 40px;
            text-align: left;
        }
    }

    .scene-clock {
        padding: 50px 0 64px;
        min-height: auto;
    }

    .clock-text {
        margin: 0 22px;
        max-width: none;
    }

    .astrolabe {
        position: relative;
        right: auto;
        top: auto;
        display: block;
        width: min(360px, 92vw);
        height: min(360px, 92vw);
        margin: 26px auto 0;
    }

    .dawn {
        height: 240px;
    }

    .dawn-text {
        left: 22px;
        top: 70px;
    }

    .scene-scrap {
        padding: 24px 18px 34px;
    }

    .clip-a {
        margin: 34px 0 0;
        padding: 28px 22px 34px;
        transform: rotate(-0.8deg);

        .q-glyph {
            font-size: 92px;
            left: -8px;
            top: -36px;
        }
    }

    .clip-b {
        margin: 22px 0 0;
        max-width: none;
        transform: rotate(0.9deg);

        &.overlap {
            margin-top: 22px;
        }
    }

    .notebook {
        margin: 28px 0 0;
        padding: 28px 18px 18px 54px;
        transform: none;
    }

    .diary-stamp {
        margin: 28px 0 0;
        gap: 14px;
    }

    .scene-sealed {
        flex-direction: column;
        padding: 28px 22px 36px;
        text-align: center;
    }

    .fire-head {
        padding: 0 22px;
        text-align: left;
    }

    .zine {
        grid-template-columns: 1fr;
        padding: 22px 22px 10px;
        row-gap: 24px;

        .zi:nth-child(even) {
            transform: none;
            text-align: left;

            svg {
                left: 0;
                right: auto;
            }
        }
    }

    .zine-pad {
        display: none;
    }

    .scene-luck {
        padding-top: 36px;

        .p-mark,
        .luck-prose,
        .luck-cap {
            padding-left: 22px;
            padding-right: 22px;
        }
    }

    .scene-letter {
        padding: 40px 16px 28px;
    }

    .letter-head {
        padding: 0 8px;
    }

    .letter-photo {
        position: relative;
        right: auto;
        top: auto;
        margin: 24px auto 0;
        width: 248px;
        padding: 10px 10px 42px;
        transform: rotate(2deg);

        img {
            width: 228px;
            height: 228px;
        }
    }

    .letter-sheet {
        margin: 24px 0 0;
        padding: 44px 22px 30px;
        transform: none;

        .postmark {
            width: 96px;
            right: 12px;
            top: 12px;
        }
    }

    .pull {
        padding: 46px 22px 36px;

        .polaroid {
            position: relative;
            right: auto;
            top: auto;
            margin: 0 auto 18px;
        }

        .q-glyph {
            font-size: 160px;
            left: 10px;
            top: 180px;
        }

        .pq,
        .ps,
        .teaser {
            margin-left: 0;
        }
    }

    .scene-postcard {
        padding: 36px 16px 28px;

        .p-mark {
            padding: 0 8px;
        }
    }

    .pc-front {
        margin: 20px 0 0;
        transform: none;
    }

    .pc-back {
        margin: 16px 0 0;
        padding: 24px 20px;
        transform: none;
        flex-direction: column;

        .addr {
            border-left: none;
            border-top: 1px solid color-mix(in srgb, var(--ink) 16%, transparent);
            padding-left: 0;
            padding-top: 12px;
        }
    }

    .coda {
        padding: 32px 22px 96px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .twinkle,
    .moon-loader {
        animation: none !important;
    }
}
</style>

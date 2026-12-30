<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import heroArtUrl from "@/assets/annual-report/hero.webp";
import postcardArtUrl from "@/assets/annual-report/postcard.webp";
import {
    buildCardKpis,
    type AnnualReportResponse,
} from "@/utils/annualReport";
import {
    buildBokeh,
    buildStarfield,
    star4Path,
    toChineseSealYear,
    toRomanYear,
} from "@/utils/annualReportGeometry";

const props = defineProps<{
    open: boolean;
    report: AnnualReportResponse;
    avatarUri: string;
    downloading: boolean;
}>();

const emit = defineEmits<{
    (e: "close"): void;
    (e: "download"): void;
}>();

const viewportW = ref(typeof window !== "undefined" ? window.innerWidth : 1024);
const viewportH = ref(typeof window !== "undefined" ? window.innerHeight : 900);

function syncViewport(): void {
    viewportW.value = window.innerWidth;
    viewportH.value = window.innerHeight;
}

function handleKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape" && props.open) {
        emit("close");
    }
}

onMounted(() => {
    window.addEventListener("resize", syncViewport);
    window.addEventListener("keydown", handleKeydown);
});

onUnmounted(() => {
    window.removeEventListener("resize", syncViewport);
    window.removeEventListener("keydown", handleKeydown);
});

// 让 720x1280 电影级海报在桌面端与手机端都能完整优雅缩放，不裁切不溢出
const posterScale = computed(() => {
    const availW = Math.min(viewportW.value - 36, 460);
    const availH = Math.max(360, viewportH.value - 148);
    return Math.min(availW / 720, availH / 1280, 0.62);
});

const stageStyle = computed(() => ({
    width: `${Math.round(720 * posterScale.value)}px`,
    height: `${Math.round(1280 * posterScale.value)}px`,
}));

const theme = computed(() => props.report.payload.persona.theme);
const bond = computed(() => props.report.payload.public.bond);
const persona = computed(() => props.report.payload.persona);
const kpis = computed(() => buildCardKpis(props.report));
const yearRoman = computed(() => toRomanYear(props.report.year));
const yearSeal = computed(() => toChineseSealYear(props.report.year));

const heroSrc = computed(() =>
    persona.value.illustration === "postcard" ? postcardArtUrl : heroArtUrl,
);

const starsCard = computed(() =>
    buildStarfield(`card-${props.report.user_id}-${props.report.year}`, 55, 720, 1280, 1.5),
);

const bokehCard = computed(() =>
    buildBokeh(`card-${props.report.user_id}-${props.report.year}`, 10, 720, 1280),
);

const cardQuote = computed(() =>
    props.report.letter?.public_quote || persona.value.summary_line,
);

const cssVars = computed(() => ({
    "--gold": theme.value.accent || "#F0CF8E",
    "--ice": theme.value.secondary || "#A9C8EC",
    "--n0": theme.value.bg_start || "#0A0F24",
    "--n1": theme.value.bg_mid || "#141B3C",
    "--n2": theme.value.bg_end || "#0D1330",
    "--dawn": theme.value.dawn || "#4B3F6E",
    "--seal": theme.value.seal || "#B8412F",
}));
</script>

<template>
    <Teleport to="body">
        <Transition name="card-modal">
            <div v-if="open" class="modal-backdrop" @click.self="emit('close')">
                <div class="modal-shell">
                    <div class="modal-stage" :style="stageStyle">
                        <div
                            class="poster"
                            :style="[cssVars, { transform: `scale(${posterScale})` }]"
                        >
                            <svg class="layer" viewBox="0 0 720 1280" width="720" height="1280">
                                <template v-for="(s, i) in starsCard" :key="i">
                                    <template v-if="s.y > 520">
                                        <path
                                            v-if="s.sparkle"
                                            :d="star4Path(s.x, s.y, s.r * 4)"
                                            fill="#FFF6E0"
                                            :opacity="s.o"
                                        />
                                        <circle
                                            v-else
                                            :cx="s.x"
                                            :cy="s.y"
                                            :r="s.r"
                                            fill="#F4F1FF"
                                            :opacity="s.o"
                                        />
                                    </template>
                                </template>
                            </svg>

                            <img class="hero" :src="heroSrc" alt="Moonlark" />
                            <div class="veil" />
                            <div class="ghost-year">{{ report.year }}</div>

                            <svg class="layer" viewBox="0 0 720 1280" width="720" height="1280">
                                <defs>
                                    <radialGradient id="modalBokehG" cx="50%" cy="50%" r="50%">
                                        <stop offset="0%" :stop-color="theme.accent || '#F0CF8E'" stop-opacity="0.9" />
                                        <stop offset="100%" :stop-color="theme.accent || '#F0CF8E'" stop-opacity="0" />
                                    </radialGradient>
                                </defs>
                                <ellipse
                                    cx="380"
                                    cy="770"
                                    rx="500"
                                    ry="104"
                                    transform="rotate(-9 380 770)"
                                    fill="none"
                                    :stroke="theme.accent || '#F0CF8E'"
                                    stroke-opacity="0.34"
                                    stroke-width="0.9"
                                />
                                <ellipse
                                    cx="396"
                                    cy="786"
                                    rx="540"
                                    ry="132"
                                    transform="rotate(-11 396 786)"
                                    fill="none"
                                    :stroke="theme.secondary || '#A9C8EC'"
                                    stroke-opacity="0.16"
                                    stroke-width="0.7"
                                    stroke-dasharray="2 6"
                                />
                                <path :d="star4Path(600, 668, 6)" fill="#FFF6E0" opacity="0.9" />
                                <path :d="star4Path(34, 930, 5)" :fill="theme.accent || '#F0CF8E'" opacity="0.7" />
                                <template v-for="(b, idx) in bokehCard" :key="idx">
                                    <circle
                                        v-if="b.x < 130 || b.x > 600"
                                        :cx="b.x"
                                        :cy="b.y"
                                        :r="b.r"
                                        fill="url(#modalBokehG)"
                                        :opacity="Math.min(1, b.o * 2.2)"
                                    />
                                </template>
                            </svg>

                            <div class="mast">
                                <div class="m1">MOONLARK</div>
                                <div class="m2">月光备忘录 · {{ yearRoman }}</div>
                            </div>

                            <div class="kw-block">
                                <div class="kw-halo" />
                                <div class="kw-main">{{ report.keyword.keyword }}</div>
                                <div class="kw-aside">
                                    <div class="kw-kicker">{{ report.year }} · 年度关键词</div>
                                    <div class="hanko">{{ yearSeal }}</div>
                                </div>
                            </div>

                            <div class="body">
                                <div class="who">
                                    <div class="avatar">
                                        <img v-if="avatarUri" :src="avatarUri" alt="avatar" />
                                        <div v-else class="fb">{{ bond.nickname.slice(0, 1) }}</div>
                                    </div>
                                    <div>
                                        <div class="k">A Year Under the Moon — for</div>
                                        <div class="n">{{ bond.nickname }}</div>
                                    </div>
                                </div>
                                <div class="persona">
                                    <span class="t">✦ {{ persona.title }}</span>
                                    <span class="g">{{ persona.sub_tags.slice(0, 3).join(' / ') }}</span>
                                </div>

                                <div v-if="kpis[0]" class="hero-kpi">
                                    <div class="num big">{{ kpis[0].num }}</div>
                                    <div class="side">
                                        <div class="u">{{ kpis[0].unit }} · {{ kpis[0].label }}</div>
                                        <div class="s">{{ kpis[0].sub }}</div>
                                    </div>
                                </div>

                                <div v-if="kpis.length > 1" class="minor">
                                    <div v-for="(item, idx) in kpis.slice(1, 4)" :key="idx" class="mi">
                                        <div class="mv">
                                            <span class="num">{{ item.num }}</span>
                                            <span class="u">{{ item.unit }}</span>
                                        </div>
                                        <div class="ml">{{ item.label }}</div>
                                        <div class="ms">{{ item.sub }}</div>
                                    </div>
                                </div>

                                <div class="note">
                                    <div class="g">“</div>
                                    <div class="q">{{ cardQuote }}</div>
                                    <div class="f">— Moonlark</div>
                                </div>
                            </div>

                            <div class="foot">
                                <div class="f1">
                                    MOONLARK OBSERVATORY<b>《{{ report.year }} 月光备忘录》</b>
                                </div>
                                <div class="f2">发送 <b>/annual</b> 拆封你的年度报告</div>
                            </div>
                        </div>
                    </div>

                    <div class="modal-actions">
                        <button
                            type="button"
                            class="act-btn primary"
                            :disabled="downloading"
                            @click="emit('download')"
                        >
                            {{ downloading ? "正在生成高清海报…" : "下载 9:16 艺术海报 (WebP)" }}
                        </button>
                        <button type="button" class="act-btn ghost" @click="emit('close')">关闭</button>
                    </div>
                </div>
            </div>
        </Transition>
    </Teleport>
</template>

<style scoped lang="scss">
.modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2400;
    background: rgba(6, 9, 20, 0.78);
    backdrop-filter: blur(14px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 18px;
}

.modal-shell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
}

.modal-stage {
    position: relative;
    overflow: hidden;
    border-radius: 14px;
    box-shadow: 0 28px 80px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(240, 207, 142, 0.2);
}

.modal-actions {
    display: flex;
    align-items: center;
    gap: 12px;
}

.act-btn {
    border: none;
    cursor: pointer;
    border-radius: 999px;
    padding: 10px 22px;
    font-size: 14px;
    letter-spacing: 0.06em;
    transition: transform 150ms cubic-bezier(0.23, 1, 0.32, 1), opacity 150ms ease;

    &:active {
        transform: scale(0.97);
    }

    &:disabled {
        opacity: 0.65;
        cursor: wait;
    }

    &.primary {
        background: linear-gradient(135deg, #f3d79e, #d5a354);
        color: #1c1306;
        font-weight: 600;
    }

    &.ghost {
        background: rgba(255, 255, 255, 0.1);
        color: #f4efe6;
        border: 1px solid rgba(255, 255, 255, 0.18);
    }
}

/* 9:16 电影级 V3 分享卡 */
.poster {
    position: relative;
    width: 720px;
    height: 1280px;
    transform-origin: top left;
    overflow: hidden;
    color: #edeaf2;
    font-family: "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif;
    background:
        radial-gradient(ellipse 80% 30% at 90% 74%, color-mix(in srgb, var(--dawn) 55%, transparent), transparent 70%),
        radial-gradient(ellipse 60% 24% at 0% 92%, color-mix(in srgb, var(--ice) 12%, transparent), transparent 70%),
        linear-gradient(180deg, var(--n0) 0%, var(--n1) 55%, var(--n2) 100%);
    --serif: "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", Georgia, serif;
    --latin: "Bitstream Charter", "Liberation Serif", Georgia, "Noto Serif CJK SC", serif;
}

.num {
    font-family: var(--latin);
    font-style: italic;
    font-weight: 700;
    letter-spacing: -0.01em;
}

.layer {
    position: absolute;
    left: 0;
    top: 0;
    width: 720px;
    height: 1280px;
    pointer-events: none;
}

.hero {
    position: absolute;
    left: 0;
    top: 0;
    width: 720px;
    height: 930px;
    object-fit: cover;
    object-position: 66% 28%;
    -webkit-mask-image: linear-gradient(180deg, #000 0%, #000 56%, rgba(0, 0, 0, 0.5) 76%, transparent 97%);
    mask-image: linear-gradient(180deg, #000 0%, #000 56%, rgba(0, 0, 0, 0.5) 76%, transparent 97%);
}

.veil {
    position: absolute;
    left: 0;
    top: 0;
    width: 720px;
    height: 930px;
    background:
        linear-gradient(180deg, color-mix(in srgb, var(--n0) 60%, transparent) 0%, transparent 15%),
        radial-gradient(ellipse 36% 50% at 100% 24%, color-mix(in srgb, var(--n0) 55%, transparent), transparent 72%);
}

.mast {
    position: absolute;
    left: 34px;
    top: 34px;

    .m1 {
        font-family: var(--latin);
        font-size: 12px;
        letter-spacing: 0.5em;
        color: rgba(255, 250, 238, 0.85);
    }

    .m2 {
        margin-top: 6px;
        font-family: var(--serif);
        font-size: 12px;
        letter-spacing: 0.4em;
        color: var(--gold);
    }
}

.kw-block {
    position: absolute;
    right: 24px;
    top: 46px;
    display: flex;
    flex-direction: row-reverse;
    align-items: flex-start;
    gap: 10px;
}

.kw-halo {
    position: absolute;
    right: -40px;
    top: -30px;
    width: 250px;
    height: 600px;
    background: radial-gradient(ellipse 50% 50% at 60% 50%, color-mix(in srgb, var(--n0) 72%, transparent), transparent 72%);
    filter: blur(6px);
}

.kw-main {
    position: relative;
    writing-mode: vertical-rl;
    font-family: var(--serif);
    font-weight: 700;
    font-size: 112px;
    line-height: 1;
    letter-spacing: 0.08em;
    color: #fff7e6;
    text-shadow:
        0 0 2px rgba(0, 0, 0, 0.25),
        0 0 30px color-mix(in srgb, var(--n0) 88%, transparent),
        0 0 80px color-mix(in srgb, var(--gold) 32%, transparent);
}

.kw-aside {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    padding-top: 12px;
}

.kw-kicker {
    writing-mode: vertical-rl;
    font-family: var(--serif);
    font-size: 13px;
    letter-spacing: 0.5em;
    color: var(--gold);
    text-shadow: 0 0 10px var(--n0);
}

.hanko {
    width: 36px;
    height: 36px;
    border-radius: 5px;
    background: var(--seal);
    color: #fbefe2;
    font-family: var(--serif);
    font-weight: 700;
    font-size: 12.5px;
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
    right: -30px;
    top: 500px;
    font-family: var(--latin);
    font-style: italic;
    font-weight: 700;
    font-size: 236px;
    line-height: 1;
    letter-spacing: -0.03em;
    color: transparent;
    -webkit-text-stroke: 1.1px color-mix(in srgb, var(--gold) 40%, transparent);
}

.body {
    position: absolute;
    left: 0;
    right: 0;
    top: 694px;
    padding: 0 44px;
}

.who {
    display: flex;
    align-items: center;
    gap: 16px;

    .k {
        font-family: var(--latin);
        font-style: italic;
        font-size: 13px;
        letter-spacing: 0.12em;
        color: var(--gold);
    }

    .n {
        margin-top: 2px;
        font-family: var(--serif);
        font-weight: 700;
        font-size: 44px;
        line-height: 1.15;
        letter-spacing: 0.04em;
        color: #fff8ea;
        text-shadow: 0 6px 26px rgba(0, 0, 0, 0.45);
        max-width: 560px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
}

.avatar {
    position: relative;
    width: 52px;
    height: 52px;
    flex: 0 0 auto;

    img,
    .fb {
        width: 52px;
        height: 52px;
        border-radius: 50%;
        object-fit: cover;
        display: block;
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--gold) 80%, transparent), 0 6px 20px rgba(0, 0, 0, 0.45);
    }

    .fb {
        background: radial-gradient(circle at 35% 30%, #2a3360, var(--n0));
        color: var(--gold);
        font-family: var(--serif);
        font-weight: 700;
        font-size: 22px;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    &::after {
        content: "";
        position: absolute;
        left: -6px;
        top: -3px;
        width: 62px;
        height: 62px;
        border-radius: 50%;
        border: 0.8px solid color-mix(in srgb, var(--gold) 45%, transparent);
        transform: rotate(-18deg) scaleY(0.9);
    }
}

.persona {
    margin-top: 12px;
    display: flex;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;

    .t {
        font-family: var(--serif);
        font-weight: 700;
        font-size: 17px;
        color: var(--gold);
        letter-spacing: 0.16em;
    }

    .g {
        font-family: var(--latin);
        font-style: italic;
        font-size: 13px;
        color: rgba(220, 226, 242, 0.62);
        letter-spacing: 0.05em;
    }
}

.hero-kpi {
    margin-top: 26px;
    display: flex;
    align-items: flex-end;
    gap: 18px;

    .big {
        font-size: 128px;
        line-height: 0.78;
        letter-spacing: -0.04em;
        background: linear-gradient(172deg, #fff8e8 8%, var(--gold) 55%, color-mix(in srgb, var(--gold) 55%, #6b4a1e) 100%);
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
        filter: drop-shadow(0 0 30px color-mix(in srgb, var(--gold) 28%, transparent));
        padding-right: 10px;
    }

    .side {
        padding-bottom: 6px;

        .u {
            font-family: var(--serif);
            font-size: 22px;
            color: #fff4e0;
            letter-spacing: 0.1em;
        }

        .s {
            margin-top: 4px;
            font-family: var(--serif);
            font-size: 13.5px;
            color: rgba(214, 220, 238, 0.66);
            letter-spacing: 0.05em;
        }
    }
}

.minor {
    margin-top: 30px;
    display: flex;
    align-items: flex-start;

    .mi {
        flex: 1;

        & + .mi {
            padding-left: 22px;
        }

        &:nth-child(2) {
            margin-top: 22px;
        }

        &:nth-child(3) {
            margin-top: 8px;
        }
    }

    .mv {
        display: flex;
        align-items: baseline;
        gap: 5px;
        color: #fff6e6;

        .num {
            font-size: 40px;
            line-height: 1;
        }

        .u {
            font-family: var(--serif);
            font-size: 14px;
            color: rgba(236, 234, 246, 0.75);
        }
    }

    .ml {
        margin-top: 6px;
        font-size: 11.5px;
        letter-spacing: 0.22em;
        color: color-mix(in srgb, var(--gold) 80%, transparent);
    }

    .ms {
        margin-top: 4px;
        font-family: var(--serif);
        font-size: 12px;
        line-height: 1.6;
        color: rgba(214, 220, 238, 0.6);
    }
}

.note {
    position: relative;
    margin: 34px 0 0 auto;
    width: 540px;
    padding-left: 44px;

    .g {
        position: absolute;
        left: 0;
        top: -16px;
        font-family: var(--latin);
        font-weight: 700;
        font-size: 78px;
        line-height: 1;
        color: color-mix(in srgb, var(--gold) 55%, transparent);
    }

    .q {
        font-family: var(--serif);
        font-size: 16.5px;
        line-height: 1.85;
        color: rgba(246, 241, 230, 0.92);
        letter-spacing: 0.03em;
    }

    .f {
        margin-top: 6px;
        text-align: right;
        font-family: var(--latin);
        font-style: italic;
        font-size: 14px;
        color: var(--gold);
    }
}

.foot {
    position: absolute;
    left: 44px;
    right: 44px;
    bottom: 34px;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;

    .f1 {
        font-family: var(--latin);
        font-size: 10.5px;
        letter-spacing: 0.42em;
        color: rgba(214, 220, 238, 0.5);

        b {
            display: block;
            margin-top: 6px;
            font-family: var(--serif);
            font-weight: 400;
            font-size: 12px;
            letter-spacing: 0.3em;
            color: rgba(236, 234, 246, 0.75);
        }
    }

    .f2 {
        font-size: 13px;
        letter-spacing: 0.08em;
        color: rgba(236, 234, 246, 0.78);
        text-align: right;

        b {
            color: var(--gold);
            font-family: var(--latin);
            font-size: 15px;
        }
    }
}

.card-modal-enter-active,
.card-modal-leave-active {
    transition: opacity 220ms ease;

    .modal-shell {
        transition: transform 240ms cubic-bezier(0.23, 1, 0.32, 1), opacity 220ms ease;
    }
}

.card-modal-enter-from,
.card-modal-leave-to {
    opacity: 0;

    .modal-shell {
        opacity: 0;
        transform: scale(0.95);
    }
}

@media (prefers-reduced-motion: reduce) {
    .card-modal-enter-active,
    .card-modal-leave-active,
    .modal-shell {
        transition: opacity 150ms ease !important;
        transform: none !important;
    }
}
</style>

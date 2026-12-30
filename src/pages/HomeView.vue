<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { getCurrentUser, isLoggedIn } from '@/utils/user';
import { isSuperuser } from '@/utils/menupanel';
import { fetchLatestUpdate, type UpdateAnnouncement } from '@/utils/updates';
import { resolveDefaultReportYear } from '@/utils/annualReport';
import heroArtUrl from '@/assets/annual-report/hero.webp';

const router = useRouter();
const nickname = ref("用户");
const superuser = ref(false);
const announcement = ref<UpdateAnnouncement | null>(null);
const reportYear = resolveDefaultReportYear();

// 管理后台页面入口：所有 meta.admin 为 true 的路由（如 /admin/menupanel），
// 后续新增类似管理页面时只需在路由上标记 meta.admin，主页入口会自动出现
const adminEntries = computed(() =>
	router.getRoutes().filter(route => route.meta.admin === true)
);

function formatAnnouncementTime(time: number): string {
	return new Date(time * 1000).toLocaleString();
}

onMounted(async () => {
	if (!await isLoggedIn()) {
		nickname.value = "未登录用户";
	} else {
		try {
			const user = await getCurrentUser();
			if (user) nickname.value = user.nickname || "未登录用户";
			superuser.value = await isSuperuser();
		} catch {
			nickname.value = "未登录用户";
		}
	}
	// 更新公告为公开接口，未登录也展示
	try {
		announcement.value = await fetchLatestUpdate();
	} catch {
		// 公告加载失败不影响首页其他内容
	}
});
</script>

<template>
	<h1>主页</h1>
	<p>欢迎回来，{{ nickname }}！</p>
	<button
		type="button"
		class="annual-banner"
		@click="router.push(`/annual-report/${reportYear}`)"
	>
		<img class="annual-banner-art" :src="heroArtUrl" alt="Moonlark Annual Report" />
		<div class="annual-banner-veil" />
		<div class="annual-banner-body">
			<span class="annual-banner-kicker">MOONLARK · {{ reportYear }} ANNUAL MEMOIR</span>
			<strong class="annual-banner-title">{{ reportYear }}《月光备忘录》已开启</strong>
			<span class="annual-banner-desc">查看你与 Moonlark 这一年的星夜对话、羁绊星图与专属亲笔信 →</span>
		</div>
	</button>
	<mdui-card v-if="announcement" variant="outlined" class="announcement-card">
		<h2>最新更新 · {{ announcement.title }}</h2>
		<p class="hint">更新时间：{{ formatAnnouncementTime(announcement.time) }}</p>
		<p class="announcement-content">{{ announcement.content }}</p>
	</mdui-card>
	<mdui-card v-if="superuser && adminEntries.length" variant="outlined" class="admin-card">
		<h2>超级管理员</h2>
		<p class="hint">以下管理功能仅超级管理员可见：</p>
		<mdui-list>
			<mdui-list-item v-for="entry of adminEntries" :key="entry.path"
							:icon="String(entry.meta.icon ?? 'admin_panel_settings')"
							end-icon="arrow_forward"
							@click="router.push(entry.path)">
				{{ entry.meta.title }}
				<span v-if="entry.meta.description" slot="description">{{ entry.meta.description }}</span>
			</mdui-list-item>
		</mdui-list>
	</mdui-card>
</template>

<style scoped lang="scss">
.annual-banner {
	position: relative;
	display: block;
	width: 67%;
	margin-bottom: 18px;
	padding: 24px 26px;
	border-radius: 16px;
	border: 1px solid rgba(240, 207, 142, 0.32);
	background: #0b1126;
	overflow: hidden;
	text-align: left;
	cursor: pointer;
	transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1), border-color 180ms ease;

	&:hover {
		border-color: rgba(240, 207, 142, 0.62);
	}

	&:active {
		transform: scale(0.985);
	}
}

.annual-banner-art {
	position: absolute;
	right: 0;
	top: 0;
	width: 58%;
	height: 100%;
	object-fit: cover;
	object-position: center 22%;
	opacity: 0.72;
	-webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 52%);
	mask-image: linear-gradient(90deg, transparent 0%, #000 52%);
	pointer-events: none;
}

.annual-banner-veil {
	position: absolute;
	inset: 0;
	background: linear-gradient(90deg, rgba(10, 15, 36, 0.94) 36%, rgba(10, 15, 36, 0.26) 100%);
	pointer-events: none;
}

.annual-banner-body {
	position: relative;
	z-index: 1;
	display: flex;
	flex-direction: column;
	gap: 6px;
	max-width: 72%;
}

.annual-banner-kicker {
	font-size: 11px;
	letter-spacing: 0.22em;
	color: #f0cf8e;
}

.annual-banner-title {
	font-family: "Noto Serif CJK SC", "Songti SC", Georgia, serif;
	font-size: 22px;
	font-weight: 700;
	color: #fff7e6;
	letter-spacing: 0.04em;
}

.annual-banner-desc {
	font-size: 13.5px;
	line-height: 1.55;
	color: rgba(232, 234, 246, 0.8);
}

.admin-card {
	padding: 20px;
	width: 67%;
}

.announcement-card {
	padding: 20px;
	width: 67%;
	margin-bottom: 16px;
}

.announcement-card h2 {
	margin-top: 0;
}

.announcement-content {
	white-space: pre-wrap;
	word-break: break-word;
}

.hint {
	color: rgb(var(--mdui-color-on-surface-variant));
	font-size: 14px;
}

@media (max-width: 767px) {
	.annual-banner, .admin-card, .announcement-card {
		width: 100%;
	}

	.annual-banner-body {
		max-width: 85%;
	}
}
</style>

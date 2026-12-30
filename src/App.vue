<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import Navigation from './components/NavbarComponent.vue';
import Toast from './components/ToastComponent.vue';
import { RouterView, useRoute } from 'vue-router';

const isMobile = ref(false);
const route = useRoute();
const isMobileTrade = computed(() => isMobile.value && route.name === 'trade');
const isAnnualReport = computed(() => route.name === 'annual-report');

function updateWindowWidth() {
	isMobile.value = window.innerWidth < 768;
}

function syncMobileTradeLock(locked: boolean) {
	document.documentElement.classList.toggle('mobile-trade-lock', locked);
	document.body.classList.toggle('mobile-trade-lock', locked);
}

watch(isMobileTrade, syncMobileTradeLock, { immediate: true });

onMounted(() => {
	window.addEventListener('resize', updateWindowWidth);
	updateWindowWidth();
});
onUnmounted(() => {
	window.removeEventListener('resize', updateWindowWidth);
	syncMobileTradeLock(false);
});
</script>

<template>
	<Toast />
	<Navigation :isMobile="isMobile" />
	<main
		class="container"
		:class="{
			'mobile-trade-container': isMobileTrade,
			'annual-report-container': isAnnualReport,
		}"
	>
		<RouterView />
	</main>
</template>

<style scoped lang="scss">
.container {
	width: 100%;
	max-width: 1200px;
	padding: 20px;
	box-sizing: border-box;
}

.annual-report-container {
	max-width: none;
	padding: 0;
}

.mobile-trade-container {
	flex: 1;
	min-height: 0;
	max-width: none;
	height: 100%;
	padding: 8px 10px 8px;
	overflow: hidden;
	display: flex;
	flex-direction: column;
}
</style>

<script setup lang="ts">
import { setTheme } from 'mdui/functions/setTheme';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { Theme } from "mdui/internal/theme";
import { authVersion, getCurrentUser, isLoggedIn, type UserData } from "@/utils/user";
import { useDark } from "@vueuse/core";

const user = ref<UserData>();
const router = useRouter();
const route = useRoute();
const darkMode = useDark();
const props = defineProps({ isMobile: Boolean });

// 根据当前路由计算 active 值
const activeValue = computed(() => {
    const name = String(route.name || 'home');
    return name === '' ? 'home' : name;
});

function hasPendingTradeCode(): boolean {
    if ((route.path === '/trade' || route.name === 'annual-report') && Boolean(route.query.code)) return true;
    if (new URLSearchParams(window.location.search).get("code")) return true;
    return (
        (window.location.hash.includes('/trade') || window.location.hash.includes('/annual-report')) &&
        window.location.hash.includes('code=')
    );
}

async function refreshUser() {
    try {
        user.value = await isLoggedIn() ? await getCurrentUser() : undefined;
    } catch {
        user.value = undefined;
    }
}

watch(authVersion, () => {
    void refreshUser();
});

onMounted(async () => {
    changeTheme(darkMode.value);
    await router.isReady();
    if (!hasPendingTradeCode()) {
        await refreshUser();
    }
});

function changeTheme(dark: boolean) {
    darkMode.value = dark;
    const theme: Theme = dark ? "dark" : "light";
    setTheme(theme);
}

function navigateTo(page: string) {
    const path = page === 'home' ? '/' : `/${page}`;
    router.push(path);
}

</script>

<template>
    <mdui-navigation-rail v-if="!props.isMobile" :value="activeValue" divider>
        <mdui-button-icon slot="top">
            <mdui-avatar src="/moonlark.png"></mdui-avatar>
        </mdui-button-icon>
        <mdui-fab size="small" icon="people--outlined" value="user" @click="navigateTo('user')" slot="top"></mdui-fab>
        <mdui-navigation-rail-item icon="home--outlined" value="home" @click="navigateTo('home')">主页
        </mdui-navigation-rail-item>
        <mdui-navigation-rail-item icon="auto_awesome--outlined" value="annual-report" @click="navigateTo('annual-report')">年度报告
        </mdui-navigation-rail-item>
        <mdui-navigation-rail-item icon="candlestick_chart--outlined" value="trade" @click="navigateTo('trade')">交易
        </mdui-navigation-rail-item>
        <mdui-navigation-rail-item icon="list--outlined" value="rankings" @click="navigateTo('rankings')">排行
        </mdui-navigation-rail-item>
        <mdui-navigation-rail-item icon="menu_book--outlined" value="help" @click="navigateTo('help')">帮助
        </mdui-navigation-rail-item>
        <mdui-button-icon v-if="user" icon="settings--outlined" @click="navigateTo('settings')" slot="bottom"></mdui-button-icon>
        <mdui-button-icon icon="source--outlined" slot="bottom" href="https://github.com/Moonlark-Dev/Moonlark" target="_blank"></mdui-button-icon>
        <mdui-button-icon @click="changeTheme(false)" v-if="darkMode" icon="dark_mode--outlined" slot="bottom"></mdui-button-icon>
        <mdui-button-icon @click="changeTheme(true)" v-else icon="light_mode--outlined" slot="bottom"></mdui-button-icon>
    </mdui-navigation-rail>
    <mdui-navigation-bar v-else :value="activeValue" scroll-behavior="hide">
        <mdui-navigation-bar-item icon="home--outlined" value="home" @click="navigateTo('home')">主页
        </mdui-navigation-bar-item>
        <mdui-navigation-bar-item icon="candlestick_chart--outlined" value="trade" @click="navigateTo('trade')">交易
        </mdui-navigation-bar-item>
        <mdui-navigation-bar-item icon="people--outlined" value="user" @click="navigateTo('user')">用户
        </mdui-navigation-bar-item>
        <mdui-navigation-bar-item icon="list--outlined" value="rankings" @click="navigateTo('rankings')">排行
        </mdui-navigation-bar-item>
        <mdui-navigation-bar-item icon="menu_book--outlined" value="help" @click="navigateTo('help')">帮助
        </mdui-navigation-bar-item>
    </mdui-navigation-bar>
</template>

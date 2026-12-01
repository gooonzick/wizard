import type { Theme } from "vitepress";
import DefaultTheme from "vitepress/theme";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "./custom.css";
import FrameworkOnly from "./components/FrameworkOnly.vue";
import FrameworkSwitch from "./components/FrameworkSwitch.vue";
import HomeOutro from "./home/HomeOutro.vue";
import HomePage from "./home/HomePage.vue";
import Layout from "./ThemeLayout.vue";

export default {
	extends: DefaultTheme,
	Layout,
	enhanceApp({ app }) {
		app.component("HomePage", HomePage);
		app.component("HomeOutro", HomeOutro);
		app.component("Fw", FrameworkOnly);
		app.component("FwTabs", FrameworkSwitch);
	},
} satisfies Theme;

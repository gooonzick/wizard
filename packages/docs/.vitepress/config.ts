import { defineConfig } from "vitepress";
import llmstxt from "vitepress-plugin-llms";
// Generated from the scenario registry, like the pages in `examples/`:
// `pnpm --filter @wizardkit/example-scenarios docs:gallery`.
import { examplesSidebar } from "./examples-sidebar";

const SITE_URL = "https://wizardkit.dev";
const SITE_TITLE = "WizardKit";
const SITE_DESCRIPTION =
	"Headless engine for complex multi-step forms and wizards: steps that turn on and off by rule, plugins for persistence and analytics, lazy-loaded steps. For React, Vue, Svelte and Solid.";

export default defineConfig({
	title: SITE_TITLE,
	titleTemplate: ":title | WizardKit — multi-step forms and wizards",
	description: SITE_DESCRIPTION,
	base: "/",
	lang: "en-US",

	sitemap: {
		hostname: SITE_URL,
	},

	head: [
		["link", { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" }],
		["meta", { name: "theme-color", content: "#0b0b0a" }],
		// Restore the chosen framework before first paint, so framework-specific
		// blocks don't flash. Key and values mirror `theme/framework.ts`.
		[
			"script",
			{},
			'try{var f=localStorage.getItem("wk-fw");if(f)document.documentElement.dataset.fw=f.toLowerCase()}catch(e){}',
		],
		["meta", { property: "og:type", content: "website" }],
		["meta", { property: "og:site_name", content: SITE_TITLE }],
		["meta", { property: "og:image", content: `${SITE_URL}/og.png` }],
		["meta", { property: "og:image:width", content: "1200" }],
		["meta", { property: "og:image:height", content: "630" }],
		["meta", { name: "twitter:card", content: "summary_large_image" }],
		["meta", { name: "twitter:image", content: `${SITE_URL}/og.png` }],
		[
			"script",
			{ type: "application/ld+json" },
			JSON.stringify({
				"@context": "https://schema.org",
				"@type": "SoftwareSourceCode",
				name: SITE_TITLE,
				description: SITE_DESCRIPTION,
				url: SITE_URL,
				codeRepository: "https://github.com/gooonzick/wizardkit",
				programmingLanguage: "TypeScript",
				license: "https://opensource.org/licenses/MIT",
			}),
		],
	],

	// Per-page canonical URL and Open Graph tags, derived from the page itself.
	transformPageData(pageData) {
		const path = pageData.relativePath
			.replace(/(^|\/)index\.md$/, "$1")
			.replace(/\.md$/, "");
		const url = `${SITE_URL}/${path}`;
		const title = pageData.title
			? `${pageData.title} | ${SITE_TITLE}`
			: SITE_TITLE;
		pageData.frontmatter.head ??= [];
		pageData.frontmatter.head.push(
			["link", { rel: "canonical", href: url }],
			["meta", { property: "og:url", content: url }],
			["meta", { property: "og:title", content: title }],
			[
				"meta",
				{
					property: "og:description",
					content: pageData.description || SITE_DESCRIPTION,
				},
			],
		);
	},

	lastUpdated: true,
	cleanUrls: true,
	appearance: "dark",

	markdown: {
		theme: { light: "min-light", dark: "min-dark" },
	},

	vite: {
		plugins: [llmstxt() as never],
	},

	themeConfig: {
		logo: { light: "/logo-light.svg", dark: "/logo-dark.svg", alt: "" },

		nav: [
			{
				text: "Guide",
				link: "/guide/getting-started",
				activeMatch:
					"^/guide/(getting-started|core-concepts|defining-wizards|plugins)",
			},
			{
				text: "Frameworks",
				activeMatch: "^/guide/(react|vue|svelte|solid)-integration",
				items: [
					{ text: "React", link: "/guide/react-integration" },
					{ text: "Vue", link: "/guide/vue-integration" },
					{ text: "Svelte", link: "/guide/svelte-integration" },
					{ text: "Solid", link: "/guide/solid-integration" },
				],
			},
			{ text: "API", link: "/guide/api/core", activeMatch: "^/guide/api/" },
			{ text: "Recipes", link: "/recipes/", activeMatch: "^/recipes/" },
			{ text: "Examples", link: "/examples/", activeMatch: "^/examples/" },
			{ text: "Compare", link: "/compare/", activeMatch: "^/compare/" },
		],

		sidebar: {
			"/guide/": [
				{
					text: "Guide",
					items: [
						{ text: "Getting Started", link: "/guide/getting-started" },
						{ text: "Core Concepts", link: "/guide/core-concepts" },
						{ text: "Defining Wizards", link: "/guide/defining-wizards" },
						{ text: "Plugins", link: "/guide/plugins" },
						{ text: "Migrating to 2.0", link: "/guide/migrating-to-v2" },
					],
				},
				{
					text: "Framework Integrations",
					items: [
						{ text: "React Integration", link: "/guide/react-integration" },
						{ text: "Vue Integration", link: "/guide/vue-integration" },
						{
							text: "Svelte Integration",
							link: "/guide/svelte-integration",
						},
						{
							text: "Solid Integration",
							link: "/guide/solid-integration",
						},
					],
				},
				{
					text: "API Reference",
					items: [
						{ text: "Core API", link: "/guide/api/core" },
						{ text: "React API", link: "/guide/api/react" },
						{ text: "Vue API", link: "/guide/api/vue" },
						{ text: "Svelte API", link: "/guide/api/svelte" },
						{ text: "Solid API", link: "/guide/api/solid" },
					],
				},
				{
					text: "Development",
					items: [{ text: "CI/CD", link: "/guide/ci-cd" }],
				},
			],
			"/recipes/": [
				{
					text: "Recipes",
					items: [
						{ text: "Overview", link: "/recipes/" },
						{
							text: "react-hook-form and Zod",
							link: "/recipes/react-hook-form-zod",
						},
						{
							text: "Next.js App Router",
							link: "/recipes/nextjs-app-router",
						},
						{
							text: "Save and restore progress",
							link: "/recipes/persist-progress",
						},
						{ text: "shadcn/ui block", link: "/recipes/shadcn-ui" },
					],
				},
			],
			"/examples/": examplesSidebar,
			"/compare/": [
				{
					text: "Compare",
					items: [
						{ text: "Overview", link: "/compare/" },
						{ text: "vs Stepperize", link: "/compare/stepperize" },
						{
							text: "vs react-use-wizard",
							link: "/compare/react-use-wizard",
						},
						{ text: "vs XState", link: "/compare/xstate" },
						{
							text: "vs react-hook-form",
							link: "/compare/react-hook-form",
						},
					],
				},
			],
		},

		search: {
			provider: "local",
		},

		socialLinks: [
			{ icon: "github", link: "https://github.com/gooonzick/wizardkit" },
		],

		editLink: {
			pattern:
				"https://github.com/gooonzick/wizardkit/edit/main/packages/docs/:path",
			text: "Edit on GitHub",
		},

		footer: {
			message: "Released under the MIT License.",
			copyright: "Copyright © 2026-present WizardKit contributors",
		},
	},
});

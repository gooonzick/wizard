import { defineConfig } from "vitepress";
import llmstxt from "vitepress-plugin-llms";

const SITE_URL = "https://wizardkit.dev";
const SITE_TITLE = "WizardKit";
const SITE_DESCRIPTION =
	"Headless, type-safe multi-step form and wizard engine for React, Vue, Svelte and Solid. Declarative steps, conditional branching, validation and navigation history.";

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
		["meta", { property: "og:type", content: "website" }],
		["meta", { property: "og:site_name", content: SITE_TITLE }],
		["meta", { property: "og:image", content: `${SITE_URL}/wizard-logo.png` }],
		["meta", { name: "twitter:card", content: "summary" }],
		[
			"script",
			{ type: "application/ld+json" },
			JSON.stringify({
				"@context": "https://schema.org",
				"@type": "SoftwareSourceCode",
				name: SITE_TITLE,
				description: SITE_DESCRIPTION,
				url: SITE_URL,
				codeRepository: "https://github.com/gooonzick/wizard",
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

	vite: {
		plugins: [llmstxt() as never],
	},

	themeConfig: {
		logo: "🧙",

		nav: [
			{ text: "Guide", link: "/guide/getting-started" },
			{ text: "React Integration", link: "/guide/react-integration" },
			{ text: "Vue Integration", link: "/guide/vue-integration" },
			{ text: "Svelte Integration", link: "/guide/svelte-integration" },
			{ text: "Solid Integration", link: "/guide/solid-integration" },
			{ text: "API", link: "/guide/api/core" },
			{ text: "CI/CD", link: "/guide/ci-cd" },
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
		},

		search: {
			provider: "local",
		},

		socialLinks: [
			{ icon: "github", link: "https://github.com/gooonzick/wizard" },
		],

		editLink: {
			pattern:
				"https://github.com/gooonzick/wizard/edit/main/packages/docs/:path",
			text: "Edit on GitHub",
		},

		footer: {
			message: "Released under the MIT License.",
			copyright: "Copyright © 2026-present WizardKit contributors",
		},
	},
});

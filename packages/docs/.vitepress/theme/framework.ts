import { readonly, ref } from "vue";

export const frameworks = ["React", "Vue", "Svelte", "Solid"] as const;
export type Framework = (typeof frameworks)[number];

/** Shared with the inline script in `config.ts` that restores the choice before paint. */
export const FRAMEWORK_STORAGE_KEY = "wk-fw";

const current = ref<Framework>("React");
let restored = false;

function isFramework(value: unknown): value is Framework {
	return frameworks.includes(value as Framework);
}

/** Reads the saved choice. Call from `onMounted` so hydration matches the server HTML. */
export function restoreFramework() {
	if (restored) return;
	restored = true;
	try {
		const saved = localStorage.getItem(FRAMEWORK_STORAGE_KEY);
		if (isFramework(saved)) current.value = saved;
	} catch {
		// Storage can be unavailable (private mode): fall back to the default.
	}
}

export function setFramework(next: Framework) {
	current.value = next;
	// Framework-specific blocks are toggled in CSS off this attribute.
	document.documentElement.dataset.fw = next.toLowerCase();
	try {
		localStorage.setItem(FRAMEWORK_STORAGE_KEY, next);
	} catch {
		// The choice still applies to this page view; it just isn't remembered.
	}
}

export const framework = readonly(current);

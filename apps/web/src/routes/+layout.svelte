<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { ModeWatcher, toggleMode } from 'mode-watcher';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { session } from '#lib/stores/session.svelte.js';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import RadioIcon from '@lucide/svelte/icons/radio';
	import MenuIcon from '@lucide/svelte/icons/menu';
	import XIcon from '@lucide/svelte/icons/x';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const links = [
		{ href: '/stations', label: 'Stations' },
		{ href: '/favourites', label: 'Favourites' },
		{ href: '/podcasts', label: 'Podcasts' },
		{ href: '/settings', label: 'Settings' }
	];
	/** The drawer menu on small screens. */
	let drawer = $state(false);
	afterNavigate(() => (drawer = false));
	const current = (href: string) => page.url.pathname === href || page.url.pathname.startsWith(`${href}/`);

	async function signOut() {
		drawer = false;
		await session.signOut();
		await goto('/login');
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Radioformer</title>
</svelte:head>

<ModeWatcher />
<Toaster richColors position="top-center" />

<svelte:window onkeydown={(e) => e.key === 'Escape' && (drawer = false)} />

<header class="border-b">
	<div class="mx-auto flex h-14 max-w-4xl items-center gap-3 px-4">
		<Button variant="ghost" size="icon" class="sm:hidden" aria-label="Open menu" aria-expanded={drawer} aria-controls="drawer-menu" onclick={() => (drawer = true)}>
			<MenuIcon />
		</Button>
		<a href="/" class="flex items-center gap-2 font-semibold"><RadioIcon class="size-5" /> Radioformer</a>
		<nav class="hidden items-center gap-3 sm:flex" aria-label="Main">
			{#each links as l (l.href)}
				<a href={l.href} class="text-muted-foreground hover:text-foreground text-sm" class:text-foreground={current(l.href)} aria-current={current(l.href) ? 'page' : undefined}>{l.label}</a>
			{/each}
		</nav>
		<div class="flex-1"></div>
		<Button variant="ghost" size="icon" aria-label="Toggle dark mode" onclick={toggleMode}>
			<SunIcon class="dark:hidden" /><MoonIcon class="hidden dark:block" />
		</Button>
		<span class="hidden items-center gap-2 sm:flex">
			{#if session.admin || session.user}
				<span class="text-muted-foreground text-sm">{session.user ? session.user.name : 'Admin'}</span>
				<Button variant="ghost" size="sm" onclick={signOut}>Sign out</Button>
			{:else if session.loaded}
				<a href="/login" class="text-muted-foreground hover:text-foreground text-sm">Sign in</a>
			{/if}
		</span>
	</div>
</header>

{#if drawer}
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="fixed inset-0 z-40 bg-black/50 sm:hidden" onclick={() => (drawer = false)}></div>
{/if}
<aside
	id="drawer-menu"
	class="bg-background fixed inset-y-0 left-0 z-50 flex w-64 max-w-[80vw] flex-col gap-1 border-r p-4 shadow-lg transition-transform duration-200 sm:hidden {drawer ? 'translate-x-0' : '-translate-x-full'}"
	aria-label="Menu"
	aria-hidden={!drawer}
	inert={!drawer}
>
	<div class="mb-3 flex items-center justify-between">
		<a href="/" class="flex items-center gap-2 font-semibold"><RadioIcon class="size-5" /> Radioformer</a>
		<Button variant="ghost" size="icon" aria-label="Close menu" onclick={() => (drawer = false)}><XIcon /></Button>
	</div>
	{#each links as l (l.href)}
		<a href={l.href} class="hover:bg-accent rounded-md px-3 py-2 text-base {current(l.href) ? 'bg-accent font-medium' : 'text-muted-foreground'}" aria-current={current(l.href) ? 'page' : undefined}>{l.label}</a>
	{/each}
	<div class="mt-auto border-t pt-3">
		{#if session.admin || session.user}
			<p class="text-muted-foreground mb-2 px-3 text-sm">Signed in as {session.user ? session.user.name : 'Admin'}</p>
			<Button variant="outline" class="w-full" onclick={signOut}>Sign out</Button>
		{:else if session.loaded}
			<a href="/login" class="hover:bg-accent block rounded-md px-3 py-2 text-base">Sign in</a>
		{/if}
	</div>
</aside>

<main class="mx-auto max-w-4xl p-4 sm:p-6">
	{@render children()}
</main>

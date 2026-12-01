<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { api, ApiError, type Episode, type Podcast } from '#lib/api.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { session } from '#lib/stores/session.svelte.js';

	let podcasts = $state<Podcast[] | null>(null);
	let feedUrl = $state('');
	let busy = $state(false);
	let open = $state<number | null>(null);
	let episodes = $state<Episode[]>([]);

	const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

	async function load() {
		try {
			podcasts = await api.podcasts();
		} catch (e) {
			toast.error(message(e));
		}
	}
	$effect(() => {
		void load();
	});

	async function add(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		try {
			const p = await api.addPodcast(feedUrl.trim());
			feedUrl = '';
			toast.success(`Added "${p.title}" with ${p.episodes} episodes`);
			await load();
		} catch (err) {
			toast.error(message(err));
		} finally {
			busy = false;
		}
	}

	async function importFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		busy = true;
		try {
			const r = await api.importOpml(await file.text());
			toast.success(`Added ${r.added.length} podcasts${r.failed.length ? `, ${r.failed.length} could not be read` : ''}`);
			for (const f of r.failed.slice(0, 3)) toast.error(`${f.feedUrl}: ${f.error}`);
			await load();
		} catch (err) {
			toast.error(message(err));
		} finally {
			busy = false;
		}
	}

	async function toggle(p: Podcast) {
		if (open === p.id) {
			open = null;
			return;
		}
		open = p.id;
		episodes = [];
		try {
			episodes = await api.episodes(p.id);
		} catch (err) {
			toast.error(message(err));
		}
	}

	async function refresh(p: Podcast) {
		try {
			await api.refreshPodcast(p.id);
			await load();
			if (open === p.id) episodes = await api.episodes(p.id);
		} catch (err) {
			toast.error(message(err));
		}
	}

	async function remove(p: Podcast) {
		if (!confirm(`Remove "${p.title}"?`)) return;
		try {
			await api.deletePodcast(p.id);
			if (open === p.id) open = null;
			await load();
		} catch (err) {
			toast.error(message(err));
		}
	}

	const minutes = (s: number) => (s ? `${Math.round(s / 60)} min` : '');
	const day = (ms: number) => (ms ? new Date(ms).toLocaleDateString() : '');
</script>

<h1 class="mb-4 text-2xl font-semibold">Podcasts</h1>

<div class="flex max-w-3xl flex-col gap-4">
	<Card.Root>
		<Card.Header>
			<Card.Title>Add podcasts</Card.Title>
			<Card.Description>Paste the address of a podcast feed, or import the subscriptions file (OPML) that PinePods, gpodder or another podcast app exports. Podcasts show on the radio under "Podcasts".</Card.Description>
		</Card.Header>
		<Card.Content>
			<form class="flex flex-wrap items-end gap-2" onsubmit={add}>
				<div class="min-w-48 flex-1">
					<Label for="feed-url">Feed address</Label>
					<Input id="feed-url" type="url" placeholder="https://example.org/feed.xml" disabled={!session.admin} bind:value={feedUrl} />
				</div>
				<Button type="submit" disabled={!session.admin || busy || !feedUrl.trim()}>Add</Button>
			</form>
			<div class="mt-3">
				<Label for="opml-file">Or an OPML file</Label>
				<Input id="opml-file" type="file" accept=".opml,.xml,text/xml,text/x-opml" disabled={!session.admin || busy} onchange={importFile} />
			</div>
		</Card.Content>
	</Card.Root>

	{#if podcasts === null}
		<Skeleton class="h-24 w-full" />
	{:else if podcasts.length === 0}
		<p class="text-muted-foreground text-sm">No podcasts yet.</p>
	{:else}
		{#each podcasts as p (p.id)}
			<Card.Root>
				<Card.Header>
					<div class="flex items-start gap-3">
						{#if p.imageUrl}<img src={p.imageUrl} alt="" class="size-14 rounded object-cover" loading="lazy" />{/if}
						<div class="min-w-0 flex-1">
							<Card.Title>{p.title}</Card.Title>
							<Card.Description class="line-clamp-2">{p.description}</Card.Description>
							<p class="text-muted-foreground mt-1 text-xs">{p.episodes} episodes{p.lastError ? ` · last update failed: ${p.lastError}` : ''}</p>
						</div>
						<div class="flex flex-col gap-1">
							<Button variant="outline" size="sm" onclick={() => toggle(p)}>{open === p.id ? 'Hide' : 'Episodes'}</Button>
							<Button variant="outline" size="sm" disabled={!session.admin} onclick={() => refresh(p)}>Refresh</Button>
							<Button variant="outline" size="sm" disabled={!session.admin} onclick={() => remove(p)}>Remove</Button>
						</div>
					</div>
				</Card.Header>
				{#if open === p.id}
					<Card.Content>
						<ul class="flex flex-col gap-2 text-sm">
							{#each episodes as e (e.id)}
								<li>
									<span class="font-medium">{e.title}</span>
									<span class="text-muted-foreground"> {day(e.published)} {minutes(e.duration)}</span>
									<audio controls preload="none" class="mt-1 w-full" src={`/e/${e.id}`}></audio>
								</li>
							{/each}
						</ul>
					</Card.Content>
				{/if}
			</Card.Root>
		{/each}
	{/if}
</div>

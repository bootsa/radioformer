import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defaultClientConditions, defineConfig } from 'vite';

export default defineConfig({
	// the title format is rendered here (previews) by the same code the server uses
	resolve: { conditions: [...defaultClientConditions, 'radioformer-source'] },
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// Static single-page app, served by the Radioformer server (see docs/DESIGN.md).
			adapter: adapter({ fallback: 'index.html' })
		})
	]
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_FILTER, countryName, facets, isFiltering, languageName, matchesFilter, tagLevels } from './filter.ts';
import { Station } from './station.ts';

const st = (id: number, name: string, extra: Record<string, unknown> = {}) => Station.parse({ id, name, streamUrl: 'http://x/y', ...extra });
const list = [
  st(1, 'Rádio Comercial', { countries: ['PT'], languages: ['pt'], tags: ['pop'], locations: ['Portugal > Lisboa'], groups: ['Portugal'] }),
  st(2, 'BBC Radio 6 Music', { countries: ['GB', 'IE'], languages: ['en'], tags: ['alt', 'indie'], locations: ['United Kingdom > England'], groups: ['BBC'] }),
  st(3, 'FIP', { countries: ['FR'], languages: ['fr'], tags: ['jazz', 'pop'] }),
];
const f = (x: Partial<typeof NO_FILTER>) => ({ ...NO_FILTER, ...x });

test('filters match on every part that is set; accents and case do not matter in the text', () => {
  assert.equal(isFiltering(NO_FILTER), false);
  assert.equal(isFiltering(f({ tags: ['pop'] })), true);
  assert.deepEqual(list.filter((s) => matchesFilter(s, NO_FILTER)).map((s) => s.id), [1, 2, 3]);
  assert.deepEqual(list.filter((s) => matchesFilter(s, f({ language: 'pt' }))).map((s) => s.id), [1]);
  assert.deepEqual(list.filter((s) => matchesFilter(s, f({ country: 'GB' }))).map((s) => s.id), [2]);
  assert.deepEqual(list.filter((s) => matchesFilter(s, f({ country: 'IE' }))).map((s) => s.id), [2]); // any of its countries
  assert.deepEqual(list.filter((s) => matchesFilter(s, f({ tags: ['pop'] }))).map((s) => s.id), [1, 3]);
  assert.deepEqual(list.filter((s) => matchesFilter(s, f({ tags: ['pop', 'jazz'] }))).map((s) => s.id), [3]); // every tag
  assert.deepEqual(list.filter((s) => matchesFilter(s, f({ text: 'radio comercial' }))).map((s) => s.id), [1]);
  assert.deepEqual(list.filter((s) => matchesFilter(s, f({ text: 'radio' }))).map((s) => s.id), [1, 2]);
  assert.deepEqual(list.filter((s) => matchesFilter(s, f({ text: 'indie bbc' }))).map((s) => s.id), [2]); // words may be in different fields
  assert.deepEqual(list.filter((s) => matchesFilter(s, f({ text: 'LISBOA', tags: ['pop'] }))).map((s) => s.id), [1]);
});

test('the values that exist, with counts, in a sorted list', () => {
  const x = facets(list);
  assert.deepEqual(x.languages, [['en', 1], ['fr', 1], ['pt', 1]]);
  assert.deepEqual(x.tags, [['alt', 1], ['indie', 1], ['jazz', 1], ['pop', 2]]);
  assert.deepEqual(x.countries.map((c) => c[0]), ['FR', 'GB', 'IE', 'PT']); // a station with two countries counts in both
  assert.deepEqual(x.locations.length, 2);
});

test('codes become names', () => {
  assert.equal(countryName('GB'), 'United Kingdom');
  assert.equal(countryName('pt'), 'Portugal');
  assert.equal(countryName('Atlantis'), 'Atlantis');
  assert.equal(languageName('pt'), 'Portuguese');
  assert.equal(languageName('en-GB'), 'British English');
  assert.equal(languageName('klingon fan club'), 'klingon fan club');
});

test('tags are paths: a filter for a tag also matches everything below it, and every level is counted', () => {
  const news = [
    st(1, 'A', { tags: ['news'] }),
    st(2, 'B', { tags: ['news/international'] }),
    st(3, 'C', { tags: ['news/international/economic', 'pop'] }),
    st(4, 'D', { tags: ['newsletters'] }), // not below "news": only a path boundary counts
    st(5, 'E', { tags: ['sport/football'] }),
  ];
  const ids = (tags: string[]) => news.filter((s) => matchesFilter(s, f({ tags }))).map((s) => s.id);
  assert.deepEqual(ids(['news']), [1, 2, 3]);
  assert.deepEqual(ids(['news/international']), [2, 3]);
  assert.deepEqual(ids(['news/international/economic']), [3]);
  assert.deepEqual(ids(['news', 'pop']), [3]);
  assert.deepEqual(ids(['sport']), [5]);
  assert.deepEqual(facets(news).tags, [['news', 3], ['news/international', 2], ['news/international/economic', 1], ['newsletters', 1], ['pop', 1], ['sport', 1], ['sport/football', 1]]);
  assert.deepEqual(tagLevels('a/b/c'), ['a', 'a/b', 'a/b/c']);
});

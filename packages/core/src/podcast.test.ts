import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDuration, parseFeed, parseOpml, plainText } from './podcast.ts';

const FEED = `<?xml version="1.0"?><rss xmlns:itunes="x"><channel><title>The Show &amp; Co</title><description><![CDATA[<p>About <b>it</b></p>]]></description>
<itunes:image href="https://img.example/cover.jpg"/>
<item><title>Old one</title><guid>g1</guid><pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate><enclosure url="https://cdn.example/1.mp3" length="1" type="audio/mpeg"/><itunes:duration>1:02:03</itunes:duration></item>
<item><title><![CDATA[New &amp; shiny]]></title><pubDate>Tue, 02 Jan 2024 10:00:00 GMT</pubDate><enclosure url='https://cdn.example/2.m4a' type='audio/mp4'/><itunes:duration>723</itunes:duration><description>Hello &#233;</description></item>
<item><title>No audio</title></item></channel></rss>`;

test('a feed gives its title, picture and episodes, newest first', () => {
  const f = parseFeed(FEED);
  assert.equal(f.title, 'The Show & Co');
  assert.equal(f.description, 'About it');
  assert.equal(f.imageUrl, 'https://img.example/cover.jpg');
  assert.deepEqual(f.episodes.map((e) => e.title), ['New & shiny', 'Old one']);
  assert.deepEqual([f.episodes[0]!.mime, f.episodes[0]!.duration, f.episodes[0]!.guid], ['audio/mp4', 723, 'https://cdn.example/2.m4a']);
  assert.equal(f.episodes[1]!.duration, 3723);
  assert.equal(f.episodes[0]!.description, 'Hello é');
});

test('durations in the usual forms', () => {
  assert.deepEqual(['90', '1:30', '1:00:00', 'x', ''].map(parseDuration), [90, 90, 3600, 0, 0]);
});

test('an OPML file gives its subscriptions', () => {
  const opml = '<opml><body><outline text="Folder"><outline type="rss" text="One" xmlUrl="https://a.example/feed"/><outline title="Two" text="x" xmlUrl="http://b.example/rss?x=1&amp;y=2"/></outline><outline text="no feed"/><outline xmlUrl="ftp://bad"/></body></opml>';
  assert.deepEqual(parseOpml(opml), [{ title: 'One', feedUrl: 'https://a.example/feed' }, { title: 'Two', feedUrl: 'http://b.example/rss?x=1&y=2' }]);
});

test('plain text decoding', () => {
  assert.equal(plainText('a &lt;b&gt; &#x41;&#66;  <i>c</i>'), 'a <b> AB c');
});

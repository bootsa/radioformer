import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_TITLE_CHARS, shortenTitle, toDisplayText } from './display.ts';

test('what the radio draws is left alone', () => {
  for (const s of ['Plain text 0123 !"#$%&()*+,-./:;<=>?@[\\]^_`{|}~', 'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞß àáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿ', 'ĀāĂăĄąĆćČčĎďđĒēĘęŁłŃńŐőŒœŘřŚśŞşŠšŤťŮůŰűŹźŻżŽž', '5 €', "it's"]) assert.equal(toDisplayText(s), s);
});

test('punctuation the radio draws as "?" becomes a look-alike', () => {
  assert.equal(toDisplayText('“Quote” – and — dash… ‘one’ •'), '"Quote" - and - dash... \'one\' -');
  assert.equal(toDisplayText('Guy Garvey’s Finest Hour'), "Guy Garvey's Finest Hour");
  assert.equal(toDisplayText('™ ‰ ´'), "(TM) % '");
});

test('Cyrillic and Greek are transliterated, and letters with a mark the radio lacks lose the mark', () => {
  assert.equal(toDisplayText('Привет, мир'), 'Privet, mir');
  assert.equal(toDisplayText('Щука Ёж'), 'Shchuka Yozh');
  assert.equal(toDisplayText('Ελληνικά Άλφα'), 'Ellinika Alfa');
  assert.equal(toDisplayText('Đurđevac Ţară ţ'), 'Durđevac Tară t');
});

test('what cannot be written is a question mark; invisible characters vanish', () => {
  assert.equal(toDisplayText('日本 😀'), '?? ?');
  assert.equal(toDisplayText('a​b️c'), 'abc');
});

test('line breaks: all kinds become a line feed, other control characters go', () => {
  assert.equal(toDisplayText('one\r\ntwo\rthree four\u0085five'), 'one\ntwo\nthree\nfour\nfive');
  assert.equal(toDisplayText('a\tb\fc\u0007d'), 'a bcd');
});

test('the "none" profile changes nothing', () => {
  assert.equal(toDisplayText('“x” – 日本', 'none'), '“x” – 日本');
});

test('a title longer than the display shows is cut at a word, with "..."', () => {
  assert.equal(shortenTitle('short', 240), 'short');
  const words = Array.from({ length: 80 }, (_v, i) => `word${i}`).join(' ');
  const cut = shortenTitle(words, 100);
  assert.ok([...cut].length <= 100);
  assert.match(cut, /word\d+\.\.\.$/);
  assert.ok(words.startsWith(cut.slice(0, -3)));
  assert.equal(shortenTitle('a'.repeat(300), 50), 'a'.repeat(47) + '...'); // no word to cut at
  assert.equal(shortenTitle('Show: X\n\nTrack: ' + 'y '.repeat(200), 60).split('\n')[0], 'Show: X');
});

test('the display profile shortens, the "none" profile does not', () => {
  const long = 'Artist - ' + 'long title '.repeat(40);
  assert.ok([...toDisplayText(long)].length <= MAX_TITLE_CHARS.stream94i);
  assert.match(toDisplayText(long), /\.\.\.$/);
  assert.equal(toDisplayText(long, 'none'), long);
  const ok = 'Show: Chris Hawkins\n\nTrack: Jim James - In The Moment';
  assert.equal(toDisplayText(ok), ok);
});

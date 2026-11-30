import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toDisplayText } from './display.ts';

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

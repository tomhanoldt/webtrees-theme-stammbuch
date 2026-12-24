'use strict';
// A video from YouTube or Vimeo: which one an address means, and where its player is, without a DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../resources/js/video.js');

const ID = 'aB3_dE-6gH9';

test('id: the addresses YouTube gives for one video', () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}&t=42s`,
    `https://www.youtube.com/watch?feature=share&v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc&t=10`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}?rel=0`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    ` https://youtu.be/${ID} `,
  ]) assert.equal(V.id(url), ID, url);
});

test('id: nothing else is a video', () => {
  for (const url of [
    '', 'youtube', `http://www.youtube.com/watch?v=${ID}`, `https://www.youtube.com/watch?v=${ID}x`, 'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/watch?list=${ID}`, `https://example.org/watch?v=${ID}`, `https://youtube.com.example.org/watch?v=${ID}`,
    `https://example.org/?u=https://youtu.be/${ID}`, `https://youtu.be/${ID}/more`, 'https://www.youtube.com/channel/UCabcdefghijk',
    `javascript:alert("https://youtu.be/${ID}")`, `https://user@youtu.be/${ID}`, null, undefined,
  ]) assert.equal(V.id(url), '', String(url));
});

test('addresses: the player without cookies, and the video on YouTube itself', () => {
  assert.equal(V.embedUrl(ID), `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&rel=0`);
  assert.equal(V.watchUrl(ID), `https://www.youtube.com/watch?v=${ID}`);
});

test('addresses: only a video id makes one', () => {
  for (const bad of ['', 'short', `${ID}x`, `${ID.slice(0, 10)}"`, '../../../x', null, undefined]) {
    assert.equal(V.embedUrl(bad), '', String(bad));
    assert.equal(V.watchUrl(bad), '', String(bad));
  }
});

test('id: a video of Vimeo is known by vimeo: and its number, an unlisted one also by its key', () => {
  for (const [url, id] of [
    ['https://vimeo.com/123456789', 'vimeo:123456789'],
    ['https://www.vimeo.com/123456789?share=copy', 'vimeo:123456789'],
    ['https://vimeo.com/channels/gedichte/123456789', 'vimeo:123456789'],
    ['https://player.vimeo.com/video/123456789', 'vimeo:123456789'],
    ['https://vimeo.com/123456789/ab12cd34ef', 'vimeo:123456789:ab12cd34ef'],
    ['https://vimeo.com/123456789?h=ab12cd34ef', 'vimeo:123456789:ab12cd34ef'],
    ['https://player.vimeo.com/video/123456789?badge=0&h=ab12cd34ef&dnt=1', 'vimeo:123456789:ab12cd34ef'],
  ]) assert.equal(V.id(url), id, url);
  for (const url of [
    'http://vimeo.com/123456789', 'https://vimeo.com/einname', 'https://vimeo.com/user1234567', 'https://vimeo.com/123', 'https://vimeo.com/channels/gedichte',
    'https://vimeo.com/123456789/ab12cd34ef/more', 'https://example.org/vimeo.com/123456789', 'https://vimeo.com.example.org/123456789',
    'https://vimeo.com/123456789/<script>', 'https://user@vimeo.com/123456789',
  ]) assert.equal(V.id(url), '', url);
});

test('addresses: the player of Vimeo that does not track, and the video on Vimeo itself', () => {
  assert.equal(V.embedUrl('vimeo:123456789'), 'https://player.vimeo.com/video/123456789?autoplay=1&dnt=1');
  assert.equal(V.embedUrl('vimeo:123456789:ab12cd34ef'), 'https://player.vimeo.com/video/123456789?autoplay=1&dnt=1&h=ab12cd34ef');
  assert.equal(V.watchUrl('vimeo:123456789'), 'https://vimeo.com/123456789');
  assert.equal(V.watchUrl('vimeo:123456789:ab12cd34ef'), 'https://vimeo.com/123456789/ab12cd34ef');
  for (const bad of ['vimeo:', 'vimeo:12', 'vimeo:123456789:', 'vimeo:123456789:a b', 'vimeo:123456789:ab12cd34ef:x', 'youtube:aB3_dE-6gH9', 'vimeo:abc']) {
    assert.equal(V.embedUrl(bad), '', bad);
    assert.equal(V.watchUrl(bad), '', bad);
  }
});

test('host: where a video comes from, by its name', () => {
  assert.equal(V.host(ID), 'YouTube');
  assert.equal(V.host('vimeo:123456789'), 'Vimeo');
  assert.equal(V.host('vimeo:123456789:ab12cd34ef'), 'Vimeo');
  assert.equal(V.host('nothing'), '');
});

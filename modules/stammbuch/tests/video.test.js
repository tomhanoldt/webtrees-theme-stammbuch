'use strict';
// A video from YouTube: which one an address means, and where its player is, without a DOM.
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

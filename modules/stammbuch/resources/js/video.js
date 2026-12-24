/*
 * A video from YouTube (player.js plays it): which video an address means and where its player
 * is, as text only, so it can be tested (tests/video.test.js). Stammbaum\Video reads an address
 * the same way on the server.
 *
 * A video is known by its id, eleven letters, digits, - or _. Only the addresses YouTube itself
 * gives for one video count (watch?v=, youtu.be/, embed/, shorts/, live/); everything else is
 * no video, whatever it contains.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StammbuchVideo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ID = '([A-Za-z0-9_-]{11})';
  const ADDRESS = new RegExp('^https://(?:'
    + `(?:www\\.|m\\.)?youtube\\.com/watch\\?(?:[^#]*&)?v=${ID}(?:[&#].*)?`
    + `|(?:www\\.|m\\.)?youtube\\.com/(?:embed|shorts|live)/${ID}(?:[?#].*)?`
    + `|www\\.youtube-nocookie\\.com/embed/${ID}(?:[?#].*)?`
    + `|youtu\\.be/${ID}(?:[?#].*)?`
    + ')$');
  const ONLY_ID = new RegExp(`^${ID}$`);

  /** The id of the video an address means, '' when it is none. */
  function id(url) {
    const m = ADDRESS.exec(String(url ?? '').trim());
    return m ? m[1] || m[2] || m[3] || m[4] : '';
  }

  const known = video => ONLY_ID.test(String(video ?? ''));

  /** Where the player of a video is: YouTube's address without cookies, playing at once. '' for anything but an id. */
  const embedUrl = video => (known(video) ? `https://www.youtube-nocookie.com/embed/${video}?autoplay=1&rel=0` : '');

  /** Where the video is on YouTube itself. '' for anything but an id. */
  const watchUrl = video => (known(video) ? `https://www.youtube.com/watch?v=${video}` : '');

  return { id, embedUrl, watchUrl };
});

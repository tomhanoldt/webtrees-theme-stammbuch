/*
 * A video from YouTube or Vimeo (lightbox.js plays it): which video an address means and where
 * its player is, as text only, so it can be tested (tests/video.test.js). Stammbaum\Video reads
 * an address the same way on the server.
 *
 * A video is known by an id: for YouTube its own, eleven letters, digits, - or _; for Vimeo
 * "vimeo:" and its number, and for one that is not listed there ":" and its key
 * ("vimeo:123456789:ab12cd34ef"). Only the addresses the two give for one video count (YouTube:
 * watch?v=, youtu.be/, embed/, shorts/, live/; Vimeo: vimeo.com/<number>, with /<key> or ?h=<key>,
 * channels/<name>/<number>, player.vimeo.com/video/<number>); everything else is no video,
 * whatever it contains.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StammbuchVideo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TUBE = '([A-Za-z0-9_-]{11})';
  const YOUTUBE = new RegExp('^https://(?:'
    + `(?:www\\.|m\\.)?youtube\\.com/watch\\?(?:[^#]*&)?v=${TUBE}(?:[&#].*)?`
    + `|(?:www\\.|m\\.)?youtube\\.com/(?:embed|shorts|live)/${TUBE}(?:[?#].*)?`
    + `|www\\.youtube-nocookie\\.com/embed/${TUBE}(?:[?#].*)?`
    + `|youtu\\.be/${TUBE}(?:[?#].*)?`
    + ')$');
  const NUMBER = '([0-9]{4,12})';
  const KEY = '([A-Za-z0-9]{6,20})';
  const VIMEO = new RegExp('^https://(?:'
    + `(?:www\\.)?vimeo\\.com/(?:channels/[A-Za-z0-9_-]+/)?${NUMBER}(?:/${KEY})?`
    + `|player\\.vimeo\\.com/video/${NUMBER}`
    + ')(\\?[^#]*)?(?:#.*)?$');
  const IN_QUERY = new RegExp(`[?&]h=${KEY}(?:&|$)`);
  const ONLY_TUBE = new RegExp(`^${TUBE}$`);
  const ONLY_VIMEO = new RegExp(`^vimeo:${NUMBER}(?::${KEY})?$`);

  /** The id of the video an address means, '' when it is none. */
  function id(url) {
    const address = String(url ?? '').trim();
    const tube = YOUTUBE.exec(address);
    if (tube) return tube[1] || tube[2] || tube[3] || tube[4];
    const vimeo = VIMEO.exec(address);
    if (!vimeo) return '';
    const key = vimeo[2] || (IN_QUERY.exec(vimeo[4] || '') || [])[1] || '';
    return `vimeo:${vimeo[1] || vimeo[3]}${key ? `:${key}` : ''}`;
  }

  const vimeo = video => ONLY_VIMEO.exec(String(video ?? ''));
  const tube = video => ONLY_TUBE.test(String(video ?? ''));

  /**
   * Where the player of a video is, playing at once: YouTube's address without cookies, Vimeo's
   * with tracking switched off. '' for anything but an id.
   */
  function embedUrl(video) {
    if (tube(video)) return `https://www.youtube-nocookie.com/embed/${video}?autoplay=1&rel=0`;
    const m = vimeo(video);
    return m ? `https://player.vimeo.com/video/${m[1]}?autoplay=1&dnt=1${m[2] ? `&h=${m[2]}` : ''}` : '';
  }

  /** Where the video is on YouTube or Vimeo itself. '' for anything but an id. */
  function watchUrl(video) {
    if (tube(video)) return `https://www.youtube.com/watch?v=${video}`;
    const m = vimeo(video);
    return m ? `https://vimeo.com/${m[1]}${m[2] ? `/${m[2]}` : ''}` : '';
  }

  /** Where a video comes from, by its name: 'YouTube', 'Vimeo', '' for anything but an id. */
  const host = video => (tube(video) ? 'YouTube' : vimeo(video) ? 'Vimeo' : '');

  return { id, embedUrl, watchUrl, host };
});

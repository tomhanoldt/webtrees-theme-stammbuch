<?php

declare(strict_types=1);

namespace Stammbaum;

use function explode;
use function preg_match;
use function str_starts_with;
use function substr;
use function trim;

/**
 * A video from YouTube or Vimeo: which video an address means. The research repo names one as an
 * address (in a story's text, or as the file of a media object); the pages get only its id and
 * play it when a reader asks for it (the theme's lightbox.js). The id of a video of YouTube is
 * YouTube's own; that of one of Vimeo is "vimeo:" and its number, and for one that is not listed
 * there ":" and its key ("vimeo:123456789:ab12cd34ef"). Only the addresses the two give for one
 * video count; everything else is no video, whatever it contains. The theme's video.js reads an
 * address the same way in the browser. Plain PHP without webtrees, so it can be tested
 * (tests/VideoTest.php).
 */
final class Video
{
    private const string TUBE = '([A-Za-z0-9_-]{11})';

    private const string YOUTUBE = '~^https://(?:'
        . '(?:www\.|m\.)?youtube\.com/watch\?(?:[^#]*&)?v=' . self::TUBE . '(?:[&#].*)?'
        . '|(?:www\.|m\.)?youtube\.com/(?:embed|shorts|live)/' . self::TUBE . '(?:[?#].*)?'
        . '|www\.youtube-nocookie\.com/embed/' . self::TUBE . '(?:[?#].*)?'
        . '|youtu\.be/' . self::TUBE . '(?:[?#].*)?'
        . ')$~D';

    private const string NUMBER = '([0-9]{4,12})';
    private const string KEY    = '([A-Za-z0-9]{6,20})';

    private const string VIMEO = '~^https://(?:'
        . '(?:www\.)?vimeo\.com/(?:channels/[A-Za-z0-9_-]+/)?' . self::NUMBER . '(?:/' . self::KEY . ')?'
        . '|player\.vimeo\.com/video/' . self::NUMBER
        . ')(\?[^#]*)?(?:#.*)?$~D';

    private const string IN_QUERY = '~[?&]h=' . self::KEY . '(?:&|$)~D';

    private const string PREFIX = 'vimeo:';

    /** The id of the video an address means, '' when it is none. */
    public static function id(string $url): string
    {
        $url = trim($url);
        if (preg_match(self::YOUTUBE, $url, $m) === 1) {
            foreach ([1, 2, 3, 4] as $i) {
                if (($m[$i] ?? '') !== '') {
                    return $m[$i];
                }
            }
        }
        if (preg_match(self::VIMEO, $url, $m) !== 1) {
            return '';
        }
        $number = ($m[1] ?? '') !== '' ? $m[1] : ($m[3] ?? '');
        $key    = $m[2] ?? '';
        if ($key === '' && preg_match(self::IN_QUERY, $m[4] ?? '', $q) === 1) {
            $key = $q[1];
        }

        return self::PREFIX . $number . ($key !== '' ? ':' . $key : '');
    }

    /** Where the video is on YouTube or Vimeo itself (`$id` as id() gives it). */
    public static function watchUrl(string $id): string
    {
        if (!str_starts_with($id, self::PREFIX)) {
            return 'https://www.youtube.com/watch?v=' . $id;
        }
        [$number, $key] = explode(':', substr($id, 6), 2) + [1 => ''];

        return 'https://vimeo.com/' . $number . ($key !== '' ? '/' . $key : '');
    }
}

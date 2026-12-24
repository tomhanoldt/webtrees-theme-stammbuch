<?php

declare(strict_types=1);

namespace Stammbaum;

use function preg_match;
use function trim;

/**
 * A video from YouTube: which video an address means. The research repo names one as an address
 * (in a story's text, or as the file of a media object); the pages get only its id and play it
 * when a reader asks for it (the theme's player.js). Only the addresses YouTube itself gives
 * for one video count; everything else is no video, whatever it contains. The theme's video.js
 * reads an address the same way in the browser. Plain PHP without webtrees, so it can be tested
 * (tests/VideoTest.php).
 */
final class Video
{
    private const string ID = '([A-Za-z0-9_-]{11})';

    private const string ADDRESS = '~^https://(?:'
        . '(?:www\.|m\.)?youtube\.com/watch\?(?:[^#]*&)?v=' . self::ID . '(?:[&#].*)?'
        . '|(?:www\.|m\.)?youtube\.com/(?:embed|shorts|live)/' . self::ID . '(?:[?#].*)?'
        . '|www\.youtube-nocookie\.com/embed/' . self::ID . '(?:[?#].*)?'
        . '|youtu\.be/' . self::ID . '(?:[?#].*)?'
        . ')$~D';

    /** The id of the video an address means, '' when it is none. */
    public static function id(string $url): string
    {
        if (preg_match(self::ADDRESS, trim($url), $m) !== 1) {
            return '';
        }
        foreach ([1, 2, 3, 4] as $i) {
            if (($m[$i] ?? '') !== '') {
                return $m[$i];
            }
        }

        return '';
    }

    /** Where the video is on YouTube itself. */
    public static function watchUrl(string $id): string
    {
        return 'https://www.youtube.com/watch?v=' . $id;
    }
}

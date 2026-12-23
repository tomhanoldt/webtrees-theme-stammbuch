<?php

declare(strict_types=1);

namespace Geschichten;

use function explode;
use function strtolower;

/**
 * A small flag for the language of a story's version, drawn here so that it looks the same on
 * every device (flags as letters of a font are missing on some systems). A flag stands for a
 * language, not for a country: every region of a language gets the same one, and the name of
 * the language always stands beside it. Plain PHP without webtrees (tests/StoriesTest.php).
 */
final class LanguageFlag
{
    // the pictures inside a field of 30 by 20, in the colours the flags are defined with
    private const array FLAGS = [
        'de' => '<path fill="#000" d="M0 0h30v7H0z"/><path fill="#d00" d="M0 6.67h30v7H0z"/><path fill="#ffce00" d="M0 13.33h30V20H0z"/>',
        'en' => '<path fill="#012169" d="M0 0h30v20H0z"/><path stroke="#fff" stroke-width="4" d="M0 0l30 20M30 0L0 20"/>'
            . '<path stroke="#c8102e" stroke-width="1.6" d="M0 0l30 20M30 0L0 20"/><path stroke="#fff" stroke-width="6.6" d="M15 0v20M0 10h30"/>'
            . '<path stroke="#c8102e" stroke-width="4" d="M15 0v20M0 10h30"/>',
        'es' => '<path fill="#aa151b" d="M0 0h30v20H0z"/><path fill="#f1bf00" d="M0 5h30v10H0z"/>',
    ];

    /** The flag for a language code (de, en-GB), as an SVG that says nothing to a screen reader; '' when none is drawn for it. */
    public static function svg(string $code): string
    {
        $flag = self::FLAGS[explode('-', strtolower($code))[0]] ?? '';

        return $flag === '' ? '' : '<svg class="gs-flag" viewBox="0 0 30 20" aria-hidden="true" focusable="false">' . $flag . '</svg>';
    }
}

<?php

declare(strict_types=1);

namespace Stammbaum;

use function preg_match;
use function preg_match_all;
use function preg_quote;
use function str_starts_with;
use function substr;

/**
 * Text values in GEDCOM with their continuation lines: CONT is a line break,
 * CONC joins (long lines are split with CONC); a value starting with "@@" is
 * an escaped "@". Plain text, tested on its own (tests/GedcomTextTest.php).
 */
final class GedcomText
{
    /** `$line` is level and tag, e.g. "2 NOTE"; the first such line counts. */
    public static function read(string $gedcom, string $line): string
    {
        $level = (int) $line[0] + 1;
        if (preg_match('/(?:^|\n)' . preg_quote($line, '/') . '(?= |\n|$) ?(.*)((?:\n' . $level . ' CON[CT](?: .*)?)*)/', $gedcom, $m) !== 1) {
            return '';
        }
        $text = $m[1];
        preg_match_all('/\n' . $level . ' (CON[CT])(?: (.*))?/', $m[2], $parts, PREG_SET_ORDER);
        foreach ($parts as $part) {
            $text .= ($part[1] === 'CONT' ? "\n" : '') . ($part[2] ?? '');
        }

        return str_starts_with($text, '@@') ? substr($text, 1) : $text;
    }
}

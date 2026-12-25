<?php

declare(strict_types=1);

namespace Stammbaum;

use function array_key_last;
use function ctype_digit;
use function preg_match;
use function preg_match_all;
use function preg_quote;
use function preg_split;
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

    /**
     * The citations inside one fact (a name, an event, the link to the parents): each
     * `2 SOUR @X@` with the QUAY right below it, -1 without one. A QUAY under a note or
     * deeper down is not the citation's.
     *
     * @return list<array{source:string,quay:int}>
     */
    public static function citations(string $fact): array
    {
        $citations = [];
        $open      = false; // the lines at level 3 belong to a citation
        foreach (preg_split('/\r?\n/', $fact) ?: [] as $line) {
            if (preg_match('/^(\d+) (\w+) ?(.*)$/', $line, $m) !== 1) {
                continue;
            }
            [, $level, $tag, $rest] = $m;
            if ($level === '2') {
                $open = $tag === 'SOUR' && preg_match('/^@(.+)@$/', $rest, $xref) === 1;
                if ($open) {
                    $citations[] = ['source' => $xref[1], 'quay' => -1];
                }
            } elseif ($level === '3' && $open && $tag === 'QUAY' && ctype_digit($rest)) {
                $citations[array_key_last($citations)]['quay'] = (int) $rest;
            } elseif ((int) $level < 2) {
                $open = false;
            }
        }

        return $citations;
    }
}

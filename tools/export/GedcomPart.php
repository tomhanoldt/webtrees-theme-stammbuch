<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use function count;
use function implode;
use function preg_match;
use function preg_split;
use function rtrim;
use function str_contains;

/**
 * The part of a tree's GEDCOM that an export holds: records as they stand, without whatever
 * in them points at a record that is left out. Plain PHP, tested on its own
 * (tools/tests/GedcomPartTest.php).
 */
final class GedcomPart
{
    /**
     * A record without the structures that point at a record outside: the line whose value is
     * the pointer (`1 ASSO @X1@`, `2 _FOR @X1@`) and every line under it. What stands around it
     * stays (an event keeps its date when its witness goes). An id inside a text is that text.
     *
     * @param callable(string):bool $outside whether a record of this id is left out
     */
    public static function within(string $gedcom, callable $outside): string
    {
        $ending = str_contains($gedcom, "\r\n") ? "\r\n" : "\n";
        $lines  = preg_split('/\r?\n/', $gedcom) ?: [];
        $kept   = [];
        $under  = null; // the level of the structure being left out
        foreach ($lines as $i => $line) {
            $level = preg_match('/^(\d+) /', $line, $m) === 1 ? (int) $m[1] : null;
            if ($under !== null && ($level === null || $level > $under)) {
                continue;
            }
            $under = null;
            // (the record's own line is never a pointer; a pointer is the whole value of a line)
            if ($i > 0 && $level !== null && preg_match('/^\d+ \S+ @([^@\s]+)@\s*$/', $line, $m) === 1 && $outside($m[1])) {
                $under = $level;
                continue;
            }
            $kept[] = $line;
        }

        return count($kept) === count($lines) ? $gedcom : rtrim(implode($ending, $kept), "\r\n");
    }
}

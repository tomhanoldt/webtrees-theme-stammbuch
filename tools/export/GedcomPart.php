<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use function array_keys;
use function array_map;
use function array_unique;
use function array_values;
use function count;
use function explode;
use function implode;
use function pathinfo;
use function preg_match;
use function preg_match_all;
use function preg_replace;
use function preg_split;
use function rtrim;
use function str_contains;
use function strtolower;
use function trim;

use const PATHINFO_EXTENSION;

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

    /**
     * @return list<string> the ids of the records a record points at (a line whose value is a pointer), each once, in order
     */
    public static function pointers(string $gedcom): array
    {
        preg_match_all('/\n\d+ \S+ @([^@\s]+)@[ \t]*(?=\r?\n|$)/', $gedcom, $m);

        return array_values(array_unique($m[1]));
    }

    /** A record without the names of accounts: who changed it, who took a task (webtrees' own tag `_WT_USER`). */
    public static function anonymous(string $gedcom): string
    {
        return (string) preg_replace('/\r?\n\d+ _WT_USER[^\r\n]*/', '', $gedcom);
    }

    /**
     * A media record that names its files as the export holds them: the reduced picture in
     * place of the original, with its type.
     *
     * @param list<string|null> $names for each `1 FILE` of the record in order: where the export has it, null to leave it as it is
     */
    public static function files(string $gedcom, array $names): string
    {
        $lines = explode("\n", $gedcom);
        $file  = -1;
        $type  = null; // the type to put into the FORM line under the file being renamed
        foreach ($lines as $i => $line) {
            if (preg_match('/^1 FILE /', $line) === 1) {
                $file++;
                $type = null;
                if (isset($names[$file])) {
                    $lines[$i] = '1 FILE ' . $names[$file];
                    $type      = strtolower(pathinfo($names[$file], PATHINFO_EXTENSION));
                }
            } elseif (preg_match('/^1 /', $line) === 1) {
                $type = null;
            } elseif ($type !== null && preg_match('/^2 FORM /', $line) === 1) {
                $lines[$i] = '2 FORM ' . $type;
            }
        }

        return implode("\n", $lines);
    }

    /**
     * The file: a head that says where it comes from and for whom it was made, the records, the end.
     *
     * @param string       $date    as GEDCOM writes a day (28 DEC 2026)
     * @param string       $version the commit of the app that made the export, '' when it is not known
     * @param list<string> $records
     */
    public static function file(string $family, string $person, string $date, string $version, array $records): string
    {
        $one  = static fn (string $text): string => trim((string) preg_replace('/\s+/', ' ', $text));
        $head = [
            '0 HEAD',
            '1 SOUR Stammbuch',
            ...($version !== '' ? ['2 VERS ' . $version] : []),
            '2 NAME Stammbuch, static export',
            '1 DATE ' . $date,
            '1 GEDC',
            '2 VERS 5.5.1',
            '2 FORM LINEAGE-LINKED',
            '1 CHAR UTF-8',
            '1 NOTE ' . $one($family) . ': the part of the tree around ' . $one($person) . ', as a static export holds it. The pictures are the reduced ones of the export.',
        ];

        return implode("\n", [...$head, ...$records, '0 TRLR']) . "\n";
    }

    /**
     * @param list<string> $records
     *
     * @return list<string> the ids that records point at and that no record of the list has
     */
    public static function dangling(array $records): array
    {
        $have = [];
        foreach ($records as $record) {
            if (preg_match('/^0 @([^@]+)@/', $record, $m) === 1) {
                $have[$m[1]] = true;
            }
        }
        $missing = [];
        foreach ($records as $record) {
            foreach (self::pointers($record) as $id) {
                if (!isset($have[$id])) {
                    $missing[$id] = true;
                }
            }
        }

        return array_map(strval(...), array_keys($missing));
    }
}

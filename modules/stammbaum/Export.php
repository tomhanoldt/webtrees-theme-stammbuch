<?php

declare(strict_types=1);

namespace Stammbaum;

use function array_fill_keys;
use function array_filter;
use function array_keys;
use function array_map;
use function array_values;
use function preg_replace_callback;

/**
 * What the modules know about a static export being made (tools/export.php,
 * docs/specs/static-export.md): that the pages of this process are read into a folder that
 * opens without a server, and which records that folder leaves out.
 *
 * An export is for one person and holds everyone that person can reach over family links;
 * everyone else, and every family of theirs, is outside it. Who is outside is nowhere in what
 * a page is given: GraphExtractor does not read them, and what names them elsewhere (a task
 * meant for them, a story) drops the name. A page of an export also draws nothing that
 * writes, and carries nothing about accounts.
 *
 * On the site none of this is set: `on()` is false and nobody is outside. Only the export's
 * tool sets it, once, before it reads its first page.
 */
final class Export
{
    /** @var array<string,true>|null the records left out, null on the site */
    private static array|null $outside = null;

    /**
     * From here on the pages of this process are made for an export that leaves out these
     * records (people and families).
     *
     * @param list<string> $xrefs
     */
    public static function leavingOut(array $xrefs): void
    {
        self::$outside = array_fill_keys($xrefs, true);
    }

    /** @return list<string> the records an export leaves out, [] on the site */
    public static function left(): array
    {
        return array_map(strval(...), array_keys(self::$outside ?? []));
    }

    public static function on(): bool
    {
        return self::$outside !== null;
    }

    public static function outside(string $xref): bool
    {
        return isset(self::$outside[$xref]);
    }

    /**
     * A text someone wrote (a note, what a task says), in which the research names records by
     * their id (`@I12@`): where it names one that is outside, `$instead` stands in its place.
     */
    public static function prose(string $text, string $instead): string
    {
        return self::$outside === null || self::$outside === [] ? $text : (string) preg_replace_callback(
            '/@([A-Za-z0-9_.-]+)@/',
            static fn (array $m): string => self::outside($m[1]) ? $instead : $m[0],
            $text,
        );
    }

    /**
     * @param list<string> $xrefs
     *
     * @return list<string> those of them that are not outside
     */
    public static function within(array $xrefs): array
    {
        return array_values(array_filter($xrefs, static fn (string $xref): bool => !self::outside($xref)));
    }
}

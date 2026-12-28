<?php

declare(strict_types=1);

namespace Stammbaum;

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
 * everyone else, and every family of theirs, is outside it. Who is outside has no record in
 * what a page is given: GraphExtractor does not read them, nothing leads to them, nothing of
 * their dates or relations is there. Where a text someone wrote names such a person by their
 * record (`@I12@`, in a note, a story, a task), their name stands there as words: the text
 * would have a hole otherwise, and a name typed out in a text stays too. A page of an export
 * also draws nothing that writes, and carries nothing about accounts except the address to
 * write to that whoever made it gave (`contact()`).
 *
 * On the site none of this is set: `on()` is false and nobody is outside. Only the export's
 * tool sets it, once, before it reads its first page.
 */
final class Export
{
    /** @var array<string,string>|null the records left out => the name to write where a text names one ('' for none), null on the site */
    private static array|null $outside = null;

    /** The address a reader of an export writes to, '' without one */
    private static string $contact = '';

    /**
     * From here on the pages of this process are made for an export that leaves out these
     * records (people and families).
     *
     * @param list<string>         $xrefs
     * @param array<string,string> $names the names of people among them, by id
     */
    public static function leavingOut(array $xrefs, array $names = []): void
    {
        self::$outside = [];
        foreach ($xrefs as $xref) {
            self::$outside[$xref] = $names[$xref] ?? '';
        }
    }

    /** The name of a person who is left out, for a text that names them; '' for anyone else and without a name. */
    public static function named(string $xref): string
    {
        return self::$outside[$xref] ?? '';
    }

    /**
     * The address a reader of the export writes to: to hand a task in, to ask. Given by whoever
     * makes the export; without one a page offers no way to write.
     */
    public static function writeTo(string $address): void
    {
        self::$contact = $address;
    }

    public static function contact(): string
    {
        return self::$contact;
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
     * their id (`@I12@`): where it names one that is outside, that person's name stands in its
     * place, as words; `$unnamed` where there is no name to write (a family, a person without one).
     */
    public static function prose(string $text, string $unnamed): string
    {
        return self::$outside === null || self::$outside === [] ? $text : (string) preg_replace_callback(
            '/@([A-Za-z0-9_.-]+)@/',
            static fn (array $m): string => self::outside($m[1]) ? (self::named($m[1]) !== '' ? self::named($m[1]) : $unnamed) : $m[0],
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

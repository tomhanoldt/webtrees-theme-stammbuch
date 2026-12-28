<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use function array_diff;
use function array_fill_keys;
use function array_keys;
use function array_map;
use function array_pop;
use function preg_match;
use function preg_replace;
use function str_replace;
use function trim;
use function array_values;
use function sort;

/**
 * Who is in an export for one person: everyone who can be reached from them over family links,
 * whichever way they lead (to parents, to children, to a partner, and on from each of those).
 * That is the group of people the person stands in; a family that no link connects to it stays
 * out, and so does someone who is in no family. Plain PHP, tested on its own
 * (tools/tests/ScopeTest.php).
 */
final class Scope
{
    /**
     * @param list<array{0:string,1:string}> $links who belongs to which family (as a child or as a partner): [person, family]
     *
     * @return list<string> the people, in the order of their ids
     */
    public static function reachable(string $from, array $links): array
    {
        $families = [];
        $members  = [];
        foreach ($links as [$person, $family]) {
            $families[$person][$family] = true;
            $members[$family][$person]  = true;
        }

        $reached = [$from => true];
        $open    = [$from];
        while ($open !== []) {
            $person = array_pop($open);
            foreach (array_keys($families[$person] ?? []) as $family) {
                foreach (array_keys($members[$family]) as $other) {
                    $other = (string) $other;
                    if (!isset($reached[$other])) {
                        $reached[$other] = true;
                        $open[]          = $other;
                    }
                }
            }
        }

        $people = array_map(strval(...), array_keys($reached));
        sort($people);

        return $people;
    }

    /**
     * The name a person's record gives them, as one writes it: the first `1 NAME`, without the
     * slashes around the surname. '' without one, and for a record that says of itself that it
     * is not to be shown (`1 RESN`): what is written into a text for everyone to read is not
     * taken from there.
     */
    public static function name(string $gedcom): string
    {
        if (preg_match('/\n1 RESN (?:confidential|privacy)/i', $gedcom) === 1 || preg_match('/\n1 NAME ([^\r\n]*)/', $gedcom, $m) !== 1) {
            return '';
        }

        return trim((string) preg_replace('/\s+/', ' ', str_replace('/', ' ', $m[1])));
    }

    /**
     * @param list<string>                   $people
     * @param list<array{0:string,1:string}> $links
     *
     * @return list<string> the families any of these people belongs to, in the order of their ids
     */
    public static function families(array $people, array $links): array
    {
        $in       = array_fill_keys($people, true);
        $families = [];
        foreach ($links as [$person, $family]) {
            if (isset($in[$person])) {
                $families[$family] = true;
            }
        }
        $families = array_map(strval(...), array_keys($families));
        sort($families);

        return $families;
    }

    /**
     * Who an export for `$from` leaves out: every person and every family of the tree that is
     * not in their group.
     *
     * @param list<array{0:string,1:string}> $links
     * @param list<string>                   $people   everyone in the tree
     * @param list<string>                   $families every family in the tree
     *
     * @return list<string> the ids of the people and families left out, in order
     */
    public static function outside(string $from, array $links, array $people, array $families): array
    {
        $in      = self::reachable($from, $links);
        $outside = [...array_diff($people, $in), ...array_diff($families, self::families($in, $links))];
        sort($outside);

        return array_values($outside);
    }
}

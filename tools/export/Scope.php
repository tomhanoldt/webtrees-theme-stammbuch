<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use function array_diff;
use function array_fill_keys;
use function array_keys;
use function array_map;
use function array_pop;
use function preg_match;
use function preg_match_all;
use function preg_replace;
use function str_replace;
use function trim;
use function array_values;
use function sort;
use function strval;

use const PREG_SET_ORDER;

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
        $in = self::reachable($from, $links);

        return self::left($in, self::families($in, $links), $people, $families);
    }

    /**
     * Who an export leaves out when these people and these families are in it.
     *
     * @param list<string> $in         the people of the export
     * @param list<string> $familiesIn its families
     * @param list<string> $people     everyone in the tree
     * @param list<string> $families   every family in the tree
     *
     * @return list<string> the ids of the people and families left out, in order
     */
    public static function left(array $in, array $familiesIn, array $people, array $families): array
    {
        $outside = [...array_diff($people, $in), ...array_diff($families, $familiesIn)];
        sort($outside);

        return array_values($outside);
    }

    /**
     * A person's relatives, for an export of one branch of a family: by blood their ancestors and
     * everyone who descends from one of those (brothers and sisters, uncles and aunts, cousins,
     * their own children), and by marriage the partner of each of them. A partner's own parents,
     * brothers and sisters are that partner's relatives and are not in it.
     *
     * @param list<array{0:string,1:string}> $children who is a child in which family: [person, family]
     * @param list<array{0:string,1:string}> $partners who is a partner in which family: [person, family]
     *
     * @return array{blood: list<string>, partners: list<string>} each in the order of the ids
     */
    public static function kin(string $from, array $children, array $partners): array
    {
        $bornIn = $parentsOf = $marriedIn = $childrenOf = [];
        foreach ($children as [$person, $family]) {
            $bornIn[$person][$family]     = true;
            $childrenOf[$family][$person] = true;
        }
        foreach ($partners as [$person, $family]) {
            $marriedIn[$person][$family] = true;
            $parentsOf[$family][$person] = true;
        }
        // up: the ancestors
        $ancestors = [$from => true];
        $open      = [$from];
        while ($open !== []) {
            foreach (array_keys($bornIn[array_pop($open)] ?? []) as $family) {
                foreach (array_keys($parentsOf[$family] ?? []) as $parent) {
                    $parent = (string) $parent;
                    if (!isset($ancestors[$parent])) {
                        $ancestors[$parent] = true;
                        $open[]             = $parent;
                    }
                }
            }
        }
        // down from each of them: everyone of their blood
        $blood = $ancestors;
        $open  = array_map(strval(...), array_keys($ancestors));
        while ($open !== []) {
            foreach (array_keys($marriedIn[array_pop($open)] ?? []) as $family) {
                foreach (array_keys($childrenOf[$family] ?? []) as $child) {
                    $child = (string) $child;
                    if (!isset($blood[$child])) {
                        $blood[$child] = true;
                        $open[]        = $child;
                    }
                }
            }
        }
        // beside each of them: who they married
        $beside = [];
        foreach (array_keys($blood) as $person) {
            foreach (array_keys($marriedIn[(string) $person] ?? []) as $family) {
                foreach (array_keys($parentsOf[$family]) as $partner) {
                    if (!isset($blood[$partner])) {
                        $beside[(string) $partner] = true;
                    }
                }
            }
        }
        $blood  = array_map(strval(...), array_keys($blood));
        $beside = array_map(strval(...), array_keys($beside));
        sort($blood);
        sort($beside);

        return ['blood' => $blood, 'partners' => $beside];
    }

    /**
     * Who is a child and who a partner in which family, as the people's own records say it
     * (`1 FAMC`, `1 FAMS`). A descent the research has disproven (`2 STAT disproven` under the
     * `FAMC`) is none: it makes nobody a relative.
     *
     * @param array<string,string> $records a person's id => their GEDCOM
     *
     * @return array{children: list<array{0:string,1:string}>, partners: list<array{0:string,1:string}>}
     */
    public static function linksOf(array $records): array
    {
        $children = $partners = [];
        foreach ($records as $id => $gedcom) {
            preg_match_all('/^1 (FAMC|FAMS) @([^@\r\n]+)@[^\r\n]*((?:\r?\n[2-9] [^\r\n]*)*)/m', (string) $gedcom, $found, PREG_SET_ORDER);
            foreach ($found as [, $tag, $family, $below]) {
                if ($tag === 'FAMS') {
                    $partners[] = [(string) $id, $family];
                } elseif (preg_match('/^2 STAT disproven\s*$/mi', $below) !== 1) {
                    $children[] = [(string) $id, $family];
                }
            }
        }

        return ['children' => $children, 'partners' => $partners];
    }
}

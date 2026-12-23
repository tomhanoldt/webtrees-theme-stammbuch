<?php

declare(strict_types=1);

namespace Geschichten;

use Collator;

use function array_column;
use function array_fill_keys;
use function array_filter;
use function array_keys;
use function array_map;
use function array_replace;
use function array_slice;
use function array_unique;
use function array_values;
use function explode;
use function implode;
use function file_get_contents;
use function in_array;
use function is_array;
use function is_float;
use function is_int;
use function is_string;
use function json_decode;
use function mb_convert_case;
use function mb_strlen;
use function mb_strtolower;
use function preg_match;
use function preg_quote;
use function preg_split;
use function str_contains;
use function strtolower;
use function trim;
use function usort;

use const MB_CASE_FOLD_SIMPLE;
use const PREG_SPLIT_DELIM_CAPTURE;

/**
 * The stories as the research repo delivers them (data/geschichten/geschichten.json, with
 * epochen.json and lexikon.json beside it; docs/operations.md "Geschichten"), read and narrowed
 * to what one member may see. Plain PHP
 * without webtrees, so it can be tested (tests/StoriesTest.php): who is visible comes in as a
 * list of ids.
 */
final class Stories
{
    // (D: the end is the end, not the place before a last line break)
    public const string KEY     = '/^[a-z0-9]+(?:-[a-z0-9]+)*$/D';
    public const string PICTURE = '/^bilder\/[^\/\x00-\x1f]+\.(jpe?g|png|gif|webp|pdf)$/D';
    // the code of a language as webtrees writes it: de, en-GB, pt-BR, zh-Hans
    public const string LANGUAGE = '/^[a-z]{2,3}(?:-[A-Z][A-Za-z]{1,3})?$/D';

    private const array KINDS = ['szene', 'leben', 'muster', 'ort', 'zeit', 'raetsel', 'legende'];
    private const array BASES = ['belegt', 'erschlossen', 'erinnert', 'ueberliefert', 'gemischt'];
    private const array ROLES = ['haupt', 'neben', 'genannt'];

    /**
     * @return list<mixed> the entries of one of the folder's lists (geschichten.json, epochen.json, lexikon.json), unchecked; empty without the file
     */
    public static function read(string $dir, string $file = 'geschichten.json'): array
    {
        $raw = json_decode((string) @file_get_contents($dir . $file), true);

        return is_array($raw) ? array_values($raw) : [];
    }

    /**
     * @param list<mixed> $raw
     *
     * @return list<string> the ids of everyone the stories name, as people or as the ends of links
     */
    public static function ids(array $raw): array
    {
        $ids = [];
        foreach ($raw as $story) {
            foreach (is_array($story) ? self::listOf($story['personen'] ?? null) : [] as $person) {
                if (is_array($person) && is_string($person['id'] ?? null)) {
                    $ids[$person['id']] = true;
                }
            }
            foreach (is_array($story) ? self::texts($story['kanten'] ?? null) : [] as $link) {
                foreach (preg_split('/[>=]/', $link) ?: [] as $id) {
                    $ids[$id] = true;
                }
            }
        }

        return array_map('strval', array_keys($ids));
    }

    /**
     * The stories one member sees, as the pages get them. Members read finished stories;
     * `$all` (managers) adds drafts and outdated ones, and the research state. A story is not
     * there at all when the member may not see someone it is about (`haupt`) or someone who is
     * part of what it tells (`neben`), or when an entry of its people cannot be read; someone
     * only mentioned (`genannt`) is left out, with the links to protected people. The stories
     * to read on with (`verwandt`) are those the member sees too.
     *
     * A story may come in more than one language (`sprache`: the one it was written in, `sprachen`:
     * its translations). The reader gets the version in `$language`, the tag of the language they
     * read the pages in, where there is one, else the story as it was written: its words (title,
     * subtitle, opening, where it comes from, the caption of its picture, the notes at its places)
     * are that version's, and `sprache` says which one it is, `sprachen` which there are, the
     * original first (`original`). Without `sprache` a story has one version and names none.
     *
     * @param list<mixed>        $raw
     * @param array<string,bool> $visible id => true for everyone the member may see
     *
     * @return list<array<string,mixed>>
     */
    public static function heads(array $raw, array $visible, bool $all, string $language = ''): array
    {
        $heads = [];
        foreach ($raw as $story) {
            if (!is_array($story)) {
                continue;
            }
            $key   = $story['schluessel'] ?? null;
            $title = $story['titel'] ?? null;
            $state = $story['status'] ?? '';
            if (!is_string($key) || preg_match(self::KEY, $key) !== 1 || !is_string($title) || $title === '') {
                continue;
            }
            if (!in_array($story['art'] ?? null, self::KINDS, true) || !in_array($story['grundlage'] ?? null, self::BASES, true)) {
                continue;
            }
            if ($state !== 'fertig' && !($all && in_array($state, ['entwurf', 'veraltet'], true))) {
                continue;
            }

            $people = [];
            $hidden = false;
            foreach (self::listOf($story['personen'] ?? null) as $person) {
                $id   = is_array($person) ? ($person['id'] ?? null) : null;
                $role = is_array($person) ? ($person['rolle'] ?? null) : null;
                if (!is_string($id) || !in_array($role, self::ROLES, true)) {
                    // who this is cannot be told: not shown, to be on the safe side
                    $hidden = true;
                    continue;
                }
                if (isset($visible[$id])) {
                    $people[] = ['id' => $id, 'rolle' => $role];
                } elseif ($role !== 'genannt') {
                    $hidden = true;
                }
            }
            if ($hidden) {
                continue;
            }

            $time     = is_array($story['zeit'] ?? null) ? $story['zeit'] : [];
            $picture  = is_array($story['bild'] ?? null) ? $story['bild'] : [];
            $versions = self::versions($story);
            $codes    = array_map('strval', array_keys($versions));
            $code     = $codes === [] ? '' : self::choose($codes, $language);
            $version  = $versions[$code] ?? [];
            // the words of the version, and the original's where the version has none
            $said     = static fn (string $field): string => self::text($version[$field] ?? null) !== '' ? $version[$field] : self::text($story[$field] ?? null);
            $caption  = is_array($version['bild'] ?? null) && self::text($version['bild']['text'] ?? null) !== '' ? $version['bild']['text'] : self::text($picture['text'] ?? null);
            $notes    = [];
            foreach (self::listOf($version['orte'] ?? null) as $place) {
                if (is_array($place) && is_string($place['ort'] ?? null) && self::text($place['text'] ?? null) !== '') {
                    // (a story may name a place twice, in different years: then the year tells the notes apart)
                    $notes[$place['ort'] . '|' . (is_int($place['jahr'] ?? null) ? $place['jahr'] : '')] = $place['text'];
                }
            }
            $heads[] = [
                'schluessel'   => $key,
                'titel'        => $said('titel'),
                'untertitel'   => $said('untertitel'),
                'art'          => $story['art'],
                'grundlage'    => $story['grundlage'],
                'herkunft'     => $said('herkunft'),
                'erinnert_von' => self::texts($story['erinnert_von'] ?? null),
                'gewicht'      => in_array($story['gewicht'] ?? null, [1, 2, 3], true) ? $story['gewicht'] : 1,
                'personen'     => $people,
                'kanten'       => array_values(array_filter(self::texts($story['kanten'] ?? null), static function (string $link) use ($visible): bool {
                    $ends = preg_split('/[>=]/', $link) ?: [];

                    return preg_match('/^[A-Za-z0-9_]+[>=][A-Za-z0-9_]+$/', $link) === 1 && isset($visible[$ends[0]], $visible[$ends[1]]);
                })),
                'familien'     => self::texts($story['familien'] ?? null),
                'linien'       => self::texts($story['linien'] ?? null),
                'orte'         => array_map(static fn (array $place): array => array_replace($place, ['text' => $notes[$place['ort'] . '|' . $place['jahr']] ?? $notes[$place['ort'] . '|'] ?? $place['text']]), self::places($story['orte'] ?? null)),
                'zeit'         => is_int($time['von_jahr'] ?? null) && is_int($time['bis_jahr'] ?? null) ? ['von_jahr' => $time['von_jahr'], 'bis_jahr' => $time['bis_jahr']] : null,
                'epochen'      => self::texts($story['epochen'] ?? null),
                'belege'       => self::texts($story['belege'] ?? null),
                'quellen'      => self::sources($story['quellen'] ?? null),
                'verwandt'     => self::texts($story['verwandt'] ?? null),
                'bild'         => is_string($picture['datei'] ?? null) && preg_match(self::PICTURE, $picture['datei']) === 1 ? ['datei' => $picture['datei'], 'text' => $caption] : null,
                'kurz'         => $said('kurz'),
                'woerter'      => is_int($version['woerter'] ?? null) ? $version['woerter'] : (is_int($story['woerter'] ?? null) ? $story['woerter'] : 0),
                'status'       => $state,
                'stand'        => $all ? self::text($story['stand'] ?? null) : '',
                'sprache'      => $code,
                'original'     => $codes[0] ?? '',
                'sprachen'     => $codes,
            ];
        }

        $shown = array_fill_keys(array_column($heads, 'schluessel'), true);
        foreach ($heads as $i => $head) {
            $heads[$i]['verwandt'] = array_values(array_unique(array_filter($head['verwandt'], static fn (string $key): bool => isset($shown[$key]) && $key !== $head['schluessel'])));
        }

        return $heads;
    }

    /* ---------- a story in more than one language ---------- */

    /**
     * Where the text of a story lies, in the version the reader gets: the original in
     * texte/<schluessel>.html, a translation in texte/<schluessel>.<code>.html.
     *
     * @param array<string,mixed> $head as heads() gives it
     */
    public static function textPath(array $head): string
    {
        return 'texte/' . $head['schluessel'] . ($head['sprache'] === $head['original'] ? '' : '.' . $head['sprache']) . '.html';
    }

    /**
     * @param array<mixed> $story an entry of geschichten.json, unchecked
     *
     * @return list<string> every text of the story, the original first; none for an entry without a key
     */
    public static function textPaths(array $story): array
    {
        if (!self::isKey($story['schluessel'] ?? null)) {
            return [];
        }
        $codes = array_map('strval', array_keys(self::versions($story)));

        return ['texte/' . $story['schluessel'] . '.html', ...array_map(static fn (string $code): string => 'texte/' . $story['schluessel'] . '.' . $code . '.html', array_slice($codes, 1))];
    }

    /**
     * The versions of a story by the code of their language: the one it was written in first
     * (with nothing to lay over it), then each translation that has a title. None for a story
     * that does not say which language it was written in.
     *
     * @param array<mixed> $story
     *
     * @return array<string,array<mixed>>
     */
    private static function versions(array $story): array
    {
        $original = $story['sprache'] ?? null;
        if (!is_string($original) || preg_match(self::LANGUAGE, $original) !== 1) {
            return [];
        }
        $versions = [$original => []];
        foreach (is_array($story['sprachen'] ?? null) ? $story['sprachen'] : [] as $code => $version) {
            $code = (string) $code;
            if (preg_match(self::LANGUAGE, $code) === 1 && !isset($versions[$code]) && is_array($version) && self::text($version['titel'] ?? null) !== '') {
                $versions[$code] = $version;
            }
        }

        return $versions;
    }

    /**
     * Which version a reader gets: the one in their language and region (en-GB), else in their
     * language as such (en), else in another region of it (en-US), else the original.
     *
     * @param non-empty-list<string> $codes the original first
     */
    private static function choose(array $codes, string $language): string
    {
        $language = strtolower($language);
        $primary  = explode('-', $language)[0];
        $tests    = [
            static fn (string $code): bool => $code === $language,
            static fn (string $code): bool => $code === $primary,
            static fn (string $code): bool => explode('-', $code)[0] === $primary,
        ];
        foreach ($primary === '' ? [] : $tests as $test) {
            foreach ($codes as $code) {
                if ($test(strtolower($code))) {
                    return $code;
                }
            }
        }

        return $codes[0];
    }

    /* ---------- the times the stories name, and the words explained ---------- */

    /**
     * @param list<mixed> $raw the entries of epochen.json
     *
     * @return list<array{schluessel:string,name:string,von:int,bis:int,region:string,kurz:string}>
     */
    public static function epochs(array $raw): array
    {
        $epochs = [];
        foreach ($raw as $epoch) {
            if (!is_array($epoch) || !self::isKey($epoch['schluessel'] ?? null) || !is_string($epoch['name'] ?? null) || $epoch['name'] === '') {
                continue;
            }
            if (!is_int($epoch['von'] ?? null) || !is_int($epoch['bis'] ?? null) || $epoch['von'] > $epoch['bis']) {
                continue;
            }
            $epochs[] = [
                'schluessel' => $epoch['schluessel'], 'name' => $epoch['name'], 'von' => $epoch['von'], 'bis' => $epoch['bis'],
                'region' => self::text($epoch['region'] ?? null), 'kurz' => self::text($epoch['kurz'] ?? null),
            ];
        }

        return $epochs;
    }

    /**
     * The words of lexikon.json in the order of the alphabet. `text` is still the research repo's
     * HTML (StoryHtml cleans it for the page); epochs come as their names, and of the stories a
     * word comes up in only those the member reads (`$shown`: schluessel => true).
     *
     * @param list<mixed>               $raw
     * @param list<array<string,mixed>> $epochs as epochs() gives them
     * @param array<string,bool>        $shown
     *
     * @return list<array<string,mixed>>
     */
    public static function lexicon(array $raw, array $epochs, array $shown): array
    {
        $names = array_column($epochs, 'name', 'schluessel');
        $words = [];
        foreach ($raw as $word) {
            if (!is_array($word) || !self::isKey($word['schluessel'] ?? null)) {
                continue;
            }
            if (!is_string($word['begriff'] ?? null) || $word['begriff'] === '' || !is_string($word['text'] ?? null) || $word['text'] === '') {
                continue;
            }
            $words[] = [
                'schluessel'  => $word['schluessel'],
                'begriff'     => $word['begriff'],
                'varianten'   => self::texts($word['varianten'] ?? null),
                'text'        => $word['text'],
                'epochen'     => array_values(array_filter(array_map(static fn (string $key): string => $names[$key] ?? '', self::texts($word['epoche'] ?? null)))),
                'region'      => self::text($word['region'] ?? null),
                'quellen'     => self::sources($word['quellen'] ?? null),
                'geschichten' => array_values(array_filter(self::texts($word['geschichten'] ?? null), static fn (string $key): bool => isset($shown[$key]))),
            ];
        }
        $collator = new Collator('de');
        usort($words, static fn (array $a, array $b): int => (int) $collator->compare($a['begriff'], $b['begriff']));

        return $words;
    }

    /**
     * A short text (an occupation) in parts: the words the lexicon explains, by any of their
     * forms, with the word's `key`; everything else with an empty key. Only whole words count,
     * upper or lower case; of two words that fit, the longer.
     *
     * @param list<array<string,mixed>> $words as lexicon() gives them
     *
     * @return list<array{text:string,key:string}>
     */
    public static function explain(string $text, array $words): array
    {
        if ($text === '') {
            return [];
        }
        // upper and lower case, and letters that only look different (an old long s), count as the same
        $fold = static fn (string $s): string => mb_convert_case($s, MB_CASE_FOLD_SIMPLE);
        $low  = $fold($text);
        // only the forms that are in this text: the search stays small, however many words the lexicon has
        $keys = [];
        foreach ($words as $word) {
            foreach ([$word['begriff'], ...$word['varianten']] as $form) {
                $form = $fold($form);
                if ($form !== '' && str_contains($low, $form)) {
                    $keys[$form] ??= $word['schluessel'];
                }
            }
        }
        if ($keys === []) {
            return [['text' => $text, 'key' => '']];
        }
        $forms = array_map('strval', array_keys($keys));
        usort($forms, static fn (string $a, string $b): int => mb_strlen($b) <=> mb_strlen($a));
        $pattern = '/(?<![\p{L}\p{N}])(' . implode('|', array_map(static fn (string $form): string => preg_quote($form, '/'), $forms)) . ')(?![\p{L}\p{N}])/iu';
        $parts   = [];
        foreach (preg_split($pattern, $text, -1, PREG_SPLIT_DELIM_CAPTURE) ?: [$text] as $i => $part) {
            if ($part !== '') {
                $parts[] = ['text' => $part, 'key' => $i % 2 === 1 ? ($keys[$fold($part)] ?? '') : ''];
            }
        }

        return $parts;
    }

    /* ---------- the stories at a person, a family, a place (`$heads` as heads() gives them) ---------- */

    /**
     * @param list<array<string,mixed>> $heads
     *
     * @return array{main: list<array<string,mixed>>, also: list<array<string,mixed>>} the stories the person is at the centre of, and the others they come up in (beside someone, mentioned, or as an end of a link)
     */
    public static function forPerson(array $heads, string $id): array
    {
        $found = ['main' => [], 'also' => []];
        foreach ($heads as $head) {
            $role = '';
            foreach ($head['personen'] as $person) {
                if ($person['id'] === $id) {
                    $role = $person['rolle'];
                }
            }
            if ($role === 'haupt') {
                $found['main'][] = $head;
            } elseif ($role !== '' || self::linked($head, static fn (string $a, string $b): bool => $a === $id || $b === $id)) {
                $found['also'][] = $head;
            }
        }

        return $found;
    }

    /**
     * @param list<array<string,mixed>> $heads
     * @param list<string>              $children
     *
     * @return list<array<string,mixed>> the stories that name the family, its couple, or a link from one of its parents to one of its children
     */
    public static function forFamily(array $heads, string $family, string $husband, string $wife, array $children): array
    {
        $couple  = static fn (string $a, string $b, string $kind): bool => $kind === '=' && $husband !== '' && $wife !== '' && ([$a, $b] === [$husband, $wife] || [$a, $b] === [$wife, $husband]);
        $descent = static fn (string $a, string $b, string $kind): bool => $kind === '>' && ($a === $husband || $a === $wife) && in_array($b, $children, true);

        return array_values(array_filter($heads, static fn (array $head): bool => in_array($family, $head['familien'], true)
            || self::linked($head, static fn (string $a, string $b, string $kind): bool => $couple($a, $b, $kind) || $descent($a, $b, $kind))));
    }

    /**
     * @param list<array<string,mixed>> $heads
     *
     * @return list<array<string,mixed>> the stories with a place of this name (as the tree writes the place itself, without its region)
     */
    public static function forPlace(array $heads, string $name): array
    {
        $name = mb_strtolower(trim($name));

        return $name === '' ? [] : array_values(array_filter($heads, static function (array $head) use ($name): bool {
            foreach ($head['orte'] as $place) {
                if (mb_strtolower(trim($place['name'])) === $name) {
                    return true;
                }
            }

            return false;
        }));
    }

    /**
     * The sources of a story as the box beside it lists them: the short ones (a chain's number,
     * "K23", "METHODIK") share one line, every title stands on a line of its own.
     *
     * @param list<array{label:string,href:string}> $sources
     *
     * @return array{short: list<array{label:string,href:string}>, titles: list<array{label:string,href:string}>}
     */
    public static function sourceLines(array $sources): array
    {
        $short = static fn (array $source): bool => mb_strlen($source['label']) <= 8;

        return [
            'short'  => array_values(array_filter($sources, $short)),
            'titles' => array_values(array_filter($sources, static fn (array $source): bool => !$short($source))),
        ];
    }

    /** "1902–1910", "1890", or '' without a time. */
    public static function span(array $head): string
    {
        $time = $head['zeit'] ?? null;
        if (!is_array($time)) {
            return '';
        }

        return $time['von_jahr'] === $time['bis_jahr'] ? (string) $time['von_jahr'] : $time['von_jahr'] . '–' . $time['bis_jahr'];
    }

    /** Whether one of the story's links ("a>b", "a=b") passes the test (a, b, kind). */
    private static function linked(array $head, callable $test): bool
    {
        foreach ($head['kanten'] as $link) {
            $kind = str_contains($link, '>') ? '>' : '=';
            [$a, $b] = explode($kind, $link, 2);
            if ($test($a, $b, $kind)) {
                return true;
            }
        }

        return false;
    }

    /** @return list<array<string,mixed>> */
    private static function places(mixed $value): array
    {
        $places = [];
        foreach (self::listOf($value) as $place) {
            if (!is_array($place) || !is_string($place['ort'] ?? null) || !is_string($place['name'] ?? null)) {
                continue;
            }
            $lat = $place['lat'] ?? null;
            $lon = $place['lon'] ?? null;
            $ok  = (is_int($lat) || is_float($lat)) && (is_int($lon) || is_float($lon)) && $lat >= -90 && $lat <= 90 && $lon >= -180 && $lon <= 180;
            $places[] = [
                'ort'    => $place['ort'],
                'name'   => $place['name'],
                'land'   => self::text($place['land'] ?? null),
                'region' => self::text($place['region'] ?? null),
                'jahr'   => is_int($place['jahr'] ?? null) ? $place['jahr'] : null,
                'text'   => self::text($place['text'] ?? null),
                'lat'    => $ok ? $lat : null,
                'lon'    => $ok ? $lon : null,
            ];
        }

        return $places;
    }

    private static function isKey(mixed $value): bool
    {
        return is_string($value) && preg_match(self::KEY, $value) === 1;
    }

    /**
     * General sources: a title and an address on the web.
     *
     * @return list<array{titel:string,url:string}>
     */
    private static function sources(mixed $value): array
    {
        $sources = [];
        foreach (self::listOf($value) as $source) {
            if (is_array($source) && is_string($source['titel'] ?? null) && $source['titel'] !== '' && is_string($source['url'] ?? null) && preg_match('/^https?:\/\/\S+$/i', $source['url']) === 1) {
                $sources[] = ['titel' => $source['titel'], 'url' => $source['url']];
            }
        }

        return $sources;
    }

    private static function text(mixed $value): string
    {
        return is_string($value) ? $value : '';
    }

    /** @return list<mixed> */
    private static function listOf(mixed $value): array
    {
        return is_array($value) ? array_values($value) : [];
    }

    /** @return list<string> */
    private static function texts(mixed $value): array
    {
        return array_values(array_filter(self::listOf($value), 'is_string'));
    }
}

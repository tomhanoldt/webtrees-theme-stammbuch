<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Closure;
use InvalidArgumentException;
use RuntimeException;

use function in_array;
use function is_string;
use function max;
use function parse_str;
use function pathinfo;
use function preg_match;
use function rawurldecode;
use function str_contains;
use function str_starts_with;
use function strlen;
use function strtolower;
use function substr;
use function trim;

/** An address of the instance that the export does not know what to do with. */
final class UnknownAddress extends RuntimeException
{
}

/**
 * Where an address of the instance leads in an export: every address a page or its data holds
 * becomes a path in the folder, or the export has nothing there (a source's page, the account,
 * whatever writes) and the address goes. An address of the instance that fits neither is an
 * error: a link that silently leads nowhere would be found by a relative, not by a test.
 *
 * All pages of an export lie in one folder (PAGES), so a path is the same from every page, also
 * when it stands in a data file that several pages load: a page is named by its file, everything
 * else by `../<folder>/<file>`.
 *
 * It also remembers what was asked for that has to be put into the folder: the styles, scripts
 * and images of the modules and of webtrees, and the pictures. Plain PHP, tested on its own
 * (tools/tests/AddressesTest.php).
 */
final class Addresses
{
    /** The folder of the pages. */
    public const string PAGES = 'seiten';

    /** A picture asked for no larger than this (pixels, either way) is one for a list or a card: the small version. */
    private const int SMALL = 600;

    /** What webtrees has for a record or for the reader that an export has no page for. */
    private const array NOT_THERE = [
        '/logout', '/login', '/my-account/', '/module/privacy-policy/', '/webmanifest.json', '/browserconfig.xml', '/apple-touch-icon.png',
        '/public/ckeditor',
    ];

    /** The same, inside the tree. */
    private const array NOT_THERE_IN_TREE = [
        'message-compose', 'search-quick', 'dokumente', 'source/', 'media/', 'note/', 'family/', 'repository/', 'submitter/', 'location/',
        // from a person's page: the place in webtrees' list of places, the day in its calendar, an anniversary for one's own calendar
        'place-list', 'calendar', 'anniversary-ics',
    ];

    /** The pages that are one file each: their path inside the tree => the file. */
    private const array PAGE = [
        ''                  => 'index.html',
        'personen'          => 'personen.html',
        'geschichten'       => 'geschichten.html',
        'lexikon'           => 'lexikon.html',
        'aufgaben'          => 'aufgaben.html',
        // tabs of the people's page, with addresses of their own on the site
        'gedenktage'        => 'personen.html#gedenktage',
        'familie-in-zahlen' => 'personen.html#statistik',
    ];

    /** A record's id, a story's key, a task's id, or the placeholder a script puts one in for. */
    private const string ID = '[A-Za-z0-9_.-]+';

    /** @var array<string,array<string,string>> the file in the folder => where the instance has it */
    private array $assets = [];

    /** @var array<string,array{xref:string,fact:string,small:bool}> */
    private array $media = [];

    /** @var array<string,string> the file in the folder => the picture's path among the stories */
    private array $storyPictures = [];

    /**
     * @param string                                                              $base  what every address of the instance starts with
     * @param string                                                              $tree  the tree's name
     * @param Closure(string $xref, string $fact): (array{id:string,type:string}|null) $media what the export writes for a file of a media object
     *        (`$fact`: which of its files, '' for the first): a short id of the file and the type it is written as (webp for a
     *        picture, its own for a document); null when there is no such file in the export
     */
    public function __construct(private readonly string $base, private readonly string $tree, private readonly Closure $media_file)
    {
    }

    /** What every address of the instance starts with. */
    public function base(): string
    {
        return $this->base;
    }

    public function ours(string $address): bool
    {
        return str_starts_with($address, $this->base) && in_array(substr($address, strlen($this->base), 1), ['', '/', '?', '#'], true);
    }

    /**
     * @return string|null the path from a page of the export; null when the export has nothing there
     *
     * @throws UnknownAddress
     */
    public function path(string $address): string|null
    {
        if (!$this->ours($address)) {
            throw new InvalidArgumentException('not an address of the instance: ' . $address);
        }
        if (preg_match('/^([^?#]*)(?:\?([^#]*))?(#.*)?$/', substr($address, strlen($this->base)), $m) !== 1) {
            throw new UnknownAddress($address);
        }
        $path     = rawurldecode($m[1]);
        $asked    = $m[2] ?? '';
        $fragment = $m[3] ?? '';
        parse_str($asked, $query);
        if (str_contains($path, '..')) {
            throw new UnknownAddress($address);
        }

        $in = '/tree/' . $this->tree;
        if ($path === '' || $path === '/') {
            return 'index.html' . $fragment;
        }
        if ($path === $in || str_starts_with($path, $in . '/')) {
            return $this->inTree($address, trim(substr($path, strlen($in)), '/'), $query, $asked, $fragment);
        }
        if (preg_match('~^/module/(_[a-z]+_)/Asset$~', $path, $n) === 1) {
            $file = $query['asset'] ?? '';
            if (!is_string($file) || $file === '' || str_contains($file, '..') || $file[0] === '/') {
                throw new UnknownAddress($address);
            }

            return $this->asset('assets/' . trim($n[1], '_') . '/' . $file, ['module' => $n[1], 'file' => $file]);
        }
        if ($path === '/module/_personen_/Names/' . $this->tree) {
            return '../daten/namen.js';
        }
        foreach (self::NOT_THERE as $start) {
            if (str_starts_with($path, $start)) {
                return null;
            }
        }
        if (str_starts_with($path, '/public/')) {
            return $this->asset('assets/webtrees/' . substr($path, 8), ['public' => substr($path, 8)]);
        }

        throw new UnknownAddress($address);
    }

    /**
     * @param string                 $path  inside the tree, without slashes around it
     * @param array<array-key,mixed> $query
     * @param string                 $asked the query as it stood
     */
    private function inTree(string $address, string $path, array $query, string $asked, string $fragment): string|null
    {
        if (isset(self::PAGE[$path])) {
            // (a tab's own place on the page wins over one that came with the address)
            return str_contains(self::PAGE[$path], '#') ? self::PAGE[$path] : self::PAGE[$path] . ($asked !== '' ? '?' . $asked : '') . $fragment;
        }
        foreach (self::NOT_THERE_IN_TREE as $start) {
            if (str_starts_with($path . '/', str_contains($start, '/') ? $start : $start . '/')) {
                return null;
            }
        }
        $id = self::ID;

        return match (true) {
            preg_match("~^stammbaum/($id)$~", $path, $m) === 1             => 'stammbaum.html?person=' . $m[1] . ($asked !== '' ? '&' . $asked : '') . $fragment,
            preg_match("~^stammbaum-person/($id)$~", $path, $m) === 1      => '../daten/person-' . $m[1] . '.js',
            preg_match("~^individual/($id)(?:/[^/]*)?$~", $path, $m) === 1 => 'person-' . $m[1] . '.html' . $fragment,
            preg_match("~^geschichten/($id)/text$~", $path, $m) === 1      => '../daten/geschichte-' . $m[1] . '.js',
            preg_match("~^geschichten/($id)$~", $path, $m) === 1           => 'geschichte-' . $m[1] . $this->language($query, $address) . '.html' . $fragment,
            preg_match("~^aufgaben/($id)/($id)$~", $path, $m) === 1        => 'aufgabe-' . $m[1] . '-' . $m[2] . '.html' . $fragment,
            $path === 'media-download'                                      => $this->picture($query, false),
            $path === 'media-thumbnail'                                     => $this->picture($query, isset($query['w']) && max((int) $query['w'], (int) ($query['h'] ?? 0)) <= self::SMALL),
            $path === 'geschichten-bild'                                    => $this->storyPicture($query['pfad'] ?? '', $address),
            default                                                         => throw new UnknownAddress($address),
        };
    }

    /**
     * A story in a language other than the one it is shown in by itself is a page of its own.
     *
     * @param array<array-key,mixed> $query
     */
    private function language(array $query, string $address): string
    {
        $language = $query['sprache'] ?? '';
        if ($language === '') {
            return '';
        }
        if (!is_string($language) || preg_match('/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/', $language) !== 1) {
            throw new UnknownAddress($address);
        }

        return '.' . $language;
    }

    /**
     * @param array<string,string> $source
     */
    private function asset(string $file, array $source): string
    {
        $this->assets[$file] = $source;

        return '../' . $file;
    }

    /**
     * A file of a media object: the reduced picture, the small one for lists and cards, or the
     * document as it is (which has no small one).
     *
     * @param array<array-key,mixed> $query
     */
    private function picture(array $query, bool $small): string|null
    {
        $xref = $query['xref'] ?? '';
        $fact = $query['fact_id'] ?? '';
        if (!is_string($xref) || !is_string($fact) || preg_match('/^' . self::ID . '$/', $xref) !== 1) {
            return null;
        }
        $written = ($this->media_file)($xref, $fact);
        if ($written === null || $small && $written['type'] !== 'webp') {
            return null;
        }
        $file = 'bilder/' . $xref . '-' . $written['id'] . ($small ? '.klein' : '') . '.' . $written['type'];
        // (asked for without saying which file, it is the first: what is known about it more exactly stays)
        if (!isset($this->media[$file]) || $this->media[$file]['fact'] === '') {
            $this->media[$file] = ['xref' => $xref, 'fact' => $fact, 'small' => $small];
        }

        return '../' . $file;
    }

    /** A picture of the stories (their folder `bilder/`): reduced like the others, a document as it is. */
    private function storyPicture(mixed $path, string $address): string
    {
        if (!is_string($path) || !str_starts_with($path, 'bilder/') || str_contains($path, '..') || str_contains($path, '\\')) {
            throw new UnknownAddress($address);
        }
        $parts = pathinfo(substr($path, 7));
        $type  = strtolower($parts['extension'] ?? '');
        $file  = 'bilder/geschichten/' . (($parts['dirname'] ?? '.') !== '.' ? $parts['dirname'] . '/' : '') . $parts['filename']
            . '.' . (in_array($type, ['png', 'jpg', 'jpeg', 'gif', 'webp', 'tif', 'tiff'], true) ? 'webp' : $type);
        $this->storyPictures[$file] = $path;

        return '../' . $file;
    }

    /** @return array<string,array<string,string>> the file in the folder => where the instance has it (`module` and `file`, or `public`) */
    public function assets(): array
    {
        return $this->assets;
    }

    /** @return array<string,array{xref:string,fact:string,small:bool}> the file in the folder => which file of which media object, and whether the small version */
    public function media(): array
    {
        return $this->media;
    }

    /** @return array<string,string> the file in the folder => the picture's path among the stories */
    public function storyPictures(): array
    {
        return $this->storyPictures;
    }
}

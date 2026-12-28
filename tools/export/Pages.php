<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Closure;
use Dom\HTMLDocument;
use Fisharebest\Webtrees\Webtrees;
use RuntimeException;

use function array_keys;
use function array_map;
use function array_pop;
use function basename;
use function dirname;
use function explode;
use function file_get_contents;
use function file_put_contents;
use function glob;
use function implode;
use function is_dir;
use function is_file;
use function json_decode;
use function json_encode;
use function max;
use function mkdir;
use function preg_match;
use function preg_match_all;
use function preg_quote;
use function preg_replace;
use function realpath;
use function str_contains;
use function str_ends_with;
use function str_starts_with;
use function strlen;
use function substr;
use function trim;

use const JSON_THROW_ON_ERROR;
use const LIBXML_NOERROR;
use const PREG_OFFSET_CAPTURE;

/**
 * Writes the folder of an export: every page as the instance makes it, made into a page that
 * opens from a folder (Html, Addresses); what a page used to fetch, as a file that hands its
 * content over (modules/stammbuch/resources/js/data.js); and the styles, scripts and images
 * those pages name, with what these name in turn (fonts, the images of a stylesheet).
 *
 * Whatever it writes it reads once more before it lies in the folder: a file that still names
 * the instance, or points at a record that is outside the export, is not written and ends the
 * run. That holds on the family's own data too, where no test knows who is outside.
 *
 * "Points at" means the id where data or an address holds it: a value that is the id and
 * nothing else, a part of a file's name or of a query, a reference of the research (`@I12@`).
 * An id inside a sentence someone wrote ("the same day as Maria (I12)") is that sentence's
 * words and stays, as a name written out there does.
 */
final class Pages
{
    /** What a page of an export does not show: the reader's account, webtrees' own foot lines, what only a server can answer. */
    private const array REMOVE = [
        '.wt-user-menu',
        '.wt-footer',
        'meta[name=csrf]',
        'input[name=_csrf]',
        'meta[name=msapplication-config]',
        // a person's page: passing its address on, the menu of who may edit, the link to a family's page
        // (which an export does not have), and the research tasks among the facts (they have their own page)
        '#wt-shares-modal',
        '[data-bs-target="#wt-shares-modal"]',
        '.wt-page-menu',
        '.wt-fact-record a[href*="/family/"]',
        'tr:has(.wt-fact-icon-_TODO)',
        // a task's page: the questions asked when a task is finished or given up
        '#au-done',
        '#au-fail',
    ];

    /** @var array<string,true> the files written, from the folder */
    private array $written = [];

    private readonly string $leak;


    /**
     * @param string                 $out     the folder
     * @param Closure(string):string $ask     the path of a page of the instance => what the instance answers
     * @param list<string>           $outside the ids of the records the export leaves out
     * @param Closure():string       $foot    the foot of every page, as HTML (asked for when a page has been read: it is written in the page's language)
     * @param Closure():array<string,string> $scripts the export's own scripts: a CSS selector => the HTML put right after that element of a page
     * @param Closure():string       $task    what webtrees calls a research task in the page's language: the head of its rows among a person's notes
     */
    public function __construct(private readonly string $out, private readonly Addresses $addresses, private readonly Closure $ask, array $outside, private readonly Closure $foot, private readonly Closure $scripts, private readonly Closure $task)
    {
        $this->leak = $outside === [] ? '' : '/(?:["=\/@>-]|&quot;)(?:' . implode('|', array_map(static fn (string $id): string => preg_quote($id, '/'), $outside)) . ')(?:["&#@<-]|\.html|\.js)/';
    }

    /**
     * A page of the instance as a page of the export.
     *
     * @return string the page as the instance made it, for whoever needs to read the data it carries
     */
    public function page(string $file, string $path): string
    {
        $html = ($this->ask)($path);
        try {
            $this->write(Addresses::PAGES . '/' . $file, Html::freeze($html, $this->addresses, $this->remove(), ['data-export' => ''], ['footer.wt-footers' => ($this->foot)()], ($this->scripts)()));
        } catch (UnknownAddress $unknown) {
            throw new RuntimeException('the page ' . $path . ' names an address the export does not know: ' . $unknown->getMessage(), 0, $unknown);
        }

        return $html;
    }

    /**
     * What a page does not show. After the fixed list: among a person's notes (webtrees' own section) the
     * note of a research task, which webtrees marks only by the task's name at the head of the row; then the
     * section itself if no note is left in it, and the link that led to it.
     *
     * @return list<string|array{0:string,1:string}>
     */
    private function remove(): array
    {
        return [
            ...self::REMOVE,
            ['tr.wt-level-two-note', ($this->task)()],
            'section#section-notes:not(:has(table.wt-facts-table tr + tr))',
            'body:not(:has(#section-notes)) a[href="#section-notes"]',
        ];
    }

    /** What a page fetched from the instance, as a file that hands it to the page: StammbuchData.give(<the file's name>, <the data>). */
    public function data(string $file, string $path): void
    {
        $json = Html::data(($this->ask)($path), $this->addresses);
        $name = preg_match('~([^/]+)\.js$~', $file, $m) === 1 ? $m[1] : throw new RuntimeException('not a data file: ' . $file);
        $this->write('daten/' . $file, 'StammbuchData.give(' . json_encode($name, JSON_THROW_ON_ERROR) . ', ' . $json . ");\n");
    }

    /** The data a page of the instance carries for its scripts, by the id of its element. */
    public static function carried(string $html, string $id): mixed
    {
        $element = HTMLDocument::createFromString($html, LIBXML_NOERROR, 'UTF-8')->getElementById($id);
        if ($element === null) {
            throw new RuntimeException('the page carries no data named ' . $id);
        }

        return json_decode($element->textContent, false, 512, JSON_THROW_ON_ERROR);
    }

    /**
     * The styles, scripts and images the pages written so far name, copied from the instance, with
     * the files a stylesheet names itself (its fonts and images lie beside it there, and so here).
     */
    public function assets(): void
    {
        foreach ($this->addresses->assets() as $file => $source) {
            $this->copy($file, isset($source['module'])
                ? Webtrees::MODULES_DIR . trim($source['module'], '_') . '/resources/' . $source['file']
                : Webtrees::ROOT_DIR . 'public/' . $source['public']);
        }
        // webtrees' map names its images (a pin, the switch between maps) from its script, not from
        // a stylesheet: they lie beside the styles, and come along with them
        if (isset($this->written['assets/webtrees/css/vendor.min.css'])) {
            foreach (glob(Webtrees::ROOT_DIR . 'public/css/images/*.png') ?: [] as $image) {
                $this->copy('assets/webtrees/css/images/' . basename($image), $image);
            }
        }
    }

    private function copy(string $file, string $from): void
    {
        if (isset($this->written[$file])) {
            return;
        }
        $real = realpath($from);
        // (only what the instance serves: the resources of a module, webtrees' public folder)
        if ($real === false || !is_file($real) || !str_starts_with($real, (string) realpath(Webtrees::MODULES_DIR)) && !str_starts_with($real, (string) realpath(Webtrees::ROOT_DIR . 'public'))) {
            throw new RuntimeException('a page names ' . $file . ', which the instance does not have at ' . $from);
        }
        $content = (string) file_get_contents($real);
        $this->write($file, $content, str_ends_with($file, '.css') || str_ends_with($file, '.js'));
        if (str_ends_with($file, '.css')) {
            preg_match_all('~url\(\s*["\']?([^"\')]+)["\']?\s*\)~', $content, $named);
            foreach ($named[1] as $other) {
                $other = preg_match('~^([^?#]+)~', $other, $m) === 1 ? $m[1] : '';
                if ($other === '' || str_contains($other, ':') || $other[0] === '/' || $other[0] === '#') {
                    continue;
                }
                $target = self::tidy(dirname($file) . '/' . $other);
                if ($target !== null && is_file(dirname($real) . '/' . $other)) {
                    $this->copy($target, dirname($real) . '/' . $other);
                }
            }
        }
    }

    /** A path without `.` and `..` in it; null when it would leave the folder. */
    private static function tidy(string $path): string|null
    {
        $parts = [];
        foreach (explode('/', $path) as $part) {
            if ($part === '..') {
                if ($parts === []) {
                    return null;
                }
                array_pop($parts);
            } elseif ($part !== '.' && $part !== '') {
                $parts[] = $part;
            }
        }

        return implode('/', $parts);
    }

    /**
     * A picture of the instance, reduced (Pictures::reduce()).
     *
     * @throws RuntimeException when it cannot be read as a picture
     */
    public function picture(string $file, string $from, int $width, int $height = 0): void
    {
        if (!is_file($from)) {
            throw new RuntimeException('the file is not there');
        }
        $this->folder($file);
        Pictures::reduce($from, $this->out . '/' . $file, $width, $height);
        $this->written[$file] = true;
    }

    /**
     * A document of the instance (not a picture), as it is.
     *
     * @throws RuntimeException when it is not there
     */
    public function document(string $file, string $from): void
    {
        if (!is_file($from)) {
            throw new RuntimeException('the file is not there');
        }
        $this->write($file, (string) file_get_contents($from), false);
    }

    private function folder(string $file): void
    {
        $folder = dirname($this->out . '/' . $file);
        if (!is_dir($folder) && !mkdir($folder, 0o755, true) && !is_dir($folder)) {
            throw new RuntimeException('cannot make the folder for ' . $file);
        }
    }

    /** A file of the folder that is made here: the page one opens first, and whatever else the export adds. */
    public function add(string $file, string $content): void
    {
        $this->write($file, $content);
    }

    /**
     * @param bool $checked whether to read it for what must not be in an export (text that was made from the family's data, or code)
     */
    private function write(string $file, string $content, bool $checked = true): void
    {
        if ($checked) {
            if (str_contains($content, Instance::HOST)) {
                throw new RuntimeException($file . ' still names the instance');
            }
            if ($this->leak !== '' && !str_starts_with($file, 'assets/') && preg_match($this->leak, $content, $m, PREG_OFFSET_CAPTURE) === 1) {
                $around = (string) preg_replace('/\s+/', ' ', substr($content, max(0, $m[0][1] - 90), 180 + strlen($m[0][0])));
                throw new RuntimeException($file . ' names ' . $m[0][0] . ', a record that is outside the export: … ' . $around . ' …');
            }
        }
        $this->folder($file);
        if (file_put_contents($this->out . '/' . $file, $content) !== strlen($content)) {
            throw new RuntimeException('cannot write ' . $file);
        }
        $this->written[$file] = true;
    }

    /** @return list<string> the files written, from the folder */
    public function written(): array
    {
        return array_keys($this->written);
    }
}

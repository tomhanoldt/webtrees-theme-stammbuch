<?php

declare(strict_types=1);

namespace Buch;

use Aura\Router\Route;
use DateTimeImmutable;
use DateTimeZone;
use Exception;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\CommonMark\XrefExtension;
use Fisharebest\Webtrees\Contracts\UserInterface;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Http\Exceptions\HttpAccessDeniedException;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthLoggedIn;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Module\ModuleTabInterface;
use Fisharebest\Webtrees\Module\ModuleTabTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\LeafletJsService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Fisharebest\Webtrees\Webtrees;
use IntlDateFormatter;
use League\CommonMark\Environment\Environment;
use League\CommonMark\Extension\CommonMark\CommonMarkCoreExtension;
use League\CommonMark\Extension\Footnote\FootnoteExtension;
use League\CommonMark\Extension\Table\TableExtension;
use League\CommonMark\MarkdownConverter;
use League\CommonMark\Util\HtmlFilter;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Stammbaum\ModuleTranslations;
use ZipArchive;

use function file_get_contents;
use function is_dir;
use function json_decode;
use function json_encode;
use function preg_match;
use function preg_match_all;
use function preg_replace_callback;
use function realpath;
use function response;
use function route;
use function rsort;
use function scandir;
use function str_starts_with;
use function strtolower;
use function sys_get_temp_dir;
use function tempnam;
use function unlink;
use function view;

/**
 * Familienbücher: each family member's own book, written by the research
 * repo and loaded with `make buch-import` into data/buecher/<xref>/<version>/
 * (modules/buch/tools/buch.js checks it there). This module only stores and
 * shows them: the member linked to the person reads their book, managers read
 * all; nobody else sees someone else's book (it is a personal book, sharing is
 * not built yet). See docs/operations.md, "Familienbücher".
 */
class BuchModule extends AbstractModule implements ModuleCustomInterface, ModuleMenuInterface, ModuleTabInterface, RequestHandlerInterface
{
    use ModuleCustomTrait, ModuleTranslations {
        ModuleTranslations::customTranslations insteadof ModuleCustomTrait;
    }
    use ModuleMenuTrait;
    use ModuleTabTrait;

    private const string ROUTE_BOOK  = '/tree/{tree}/familienbuch';
    private const string ROUTE_LIST  = '/tree/{tree}/familienbuecher';
    private const string ROUTE_FILE  = '/tree/{tree}/familienbuch-datei';
    private const string ROUTE_ZIP   = '/tree/{tree}/familienbuch-zip';

    private const string XREF    = '/^[A-Za-z0-9_]+$/';
    private const string VERSION = '/^\d{8}-\d{6}$/';
    private const string PICTURE = '/^bilder\/[^\/]+\.(jpe?g|png|gif|webp|pdf)$/';
    private const string CHAPTER = '/^\d{2}[a-z]?-[a-z0-9\x{00e4}\x{00f6}\x{00fc}\x{00df}-]+\.md$/u';

    private const array MIME = [
        'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png',
        'gif' => 'image/gif', 'webp' => 'image/webp', 'pdf' => 'application/pdf',
    ];

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');

        $map = Registry::routeFactory()->routeMap();
        foreach ([self::ROUTE_BOOK, self::ROUTE_LIST, self::ROUTE_FILE, self::ROUTE_ZIP] as $path) {
            $map->get(static::class . $path, $path, $this)->extras(['middleware' => [AuthLoggedIn::class]]);
        }
    }

    public function title(): string
    {
        return I18N::translate('Family book');
    }

    public function description(): string
    {
        return I18N::translate('Each member\'s own family book, made in the research repository and loaded with make buch-import.');
    }

    public function customModuleAuthorName(): string
    {
        return 'Tom Hanoldt';
    }

    public function customModuleVersion(): string
    {
        return '0.1.0';
    }

    public function resourcesFolder(): string
    {
        return __DIR__ . '/resources/';
    }

    /* ---------- who may read which book ---------- */

    private function root(): string
    {
        return Webtrees::DATA_DIR . 'buecher/';
    }

    private function ownXref(Tree $tree, UserInterface $user): string
    {
        return $tree->getUserPreference($user, UserInterface::PREF_TREE_ACCOUNT_XREF);
    }

    private function maySee(Tree $tree, string $xref): bool
    {
        $user = Auth::user();

        return Auth::isManager($tree, $user) || ($xref !== '' && $xref === $this->ownXref($tree, $user));
    }

    /** @return list<string> the versions of a person's book, newest first */
    private function versions(string $xref): array
    {
        if (preg_match(self::XREF, $xref) !== 1 || !is_dir($this->root() . $xref)) {
            return [];
        }
        $out = [];
        foreach (scandir($this->root() . $xref) ?: [] as $entry) {
            if (preg_match(self::VERSION, $entry) === 1 && is_dir($this->root() . $xref . '/' . $entry)) {
                $out[] = $entry;
            }
        }
        rsort($out);

        return $out;
    }

    /** @return array<string,mixed> */
    private function meta(string $xref, string $version): array
    {
        $meta = json_decode((string) @file_get_contents($this->root() . $xref . '/' . $version . '/meta.json'), true);

        return is_array($meta) ? $meta : [];
    }

    /* ---------- menu and person page ---------- */

    public function defaultMenuOrder(): int
    {
        return 8;
    }

    public function getMenu(Tree $tree): Menu|null
    {
        if (!Auth::check()) {
            return null;
        }
        $own  = $this->ownXref($tree, Auth::user());
        $mine = $this->versions($own) !== [] ? new Menu(I18N::translate('My family book'), route(static::class . self::ROUTE_BOOK, ['tree' => $tree->name()]), 'menu-story') : null;

        if (!Auth::isManager($tree)) {
            return $mine;
        }

        return new Menu(I18N::translate('Family books'), '#', 'menu-story', [], array_filter([
            $mine,
            new Menu(I18N::translate('All family books'), route(static::class . self::ROUTE_LIST, ['tree' => $tree->name()]), 'menu-story-all'),
        ]));
    }

    public function tabTitle(): string
    {
        return I18N::translate('Family book');
    }

    public function defaultTabOrder(): int
    {
        return 1;
    }

    public function hasTabContent(Individual $individual): bool
    {
        return $this->maySee($individual->tree(), $individual->xref()) && $this->versions($individual->xref()) !== [];
    }

    public function isGrayedOut(Individual $individual): bool
    {
        return false;
    }

    public function canLoadAjax(): bool
    {
        return false;
    }

    public function getTabContent(Individual $individual): string
    {
        $versions = $this->versions($individual->xref());
        $meta     = $this->meta($individual->xref(), $versions[0]);

        return view($this->name() . '::tab', [
            'url'   => route(static::class . self::ROUTE_BOOK, ['tree' => $individual->tree()->name(), 'person' => $individual->xref()]),
            'titel' => (string) ($meta['titel'] ?? I18N::translate('Family book')),
            'datum' => self::madeOn((string) ($meta['erzeugt_am'] ?? '')),
            'count' => count($versions),
        ]);
    }

    /**
     * When a book was made, for people: "21. Dezember 2026, 16:47" in the
     * user's language and time zone (meta.json has an ISO time in UTC).
     */
    public static function madeOn(string $iso): string
    {
        try {
            $zone = new DateTimeZone(Auth::user()->getPreference(UserInterface::PREF_TIME_ZONE, 'UTC') ?: 'UTC');
            $time = (new DateTimeImmutable($iso))->setTimezone($zone);
        } catch (Exception) {
            return $iso;
        }
        $format = new IntlDateFormatter(I18N::locale()->code(), IntlDateFormatter::LONG, IntlDateFormatter::SHORT, $zone);

        return (string) $format->format($time);
    }

    /* ---------- pages ---------- */

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree  = Validator::attributes($request)->tree();
        $route = $request->getAttribute('route');

        return match ($route instanceof Route ? $route->name : '') {
            static::class . self::ROUTE_LIST => $this->listPage($tree),
            static::class . self::ROUTE_FILE => $this->file($request, $tree),
            static::class . self::ROUTE_ZIP  => $this->zip($request, $tree),
            default                          => $this->bookPage($request, $tree),
        };
    }

    /** The person (default: the member's own) and version a request asks for, checked. */
    private function pick(ServerRequestInterface $request, Tree $tree): array
    {
        $xref    = Validator::queryParams($request)->string('person', $this->ownXref($tree, Auth::user()));
        $version = Validator::queryParams($request)->string('fassung', '');
        if ($xref !== '' && !$this->maySee($tree, $xref)) {
            throw new HttpAccessDeniedException(I18N::translate('This family book belongs to someone else.'));
        }
        $versions = $this->versions($xref);
        if ($version === '') {
            $version = $versions[0] ?? '';
        } elseif (!in_array($version, $versions, true)) {
            throw new HttpNotFoundException(I18N::translate('This version does not exist.'));
        }

        return [$xref, $version, $versions];
    }

    private function bookPage(ServerRequestInterface $request, Tree $tree): ResponseInterface
    {
        [$xref, $version, $versions] = $this->pick($request, $tree);
        $person = $xref !== '' ? Registry::individualFactory()->make($xref, $tree) : null;

        $chapters = [];
        if ($version !== '') {
            $dir = $this->root() . $xref . '/' . $version . '/';
            foreach (scandir($dir) ?: [] as $file) {
                // 00-personenkreis.md is the research repo's working list, not part of the book
                if (preg_match(self::CHAPTER, $file) === 1 && !str_starts_with($file, '00')) {
                    $chapters[] = ['file' => $file, 'html' => $this->chapter($tree, $xref, $version, (string) file_get_contents($dir . $file), count($chapters) + 1)];
                }
            }
        }

        $geojson = $version !== '' ? json_decode((string) @file_get_contents($this->root() . $xref . '/' . $version . '/orte.geojson')) : null;

        return $this->viewResponse($this->name() . '::page', [
            'title'    => $person instanceof Individual ? I18N::translate('Family book: %s', strip_tags($person->fullName())) : I18N::translate('My family book'),
            'tree'     => $tree,
            'xref'     => $xref,
            'own'      => $xref === $this->ownXref($tree, Auth::user()),
            'version'  => $version,
            'versions' => array_map(fn (string $v): array => ['fassung' => $v, 'url' => route(static::class . self::ROUTE_BOOK, ['tree' => $tree->name(), 'person' => $xref, 'fassung' => $v])], $versions),
            'meta'     => $version !== '' ? $this->meta($xref, $version) : [],
            'chapters' => $chapters,
            'zip'      => $version !== '' ? route(static::class . self::ROUTE_ZIP, ['tree' => $tree->name(), 'person' => $xref, 'fassung' => $version]) : '',
            'data'     => json_encode([
                'refs'    => $this->refs($tree),
                'geojson' => $geojson,
                'leaflet' => $geojson !== null ? Registry::container()->get(LeafletJsService::class)->config() : null,
                'i18n'    => $this->scriptTranslations(),
                'lang'    => I18N::languageTag(),
            ], JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            'css'      => $this->assetUrl('css/buch.css'),
            'js'       => [$this->assetUrl('js/buch-core.js'), $this->assetUrl('js/buch.js')],
            'listUrl'  => Auth::isManager($tree) ? route(static::class . self::ROUTE_LIST, ['tree' => $tree->name()]) : '',
        ]);
    }

    /**
     * One chapter as HTML. CommonMark as webtrees ships it, configured for
     * prose: line breaks inside a paragraph are spaces (the chapters are
     * hard-wrapped; webtrees' own renderer would turn them into <br>),
     * footnotes ([^g4]) become numbered notes at the end of the chapter, with
     * ids per chapter so they do not collide on the page; @I..@ and @S..@ link
     * to their records (webtrees' XrefExtension); raw HTML is escaped.
     * Pictures in bilder/ are served by this module.
     */
    private function chapter(Tree $tree, string $xref, string $version, string $markdown, int $number): string
    {
        $markdown = preg_replace_callback(
            '/\]\(\s*<?(bilder\/[^)\s>]+)>?/',
            fn (array $m): string => '](' . route(static::class . self::ROUTE_FILE, ['tree' => $tree->name(), 'person' => $xref, 'fassung' => $version, 'pfad' => $m[1]]),
            $markdown
        ) ?? $markdown;

        $environment = new Environment([
            'html_input'         => HtmlFilter::ESCAPE,
            'allow_unsafe_links' => false,
            'footnote'           => [
                'ref_id_prefix'      => 'k' . $number . '-fnref-',
                'footnote_id_prefix' => 'k' . $number . '-fn-',
                'container_add_hr'   => false,
            ],
            'table'              => ['wrap' => ['enabled' => true, 'tag' => 'div', 'attributes' => ['class' => 'table-responsive']]],
        ]);
        $environment->addExtension(new CommonMarkCoreExtension());
        $environment->addExtension(new TableExtension());
        $environment->addExtension(new FootnoteExtension());
        $environment->addExtension(new XrefExtension($tree));

        return (new MarkdownConverter($environment))->convert($markdown)->getContent();
    }

    /** @return array<string,string> REFN of a shared note (K23, METHODIK) => its URL */
    private function refs(Tree $tree): array
    {
        $refs = [];
        $rows = DB::table('other')
            ->where('o_file', '=', $tree->id())
            ->where('o_type', '=', 'NOTE')
            ->where('o_gedcom', 'LIKE', '%1 REFN %')
            ->get(['o_id', 'o_gedcom']);
        foreach ($rows as $row) {
            $note = Registry::noteFactory()->make((string) $row->o_id, $tree);
            if ($note !== null && $note->canShow() && preg_match_all('/\n1 REFN (\S+)/', (string) $row->o_gedcom, $m) > 0) {
                foreach ($m[1] as $refn) {
                    $refs[$refn] = $note->url();
                }
            }
        }

        return $refs;
    }

    private function listPage(Tree $tree): ResponseInterface
    {
        if (!Auth::isManager($tree)) {
            throw new HttpAccessDeniedException(I18N::translate('Only managers see the list of all family books.'));
        }
        $books = [];
        foreach (scandir($this->root()) ?: [] as $xref) {
            $versions = $this->versions($xref);
            if ($versions === []) {
                continue;
            }
            $person  = Registry::individualFactory()->make($xref, $tree);
            $meta    = $this->meta($xref, $versions[0]);
            $books[] = [
                'name'    => $person instanceof Individual ? strip_tags($person->fullName()) : $xref,
                'xref'    => $xref,
                'count'   => count($versions),
                'latest'  => $versions[0],
                'datum'   => self::madeOn((string) ($meta['erzeugt_am'] ?? '')),
                'stand'   => (string) ($meta['stand'] ?? ''),
                'url'     => route(static::class . self::ROUTE_BOOK, ['tree' => $tree->name(), 'person' => $xref]),
            ];
        }

        return $this->viewResponse($this->name() . '::list', [
            'title' => I18N::translate('All family books'),
            'tree'  => $tree,
            'books' => $books,
            'css'   => $this->assetUrl('css/buch.css'),
        ]);
    }

    /** A picture of a book, only from its bilder/ folder. */
    private function file(ServerRequestInterface $request, Tree $tree): ResponseInterface
    {
        [$xref, $version] = $this->pick($request, $tree);
        $path = Validator::queryParams($request)->string('pfad', '');
        $dir  = realpath($this->root() . $xref . '/' . $version);
        $file = realpath($this->root() . $xref . '/' . $version . '/' . $path);
        if ($version === '' || preg_match(self::PICTURE, $path, $m) !== 1 || $dir === false || $file === false || !str_starts_with($file, $dir . '/')) {
            throw new HttpNotFoundException(I18N::translate('This picture does not exist.'));
        }

        return response((string) file_get_contents($file), 200, [
            'content-type'           => self::MIME[strtolower($m[1])],
            'cache-control'          => 'private, max-age=86400',
            'x-content-type-options' => 'nosniff',
        ]);
    }

    /** The whole version as a ZIP file. */
    private function zip(ServerRequestInterface $request, Tree $tree): ResponseInterface
    {
        [$xref, $version] = $this->pick($request, $tree);
        if ($version === '') {
            throw new HttpNotFoundException(I18N::translate('Your book has not been made yet.'));
        }
        $dir = $this->root() . $xref . '/' . $version;
        $tmp = tempnam(sys_get_temp_dir(), 'buch');
        $zip = new ZipArchive();
        $zip->open($tmp, ZipArchive::OVERWRITE);
        $files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS));
        foreach ($files as $file) {
            if ($file->isFile() && !$file->isLink()) {
                $zip->addFile($file->getPathname(), 'familienbuch-' . $xref . '-' . $version . '/' . substr($file->getPathname(), strlen($dir) + 1));
            }
        }
        $zip->close();
        $content = (string) file_get_contents($tmp);
        unlink($tmp);

        return response($content, 200, [
            'content-type'        => 'application/zip',
            'content-disposition' => 'attachment; filename="familienbuch-' . $xref . '-' . $version . '.zip"',
        ]);
    }
}

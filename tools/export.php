<?php

/**
 * The static export (docs/specs/static-export.md): the app for one person as a folder that opens
 * without a server. Run inside the container by `make export`:
 *
 *   php /opt/familienbuch/export.php <tree> <xref of the person>  >  the folder, as a tar stream
 *
 * It reads the pages as the app's own handlers make them, as a member of the family who is
 * linked to that person and who is made up for the run (export/Member.php), with everyone
 * left out whom that person cannot reach over family links (export/Scope.php, export/Limit.php,
 * Stammbaum\Export). It leaves the database as it was: no session handler and no housekeeping
 * are part of the way a page takes here, and what a page writes while it is made is rolled back
 * (export/Instance.php). The folder is built in a temporary place of this run and handed over
 * on the standard output as a tar stream; what it says goes to the standard error.
 */

declare(strict_types=1);

use Familienbuch\Export\Addresses;
use Familienbuch\Export\Instance;
use Familienbuch\Export\Limit;
use Familienbuch\Export\Member;
use Familienbuch\Export\Pages;
use Familienbuch\Export\Scope;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Http\Dispatcher;
use Fisharebest\Webtrees\Http\Middleware\BaseUrl;
use Fisharebest\Webtrees\Http\Middleware\BootModules;
use Fisharebest\Webtrees\Http\Middleware\LoadRoutes;
use Fisharebest\Webtrees\Http\Middleware\ReadConfigIni;
use Fisharebest\Webtrees\Http\Middleware\RegisterGedcomTags;
use Fisharebest\Webtrees\Http\Middleware\Router;
use Fisharebest\Webtrees\Http\Middleware\UseDatabase;
use Fisharebest\Webtrees\Http\Middleware\UseLanguage;
use Fisharebest\Webtrees\Http\Middleware\UseTheme;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\TreeService;
use Fisharebest\Webtrees\Webtrees;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestFactoryInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Stammbaum\Export;

require '/var/www/webtrees/vendor/autoload.php';
require __DIR__ . '/export/Scope.php';
require __DIR__ . '/export/Instance.php';
require __DIR__ . '/export/Limit.php';
require __DIR__ . '/export/Member.php';
require __DIR__ . '/export/Addresses.php';
require __DIR__ . '/export/Html.php';
require __DIR__ . '/export/Pages.php';
// (the module itself loads it too, later, when webtrees boots its modules: the scope is needed before)
require_once Webtrees::MODULES_DIR . 'stammbaum/Export.php';

/** The versions of webtrees the made-up member was tried with (`make export-test`): it relies on how webtrees works inside. */
const TRIED_WITH = ['2.2.6'];

$say = static function (string $line): void {
    fwrite(STDERR, $line . "\n");
};

// The standard output carries the folder: nothing else may be written to it. Whatever is
// printed on the way (a warning of PHP, a stray echo) is caught and ends the run.
ob_start();
set_error_handler(static function (int $level, string $message, string $file, int $line): bool {
    if ((error_reporting() & $level) === 0) {
        return false;
    }
    throw new ErrorException($message, 0, $level, $file, $line);
});

$fail = static function (string $why) use ($say): never {
    $noise = (string) ob_get_clean();
    $say('ERROR: ' . $why);
    if ($noise !== '') {
        $say($noise);
    }
    exit(1);
};

[, $name, $xref] = $argv + [1 => '', 2 => ''];
if ($name === '' || $xref === '') {
    $fail('usage: export.php <tree> <xref of the person>');
}

// the folder of this run, removed again whatever happens
$out = sys_get_temp_dir() . '/stammbuch-export-' . bin2hex(random_bytes(6));
if (!mkdir($out, 0o700)) {
    $fail("cannot make $out");
}
register_shutdown_function(static function () use ($out): void {
    $all = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($out, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($all as $entry) {
        $entry->isDir() ? rmdir($entry->getPathname()) : unlink($entry->getPathname());
    }
    rmdir($out);
});

try {
    Webtrees::new()->bootstrap();
    if (!in_array(Webtrees::VERSION, TRIED_WITH, true)) {
        throw new RuntimeException('this is webtrees ' . Webtrees::VERSION . ', and the export was tried with ' . implode(', ', TRIED_WITH)
            . ': run `make export-test` with this version, and when it passes add the version to TRIED_WITH in tools/export.php');
    }

    $ask = static fn (array $way, string $path): ResponseInterface => Dispatcher::dispatch(
        $way,
        Registry::container()->get(ServerRequestFactoryInterface::class)->createServerRequest('GET', Instance::BASE . $path, ['REMOTE_ADDR' => '127.0.0.1']),
    );

    // First: the database, and who the export leaves out. Everything after this sees only the others.
    $ask([ReadConfigIni::class, UseDatabase::class, new class ($name, $xref, $say) implements MiddlewareInterface {
        public function __construct(private readonly string $name, private readonly string $xref, private readonly Closure $say)
        {
        }

        public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
        {
            $tree = DB::table('gedcom')->where('gedcom_name', '=', $this->name)->value('gedcom_id');
            if ($tree === null) {
                throw new RuntimeException('there is no tree "' . $this->name . '"');
            }
            $people   = DB::table('individuals')->where('i_file', '=', $tree)->pluck('i_id')->map(strval(...))->all();
            $families = DB::table('families')->where('f_file', '=', $tree)->pluck('f_id')->map(strval(...))->all();
            if (!in_array($this->xref, $people, true)) {
                throw new RuntimeException('there is no person ' . $this->xref . ' in the tree "' . $this->name . '"');
            }
            // who belongs to which family, from both ends of the link
            $links = [
                ...DB::table('link')->where('l_file', '=', $tree)->whereIn('l_type', ['FAMS', 'FAMC'])->get(['l_from', 'l_to'])
                    ->map(static fn (object $row): array => [(string) $row->l_from, (string) $row->l_to])->all(),
                ...DB::table('link')->where('l_file', '=', $tree)->whereIn('l_type', ['HUSB', 'WIFE', 'CHIL'])->get(['l_from', 'l_to'])
                    ->map(static fn (object $row): array => [(string) $row->l_to, (string) $row->l_from])->all(),
            ];
            $outside = Scope::outside($this->xref, $links, $people, $families);
            Export::leavingOut($outside);
            Limit::install();
            $in = count(Scope::reachable($this->xref, $links));
            ($this->say)('The export is for ' . $this->xref . ': ' . $in . ' of ' . count($people) . ' people, ' . (count($people) - $in) . ' are not connected to them and are left out.');

            return response('');
        }
    }], '/');

    // The way of a page: what a page needs to be made.
    $way = [
        ReadConfigIni::class,
        new Instance(),
        BaseUrl::class,
        new Member($name, $xref),
        UseLanguage::class,
        UseTheme::class,
        LoadRoutes::class,
        RegisterGedcomTags::class,
        BootModules::class,
        Router::class,
    ];

    /** What the instance answers at a path, as the made-up member gets it. Anything but an answer in full is an error: an export has no half pages. */
    $page = static function (string $path) use ($way, $ask): string {
        $response = $ask($way, $path);
        if ($response->getStatusCode() !== 200) {
            throw new RuntimeException($path . ' answered ' . $response->getStatusCode() . ' ' . $response->getHeaderLine('location'));
        }

        return (string) $response->getBody();
    };

    // (no picture yet: a page shows none)
    $addresses = new Addresses(Instance::BASE, $name, static fn (string $media, string $fact): array|null => null);
    $pages     = new Pages($out, $addresses, $page, Export::left());
    $tree      = '/tree/' . rawurlencode($name);

    // The pages everyone has.
    $pages->page('index.html', $tree);
    $map     = Pages::carried($pages->page('stammbaum.html', $tree . '/stammbaum/' . rawurlencode($xref)), 'lupe-data');
    $pages->page('personen.html', $tree . '/personen');
    $stories = Pages::carried($pages->page('geschichten.html', $tree . '/geschichten'), 'gs-data')->stories;
    $pages->page('lexikon.html', $tree . '/lexikon');
    $tasks   = Pages::carried($pages->page('aufgaben.html', $tree . '/aufgaben'), 'au-data')->tasks;

    // A story has a page, in each language it has, and its text for the sheet beside the tree.
    foreach ($stories as $story) {
        $at = $tree . '/geschichten/' . rawurlencode($story->schluessel);
        $pages->page('geschichte-' . $story->schluessel . '.html', $at);
        foreach (count($story->sprachen ?? []) > 1 ? $story->sprachen : [] as $language) {
            $pages->page('geschichte-' . $story->schluessel . '.' . $language . '.html', $at . '?sprache=' . rawurlencode($language));
        }
    }
    foreach ($map->stories ?? [] as $story) {
        $pages->data('geschichte-' . $story->schluessel . '.js', $tree . '/geschichten/' . rawurlencode($story->schluessel) . '/text');
    }

    // A task has a page.
    foreach ($tasks as $task) {
        $pages->page('aufgabe-' . $task->record . '-' . $task->id . '.html', $tree . '/aufgaben/' . rawurlencode($task->record) . '/' . rawurlencode($task->id));
    }

    // What the tree fetches about one person, and the names for the search in the header.
    foreach ($map->people as $person) {
        if (!$person->private) {
            $pages->data('person-' . $person->id . '.js', $tree . '/stammbaum-person/' . rawurlencode($person->id));
        }
    }
    $pages->data('namen.js', '/module/_personen_/Names/' . rawurlencode($name));

    $pages->assets();

    // What one double-clicks: it leads to the Start page.
    $title = htmlspecialchars((string) Registry::container()->get(TreeService::class)->all()->get($name)?->title());
    $pages->add('index.html', '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        . '<meta http-equiv="refresh" content="0; url=' . Addresses::PAGES . '/index.html"><title>' . $title . '</title></head>'
        . '<body><p><a href="' . Addresses::PAGES . '/index.html">' . $title . "</a></p></body></html>\n");

    $say(count($pages->written()) . ' files written.');
} catch (Throwable $error) {
    $fail($error->getMessage() . "\n" . $error->getTraceAsString());
}

if (ob_get_length() > 0) {
    $fail('something was printed while the pages were read, the export is not handed over:');
}
ob_end_clean();

// hand the folder over
passthru('tar -c -C ' . escapeshellarg($out) . ' .', $status);
exit($status);

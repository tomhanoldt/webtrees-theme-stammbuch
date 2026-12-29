<?php

/**
 * The static export (docs/specs/static-export.md): the app for one person as a folder that opens
 * without a server. Run inside the container by `make export`:
 *
 *   php /opt/familienbuch/export.php <tree> <xref of the person> [--width=1024] [--width-evidence=1600] [--zip=<name>] [--password] [--contact=<address>] [--language=<tag>] [--scope=all|kin] [--title=<text>] [--made=<yyyy-mm-dd>] [--version=<commit>]  >  a tar stream
 *
 * (the two widths: how wide a picture is at most, in pixels; one that serves as evidence keeps more, see export/Pictures.php.
 * --zip: the export also as one file, a zip that holds it as a folder of that name; --password: the zip locked with a password
 * that is drawn here and handed over in a file of its own, never said: export/Package.php. --contact: the address a
 * reader writes to, to hand a task in or to ask: the pages offer it as links that open the reader's mail program.
 * --language: the language the export is read in, one that webtrees has switched on; without it the language the
 * instance shows to someone who has chosen none. --title: what the pages call the tree (the instance's own title is in
 * one language, and an export may be read in another). --made and --version: the day and the commit of the app, which
 * `make export` puts into the folder's name and which the foot of every page and the GEDCOM's head repeat.)
 *
 * The stream holds `folder/` (the export), and with --zip `folder.zip`, with --password `folder-passwort.txt`.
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
use Familienbuch\Export\Fresh;
use Familienbuch\Export\Order;
use Familienbuch\Export\GedcomPart;
use Familienbuch\Export\Instance;
use Familienbuch\Export\Limit;
use Familienbuch\Export\Member;
use Familienbuch\Export\Package;
use Familienbuch\Export\Pages;
use Familienbuch\Export\Pictures;
use Familienbuch\Export\Scope;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\GedcomRecord;
use Fisharebest\Webtrees\Http\Dispatcher;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\MediaFile;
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
use Fisharebest\Webtrees\Services\GedcomExportService;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Services\TreeService;
use Fisharebest\Webtrees\Site;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Webtrees;
use Illuminate\Database\QueryException;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestFactoryInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Stammbaum\Export;

require '/var/www/webtrees/vendor/autoload.php';
require __DIR__ . '/export/Scope.php';
require __DIR__ . '/export/Instance.php';
require __DIR__ . '/export/Fresh.php';
require __DIR__ . '/export/Order.php';
require __DIR__ . '/export/GedcomPart.php';
require __DIR__ . '/export/Limit.php';
require __DIR__ . '/export/Member.php';
require __DIR__ . '/export/Addresses.php';
require __DIR__ . '/export/Html.php';
require __DIR__ . '/export/Pages.php';
require __DIR__ . '/export/Pictures.php';
require __DIR__ . '/export/Package.php';
// (the module itself loads it too, later, when webtrees boots its modules: the scope is needed before)
require_once Webtrees::MODULES_DIR . 'stammbaum/Export.php';

/** Where the app and the research method it shows come from: named at the foot of every page. */
const APP       = 'https://github.com/tomhanoldt/webtrees-theme-stammbuch';
const FRAMEWORK = 'https://github.com/tomhanoldt/stammbuch-research-framework';

/** How often a page is asked for while somebody else is writing to the database, and how many seconds lie between two tries. */
const BUSY_ATTEMPTS = 8;
const BUSY_WAIT     = 3;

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
$widths = ['width' => 1024, 'width-evidence' => 1600];
$zip    = null;  // the name of the folder inside the zip, when one is asked for
$locked = false; // whether the zip gets a password
$contact = '';   // the address a reader of the export writes to
$language = '';  // the language the pages are read in; '' for the one the instance shows by itself
$title = '';     // what the pages call the tree; '' for the title the instance gives it
$made = date('Y-m-d'); // the day the export is made, as whoever runs it counts the days
$version = '';   // the commit of the app that makes it; '' when that is not known
$scope = 'all';  // who is in it: 'all' (everyone the person is connected to) or 'kin' (their relatives: one branch)
$only = null;    // for the export's check of itself: only these pages and data files, in the opposite order, and nothing else
$stale = false;  // for the export's own test: leave what webtrees keeps between two pages (Fresh.php), so that the check has something to find
foreach (array_slice($argv, 3) as $option) {
    if (preg_match('/^--(width|width-evidence)=(\d{3,4})$/', $option, $m) === 1) {
        $widths[$m[1]] = (int) $m[2];
    } elseif (preg_match('/^--zip=(.+)$/', $option, $m) === 1) {
        $zip = $m[1];
    } elseif ($option === '--password') {
        $locked = true;
    } elseif (preg_match('/^--contact=(.+)$/', $option, $m) === 1 && filter_var($m[1], FILTER_VALIDATE_EMAIL) !== false) {
        $contact = $m[1];
    } elseif (preg_match('/^--language=([a-z]{2,3}(?:-[A-Za-z]{2,8})*)$/', $option, $m) === 1) {
        $language = $m[1];
    } elseif (preg_match('/^--title=(.*\S.*)$/u', $option, $m) === 1) {
        $title = trim($m[1]);
    } elseif (preg_match('/^--made=(\d{4}-\d{2}-\d{2})$/', $option, $m) === 1) {
        $made = $m[1];
    } elseif (preg_match('/^--version=([A-Za-z0-9._-]{1,60})$/', $option, $m) === 1) {
        $version = $m[1];
    } elseif (preg_match('/^--scope=(all|kin)$/', $option, $m) === 1) {
        $scope = $m[1];
    } elseif (preg_match('/^--only=([A-Za-z0-9_.,-]+)$/', $option, $m) === 1) {
        $only = explode(',', $m[1]);
    } elseif ($option === '--stale') {
        $stale = true;
    } else {
        $fail('not an option of the export: ' . $option . ' (--width=<pixels>, --width-evidence=<pixels>, --zip=<name>, --password, --scope=all|kin, --contact=<an e-mail address>, --language=<a language of webtrees, as de or es>, --title=<the family\'s name on the pages>)');
    }
}
if ($name === '' || $xref === '' || $name[0] === '-' || $xref[0] === '-') {
    $fail('usage: export.php <tree> <xref of the person> [--width=<pixels>] [--width-evidence=<pixels>] [--zip=<name>] [--password] [--contact=<address>] [--language=<tag>] [--scope=all|kin] [--title=<text>]');
}
if ($only !== null) {
    // (a second making of some pages says nothing by itself: what it has to say is an error)
    $say = static function (string $line): void {
    };
}
if ($locked && $zip === null) {
    $fail('--password locks the zip: it needs --zip=<name>');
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

    // What the export is made from, as one word: the records of the tree and the stories' own files. An
    // export reads for minutes, and an import in that time replaces both: pages read before it and pages
    // read after it would not show one family. Asked at the start and at the end; if the two differ,
    // nothing is handed over. (What visitors write meanwhile, a session, a count, is none of it.)
    $state = static function () use ($name): string {
        $tree = DB::table('gedcom')->where('gedcom_name', '=', $name)->value('gedcom_id');
        $hash = hash_init('xxh128');
        foreach ([['individuals', 'i_file', 'i_id', 'i_gedcom'], ['families', 'f_file', 'f_id', 'f_gedcom'], ['sources', 's_file', 's_id', 's_gedcom'], ['media', 'm_file', 'm_id', 'm_gedcom'], ['other', 'o_file', 'o_id', 'o_gedcom']] as [$table, $file, $id, $gedcom]) {
            foreach (DB::table($table)->where($file, '=', $tree)->orderBy($id)->cursor() as $row) {
                hash_update($hash, $row->$id . "\0" . $row->$gedcom . "\0");
            }
        }
        foreach (['geschichten.json', 'epochen.json', 'lexikon.json'] as $file) {
            $at = Webtrees::DATA_DIR . 'geschichten/' . $file;
            hash_update($hash, $file . "\0" . (is_file($at) ? hash_file('xxh128', $at) : '') . "\0");
        }

        return hash_final($hash);
    };
    $before = null;
    // (taken as the first thing once there is a database: before anything of the export is read)
    $mark = static function () use (&$before, $state): void {
        $before = $state();
    };

    // First: the database, and who the export leaves out. Everything after this sees only the others.
    Export::writeTo($contact);
    $ask([ReadConfigIni::class, UseDatabase::class, new class ($name, $xref, $say, $mark, $scope) implements MiddlewareInterface {
        public function __construct(private readonly string $name, private readonly string $xref, private readonly Closure $say, private readonly Closure $mark, private readonly string $scope)
        {
        }

        public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
        {
            ($this->mark)();
            $tree = DB::table('gedcom')->where('gedcom_name', '=', $this->name)->value('gedcom_id');
            if ($tree === null) {
                throw new RuntimeException('there is no tree "' . $this->name . '"');
            }
            $records  = DB::table('individuals')->where('i_file', '=', $tree)->pluck('i_gedcom', 'i_id');
            $people   = $records->keys()->map(strval(...))->all();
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
            // webtrees signs the address of a picture with a key it makes, and stores, when the first
            // picture is asked for. An instance that has shown none yet would store it now, with a line
            // in its log that names the reader, who is in no table. The addresses of this run are thrown
            // away with it: it gets a key of its own, in memory.
            if (Site::getPreference('glide-key') === '') {
                Site::$preferences['glide-key'] = bin2hex(random_bytes(32));
            }
            // Who is in: everyone the person is connected to, or (--scope=kin) one branch: their relatives by
            // blood with the partner of each. A partner's own parents and brothers and sisters are then outside.
            if ($this->scope === 'kin') {
                $typed   = Scope::linksOf($records->all());
                $kin     = Scope::kin($this->xref, $typed['children'], $typed['partners']);
                $in      = [...$kin['blood'], ...$kin['partners']];
                $outside = Scope::left($in, Scope::families($kin['blood'], $links), $people, $families);
            } else {
                $in      = Scope::reachable($this->xref, $links);
                $outside = Scope::outside($this->xref, $links, $people, $families);
            }
            // (who is left out keeps a name for the texts that name them, and nothing else)
            $names = [];
            foreach ($outside as $id) {
                if ($records->has($id)) {
                    $names[$id] = Scope::name((string) $records->get($id));
                }
            }
            Export::leavingOut($outside, $names);
            Limit::install();
            $in = count($in);
            ($this->say)($this->scope === 'kin'
                ? 'The export is for ' . $this->xref . ' and their relatives (their ancestors, everyone who descends from those, and the partners of all of them): ' . $in . ' of ' . count($people) . ' people, ' . (count($people) - $in) . ' are left out.'
                : 'The export is for ' . $this->xref . ': ' . $in . ' of ' . count($people) . ' people, ' . (count($people) - $in) . ' are not connected to them and are left out.');

            return response('');
        }
    }], '/');

    // The way of a page: what a page needs to be made.
    $way = [
        ReadConfigIni::class,
        // (each page begins as a request begins: Fresh.php; --stale leaves that out, for the test of the check below)
        ...($stale ? [] : [new Fresh()]),
        new Instance(),
        BaseUrl::class,
        new Member($name, $xref, $language, $title),
        UseLanguage::class,
        UseTheme::class,
        LoadRoutes::class,
        RegisterGedcomTags::class,
        BootModules::class,
        Router::class,
    ];

    /** What the instance answers at a path, as the made-up member gets it. Anything but an answer in full is an error: an export has no half pages. */
    $page = static function (string $path) use ($way, $ask, $say): string {
        // On a server that is in use somebody else may be writing at this moment (an import, a
        // reader's visit), and the little a page writes while it is made (and that is rolled back)
        // finds the database locked. That passes: the page is asked for again, a few times.
        for ($attempt = 1; ; $attempt++) {
            try {
                $response = $ask($way, $path);
                break;
            } catch (QueryException $busy) {
                if ($attempt === BUSY_ATTEMPTS || !str_contains($busy->getMessage(), 'database is locked')) {
                    throw $busy;
                }
                $say('The database is in use by someone else; waiting to read ' . $path . ' again (' . $attempt . ').');
                sleep(BUSY_WAIT);
            }
        }
        if ($response->getStatusCode() !== 200) {
            throw new RuntimeException($path . ' answered ' . $response->getStatusCode() . ' ' . $response->getHeaderLine('location'));
        }

        return (string) $response->getBody();
    };

    // A file of a media object as the made-up member may see it, and as the export can hold it:
    // one that lies with the instance (a video elsewhere is only an address). `$fact`: which file, '' for the first.
    // (the tree is asked for when the first page has been read: before that webtrees knows no reader, and would remember that there is no tree for nobody)
    $family = static fn (): Tree => Registry::container()->get(TreeService::class)->all()->get($name) ?? throw new RuntimeException('there is no tree "' . $name . '"');
    $fileOf = static function (string $media, string $fact) use ($family): MediaFile|null {
        $object = Registry::mediaFactory()->make($media, $family());
        foreach ($object instanceof Media && $object->canShow() ? $object->mediaFiles() : [] as $file) {
            if (($fact === '' || $file->factId() === $fact) && !$file->isExternal() && $file->fileExists()) {
                return $file;
            }
        }

        return null;
    };
    $addresses = new Addresses(Instance::BASE, $name, static function (string $media, string $fact) use ($fileOf): array|null {
        $file = $fileOf($media, $fact);
        $type = $file === null ? '' : ($file->isImage() ? 'webp' : strtolower(pathinfo($file->filename(), PATHINFO_EXTENSION)));

        return preg_match('/^[a-z0-9]{1,8}$/', $type) === 1 ? ['id' => substr($file->factId(), 0, 8), 'type' => $type] : null;
    });
    // The foot of every page: for whom and when, the GEDCOM, where the app and the method come from.
    $foot = static function () use ($family, $xref, $made, $version): string {
        static $html = null;

        return $html ??= view('_stammbuch_::export-foot', [
            'person'    => trim(strip_tags((string) Registry::individualFactory()->make($xref, $family())?->fullName())),
            'date'      => Registry::timestampFactory()->fromString($made, 'Y-m-d')->isoFormat('LL'),
            'version'   => $version,
            'gedcom'    => '../familie.ged',
            'app'       => APP,
            'framework' => FRAMEWORK,
            'contact'   => Export::contact(),
            'family'    => $family()->title(),
        ]);
    };
    // The outline map: every map of a page gets a plain one under its tiles, for a reader without a
    // connection (the theme's outline.js, which says more). It hooks into webtrees' own script, so
    // it stands right after it; its data is a file of the export like every other.
    $scripts = static function (): array {
        static $after = null;
        $theme = Registry::container()->get(ModuleService::class)->findByName('_stammbuch_') ?? throw new RuntimeException('the theme is not there');

        return $after ??= ['script[src*="js/webtrees.min.js"]' => '<script src="' . e($theme->assetUrl('js/outline.js')) . '" data-outline="../daten/outline.js"></script>'];
    };
    // (the name webtrees gives a research task, in the language of the pages: asked once a page has been read)
    $taskName = static fn (): string => trim(strip_tags(Registry::elementFactory()->make('INDI:_TODO')->label()));
    $pages     = new Pages($out . '/folder', $addresses, $page, Export::left(), $foot, $scripts, $taskName);
    $tree      = '/tree/' . rawurlencode($name);

    // The pages everyone has.
    $pages->page('index.html', $tree);
    if ($language !== '' && I18N::languageTag() !== $language) {
        throw new RuntimeException('the pages come in "' . I18N::languageTag() . '", not in "' . $language . '": webtrees has no language of that tag switched on (Control panel, Languages)');
    }
    $map     = Pages::carried($pages->page('stammbaum.html', $tree . '/stammbaum/' . rawurlencode($xref)), 'lupe-data');
    $pages->page('personen.html', $tree . '/personen');
    $stories = Pages::carried($pages->page('geschichten.html', $tree . '/geschichten'), 'gs-data')->stories;
    $pages->page('lexikon.html', $tree . '/lexikon');
    $tasks   = Pages::carried($pages->page('aufgaben.html', $tree . '/aufgaben'), 'au-data')->tasks;

    // The pages and data files there are one of per story, task and person: [how it is made, its file, where the instance answers it].
    // A story has a page, in each language it has, and its text for the sheet beside the tree.
    $jobs = ['story' => [], 'task' => [], 'person' => []];
    foreach ($stories as $story) {
        $at = $tree . '/geschichten/' . rawurlencode($story->schluessel);
        $jobs['story'][] = ['page', 'geschichte-' . $story->schluessel . '.html', $at];
        // (its own name: $language and $version are the export's)
        foreach (count($story->sprachen ?? []) > 1 ? $story->sprachen : [] as $told) {
            $jobs['story'][] = ['page', 'geschichte-' . $story->schluessel . '.' . $told . '.html', $at . '?sprache=' . rawurlencode($told)];
        }
    }
    foreach ($map->stories ?? [] as $story) {
        $jobs['story'][] = ['data', 'geschichte-' . $story->schluessel . '.js', $tree . '/geschichten/' . rawurlencode($story->schluessel) . '/text'];
    }
    // A task has a page.
    foreach ($tasks as $task) {
        $jobs['task'][] = ['page', 'aufgabe-' . $task->record . '-' . $task->id . '.html', $tree . '/aufgaben/' . rawurlencode($task->record) . '/' . rawurlencode($task->id)];
    }
    // What the tree fetches about one person, and that person's own page: webtrees' page of them, as the theme shows it.
    foreach ($map->people as $person) {
        if (!$person->private) {
            $jobs['person'][] = ['data', 'person-' . $person->id . '.js', $tree . '/stammbaum-person/' . rawurlencode($person->id)];
            // (webtrees answers only at the address it gives the page itself, with the name in it)
            $jobs['person'][] = ['page', 'person-' . $person->id . '.html', substr($person->url, strlen(Instance::BASE))];
        }
    }
    $all  = [...$jobs['story'], ...$jobs['task'], ...$jobs['person']];
    $make = static function (array $jobs) use ($pages): void {
        foreach ($jobs as [$how, $file, $path]) {
            $how === 'data' ? $pages->data($file, $path) : $pages->page($file, $path);
        }
    };

    // Asked for a second making of some of them (--only, by the check below): those, in the opposite
    // order, and nothing else of an export. What is handed over is only compared.
    if ($only !== null) {
        $make(array_reverse(array_values(array_filter($all, static fn (array $job): bool => in_array($job[1], $only, true)))));
        if (ob_get_length() > 0) {
            throw new RuntimeException('something was printed while the pages were read a second time');
        }
        ob_end_clean();
        passthru('tar -c -C ' . escapeshellarg($out) . ' .', $status);
        exit($status);
    }
    $make($all);

    // The check of itself: a sample of what was just made is made once more, by another process and in
    // the opposite order (Order.php says why). A page that comes out differently depends on what was made
    // before it; then something is kept between pages that Fresh.php does not know of, and nothing is handed over.
    $files  = static fn (array $jobs, string $how): array => array_values(array_map(static fn (array $job): string => $job[1], array_filter($jobs, static fn (array $job): bool => $job[0] === $how)));
    $sample = [
        ...Order::sample($files($jobs['person'], 'page'), 8),
        ...Order::sample($files($jobs['person'], 'data'), 8),
        ...Order::sample($files($jobs['story'], 'page'), 3),
        ...Order::sample($files($jobs['story'], 'data'), 2),
        ...Order::sample($files($jobs['task'], 'page'), 3),
    ];
    if ($sample !== []) {
        $again   = $out . '/again';
        $options = array_values(array_filter(array_slice($argv, 3), static fn (string $option): bool => !str_starts_with($option, '--zip=') && $option !== '--password'));
        mkdir($again, 0o700);
        $second = proc_open([PHP_BINARY, __FILE__, $name, $xref, ...$options, '--only=' . implode(',', $sample)], [0 => ['file', '/dev/null', 'r'], 1 => ['file', $again . '.tar', 'w'], 2 => STDERR], $pipes);
        if ($second === false || proc_close($second) !== 0) {
            throw new RuntimeException('the pages could not be made a second time to compare them');
        }
        exec('tar -x -C ' . escapeshellarg($again) . ' -f ' . escapeshellarg($again . '.tar') . ' 2>&1', $said, $status);
        if ($status !== 0) {
            throw new RuntimeException('the pages made a second time could not be read: ' . implode(' ', $said));
        }
        foreach ($sample as $file) {
            $at    = (str_ends_with($file, '.js') ? 'daten/' : Addresses::PAGES . '/') . $file;
            $parts = Order::parts(Order::settled((string) file_get_contents($out . '/folder/' . $at)), Order::settled(is_file($again . '/folder/' . $at) ? (string) file_get_contents($again . '/folder/' . $at) : ''));
            if ($parts !== null) {
                throw new RuntimeException($at . ' comes out differently when it is made in another order, from byte ' . $parts['at'] . ': something is kept from one page to the next'
                    . ' (tools/export/Fresh.php), and other pages of this export may show what belongs to another. Nothing is handed over.'
                    . "\n  as made first:  … " . preg_replace('/\s+/', ' ', $parts['first']) . " …\n  as made again:  … " . preg_replace('/\s+/', ' ', $parts['second']) . ' …');
            }
        }
        // (the second making is not part of the export)
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($again, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST) as $entry) {
            $entry->isDir() ? rmdir($entry->getPathname()) : unlink($entry->getPathname());
        }
        rmdir($again);
        unlink($again . '.tar');
        $say('Checked: ' . count($sample) . ' of its pages and data files, made a second time in another order, come out the same.');
    }

    $pages->data('namen.js', '/module/_personen_/Names/' . rawurlencode($name));
    // (Natural Earth, public domain: the file says where it is from)
    $outline = json_decode((string) file_get_contents(Webtrees::MODULES_DIR . 'stammbuch/resources/map/outline.json'), false, 512, JSON_THROW_ON_ERROR);
    $pages->add('daten/outline.js', 'StammbuchData.give("outline", ' . json_encode($outline, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . ");\n");

    // The pictures the pages named: each once, reduced. One that serves as evidence (it hangs at a
    // source, or under a citation at someone of the export) keeps more of its width; so does a
    // picture of a story, which may be either and cannot be told apart.
    $evidence = [];
    foreach (DB::table('sources')->where('s_file', '=', $family()->id())->pluck('s_gedcom') as $record) {
        $evidence += array_fill_keys(Pictures::named((string) $record), true);
    }
    foreach ([DB::table('individuals')->where('i_file', '=', $family()->id())->pluck('i_gedcom', 'i_id'), DB::table('families')->where('f_file', '=', $family()->id())->pluck('f_gedcom', 'f_id')] as $records) {
        foreach ($records as $id => $record) {
            if (!Export::outside((string) $id)) {
                $evidence += array_fill_keys(Pictures::cited((string) $record), true);
            }
        }
    }
    $media   = Webtrees::DATA_DIR . $family()->getPreference('MEDIA_DIRECTORY', 'media/');
    $missing = [];
    foreach ($addresses->media() as $file => $which) {
        $from = $media . $fileOf($which['xref'], $which['fact'])?->filename();
        try {
            match (true) {
                !str_ends_with($file, '.webp') => $pages->document($file, $from),
                $which['small']                => $pages->picture($file, $from, Pictures::SMALL, Pictures::SMALL),
                default                        => $pages->picture($file, $from, isset($evidence[$which['xref']]) ? $widths['width-evidence'] : $widths['width']),
            };
        } catch (RuntimeException $unreadable) {
            $missing[] = $which['xref'] . ': ' . $unreadable->getMessage();
        }
    }
    foreach ($addresses->storyPictures() as $file => $path) {
        try {
            str_ends_with($file, '.webp')
                ? $pages->picture($file, Webtrees::DATA_DIR . 'geschichten/' . $path, $widths['width-evidence'])
                : $pages->document($file, Webtrees::DATA_DIR . 'geschichten/' . $path);
        } catch (RuntimeException $unreadable) {
            $missing[] = $path . ': ' . $unreadable->getMessage();
        }
    }
    if ($missing !== []) {
        $say(count($missing) . ' pictures could not be read and are missing in the export:');
        array_map($say, $missing);
    }

    // The GEDCOM of the export: its people and families, and the sources, notes, media objects and
    // archives these name, each as the made-up member may see it; without what points at a record
    // that is not in the file, without the names of accounts, and with the pictures as the export
    // holds them.
    $reduced = [];
    foreach ($addresses->media() as $file => $which) {
        if (!$which['small']) {
            $reduced[$which['xref']][$which['fact'] !== '' ? $which['fact'] : (string) $fileOf($which['xref'], '')?->factId()] = $file;
        }
    }
    $records = [];
    $waiting = [...array_map(static fn (object $person): string => $person->id, $map->people), ...array_map(static fn (object $union): string => $union->id, $map->families)];
    for ($i = 0; $i < count($waiting); $i++) {
        $id     = $waiting[$i];
        $record = Registry::gedcomRecordFactory()->make($id, $family());
        if (isset($records[$id]) || !$record instanceof GedcomRecord || !$record->canShow()) {
            continue;
        }
        // (Limit::record(): whatever kind of record it is, its text does not name someone outside by their id)
        $gedcom = GedcomPart::anonymous(Limit::record($record->privatizeGedcom(Auth::PRIV_USER)));
        if ($record instanceof Media) {
            $gedcom = GedcomPart::files($gedcom, array_map(static fn (MediaFile $file): string|null => $reduced[$id][$file->factId()] ?? null, $record->mediaFiles()->values()->all()));
        }
        $records[$id] = $gedcom;
        array_push($waiting, ...GedcomPart::pointers($gedcom));
    }
    $wrap    = Registry::container()->get(GedcomExportService::class);
    $records = array_map(static fn (string $gedcom): string => $wrap->wrapLongLines(GedcomPart::within($gedcom, static fn (string $id): bool => !isset($records[$id])), 255), array_values($records));
    if (GedcomPart::dangling($records) !== []) {
        throw new RuntimeException('the GEDCOM of the export points at records it does not hold: ' . implode(', ', GedcomPart::dangling($records)));
    }
    $pages->add('familie.ged', GedcomPart::file(
        $family()->title(),
        trim(strip_tags((string) Registry::individualFactory()->make($xref, $family())?->fullName())),
        strtoupper(date('j M Y', (int) strtotime($made))),
        $version,
        $records,
    ));

    $pages->assets();

    // What one double-clicks: it leads to the Start page.
    $title = htmlspecialchars($family()->title());
    $pages->add('index.html', '<!DOCTYPE html><html lang="' . htmlspecialchars(I18N::languageTag()) . '"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        . '<meta http-equiv="refresh" content="0; url=' . Addresses::PAGES . '/index.html"><title>' . $title . '</title></head>'
        . '<body><p><a href="' . Addresses::PAGES . '/index.html">' . $title . "</a></p></body></html>\n");

    $size = array_sum(array_map(static fn (string $file): int => (int) filesize($out . '/folder/' . $file), $pages->written()));
    $say(sprintf(
        'It holds %d people, %d stories, %d tasks and %d pictures: %d files, %.0f MB.',
        count($map->people),
        count($stories),
        count($tasks),
        count(array_filter($addresses->media(), static fn (array $which): bool => !$which['small'])) + count($addresses->storyPictures()) - count($missing),
        count($pages->written()),
        $size / 1e6,
    ));

    if ($state() !== $before) {
        throw new RuntimeException('the tree or the stories changed while the export ran (an import?): its pages would not show one state, so nothing is handed over. Run it again.');
    }

    // The export as one file to pass on, locked when asked for. The password is drawn here and
    // written to a file of its own: it is never said, not here and not by whoever runs this.
    if ($zip !== null) {
        $password = $locked ? Package::password() : null;
        Package::zip($out . '/folder', $out . '/folder.zip', $zip, $password);
        if ($password !== null) {
            file_put_contents($out . '/folder-passwort.txt', $password . "\n");
            chmod($out . '/folder-passwort.txt', 0o600);
        }
        $say(sprintf('The zip: %.0f MB%s.', filesize($out . '/folder.zip') / 1e6, $locked ? ', locked' : ''));
    }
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

<?php

/**
 * Sets an instance up for this app: makes the tree if it is missing and sets what
 * docs/operations.md lists under "Settings made by make configure" (login required, theme, modules, home
 * page, ...). What is wanted is plain data in Configuration.php; this file reads the instance,
 * compares, and makes the changes, each one a small step that says what it did. Safe to repeat.
 * It creates no accounts and touches no passwords. Run inside the container by `make configure`:
 *
 *   php /opt/familienbuch/configure.php <tree> [--check] [--title=<title>] [--language=<tag>]
 *
 * --check only reports what differs and writes nothing: exit 0 when nothing differs, 1 when
 * something does. Without it, exit 0 when the instance is as wanted afterwards. 2: cannot run.
 */

declare(strict_types=1);

use Familienbuch\Configuration;
use Fisharebest\Localization\Locale;
use Fisharebest\Webtrees\Cli\Console;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\HomePageService;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Services\TreeService;
use Fisharebest\Webtrees\Services\UserService;
use Fisharebest\Webtrees\Session;
use Fisharebest\Webtrees\Site;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Webtrees;
use Illuminate\Support\Collection;

require '/var/www/webtrees/vendor/autoload.php';
require __DIR__ . '/Configuration.php';

$stop = static function (string $message): never {
    fwrite(STDERR, $message . "\n");
    exit(2);
};

$name     = '';
$check    = false;
$title    = null;
$language = Configuration::DEFAULT_LANGUAGE;

foreach (array_slice($argv, 1) as $argument) {
    if ($argument === '--check') {
        $check = true;
    } elseif (str_starts_with($argument, '--title=')) {
        $title = substr($argument, 8) === '' ? null : substr($argument, 8);
    } elseif (str_starts_with($argument, '--language=')) {
        $language = substr($argument, 11) === '' ? Configuration::DEFAULT_LANGUAGE : substr($argument, 11);
    } elseif ($name === '' && !str_starts_with($argument, '--')) {
        $name = $argument;
    } else {
        $stop('Usage: configure.php <tree> [--check] [--title=<title>] [--language=<tag>]');
    }
}
if ($name === '') {
    $stop('Usage: configure.php <tree> [--check] [--title=<title>] [--language=<tag>]');
}

Webtrees::new()->bootstrap();
(new Console())->bootstrap(); // database and site settings, as webtrees' own CLI does

// webtrees builds a locale from the site's default language on every request: only one it knows.
try {
    $language = Locale::create($language)->languageTag();
} catch (DomainException) {
    $stop('LANGUAGE=' . $language . ' is no language webtrees knows (for example de, en-US, fr).');
}

$desired = Configuration::desired($language, $title);

/** The tree's row and object, read anew each time: null while the tree does not exist. */
$tree = static function () use ($name): Tree|null {
    $row = DB::table('gedcom')->where('gedcom_name', '=', $name)->first();

    return $row === null ? null : Tree::fromDB($row);
};

/** What the instance has, in the shape of Configuration::desired(). Reads only. */
$read = static function () use ($tree, $desired): array {
    $t      = $tree();
    $blocks = [];
    foreach (array_keys($desired['blocks']) as $location) {
        $blocks[$location] = $t === null ? [] : DB::table('block')
            ->where('gedcom_id', '=', $t->id())
            ->where('location', '=', $location)
            ->orderBy('block_order')
            ->orderBy('block_id')
            ->pluck('module_name')
            ->all();
    }

    // settings as webtrees works with them: its own default where nothing is stored
    Site::$preferences = []; // from the database each time, not from what this process remembers
    $site_settings     = [];
    foreach (array_keys($desired['site_settings']) as $setting) {
        $site_settings[$setting] = Site::getPreference($setting);
    }
    $tree_settings = [];
    foreach ($t === null ? [] : array_keys($desired['tree_settings']) as $setting) {
        $tree_settings[$setting] = $t->getPreference($setting);
    }

    return [
        'tree'          => $t === null ? null : ['title' => $t->title(), 'private' => $t->private() ? '1' : '0'],
        'site_settings' => $site_settings,
        'tree_settings' => $tree_settings,
        'restrictions'  => $t === null ? 0 : DB::table('default_resn')->where('gedcom_id', '=', $t->id())->count(),
        'modules'       => DB::table('module')->pluck('status', 'module_name')->all(),
        'blocks'        => $blocks,
    ];
};

/** One change of Configuration::changes(), made the way webtrees' own pages make it. */
$make = static function (array $change) use ($name, $tree): void {
    switch ($change['kind']) {
        case 'tree-create':
            // as the control panel does: settings and restrictions from webtrees' defaults, one placeholder person
            Registry::container()->get(TreeService::class)->create($name, $change['title']);
            break;
        case 'tree-title':
            DB::table('gedcom')->where('gedcom_id', '=', $tree()->id())->update(['title' => $change['to']]);
            break;
        case 'tree-private':
            // webtrees 2.2.6 keeps this in the tree's row; Tree::setPreference('REQUIRE_AUTHENTICATION')
            // is deprecated and would change every tree
            DB::table('gedcom')->where('gedcom_id', '=', $tree()->id())->update(['private' => (int) $change['to']]);
            break;
        case 'site-setting':
            Site::setPreference($change['name'], $change['to']);
            break;
        case 'tree-setting':
            $tree()->setPreference($change['name'], $change['to']);
            break;
        case 'restrictions':
            DB::table('default_resn')->where('gedcom_id', '=', $tree()->id())->delete();
            break;
        case 'module':
            // webtrees has no API for this; its control panel runs the same update
            DB::table('module')->where('module_name', '=', $change['name'])->update(['status' => $change['to']]);
            break;
        case 'blocks':
            // rows that are already right are kept (with their settings), the others go
            $id   = $tree()->id();
            $kept = [];
            foreach (DB::table('block')->where('gedcom_id', '=', $id)->orderBy('block_order')->orderBy('block_id')->get() as $row) {
                $kept[$row->location][$row->module_name][] = (int) $row->block_id;
            }
            $ids = [];
            foreach ($change['to'] as $location => $modules) {
                $ids[$location] = [];
                foreach ($modules as $module) {
                    $ids[$location][] = isset($kept[$location][$module]) && $kept[$location][$module] !== []
                        ? array_shift($kept[$location][$module])
                        : $module;
                }
            }
            Registry::container()->get(HomePageService::class)->updateTreeBlocks($id, new Collection($ids['main']), new Collection($ids['side']));
            break;
        default:
            throw new LogicException('Unknown kind of change: ' . $change['kind']);
    }
};

$list = static function (string $heading, array $items): void {
    if ($items !== []) {
        echo $heading, "\n";
        foreach ($items as $item) {
            echo '  - ', Configuration::describe($item), "\n";
        }
    }
};

$next = static function () use ($name): void {
    echo "\nNext, by hand (docs/operations.md):\n",
        "  1. Load the family's data from the research folder: make tree-import GED=<file> MEDIA=<dir> (section \"A fresh instance\").\n",
        "  2. Link the administrator's account to their own person: user-tree-setting <login> $name gedcomid <XREF> (section \"Accounts\").\n",
        "  3. Create the family's accounts, one per member; the owner sets every password (section \"Accounts\").\n";
};

try {
    if ($check && DB::driverName() === DB::SQLITE) {
        DB::exec('PRAGMA query_only = ON'); // the database itself refuses every write from here on
    }
    $actual = $read();
} catch (Throwable $exception) {
    $stop('Cannot read the database: is webtrees set up (make up, then wait until it answers)? ' . $exception->getMessage());
}

if ($check) {
    $result = Configuration::changes($desired, $actual);
    echo 'Checking the tree "', $name, '" (nothing is written).', "\n";
    $list('Differs from what the app needs (make configure would change it):', $result['changes']);
    $list('To look at:', $result['notes']);
    echo $result['changes'] === [] ? "Nothing to change.\n" : count($result['changes']) . " to change.\n";
    $next();
    exit($result['changes'] === [] ? 0 : 1);
}

$admin = Registry::container()->get(UserService::class)->administrators()->first();
if ($admin === null) {
    $stop('No administrator account: start the instance first (make up, with WT_USER and WT_PASS in .env).');
}
Session::put('wt_user', $admin->id()); // the in-process session only; changes are logged under this account

// webtrees notes every module it finds in wt_module on first sight; only then can one be switched.
Registry::container()->get(ModuleService::class)->all(true);

echo 'Configuring the tree "', $name, '".', "\n";
$done = [];
$step = static function (array $change) use ($make, &$done): void {
    $done[] = $change;
    $make($change);
    echo '  - ', Configuration::describe($change), "\n";
};

try {
    $steps = Configuration::changes($desired, $read())['changes'];
    // The tree first: what it needs after that is read from the tree webtrees made.
    if ($steps !== [] && $steps[0]['kind'] === 'tree-create') {
        $step($steps[0]);
        $steps = Configuration::changes($desired, $read())['changes'];
    }
    foreach ($steps as $change) {
        $step($change);
    }
} catch (Throwable $exception) {
    fwrite(STDERR, ($done === [] ? 'Failed' : 'Failed at: ' . Configuration::describe($done[count($done) - 1])) . "\n" . $exception->getMessage() . "\n"
        . "The steps listed above are done. Running it again continues from here.\n");
    exit(1);
}

$left = Configuration::changes($desired, $read());
$list('To look at:', $left['notes']);
if ($left['changes'] !== []) {
    $list('Still not as wanted after the changes:', $left['changes']);
    exit(1);
}
echo $done === [] ? "Nothing to change.\n" : count($done) . " changed; the instance is now as the app needs it.\n";
$next();

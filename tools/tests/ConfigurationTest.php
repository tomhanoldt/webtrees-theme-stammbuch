<?php

declare(strict_types=1);

// What `make configure` wants and how it compares with what an instance has. Plain PHP, no
// server, run by `make test`. Invented data only.

require __DIR__ . '/../Configuration.php';

use Familienbuch\Configuration;

$failed = 0;
$tests  = 0;
function check(string $name, callable $body): void
{
    global $failed, $tests;
    $tests++;
    try {
        $body();
        echo "✔ $name\n";
    } catch (Throwable $e) {
        $failed++;
        echo "✖ $name\n  " . $e->getMessage() . "\n";
    }
}
function same(mixed $expected, mixed $actual): void
{
    if ($expected !== $actual) {
        throw new AssertionError("expected: " . var_export($expected, true) . "\nactual:   " . var_export($actual, true));
    }
}

/** An instance that is exactly as wanted. */
function configured(string $language = 'de', string $title = 'Family Example'): array
{
    $desired = Configuration::desired($language);

    return [
        'tree'          => ['title' => $title, 'private' => '1'],
        'site_settings' => $desired['site_settings'],
        'tree_settings' => $desired['tree_settings'],
        'restrictions'  => 0,
        // an instance knows more modules than the ones named here
        'modules'       => $desired['modules'] + ['media' => 'enabled', 'language-de' => 'enabled', 'sitemap' => 'disabled'],
        'blocks'        => $desired['blocks'],
    ];
}

/** An instance right after webtrees' own setup: no tree, webtrees' defaults, every module registered. */
function fresh(): array
{
    $modules = array_fill_keys(Configuration::MODULES_ENABLED, 'enabled') + array_fill_keys(Configuration::MODULES_DISABLED, 'enabled');
    $modules['esri-maps'] = 'disabled';

    return [
        'tree'          => null,
        'site_settings' => ['THEME_DIR' => 'webtrees', 'USE_REGISTRATION_MODULE' => '1', 'CUSTOM_GEDCOM_L_TAGS' => '', 'LANGUAGE' => 'en-US'],
        'tree_settings' => [],
        'restrictions'  => 0,
        'modules'       => $modules,
        'blocks'        => ['main' => [], 'side' => []],
    ];
}

/** What the applying code does for each change, on plain data: to test that the changes lead to the wanted state. */
function applied(array $actual, array $changes): array
{
    foreach ($changes as $change) {
        switch ($change['kind']) {
            case 'tree-create':
                // webtrees gives a new tree its own defaults
                $actual['tree']          = ['title' => $change['title'], 'private' => '0'];
                $actual['tree_settings'] = ['HIDE_LIVE_PEOPLE' => '1'];
                $actual['restrictions']  = 5;
                break;
            case 'tree-title':
                $actual['tree']['title'] = $change['to'];
                break;
            case 'tree-private':
                $actual['tree']['private'] = $change['to'];
                break;
            case 'site-setting':
                $actual['site_settings'][$change['name']] = $change['to'];
                break;
            case 'tree-setting':
                $actual['tree_settings'][$change['name']] = $change['to'];
                break;
            case 'restrictions':
                $actual['restrictions'] = 0;
                break;
            case 'module':
                $actual['modules'][$change['name']] = $change['to'];
                break;
            case 'blocks':
                $actual['blocks'] = $change['to'];
                break;
            default:
                throw new AssertionError('unknown kind of change: ' . $change['kind']);
        }
    }

    return $actual;
}

function kinds(array $changes): array
{
    return array_values(array_unique(array_column($changes, 'kind')));
}

check('the wanted state: what the docs list, the language and the title filled in', function (): void {
    $desired = Configuration::desired();
    same(['title' => null, 'private' => '1'], $desired['tree']);
    same(['THEME_DIR' => '_stammbuch_', 'USE_REGISTRATION_MODULE' => '0', 'CUSTOM_GEDCOM_L_TAGS' => '1', 'LANGUAGE' => 'de'], $desired['site_settings']);
    same(['HIDE_LIVE_PEOPLE' => '0'], $desired['tree_settings']);
    same(0, $desired['restrictions']);
    same(['main' => ['_zahlen_'], 'side' => []], $desired['blocks']);
    same('enabled', $desired['modules']['esri-maps']);
    same('enabled', $desired['modules']['_stammbuch_']);
    same('disabled', $desired['modules']['openstreetmap']);
    same('disabled', $desired['modules']['todo']);

    $other = Configuration::desired('en-US', 'Family Example');
    same('en-US', $other['site_settings']['LANGUAGE']);
    same('Family Example', $other['tree']['title']);
});

check('the lists are sound: no module twice or on both sides, every block and the theme belong to an enabled module', function (): void {
    $all = array_merge(Configuration::MODULES_ENABLED, Configuration::MODULES_DISABLED);
    same([], array_values(array_diff_key($all, array_unique($all))));
    same(count($all), count(Configuration::desired()['modules']));
    same(['main', 'side'], array_keys(Configuration::BLOCKS)); // webtrees' two columns
    foreach (Configuration::BLOCKS as $blocks) {
        same([], array_values(array_diff($blocks, Configuration::MODULES_ENABLED)));
    }
    same(true, in_array(Configuration::SITE_SETTINGS['THEME_DIR'], Configuration::MODULES_ENABLED, true));
});

check('every module of this repo is switched on', function (): void {
    $folders = glob(__DIR__ . '/../../modules/*', GLOB_ONLYDIR);
    same(true, count($folders) > 0);
    $own = array_map(static fn (string $folder): string => '_' . basename($folder) . '_', $folders);
    same([], array_values(array_diff($own, Configuration::MODULES_ENABLED)));
});

check('nothing to change when the instance is as wanted', function (): void {
    same(['changes' => [], 'notes' => []], Configuration::changes(Configuration::desired(), configured()));
});

check('the title is only compared when one is given', function (): void {
    same([], Configuration::changes(Configuration::desired('de', null), configured('de', 'Family Example'))['changes']);
    same([], Configuration::changes(Configuration::desired('de', 'Family Example'), configured('de', 'Family Example'))['changes']);
    same(
        [['kind' => 'tree-title', 'from' => 'Family Example', 'to' => 'The Examples']],
        Configuration::changes(Configuration::desired('de', 'The Examples'), configured('de', 'Family Example'))['changes']
    );
});

check('each difference is one change, and only the differences', function (): void {
    $actual                                  = configured();
    $actual['tree']['private']               = '0';
    $actual['site_settings']['THEME_DIR']    = 'webtrees';
    $actual['tree_settings']                 = []; // not set: read as missing
    $actual['restrictions']                  = 5;
    $actual['modules']['esri-maps']          = 'disabled';
    $actual['modules']['fan_chart']          = 'enabled';
    $actual['blocks']                        = ['main' => ['gedcom_stats', '_zahlen_'], 'side' => ['logged_in']];

    same([
        ['kind' => 'tree-private', 'from' => '0', 'to' => '1'],
        ['kind' => 'site-setting', 'name' => 'THEME_DIR', 'from' => 'webtrees', 'to' => '_stammbuch_'],
        ['kind' => 'tree-setting', 'name' => 'HIDE_LIVE_PEOPLE', 'from' => null, 'to' => '0'],
        ['kind' => 'restrictions', 'from' => 5],
        ['kind' => 'module', 'name' => 'esri-maps', 'from' => 'disabled', 'to' => 'enabled'],
        ['kind' => 'module', 'name' => 'fan_chart', 'from' => 'enabled', 'to' => 'disabled'],
        ['kind' => 'blocks', 'from' => ['main' => ['gedcom_stats', '_zahlen_'], 'side' => ['logged_in']], 'to' => ['main' => ['_zahlen_'], 'side' => []]],
    ], Configuration::changes(Configuration::desired(), $actual)['changes']);
});

check('the order of the blocks counts', function (): void {
    $desired           = Configuration::desired();
    $desired['blocks'] = ['main' => ['_zahlen_', '_aufgaben_'], 'side' => []];
    $actual            = configured();
    $actual['blocks']  = ['main' => ['_aufgaben_', '_zahlen_'], 'side' => []];
    same(['blocks'], kinds(Configuration::changes($desired, $actual)['changes']));
});

check('a fresh instance: the tree is made first, then everything is set', function (): void {
    $changes = Configuration::changes(Configuration::desired(), fresh())['changes'];
    same(['kind' => 'tree-create', 'title' => 'Familie'], $changes[0]);
    same(['tree-create', 'tree-private', 'site-setting', 'tree-setting', 'restrictions', 'module', 'blocks'], kinds($changes));
    // what a new tree gets from webtrees is not known before it exists
    same(['kind' => 'tree-private', 'from' => null, 'to' => '1'], $changes[1]);
    same(4, count(array_filter($changes, static fn (array $c): bool => $c['kind'] === 'site-setting')));
    same(count(Configuration::MODULES_DISABLED) + 1, count(array_filter($changes, static fn (array $c): bool => $c['kind'] === 'module')));
    same(['kind' => 'blocks', 'from' => ['main' => [], 'side' => []], 'to' => ['main' => ['_zahlen_'], 'side' => []]], $changes[count($changes) - 1]);

    same('The Examples', Configuration::changes(Configuration::desired('de', 'The Examples'), fresh())['changes'][0]['title']);
});

check('repeating changes nothing: after the changes are made there are none left', function (): void {
    foreach ([Configuration::desired(), Configuration::desired('en-US', 'The Examples')] as $desired) {
        // the tree first; what it then needs is read again, as the applying code does
        $first  = Configuration::changes($desired, fresh())['changes'];
        $actual = applied(fresh(), [$first[0]]);
        $actual = applied($actual, Configuration::changes($desired, $actual)['changes']);
        same(['changes' => [], 'notes' => []], Configuration::changes($desired, $actual));
    }

    $actual                         = configured();
    $actual['modules']['fan_chart'] = 'enabled';
    $actual['blocks']['side']       = ['logged_in'];
    $desired                        = Configuration::desired();
    same(['changes' => [], 'notes' => []], Configuration::changes($desired, applied($actual, Configuration::changes($desired, $actual)['changes'])));
});

check('a module this webtrees does not have is reported, not changed and not an error', function (): void {
    $actual = configured();
    unset($actual['modules']['fab'], $actual['modules']['_geschichten_']);
    same([
        'changes' => [],
        'notes'   => [
            ['kind' => 'module-missing', 'name' => '_geschichten_', 'wanted' => 'enabled'],
            ['kind' => 'module-missing', 'name' => 'fab', 'wanted' => 'disabled'],
        ],
    ], Configuration::changes(Configuration::desired(), $actual));
});

check('the home page is left as it is while the module of a block is missing', function (): void {
    $actual           = configured();
    $actual['blocks'] = ['main' => ['gedcom_stats'], 'side' => []];
    unset($actual['modules']['_zahlen_']);
    same([
        'changes' => [],
        'notes'   => [
            ['kind' => 'module-missing', 'name' => '_zahlen_', 'wanted' => 'enabled'],
            ['kind' => 'blocks-skipped', 'modules' => ['_zahlen_']],
        ],
    ], Configuration::changes(Configuration::desired(), $actual));
});

check('every change and note reads as one line that names what it is about', function (): void {
    $actual = fresh();
    unset($actual['modules']['fab'], $actual['modules']['_zahlen_']);
    $result = Configuration::changes(Configuration::desired(), $actual);
    foreach (array_merge($result['changes'], $result['notes']) as $item) {
        $line = Configuration::describe($item);
        same(false, str_contains($line, "\n"));
        same(true, strlen($line) > 10);
        if (isset($item['name'])) {
            same(true, str_contains($line, $item['name']));
        }
    }
    same('site setting THEME_DIR: webtrees → _stammbuch_', Configuration::describe(['kind' => 'site-setting', 'name' => 'THEME_DIR', 'from' => 'webtrees', 'to' => '_stammbuch_']));
    same('tree setting HIDE_LIVE_PEOPLE: (not set) → 0', Configuration::describe(['kind' => 'tree-setting', 'name' => 'HIDE_LIVE_PEOPLE', 'from' => null, 'to' => '0']));
    same('visitors must sign in (wt_gedcom.private): 0 → 1', Configuration::describe(['kind' => 'tree-private', 'from' => '0', 'to' => '1']));
    // webtrees reads a setting that is not stored as an empty text
    same('site setting CUSTOM_GEDCOM_L_TAGS: (not set) → 1', Configuration::describe(['kind' => 'site-setting', 'name' => 'CUSTOM_GEDCOM_L_TAGS', 'from' => '', 'to' => '1']));
    same(
        'home page blocks: main [gedcom_stats, _zahlen_], side [logged_in] → main [_zahlen_], side []',
        Configuration::describe(['kind' => 'blocks', 'from' => ['main' => ['gedcom_stats', '_zahlen_'], 'side' => ['logged_in']], 'to' => ['main' => ['_zahlen_'], 'side' => []]])
    );
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);

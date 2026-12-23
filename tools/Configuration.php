<?php

declare(strict_types=1);

namespace Familienbuch;

/**
 * What an instance of this app needs to be set to (docs/operations.md, "Settings made by make configure"),
 * as plain data, and the comparison with what an instance has. No webtrees, no database:
 * tools/configure.php reads the instance and makes the changes; tests/ConfigurationTest.php
 * tests this.
 */
final class Configuration
{
    /** The title a new tree gets when `make configure` is given none. */
    public const DEFAULT_TITLE = 'Familie';

    /** What a visitor gets whose browser asks for none of the active languages. */
    public const DEFAULT_LANGUAGE = 'de';

    /** Columns of wt_gedcom. private: visitors must sign in. The title is only set when one is given. */
    public const TREE = [
        'private' => '1',
    ];

    /** wt_site_setting. `LANGUAGE` (the default language) is added by desired(). */
    public const SITE_SETTINGS = [
        'THEME_DIR'               => '_stammbuch_', // the site's default theme
        'USE_REGISTRATION_MODULE' => '0',           // no self-registration
        'CUSTOM_GEDCOM_L_TAGS'    => '1',           // GEDCOM-L tags, needed by the research tasks
    ];

    /** wt_gedcom_setting. */
    public const TREE_SETTINGS = [
        'HIDE_LIVE_PEOPLE' => '0', // nothing hidden from members
    ];

    /** Rows of wt_default_resn for the tree: none, so no fact is hidden from members by default. */
    public const RESTRICTIONS = 0;

    /** wt_module.status = enabled: map tiles that work, and this repo's modules. */
    public const MODULES_ENABLED = [
        'esri-maps',
        '_stammbuch_',
        '_stammbaum_',
        '_zahlen_',
        '_personen_',
        '_gedenktage_',
        '_geschichten_',
        '_aufgaben_',
        '_dokumente_',
    ];

    /** wt_module.status = disabled: what this app's pages replace. */
    public const MODULES_DISABLED = [
        // webtrees' themes
        'webtrees', 'clouds', 'colors', 'fab', 'minimal', 'xenea',
        // webtrees' menus
        'trees-menu', 'charts-menu', 'lists-menu', 'calendar-menu', 'reports-menu', 'search-menu', 'clippings',
        // webtrees' charts
        'ancestors_chart', 'descendancy_chart', 'hourglass_chart', 'tree', 'compact-chart', 'fan_chart',
        'family_book_chart', 'timeline_chart', 'lifespans_chart', 'pedigree_chart', 'statistics_chart',
        'relationships_chart',
        // its tiles refuse webtrees' requests
        'openstreetmap',
        // sidebars of the person page: the Families section and the Stammbaum show the same
        'family_nav', 'descendancy',
        // webtrees' own research tasks block: the Aufgaben module takes its place
        'todo',
    ];

    /** wt_block for the tree: the home page, per column the modules in order. */
    public const BLOCKS = [
        'main' => ['_zahlen_'],
        'side' => [],
    ];

    /**
     * The wanted state, in the shape configure.php reads the actual state in.
     *
     * @return array{tree:array{title:string|null,private:string},site_settings:array<string,string>,tree_settings:array<string,string>,restrictions:int,modules:array<string,string>,blocks:array<string,list<string>>}
     */
    public static function desired(string $language = self::DEFAULT_LANGUAGE, string|null $title = null): array
    {
        return [
            'tree'          => ['title' => $title] + self::TREE,
            'site_settings' => self::SITE_SETTINGS + ['LANGUAGE' => $language],
            'tree_settings' => self::TREE_SETTINGS,
            'restrictions'  => self::RESTRICTIONS,
            'modules'       => array_fill_keys(self::MODULES_ENABLED, 'enabled') + array_fill_keys(self::MODULES_DISABLED, 'disabled'),
            'blocks'        => self::BLOCKS,
        ];
    }

    /**
     * What has to change so that an instance is as wanted, in the order to do it, and what can
     * only be reported. `$actual` has the shape of desired(); its `tree` is null when the tree
     * does not exist, its `modules` are all the modules the instance knows. A setting that is
     * not there is null.
     *
     * @param array<string,mixed> $desired
     * @param array<string,mixed> $actual
     *
     * @return array{changes:list<array<string,mixed>>,notes:list<array<string,mixed>>}
     */
    public static function changes(array $desired, array $actual): array
    {
        $changes = [];
        $notes   = [];
        $tree    = $actual['tree'];
        // What webtrees gives a new tree is not known before the tree exists: its settings count
        // as not set. configure.php makes the tree first and then compares again.
        $new = $tree === null;

        if ($new) {
            $changes[] = ['kind' => 'tree-create', 'title' => $desired['tree']['title'] ?? self::DEFAULT_TITLE];
        } elseif ($desired['tree']['title'] !== null && $tree['title'] !== $desired['tree']['title']) {
            $changes[] = ['kind' => 'tree-title', 'from' => $tree['title'], 'to' => $desired['tree']['title']];
        }

        if ($new || $tree['private'] !== $desired['tree']['private']) {
            $changes[] = ['kind' => 'tree-private', 'from' => $tree['private'] ?? null, 'to' => $desired['tree']['private']];
        }

        foreach ($desired['site_settings'] as $name => $value) {
            $from = $actual['site_settings'][$name] ?? null;
            if ($from !== $value) {
                $changes[] = ['kind' => 'site-setting', 'name' => $name, 'from' => $from, 'to' => $value];
            }
        }

        foreach ($desired['tree_settings'] as $name => $value) {
            $from = $new ? null : $actual['tree_settings'][$name] ?? null;
            if ($from !== $value) {
                $changes[] = ['kind' => 'tree-setting', 'name' => $name, 'from' => $from, 'to' => $value];
            }
        }

        if ($new || $actual['restrictions'] !== $desired['restrictions']) {
            $changes[] = ['kind' => 'restrictions', 'from' => $new ? null : $actual['restrictions']];
        }

        foreach ($desired['modules'] as $name => $status) {
            $from = $actual['modules'][$name] ?? null;
            if ($from === null) {
                $notes[] = ['kind' => 'module-missing', 'name' => $name, 'wanted' => $status];
            } elseif ($from !== $status) {
                $changes[] = ['kind' => 'module', 'name' => $name, 'from' => $from, 'to' => $status];
            }
        }

        // A block row needs its module's row (a foreign key), and a home page without its block
        // would be empty: the blocks wait until every module they need is there.
        $missing = array_values(array_filter(
            array_unique(array_merge(...array_values($desired['blocks']))),
            static fn (string $module): bool => !isset($actual['modules'][$module])
        ));
        $blocks = $new ? array_map(static fn (): array => [], $desired['blocks']) : $actual['blocks'];

        if ($missing !== []) {
            $notes[] = ['kind' => 'blocks-skipped', 'modules' => $missing];
        } elseif ($blocks !== $desired['blocks']) {
            $changes[] = ['kind' => 'blocks', 'from' => $blocks, 'to' => $desired['blocks']];
        }

        return ['changes' => $changes, 'notes' => $notes];
    }

    /**
     * One line of text for a change or a note of changes().
     *
     * @param array<string,mixed> $item
     */
    public static function describe(array $item): string
    {
        $value  = static fn (string|null $value): string => $value === null || $value === '' ? '(not set)' : $value;
        $blocks = static fn (array $columns): string => implode(', ', array_map(
            static fn (string $column, array $modules): string => $column . ' [' . implode(', ', $modules) . ']',
            array_keys($columns),
            $columns
        ));

        return match ($item['kind']) {
            'tree-create'    => 'tree: created with the title "' . $item['title'] . '"',
            'tree-title'     => 'tree title: "' . $item['from'] . '" → "' . $item['to'] . '"',
            'tree-private'   => 'visitors must sign in (wt_gedcom.private): ' . $value($item['from']) . ' → ' . $item['to'],
            'site-setting'   => 'site setting ' . $item['name'] . ': ' . $value($item['from']) . ' → ' . $item['to'],
            'tree-setting'   => 'tree setting ' . $item['name'] . ': ' . $value($item['from']) . ' → ' . $item['to'],
            'restrictions'   => 'default privacy restrictions of the tree (wt_default_resn): ' . ($item['from'] ?? 'those of a new tree') . ' → none',
            'module'         => 'module ' . $item['name'] . ': ' . $item['from'] . ' → ' . $item['to'],
            'blocks'         => 'home page blocks: ' . $blocks($item['from']) . ' → ' . $blocks($item['to']),
            'module-missing' => 'module ' . $item['name'] . ' is not known to this webtrees (wanted: ' . $item['wanted'] . ')',
            'blocks-skipped' => 'home page blocks left as they are: the module ' . implode(', ', $item['modules']) . ' is missing',
        };
    }
}

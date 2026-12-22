<?php

declare(strict_types=1);

namespace Personen;

use Aura\Router\Route;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Contracts\UserInterface;
use Fisharebest\Webtrees\GedcomRecord;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
use Fisharebest\Webtrees\Http\RequestHandlers\SearchQuickAction;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleGlobalInterface;
use Fisharebest\Webtrees\Module\ModuleGlobalTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Fisharebest\Webtrees\Webtrees;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Gedenktage\GedenktageModule;
use Stammbaum\GraphExtractor;
use Stammbaum\ModuleTranslations;
use Stammbaum\StammbaumModule;
use Zahlen\ZahlenModule;

use function array_filter;
use function array_slice;
use function array_unique;
use function array_values;
use function count;
use function e;
use function file_get_contents;
use function is_array;
use function json_decode;
use function json_encode;
use function redirect;
use function response;
use function route;
use function view;

/**
 * Personen: everyone in the tree on one page, found while typing, filtered
 * with one click, and the pictures as a gallery. Replaces webtrees' lists and
 * search forms. It reads the same privacy-filtered data as the Stammbaum
 * (modules/stammbaum), which must be installed and enabled; every person
 * opens there. The search field in the page header leads here too, and
 * suggests people while typing (resources/js/header-search.js, matching in
 * resources/js/suggest.js, names from getNamesAction()).
 */
class PersonenModule extends AbstractModule implements ModuleCustomInterface, ModuleMenuInterface, ModuleGlobalInterface, MiddlewareInterface, RequestHandlerInterface
{
    use ModuleCustomTrait, ModuleTranslations {
        ModuleTranslations::customTranslations insteadof ModuleCustomTrait;
    }
    use ModuleMenuTrait;
    use ModuleGlobalTrait;

    protected const string ROUTE_URL = '/tree/{tree}/personen';

    private const string STAMMBAUM = '_stammbaum_';

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');

        Registry::routeFactory()->routeMap()
            ->get(static::class, static::ROUTE_URL, $this)
            ->extras(['middleware' => [AuthNotRobot::class]]);
    }

    public function title(): string
    {
        return I18N::translate('People');
    }

    public function description(): string
    {
        return I18N::translate('Everyone on one page, search while typing, filters with one click, and the pictures. Needs the Stammbaum module.');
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

    public function defaultMenuOrder(): int
    {
        return 3;
    }

    public function getMenu(Tree $tree): Menu|null
    {
        return new Menu($this->title(), route(static::class, ['tree' => $tree->name()]), 'menu-list');
    }

    /**
     * The header's quick search (webtrees' SearchQuickAction) shows the
     * matches here instead of on the old search form. An XREF still goes
     * straight to its record, as before.
     */
    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $route = $request->getAttribute('route');
        if (!$route instanceof Route || $route->name !== SearchQuickAction::class) {
            return $handler->handle($request);
        }

        $tree   = Validator::attributes($request)->tree();
        $query  = Validator::parsedBody($request)->string('query');
        $record = Registry::gedcomRecordFactory()->make($query, $tree);
        if ($record instanceof GedcomRecord && $record->canShow()) {
            return $handler->handle($request);
        }

        return redirect(route(static::class, ['tree' => $tree->name(), 'q' => $query]));
    }

    /**
     * On every page of a tree, for members: the header search's suggestions.
     * The names come later, when someone starts typing.
     */
    public function bodyContent(): string
    {
        $request = Registry::container()->get(ServerRequestInterface::class);
        $tree    = Validator::attributes($request)->treeOptional();
        if (!$tree instanceof Tree || !Auth::check()) {
            return '';
        }

        $config = json_encode([
            'names' => route('module', ['module' => $this->name(), 'action' => 'Names', 'tree' => $tree->name()]),
            'i18n'  => $this->scriptTranslations(),
        ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        return '<script src="' . e($this->assetUrl('js/suggest.js')) . '"></script>'
            . '<script src="' . e($this->assetUrl('js/header-search.js')) . '" data-config="' . e($config) . '"></script>';
    }

    /**
     * Everyone the user may see, for the header search: id, name, other
     * names, life dates and where the person opens. Through GraphExtractor,
     * so webtrees' privacy rules apply as everywhere else.
     */
    public function getNamesAction(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this, ModuleMenuInterface::class, $tree, $user);

        $names = [];
        foreach ((new GraphExtractor($tree))->extract()['people'] as $person) {
            if ($person['private'] || $person['label'] === '') {
                continue;
            }
            $names[] = [
                'id'    => $person['id'],
                'label' => $person['label'],
                'aka'   => $person['aka'],
                'life'  => $this->lifespan($person['birth']['year'] ?? null, $person['death']['year'] ?? null),
                'url'   => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => $person['id']]),
            ];
        }

        return response($names)->withHeader('cache-control', 'private, no-cache');
    }

    private function lifespan(int|null $birth, int|null $death): string
    {
        return match (true) {
            $birth !== null && $death !== null => $birth . '–' . $death,
            $birth !== null                    => '*' . $birth,
            $death !== null                    => '†' . $death,
            default                            => '',
        };
    }

    /**
     * What the imports changed (data/updates.json, written by tools/updates.js
     * on every `make tree-import`), newest first, for the people this user may
     * see: [{at, kind, tags, people}].
     *
     * @param list<array<string,mixed>> $people as GraphExtractor gives them
     *
     * @return list<array<string,mixed>>
     */
    private function updates(array $people): array
    {
        $notes = json_decode((string) @file_get_contents(Webtrees::DATA_DIR . 'updates.json'), true);
        $shown = [];
        foreach ($people as $person) {
            if (!$person['private'] && $person['label'] !== '') {
                $shown[$person['id']] = true;
            }
        }
        $out = [];
        foreach (is_array($notes) ? $notes : [] as $note) {
            $who = array_values(array_filter((array) ($note['people'] ?? []), static fn ($id): bool => isset($shown[$id])));
            if ($who !== [] && count($out) < 300) {
                $out[] = ['at' => (string) ($note['at'] ?? ''), 'kind' => (string) ($note['kind'] ?? ''), 'tags' => array_values((array) ($note['tags'] ?? [])), 'people' => $who];
            }
        }

        return $out;
    }

    /**
     * The latest news from the member's own tree, as a part of the home page
     * (the Statistik block shows it). The host page already has the tree as
     * JSON in the element `$treeData` (people and families); the box reads
     * the names from there instead of sending them twice.
     *
     * @param array<string,mixed> $extract what GraphExtractor read
     *
     * @return array{html: string, css: string, js: list<string>}
     */
    public function homePanel(Tree $tree, array $extract, string $treeData): array
    {
        $news = $this->updates($extract['people']);
        if ($news === [] || !Auth::check()) {
            return ['html' => '', 'css' => '', 'js' => []];
        }
        $data = [
            'updates' => array_slice($news, 0, 150),
            'myself'  => $tree->getUserPreference(Auth::user(), UserInterface::PREF_TREE_ACCOUNT_XREF),
            'urls'    => ['person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__'])],
            'i18n'    => $this->scriptTranslations(),
            'lang'    => I18N::languageTag(),
        ];

        return [
            'html' => view($this->name() . '::home', [
                'all'      => route(static::class, ['tree' => $tree->name()]) . '#neu',
                'treeData' => $treeData,
                'json'     => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            ]),
            'css'  => $this->assetUrl('css/personen.css'),
            'js'   => [$this->assetUrl('js/updates.js'), $this->assetUrl('js/news.js')],
        ];
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this, ModuleMenuInterface::class, $tree, $user);

        $stammbaum = Registry::container()->get(ModuleService::class)->findByName(self::STAMMBAUM);
        if (!$stammbaum instanceof StammbaumModule) {
            throw new HttpNotFoundException(I18N::translate('The People page needs the Stammbaum module.'));
        }

        // the page lists and searches names, places and occupations; the notes stay with the Stammbaum
        $extract = GraphExtractor::facts((new GraphExtractor($tree))->extract());
        $data    = [
            'people'   => $extract['people'],
            'families' => $extract['families'],
            'media'    => $extract['media'],
            'updates'  => $this->updates($extract['people']),
            'myself'   => Auth::check() ? $tree->getUserPreference(Auth::user(), UserInterface::PREF_TREE_ACCOUNT_XREF) : '',
            'urls'     => ['person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__'])],
            'i18n'     => $this->scriptTranslations(),
            'lang'     => I18N::languageTag(),
        ];

        // the anniversaries as the third tab, when the Gedenktage module is there
        $gedenktage = Registry::container()->get(ModuleService::class)->findByName('_gedenktage_');
        $days       = $gedenktage instanceof GedenktageModule ? $gedenktage->panel($tree, $data['people'], $data['families'], 'pz-data') : ['html' => '', 'css' => '', 'js' => []];

        // the statistics as the fourth tab, when the Zahlen module is there
        $zahlen = Registry::container()->get(ModuleService::class)->findByName('_zahlen_');
        $stats  = $zahlen instanceof ZahlenModule ? $zahlen->panel($tree, $extract, 'pz-data') : ['html' => '', 'css' => '', 'js' => []];

        return $this->viewResponse($this->name() . '::page', [
            'title' => $this->title(),
            'tree'  => $tree,
            'json'  => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            'css'   => array_values(array_filter([$this->assetUrl('css/personen.css'), $days['css'], $stats['css']])),
            // each script once: the tabs share graph.js and stats.js
            'js'    => array_values(array_unique([$stammbaum->assetUrl('js/graph.js'), ...$days['js'], ...$stats['js'], $this->assetUrl('js/updates.js'), $this->assetUrl('js/news.js'), $this->assetUrl('js/personen.js')])),
            'days'  => $days['html'],
            'stats' => $stats['html'],
        ]);
    }
}

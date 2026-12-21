<?php

declare(strict_types=1);

namespace Personen;

use Aura\Router\Route;
use Fisharebest\Webtrees\Auth;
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
use function array_unique;
use function array_values;
use function e;
use function json_encode;
use function redirect;
use function response;
use function route;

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

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this, ModuleMenuInterface::class, $tree, $user);

        $stammbaum = Registry::container()->get(ModuleService::class)->findByName(self::STAMMBAUM);
        if (!$stammbaum instanceof StammbaumModule) {
            throw new HttpNotFoundException(I18N::translate('The People page needs the Stammbaum module.'));
        }

        $extract = (new GraphExtractor($tree))->extract();
        $data    = [
            'people'   => $extract['people'],
            'families' => $extract['families'],
            'media'    => $extract['media'],
            'urls'     => ['person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__'])],
            'i18n'     => $this->scriptTranslations(),
            'lang'     => I18N::languageTag(),
        ];

        // the anniversaries as the third tab, when the Gedenktage module is there
        $gedenktage = Registry::container()->get(ModuleService::class)->findByName('_gedenktage_');
        $days       = $gedenktage instanceof GedenktageModule ? $gedenktage->panel($tree, $data['people'], $data['families']) : ['html' => '', 'css' => '', 'js' => []];

        // the statistics as the fourth tab, when the Zahlen module is there
        $zahlen = Registry::container()->get(ModuleService::class)->findByName('_zahlen_');
        $stats  = $zahlen instanceof ZahlenModule ? $zahlen->panel($tree, $extract) : ['html' => '', 'css' => '', 'js' => []];

        return $this->viewResponse($this->name() . '::page', [
            'title' => $this->title(),
            'tree'  => $tree,
            'json'  => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            'css'   => array_values(array_filter([$this->assetUrl('css/personen.css'), $days['css'], $stats['css']])),
            // each script once: the tabs share graph.js and stats.js
            'js'    => array_values(array_unique([$stammbaum->assetUrl('js/graph.js'), ...$days['js'], ...$stats['js'], $this->assetUrl('js/personen.js')])),
            'days'  => $days['html'],
            'stats' => $stats['html'],
        ]);
    }
}

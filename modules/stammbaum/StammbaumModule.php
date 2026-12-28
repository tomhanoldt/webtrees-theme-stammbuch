<?php

declare(strict_types=1);

namespace Stammbaum;

use Aura\Router\Route;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleChartInterface;
use Fisharebest\Webtrees\Module\ModuleChartTrait;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Module\ModuleTabInterface;
use Fisharebest\Webtrees\Module\ModuleTabTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\LeafletJsService;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Geschichten\GeschichtenModule;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function array_intersect_key;
use function array_map;
use function file_get_contents;
use function json_encode;
use function preg_match_all;
use function response;
use function route;
use function stripslashes;
use function view;

/**
 * The family tree, as a replacement for webtrees' pedigree chart: the whole
 * family arranged around the anchor, with the person's record and a name list
 * with filters at the side. Two views of the same map, switched on the page:
 * 'Baum' shows cards on a plane you zoom and pan freely, 'Lupe' a fisheye lens
 * that follows the person you look at.
 */
class StammbaumModule extends AbstractModule implements ModuleCustomInterface, ModuleChartInterface, ModuleMenuInterface, ModuleTabInterface, RequestHandlerInterface
{
    use ModuleChartTrait;
    use ModuleMenuTrait;
    use ModuleTabTrait;
    use ModuleCustomTrait, ModuleTranslations {
        ModuleTranslations::customTranslations insteadof ModuleCustomTrait;
    }

    protected const string ROUTE_URL = '/tree/{tree}/stammbaum/{xref}';
    // what is on record about one person, fetched by the page when someone looks at them
    private const string ROUTE_DETAILS = '/tree/{tree}/stammbaum-person/{xref}';

    // ?ansicht= in the address bar, to the view names lupe.js uses
    private const array VIEWS = ['baum' => 'tree', 'lupe' => 'lens', 'zeit' => 'time'];

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');

        $map = Registry::routeFactory()->routeMap();
        $map->get(static::class, static::ROUTE_URL, $this)->extras(['middleware' => [AuthNotRobot::class]]);
        $map->get(static::class . self::ROUTE_DETAILS, self::ROUTE_DETAILS, $this)->extras(['middleware' => [AuthNotRobot::class]]);
    }

    public function title(): string
    {
        return I18N::translate('Family tree');
    }

    public function description(): string
    {
        return I18N::translate('The whole family as a tree you can zoom or under a lens, with the record of each person, a list of names and filters.');
    }

    public function customModuleAuthorName(): string
    {
        return 'Tom Hanoldt';
    }

    public function customModuleVersion(): string
    {
        return '0.2.0';
    }

    public function resourcesFolder(): string
    {
        return __DIR__ . '/resources/';
    }

    public function defaultMenuOrder(): int
    {
        return 2;
    }

    // a menu entry of its own, from the tree's starting person (or the user's own)
    public function getMenu(Tree $tree): Menu|null
    {
        return new Menu($this->title(), $this->chartUrl($tree->significantIndividual(Auth::user())), 'menu-chart');
    }

    public function chartMenuClass(): string
    {
        return 'menu-chart-stammbaum';
    }

    public function chartBoxMenu(Individual $individual): Menu|null
    {
        return $this->chartMenu($individual);
    }

    public function chartTitle(Individual $individual): string
    {
        return I18N::translate('Family tree: %s', strip_tags($individual->fullName()));
    }

    public function chartUrl(Individual $individual, array $parameters = []): string
    {
        return route(static::class, [
            'tree' => $individual->tree()->name(),
            'xref' => $individual->xref(),
        ] + $parameters);
    }

    /* ---------- a person's own page: the section "Belege" ---------- */

    // What stands behind a person, on their own page as in the sheet beside the tree: how the
    // link to the parents stands, the chains of evidence, the sources with where they are cited
    // and their facsimiles, the notes of the research. Drawn by the same script (belege.js) from
    // the same details the tree fetches; the page carries only where they are.

    public function tabTitle(): string
    {
        return I18N::translate('Proof');
    }

    public function defaultTabOrder(): int
    {
        return 3;
    }

    public function hasTabContent(Individual $individual): bool
    {
        return Auth::isMember($individual->tree()) && $individual->canShow();
    }

    /** Without a source, a chain or a note the section has nothing to show but that. */
    public function isGrayedOut(Individual $individual): bool
    {
        $person = (new GraphExtractor($individual->tree()))->details($individual)['person'];

        return ($person['cited'] ?? []) === [] && ($person['chains'] ?? []) === [] && ($person['notes'] ?? []) === [];
    }

    public function canLoadAjax(): bool
    {
        return false;
    }

    public function getTabContent(Individual $individual): string
    {
        $scripts = ['js/belege.js', 'js/person-evidence.js'];

        return view($this->name() . '::person-evidence', [
            'json' => json_encode([
                'details' => route(static::class . self::ROUTE_DETAILS, ['tree' => $individual->tree()->name(), 'xref' => $individual->xref()]),
                'i18n'    => $this->textsOf($scripts),
            ], JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            'css'  => $this->assetUrl('css/belege.css'),
            'js'   => array_map($this->assetUrl(...), ['js/graph.js', ...$scripts]),
        ]);
    }

    /**
     * The module's texts that these scripts show (what they hand to `t('…')`), translated: a
     * person's page does not carry the texts of the whole tree.
     *
     * @param list<string> $scripts
     *
     * @return array<string,string>
     */
    private function textsOf(array $scripts): array
    {
        $used = [];
        foreach ($scripts as $script) {
            preg_match_all("/\\bt\\('((?:[^'\\\\]|\\\\.)*)'/", (string) file_get_contents($this->resourcesFolder() . $script), $m);
            foreach ($m[1] as $text) {
                $used[stripslashes($text)] = true;
            }
        }

        return array_intersect_key($this->scriptTranslations(), $used);
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();
        $xref = Validator::attributes($request)->isXref()->string('xref');
        // without ?ansicht= the page opens the view used last (lupe.js)
        $view = Validator::queryParams($request)->isInArray(array_keys(self::VIEWS))->string('ansicht', '');

        Auth::checkComponentAccess($this, ModuleChartInterface::class, $tree, $user);

        $individual = Registry::individualFactory()->make($xref, $tree);
        $individual = Auth::checkIndividualAccess($individual, false, true);

        // One person's notes, events and pictures, as JSON: the page asks when someone looks at
        // them. Who may see what is decided as for the page itself (GraphExtractor::person()).
        $route = $request->getAttribute('route');
        if ($route instanceof Route && $route->name === static::class . self::ROUTE_DETAILS) {
            return response((new GraphExtractor($tree))->details($individual), 200, ['cache-control' => 'private, no-store']);
        }

        // The map gets what it draws, lists and searches; the rest comes per person (above).
        $data = (new GraphExtractor($tree))->chart();
        $data['anchor'] = $individual->xref();
        $data['urls']   = [
            'anchor'  => route(static::class, ['tree' => $tree->name(), 'xref' => '__XREF__']),
            'details' => route(static::class . self::ROUTE_DETAILS, ['tree' => $tree->name(), 'xref' => '__XREF__']),
        ];
        $data['i18n']   = $this->scriptTranslations();
        $data['lang']   = I18N::languageTag();

        // the family's stories on the map, when the Geschichten module is there (docs/operations.md, "Geschichten")
        $geschichten = Registry::container()->get(ModuleService::class)->findByName('_geschichten_');
        if ($geschichten instanceof GeschichtenModule) {
            $stories               = $geschichten->forTree($tree);
            $data['stories']       = $stories['stories'];
            $data['urls']['story'] = $stories['url'];
            // a story's text as plain values, for the sheet beside the tree
            $data['urls']['storyText'] = $stories['text'];
            // the times the stories name: called out along the way of the view "Zeit"
            $data['epochs']        = $stories['epochs'];
            // a story's places as a small map
            $data['leaflet']       = $stories['stories'] !== [] ? Registry::container()->get(LeafletJsService::class)->config() : null;
        }

        return $this->viewResponse($this->name() . '::page', [
            'title'   => $this->chartTitle($individual),
            'tree'    => $tree,
            'view'    => self::VIEWS[$view] ?? '',
            'assets'  => $this,
            'stories' => ($data['stories'] ?? []) !== [],
            'json'    => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
        ]);
    }
}

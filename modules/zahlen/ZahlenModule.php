<?php

declare(strict_types=1);

namespace Zahlen;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleBlockInterface;
use Fisharebest\Webtrees\Module\ModuleBlockTrait;
use Fisharebest\Webtrees\Module\ModuleChartInterface;
use Fisharebest\Webtrees\Module\ModuleChartTrait;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Personen\PersonenModule;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Stammbaum\GraphExtractor;
use Stammbaum\ModuleTranslations;
use Stammbaum\StammbaumModule;

use function json_encode;
use function redirect;
use function route;
use function view;

/**
 * Familie in Zahlen: the family's statistics as one page to read, a
 * replacement for webtrees' statistics chart, and a short version of it as the
 * block for the home page ("Familie auf einen Blick": headline, tiles, the
 * coming anniversaries, a person search that opens the Stammbaum). The
 * figures are computed in the browser (resources/js/stats.js) from the same
 * privacy-filtered data the Stammbaum reads, so this module needs the
 * Stammbaum module (modules/stammbaum).
 */
class ZahlenModule extends AbstractModule implements ModuleCustomInterface, ModuleChartInterface, ModuleBlockInterface, ModuleMenuInterface, RequestHandlerInterface
{
    use ModuleCustomTrait, ModuleTranslations {
        ModuleTranslations::customTranslations insteadof ModuleCustomTrait;
    }
    use ModuleChartTrait;
    use ModuleBlockTrait;
    use ModuleMenuTrait;

    protected const string ROUTE_URL = '/tree/{tree}/familie-in-zahlen';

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
        return I18N::translate('Family in numbers');
    }

    public function description(): string
    {
        return I18N::translate('The family statistics on one page: time spans, ages, names, jobs and places, and a block for the home page. Needs the Stammbaum module.');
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
        return 7;
    }

    /**
     * No menu entry of its own: the statistics are a tab of the People page
     * (modules/personen), see panel(). Without that module, the menu leads to
     * the page of their own.
     */
    public function getMenu(Tree $tree): Menu|null
    {
        return $this->personen() === null ? new Menu($this->title(), route(static::class, ['tree' => $tree->name()]), 'menu-report') : null;
    }

    /** The People page, when it is there: the statistics live in its tab. */
    private function personen(): PersonenModule|null
    {
        $module = Registry::container()->get(ModuleService::class)->findByName('_personen_');

        return $module instanceof PersonenModule ? $module : null;
    }

    /** Where the statistics are: the People page's tab, or the page of their own. */
    public function pageUrl(Tree $tree): string
    {
        return $this->personen() !== null
            ? route(PersonenModule::class, ['tree' => $tree->name()]) . '#statistik'
            : route(static::class, ['tree' => $tree->name()]);
    }

    /**
     * The statistics as a part of another page: the outline, its data (what
     * the page already read from the tree) and the scripts. The page puts
     * `html` where it belongs and loads `css` and `js`.
     *
     * @param array{people: list<array<string,mixed>>, families: list<array<string,mixed>>, pending: mixed} $extract
     *
     * @return array{html: string, css: string, js: list<string>}
     */
    public function panel(Tree $tree, array $extract): array
    {
        $assets = $this->assets($this->stammbaum(), $tree, $extract);

        return [
            'html' => view($this->name() . '::panel', ['title' => '', 'json' => $assets['json']]),
            'css'  => $assets['css'],
            'js'   => $assets['js'],
        ];
    }

    public function chartMenuClass(): string
    {
        // webtrees' statistics icon
        return 'menu-chart-statistics';
    }

    // the whole tree, not one person: no entry in a person's chart box
    public function chartBoxMenu(Individual $individual): Menu|null
    {
        return null;
    }

    public function chartUrl(Individual $individual, array $parameters = []): string
    {
        return route(static::class, ['tree' => $individual->tree()->name()] + $parameters);
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this, ModuleChartInterface::class, $tree, $user);

        // the statistics are a tab of the People page now; old links lead there
        if ($this->personen() !== null) {
            return redirect($this->pageUrl($tree));
        }

        return $this->viewResponse($this->name() . '::page', ['title' => $this->title(), 'tree' => $tree, 'panel' => $this->name() . '::panel'] + $this->assets($this->stammbaum(), $tree));
    }

    public function isTreeBlock(): bool
    {
        return true;
    }

    public function getBlock(Tree $tree, int $block_id, string $context, array $config = []): string
    {
        $stammbaum = $this->stammbaum();

        return view($this->name() . '::home', [
            'zahlenUrl' => $this->pageUrl($tree),
            'treeUrl'   => $stammbaum->chartUrl($tree->significantIndividual(Auth::user())),
        ] + $this->assets($stammbaum, $tree));
    }

    private function stammbaum(): StammbaumModule
    {
        $stammbaum = Registry::container()->get(ModuleService::class)->findByName(self::STAMMBAUM);
        if (!$stammbaum instanceof StammbaumModule) {
            throw new HttpNotFoundException(I18N::translate('Family in numbers needs the Stammbaum module.'));
        }

        return $stammbaum;
    }

    /**
     * The data and scripts both views need. graph.js comes from the Stammbaum
     * for the name list of the person search.
     *
     * @param array<string,mixed>|null $extract what GraphExtractor read, when the page already has it
     *
     * @return array{json: string, css: string, js: list<string>}
     */
    private function assets(StammbaumModule $stammbaum, Tree $tree, array|null $extract = null): array
    {
        $data = $extract ?? (new GraphExtractor($tree))->extract();
        $data = [
            'people'   => $data['people'],
            'families' => $data['families'],
            'pending'  => $data['pending'],
            'i18n'     => $this->scriptTranslations(),
            'lang'     => I18N::languageTag(),
            'urls'     => ['person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__'])],
        ];

        return [
            'json' => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            'css'  => $this->assetUrl('css/zahlen.css'),
            'js'   => [$stammbaum->assetUrl('js/graph.js'), $this->assetUrl('js/stats.js'), $this->assetUrl('js/zahlen.js')],
        ];
    }
}

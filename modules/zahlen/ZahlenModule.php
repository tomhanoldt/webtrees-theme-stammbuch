<?php

declare(strict_types=1);

namespace Zahlen;

use Aufgaben\AufgabenModule;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Contracts\UserInterface;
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

use function array_filter;
use function array_unique;
use function array_values;
use function json_encode;
use function redirect;
use function route;
use function str_starts_with;
use function strtok;
use function trim;
use function view;

/**
 * Familie in Zahlen: the family's statistics as one page to read, a
 * replacement for webtrees' statistics chart, and a short version of it as the
 * block for the home page (a greeting with the person search, tiles, the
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
     * @param string $host the id of the page's own data element, when it has the people and families already: then they are not sent again
     *
     * @return array{html: string, css: string, js: list<string>}
     */
    public function panel(Tree $tree, array $extract, string $host = ''): array
    {
        $assets = $this->assets($this->stammbaum(), $tree, $extract, $host);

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
        $extract   = (new GraphExtractor($tree))->extract();
        $assets    = $this->assets($stammbaum, $tree, $extract);
        // the latest news from the member's own tree (modules/personen, when it is there)
        $news      = $this->personen()?->homePanel($tree, $extract, 'fz-data') ?? ['html' => '', 'css' => '', 'js' => []];
        // two tasks the member could take on, among the sections (modules/aufgaben, when it is there)
        $aufgaben  = Registry::container()->get(ModuleService::class)->findByName('_aufgaben_');
        $tasks     = $aufgaben instanceof AufgabenModule ? $aufgaben->homePanel($tree) : ['html' => '', 'css' => '', 'js' => []];

        return view($this->name() . '::home', [
            'zahlenUrl' => $this->pageUrl($tree),
            'treeUrl'   => $stammbaum->chartUrl($tree->significantIndividual(Auth::user())),
            'tasks'     => $tasks['html'],
            'news'      => $news['html'],
            'firstName' => $this->firstName($tree),
            'json'      => $assets['json'],
            'css'       => array_values(array_unique(array_filter([$assets['css'], $tasks['css'], $news['css']]))),
            'js'        => array_values(array_unique([...$assets['js'], ...$tasks['js'], ...$news['js']])),
        ]);
    }

    /**
     * "Hallo Tom, …": the given name of the person the member's account is
     * linked to, else the first word of the account's name; '' for a visitor.
     */
    private function firstName(Tree $tree): string
    {
        if (!Auth::check()) {
            return '';
        }
        $user   = Auth::user();
        $person = Registry::individualFactory()->make($tree->getUserPreference($user, UserInterface::PREF_TREE_ACCOUNT_XREF), $tree);
        $names  = $person instanceof Individual && $person->canShowName() ? $person->getAllNames() : [];
        $given  = (string) ($names[$person?->getPrimaryName() ?? 0]['givn'] ?? '');

        return (string) strtok(trim($given !== '' && !str_starts_with($given, '@') ? $given : $user->realName()), ' ');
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
    private function assets(StammbaumModule $stammbaum, Tree $tree, array|null $extract = null, string $host = ''): array
    {
        // the statistics count and list; the notes at people and events stay with the Stammbaum
        $data = GraphExtractor::facts($extract ?? (new GraphExtractor($tree))->extract());
        $data = ($host !== '' ? ['tree' => $host] : ['people' => $data['people'], 'families' => $data['families']]) + [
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

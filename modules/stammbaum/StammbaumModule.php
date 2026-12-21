<?php

declare(strict_types=1);

namespace Stammbaum;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleChartInterface;
use Fisharebest\Webtrees\Module\ModuleChartTrait;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function json_encode;
use function route;

/**
 * The family tree, as a replacement for webtrees' pedigree chart: the whole
 * family arranged around the anchor, with the person's record and a name list
 * with filters at the side. Two views of the same map, switched on the page:
 * 'Baum' shows cards on a plane you zoom and pan freely, 'Lupe' a fisheye lens
 * that follows the person you look at.
 */
class StammbaumModule extends AbstractModule implements ModuleCustomInterface, ModuleChartInterface, ModuleMenuInterface, RequestHandlerInterface
{
    use ModuleCustomTrait;
    use ModuleChartTrait;
    use ModuleMenuTrait;

    protected const string ROUTE_URL = '/tree/{tree}/stammbaum/{xref}';

    // ?ansicht= in the address bar, to the view names lupe.js uses
    private const array VIEWS = ['baum' => 'tree', 'lupe' => 'lens'];

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');

        Registry::routeFactory()->routeMap()
            ->get(static::class, static::ROUTE_URL, $this)
            ->extras(['middleware' => [AuthNotRobot::class]]);
    }

    public function title(): string
    {
        return 'Stammbaum';
    }

    public function description(): string
    {
        return 'Die ganze Familie als zoombarer Baum oder unter der Lupe, mit Personenakte, Namensliste und Filtern.';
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
        return 'Stammbaum: ' . strip_tags($individual->fullName());
    }

    public function chartUrl(Individual $individual, array $parameters = []): string
    {
        return route(static::class, [
            'tree' => $individual->tree()->name(),
            'xref' => $individual->xref(),
        ] + $parameters);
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

        $data = (new GraphExtractor($tree))->extract();
        $data['anchor'] = $individual->xref();
        $data['urls']   = ['anchor' => route(static::class, ['tree' => $tree->name(), 'xref' => '__XREF__'])];

        return $this->viewResponse($this->name() . '::page', [
            'title'  => $this->chartTitle($individual),
            'tree'   => $tree,
            'view'   => self::VIEWS[$view] ?? '',
            'assets' => $this,
            'json'   => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
        ]);
    }
}

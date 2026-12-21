<?php

declare(strict_types=1);

namespace Zahlen;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleChartInterface;
use Fisharebest\Webtrees\Module\ModuleChartTrait;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Stammbaum\GraphExtractor;
use Stammbaum\StammbaumModule;

use function json_encode;
use function route;

/**
 * Familie in Zahlen: the family's statistics as one page to read, a
 * replacement for webtrees' statistics chart. The figures are computed in the
 * browser (resources/js/stats.js) from the same privacy-filtered data the
 * Stammbaum reads, so this module needs the Stammbaum module (modules/stammbaum).
 */
class ZahlenModule extends AbstractModule implements ModuleCustomInterface, ModuleChartInterface, RequestHandlerInterface
{
    use ModuleCustomTrait;
    use ModuleChartTrait;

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
        return 'Familie in Zahlen';
    }

    public function description(): string
    {
        return 'Statistiken der Familie auf einer Seite: Zeiträume, Lebensalter, Namen, Berufe und Orte. Braucht das Modul Stammbaum.';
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

        $stammbaum = Registry::container()->get(ModuleService::class)->findByName(self::STAMMBAUM);
        if (!$stammbaum instanceof StammbaumModule) {
            throw new HttpNotFoundException('Familie in Zahlen braucht das Modul Stammbaum.');
        }

        $data = (new GraphExtractor($tree))->extract();
        $data = [
            'people'   => $data['people'],
            'families' => $data['families'],
            'urls'     => ['person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__'])],
        ];

        return $this->viewResponse($this->name() . '::page', [
            'title' => $this->title(),
            'tree'  => $tree,
            'json'  => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            'css'   => $this->assetUrl('css/zahlen.css'),
            'js'    => [$this->assetUrl('js/stats.js'), $this->assetUrl('js/zahlen.js')],
        ]);
    }
}

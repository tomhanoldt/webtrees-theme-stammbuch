<?php

declare(strict_types=1);

namespace Stammbuch;

use Fisharebest\Webtrees\Http\RequestHandlers\TreePage;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Module\ModuleThemeInterface;
use Fisharebest\Webtrees\Module\ModuleThemeTrait;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\View;

use function asset;
use function route;

/**
 * A modern, responsive theme for webtrees. It also gives the site its first
 * menu entry, "Start" (the tree's home page); the other entries come from the
 * Stammbaum, Personen, Gedenktage and Familie in Zahlen modules.
 */
class StammbuchTheme extends AbstractModule implements ModuleCustomInterface, ModuleThemeInterface, ModuleMenuInterface
{
    use ModuleCustomTrait;
    use ModuleThemeTrait;
    use ModuleMenuTrait;

    public function defaultMenuOrder(): int
    {
        return 1;
    }

    public function getMenu(Tree $tree): Menu|null
    {
        return new Menu('Start', route(TreePage::class, ['tree' => $tree->name()]), 'menu-tree');
    }

    /**
     * The individual page shows a person header, every tab's content one below
     * the other and every sidebar open, so nothing needs clicking through.
     */
    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');
        foreach (['individual-page', 'individual-page-tabs', 'individual-page-sidebars'] as $view) {
            View::registerCustomView('::' . $view, $this->name() . '::' . $view);
        }
    }

    public function title(): string
    {
        return 'Stammbuch';
    }

    public function description(): string
    {
        return 'Stammbuch: modernes, responsives webtrees-Theme für ein Familienbuch';
    }

    public function customModuleAuthorName(): string
    {
        return 'Tom Hanoldt';
    }

    public function customModuleVersion(): string
    {
        return '0.1.0';
    }

    public function customModuleSupportUrl(): string
    {
        return '';
    }

    /**
     * Where does this module store its resources?
     */
    public function resourcesFolder(): string
    {
        return __DIR__ . '/resources/';
    }

    /**
     * webtrees' own "minimal" stylesheet supplies the structural rules every page
     * relies on (header grid, chart boxes, lines, maps) and styles them purely
     * through Bootstrap variables. theme.css then sets those variables and adds
     * the Familienbuch look on top.
     */
    public function stylesheets(): array
    {
        return [
            asset('css/minimal.min.css'),
            $this->assetUrl('css/theme.css'),
        ];
    }
}

return new StammbuchTheme();

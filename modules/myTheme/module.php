<?php

declare(strict_types=1);

namespace MyTheme;

use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleThemeInterface;
use Fisharebest\Webtrees\Module\ModuleThemeTrait;
use Fisharebest\Webtrees\View;

use function asset;

/**
 * A modern, responsive theme for webtrees.
 */
class MyTheme extends AbstractModule implements ModuleCustomInterface, ModuleThemeInterface
{
    use ModuleCustomTrait;
    use ModuleThemeTrait;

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

        // Interactive pedigree: the page fetches the chart in place (js/pedigree-explorer.js)
        // and js/pedigree-layout.js arranges it compactly.
        View::registerCustomView('::modules/pedigree-chart/page', $this->name() . '::pedigree-page');
        View::registerCustomView('::modules/pedigree-chart/chart', $this->name() . '::pedigree-chart');
    }

    public function title(): string
    {
        return 'Familienbuch';
    }

    public function description(): string
    {
        return 'Modernes, responsives Theme für ein Familienbuch';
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

return new MyTheme();

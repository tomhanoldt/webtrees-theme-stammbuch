<?php

declare(strict_types=1);

namespace MyTheme;

use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleThemeInterface;
use Fisharebest\Webtrees\Module\ModuleThemeTrait;

/**
 * A modern, responsive theme for webtrees.
 */
class MyTheme extends AbstractModule implements ModuleCustomInterface, ModuleThemeInterface
{
    use ModuleCustomTrait;
    use ModuleThemeTrait;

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
     * A list of CSS files to include.
     */
    public function stylesheets(): array
    {
        return [
            $this->assetUrl('css/theme.css'),
        ];
    }
}

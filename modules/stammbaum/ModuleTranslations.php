<?php

declare(strict_types=1);

namespace Stammbaum;

use Fisharebest\Webtrees\I18N;

use function array_fill;
use function array_keys;
use function file_get_contents;
use function is_array;
use function is_file;
use function json_decode;
use function preg_match_all;
use function strtolower;
use function substr;

/**
 * Translations for the Stammbuch modules. The source language in the code is
 * English; each module ships its translations as resources/lang/<language>.json
 * (source text => translation). webtrees picks them up through
 * customTranslations(); the browser gets the same texts, already translated
 * for the page's language, through scriptTranslations(). Source texts follow
 * sprintf(): `%s` for a value, `%%` for a percent sign.
 *
 * A module that uses this trait next to ModuleCustomTrait resolves the
 * conflict with `ModuleTranslations::customTranslations insteadof ModuleCustomTrait`.
 */
trait ModuleTranslations
{
    /**
     * @return array<string,string>
     */
    public function customTranslations(string $language): array
    {
        return $this->translationFile(strtolower(substr($language, 0, 2)));
    }

    /**
     * Every source text of this module (the keys of the German file, which
     * holds them all), translated for the current language: what the
     * module's scripts show.
     *
     * @return array<string,string>
     */
    protected function scriptTranslations(): array
    {
        $out = [];
        foreach (array_keys($this->translationFile('de')) as $text) {
            // I18N::translate() runs sprintf(): hand the placeholders back, so the script fills them
            $out[$text] = I18N::translate($text, ...array_fill(0, preg_match_all('/%s/', $text), '%s'));
        }

        return $out;
    }

    /**
     * @return array<string,string>
     */
    private function translationFile(string $language): array
    {
        $file = $this->resourcesFolder() . 'lang/' . $language . '.json';
        if (!is_file($file)) {
            return [];
        }
        $texts = json_decode((string) file_get_contents($file), true);

        return is_array($texts) ? $texts : [];
    }
}

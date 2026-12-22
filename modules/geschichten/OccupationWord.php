<?php

declare(strict_types=1);

namespace Geschichten;

use Fisharebest\Webtrees\Elements\Occupation;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Tree;

/**
 * An occupation (INDI:OCCU) as webtrees shows it, with the words the lexicon explains marked:
 * "Vollspänner" at a person leads to what a Vollspänner was. Registered by the module in place
 * of webtrees' own element; everything but the shown value is webtrees'.
 */
final class OccupationWord extends Occupation
{
    public function __construct(private readonly GeschichtenModule $module)
    {
        // the name of the fact is asked for in the reader's language, see label()
        parent::__construct('');
    }

    public function label(): string
    {
        return I18N::translate('Occupation');
    }

    public function value(string $value, Tree $tree): string
    {
        return $this->module->occupation($tree, $value) ?? parent::value($value, $tree);
    }
}

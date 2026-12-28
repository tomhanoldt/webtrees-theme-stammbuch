<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Closure;
use Fisharebest\Webtrees\Factories\FamilyFactory;
use Fisharebest\Webtrees\Factories\GedcomRecordFactory;
use Fisharebest\Webtrees\Factories\IndividualFactory;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\GedcomRecord;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Tree;
use Stammbaum\Export;

/**
 * For webtrees itself, who is outside an export is not there. The app's own pages read the
 * family through GraphExtractor, which leaves them out (Stammbaum\Export); but a person's page
 * is webtrees' own, and it asks for records wherever it likes. So the places webtrees gets a
 * person, a family or "whatever record has this id" from are replaced for this process:
 *
 *   - asked for by id, someone outside is not found;
 *   - in a list read from the database (who names this person as a witness, who is linked to
 *     this picture), where webtrees expects a record for every row, someone outside comes as
 *     a record that holds nothing and says of itself that it is confidential: webtrees then
 *     drops it from the list as it drops every record the reader may not see.
 */
final class Limit
{
    public static function install(): void
    {
        Registry::individualFactory(new class () extends IndividualFactory {
            public function make(string $xref, Tree $tree, string|null $gedcom = null): Individual|null
            {
                return Export::outside($xref) ? null : parent::make($xref, $tree, $gedcom);
            }

            public function mapper(Tree $tree): Closure
            {
                return fn (object $row): Individual => $this->make($row->i_id, $tree, $row->i_gedcom)
                    ?? $this->new($row->i_id, '0 @' . $row->i_id . "@ INDI\n1 RESN confidential", null, $tree);
            }
        });

        Registry::familyFactory(new class () extends FamilyFactory {
            public function make(string $xref, Tree $tree, string|null $gedcom = null): Family|null
            {
                return Export::outside($xref) ? null : parent::make($xref, $tree, $gedcom);
            }

            public function mapper(Tree $tree): Closure
            {
                return fn (object $row): Family => $this->make($row->f_id, $tree, $row->f_gedcom)
                    ?? $this->new($row->f_id, '0 @' . $row->f_id . "@ FAM\n1 RESN confidential", null, $tree);
            }
        });

        Registry::gedcomRecordFactory(new class () extends GedcomRecordFactory {
            public function make(string $xref, Tree $tree, string|null $gedcom = null): GedcomRecord|null
            {
                return Export::outside($xref) ? null : parent::make($xref, $tree, $gedcom);
            }
        });
    }
}

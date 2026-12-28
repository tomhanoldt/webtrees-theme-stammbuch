<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Closure;
use Fisharebest\Webtrees\Factories\FamilyFactory;
use Fisharebest\Webtrees\Factories\GedcomRecordFactory;
use Fisharebest\Webtrees\Factories\IndividualFactory;
use Fisharebest\Webtrees\Factories\MediaFactory;
use Fisharebest\Webtrees\Factories\NoteFactory;
use Fisharebest\Webtrees\Factories\SourceFactory;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\GedcomRecord;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\Note;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Source;
use Fisharebest\Webtrees\Tree;
use Stammbaum\Export;

/**
 * For webtrees itself, who is outside an export is not there. The app's own pages read the
 * family through GraphExtractor, which leaves them out (Stammbaum\Export); but a person's page
 * is webtrees' own, and it asks for records wherever it likes. So the places webtrees gets a
 * person, a family or "whatever record has this id" from are replaced for this process:
 *
 *   - asked for by id, someone outside is not found;
 *   - a record of the export is handed out without what points at a record outside (a
 *     witness, a godparent, whom a task is meant for): GedcomPart::within(); and where a text
 *     in it, or in a note, names such a person by their id, their name stands there as words:
 *     Export::prose();
 *   - in a list read from the database (who names this person as a witness, who is linked to
 *     this picture), where webtrees expects a record for every row, someone outside comes as
 *     a record that holds nothing and says of itself that it is confidential: webtrees then
 *     drops it from the list as it drops every record the reader may not see.
 */
final class Limit
{
    /** A record as the export hands it out. */
    public static function record(string $gedcom): string
    {
        return Export::prose(GedcomPart::within($gedcom, Export::outside(...)), I18N::translate('someone who is not part of this export'));
    }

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

            public function new(string $xref, string $gedcom, string|null $pending, Tree $tree): Individual
            {
                return parent::new($xref, Limit::record($gedcom), $pending, $tree);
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

            public function new(string $xref, string $gedcom, string|null $pending, Tree $tree): Family
            {
                return parent::new($xref, Limit::record($gedcom), $pending, $tree);
            }
        });

        // (a note, a source or a media object is not left out, but its text may name someone who is)
        Registry::noteFactory(new class () extends NoteFactory {
            // (webtrees makes a note without asking new(), unlike a source or a media object: its text is
            // taken in hand where the record is made)
            public function make(string $xref, Tree $tree, string|null $gedcom = null): Note|null
            {
                $gedcom ??= $this->gedcom($xref, $tree);

                return parent::make($xref, $tree, $gedcom === null ? null : Limit::record($gedcom));
            }

            public function new(string $xref, string $gedcom, string|null $pending, Tree $tree): Note
            {
                return parent::new($xref, Limit::record($gedcom), $pending, $tree);
            }
        });

        Registry::sourceFactory(new class () extends SourceFactory {
            public function new(string $xref, string $gedcom, string|null $pending, Tree $tree): Source
            {
                return parent::new($xref, Limit::record($gedcom), $pending, $tree);
            }
        });

        Registry::mediaFactory(new class () extends MediaFactory {
            public function new(string $xref, string $gedcom, string|null $pending, Tree $tree): Media
            {
                return parent::new($xref, Limit::record($gedcom), $pending, $tree);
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

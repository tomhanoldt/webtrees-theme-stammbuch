<?php

declare(strict_types=1);

namespace Stammbaum;

use Fisharebest\ExtCalendar\GregorianCalendar;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Date;
use Fisharebest\Webtrees\Date\GregorianDate;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Source;
use Fisharebest\Webtrees\Services\UserService;
use Fisharebest\Webtrees\Tree;
use Illuminate\Support\Collection;

use function array_filter;
use function array_map;
use function array_unique;
use function array_values;
use function ctype_digit;
use function html_entity_decode;
use function in_array;
use function is_array;
use function max;
use function preg_match;
use function preg_match_all;
use function sprintf;
use function str_contains;
use function str_replace;
use function strip_tags;
use function trim;

/**
 * Reads a tree through the webtrees API, so webtrees' privacy rules apply, and
 * returns the raw people and families for the browser. Everything that depends
 * on the chosen anchor (generations, confidence, layout) is computed in
 * resources/js/graph.js, not here.
 *
 * In a static export (Export.php) it reads only the people and families the export is for:
 * whoever is outside is in nothing it returns, and neither is anything about accounts or
 * about changes that wait to be checked.
 */
final class GraphExtractor
{
    /** @var array<string,string> source xref => title */
    private array $sources = [];

    /** @var array<string,list<string>> source xref => the media at the source itself (its facsimiles) */
    private array $sourceMedia = [];

    /** @var array<string,array<string,mixed>> media xref => files, only those something points at */
    private array $media = [];

    /** In a static export: who has taken a task is not said, only that someone has (tasks()). */
    public const TAKEN = '*';

    /** Level-1 tags that are not events: they are shown elsewhere or not at all. */
    private const NOT_EVENTS = ['NAME', 'SEX', 'FAMC', 'FAMS', 'SOUR', 'NOTE', 'OBJE', 'CHAN', 'RESN', 'FILE', 'REFN', 'HUSB', 'WIFE', 'CHIL'];

    public function __construct(private readonly Tree $tree)
    {
    }

    /**
     * The family as the Stammbaum's map needs it to draw, list and search: everyone with name,
     * dates, occupation, how well they are sourced and how they are tied into the family. What
     * only shows when someone looks at one person (notes, events with their notes and sources,
     * pictures) is not read at all: details() brings it for that person.
     *
     * @return array{people: list<array<string,mixed>>, families: list<array<string,mixed>>, pending: array<string,mixed>}
     */
    public function chart(): array
    {
        return $this->read(false);
    }

    /**
     * The family for the pages that count and list (statistics, people, anniversaries): chart()
     * and what happened to everyone, their events with place, date, sources and pictures. The
     * notes written at people and events are not read: they are most of what is on record
     * (three of four megabytes on 2026-12-22), and only one person's panel shows them.
     *
     * @return array{people: list<array<string,mixed>>, families: list<array<string,mixed>>, pending: array<string,mixed>, sources: array<string,string>, media: array<string,mixed>}
     */
    public function facts(): array
    {
        return $this->read(true) + ['sources' => $this->sources, 'media' => $this->media];
    }

    /**
     * Everything on record about one person, notes included, their events in order of time (it
     * is read as a life story), with the families they are a partner in (their marriages are
     * part of that story), the names of the sources these name, the facsimiles that lie at
     * those sources (`sourceMedia`) and the pictures. A person the member may not see comes as
     * everywhere: name and place in the family, nothing else. `names`: the people the texts name
     * (`@I12@`, as the research writes it) whom the member may see, each with their name and
     * their own page, for a page that does not have the whole family to look them up in.
     *
     * @return array{person: array<string,mixed>, families: list<array<string,mixed>>, sources: array<string,string>, sourceMedia: array<string,list<string>>, media: array<string,mixed>, names: array<string,array{label:string,url:string}>}
     */
    public function details(Individual $individual): array
    {
        $person   = $this->person($individual, true, true);
        $families = $individual->canShow()
            ? $individual->spouseFamilies()->filter(static fn (Family $f): bool => $f->canShow())->map(fn (Family $f): array => $this->family($f, true, true))->values()->all()
            : [];

        $names = [];
        foreach (GedcomText::named([$person, $families]) as $id) {
            $named = Registry::individualFactory()->make($id, $this->tree);
            if ($named instanceof Individual && $named->canShowName()) {
                $names[$id] = ['label' => self::name($this->text($named->fullName())), 'url' => $named->url()];
            }
        }

        return ['person' => $person, 'families' => $families, 'sources' => $this->sources, 'sourceMedia' => $this->sourceMedia, 'media' => $this->media, 'names' => $names];
    }

    /**
     * Everyone and every family the member may see, with or without their events (`$events`),
     * never with notes, and the changes that wait to be checked.
     *
     * @return array{people: list<array<string,mixed>>, families: list<array<string,mixed>>, pending: array<string,mixed>}
     */
    private function read(bool $events): array
    {
        // (an export shows the tree as it is accepted: what waits is not part of it)
        $pending = Export::on() ? new Collection() : DB::table('change')
            ->where('gedcom_id', '=', $this->tree->id())
            ->where('status', '=', 'pending')
            ->orderBy('change_id')
            ->get(['xref', 'user_id', 'change_time']);

        [$individuals, $unions] = $this->rows($events);

        $people = $individuals
            ->map(fn (object $row): Individual => Registry::individualFactory()->new($row->i_id, $row->i_gedcom, null, $this->tree))
            ->sortBy(static fn (Individual $i): string => $i->xref(), SORT_NATURAL)
            ->map(fn (Individual $i): array => $this->person($i, $events, false))
            ->values()
            ->all();

        $families = $unions
            ->map(fn (object $row): Family => Registry::familyFactory()->new($row->f_id, $row->f_gedcom, null, $this->tree))
            ->filter(static fn (Family $f): bool => $f->canShow())
            ->sortBy(static fn (Family $f): string => $f->xref(), SORT_NATURAL)
            ->map(fn (Family $f): array => $this->family($f, $events, false))
            ->values()
            ->all();

        $mine = $pending->filter(static fn (object $c): bool => (int) $c->user_id === Auth::id())
            ->unique('xref')
            ->map(static fn (object $c): array => ['xref' => (string) $c->xref, 'time' => (string) $c->change_time])
            ->values()
            ->all();

        return [
            'people'   => $people,
            'families' => $families,
            'pending'  => ['xrefs' => $pending->pluck('xref')->unique()->values()->all(), 'mine' => $mine],
        ];
    }

    /**
     * Who is whose child and partner, and nothing else: for a page that only has to know who
     * belongs to whom (whose stories are "mine"). Read as chart() reads it, so the same people
     * and families are there; without names, dates, events and notes it takes a fraction of the
     * time.
     *
     * @return array{people: list<array{id:string,famc:string,status:string,fams:list<string>}>, families: list<array{id:string,husband:string,wife:string,children:list<string>}>}
     */
    public function skeleton(): array
    {
        [$individuals, $unions] = $this->rows(false);

        $people = $individuals
            ->map(fn (object $row): Individual => Registry::individualFactory()->new($row->i_id, $row->i_gedcom, null, $this->tree))
            ->map(fn (Individual $i): array => ['id' => $i->xref()] + $this->links($i))
            ->values()
            ->all();

        $families = $unions
            ->map(fn (object $row): Family => Registry::familyFactory()->new($row->f_id, $row->f_gedcom, null, $this->tree))
            ->filter(static fn (Family $f): bool => $f->canShow())
            ->map(static fn (Family $f): array => [
                'id'       => $f->xref(),
                'husband'  => $f->husband()?->xref() ?? '',
                'wife'     => $f->wife()?->xref() ?? '',
                'children' => $f->children()->map(static fn (Individual $i): string => $i->xref())->values()->all(),
            ])
            ->values()
            ->all();

        return ['people' => $people, 'families' => $families];
    }

    /**
     * The family as an outline, from what chart() read: who is who and whose child, with the
     * years of a life. For pages that only name people and follow how they are related (tasks,
     * documents): without events, notes, sources and pictures it is a fraction of the size, and
     * a page does not carry what it does not show.
     *
     * @param array{people: list<array<string,mixed>>, families: list<array<string,mixed>>} $graph
     *
     * @return array{people: list<array<string,mixed>>, families: list<array<string,mixed>>}
     */
    public static function outline(array $graph): array
    {
        // (a year that is "about" or "after" keeps saying so, see when())
        $year = static fn (mixed $when): array|null => is_array($when) && isset($when['year'])
            ? ['year' => $when['year'], ...(($when['yearText'] ?? '') !== '' ? ['yearText' => $when['yearText']] : [])]
            : null;

        return [
            'people'   => array_map(static fn (array $p): array => [
                'id' => $p['id'], 'label' => $p['label'], 'surname' => $p['surname'] ?? '', 'aka' => $p['aka'] ?? [], 'sex' => $p['sex'] ?? 'U', 'private' => $p['private'] ?? false,
                'famc' => $p['famc'] ?? '', 'status' => $p['status'] ?? '', 'fams' => $p['fams'] ?? [], 'refn' => $p['refn'] ?? [],
                'birth' => $year($p['birth'] ?? null), 'death' => $year($p['death'] ?? null),
            ], $graph['people']),
            'families' => array_map(static fn (array $f): array => ['id' => $f['id'], 'husband' => $f['husband'], 'wife' => $f['wife'], 'children' => $f['children']], $graph['families']),
        ];
    }

    /**
     * What a date says about its year, from its GEDCOM qualifiers and the first and last year
     * it allows: "about" (ABT, CAL, EST, INT), "before" (BEF, TO), "after" (AFT, FROM) or
     * "between" two different years (BET … AND, FROM … TO); "" for a plain date, and for a
     * span inside one year.
     *
     * @return array{0:string,1:int,2:int} the kind and the years it speaks of
     */
    public static function yearKind(string $qual1, string $qual2, int $from, int $to): array
    {
        if ($qual2 !== '') {
            return $from === $to ? ['', $from, $from] : ['between', $from, $to];
        }

        return match ($qual1) {
            'ABT', 'CAL', 'EST', 'INT' => ['about', $from, $from],
            'BEF', 'TO'                => ['before', $to, $to],
            'AFT', 'FROM'              => ['after', $from, $from],
            default                    => ['', $from, $from],
        };
    }

    /**
     * The years of a life in one line, as graph.js writes them (lifespan): "1860–1917",
     * "*1860", "†1917". A year that is "about" or "after" keeps saying so (`yearText`):
     * "about 1860 – after 1917" is someone last seen alive in 1917, not someone who died then.
     *
     * @param array<string,mixed>|null $birth
     * @param array<string,mixed>|null $death
     */
    public static function lifespan(?array $birth, ?array $death): string
    {
        $said  = static fn (?array $when): string => ($when['year'] ?? null) ? (($when['yearText'] ?? '') !== '' ? $when['yearText'] : (string) $when['year']) : '';
        $wordy = static fn (?array $when): bool => ($when['yearText'] ?? '') !== '';
        $b     = $said($birth);
        $d     = $said($death);

        return match (true) {
            $b !== '' && $d !== '' => $b . ($wordy($birth) || $wordy($death) ? ' – ' : '–') . $d,
            $b !== ''              => ($wordy($birth) ? '* ' : '*') . $b,
            $d !== ''              => ($wordy($death) ? '† ' : '†') . $d,
            default                => '',
        };
    }

    /**
     * The research tasks (_TODO at people and families, docs/operations.md
     * "Aufgaben") as they stand now, pending changes included: taking over
     * or finishing a task is a suggestion, but everybody needs to see it at
     * once, or two people take the same task. A task changed by a pending
     * edit carries `pending`.
     *
     * In a static export: the tasks at the people and families the export is for, as they are
     * accepted, and nothing about accounts: a task that somebody has taken says so with
     * `TAKEN` in place of who it is, and `users` is empty.
     *
     * @return array{tasks: list<array<string,mixed>>, media: array<string,mixed>, users: array<string,string>}
     */
    public function tasks(): array
    {
        $like  = '%' . "\n1 _TODO" . '%';
        $xrefs = DB::table('individuals')->where('i_file', '=', $this->tree->id())->where('i_gedcom', 'LIKE', $like)->pluck('i_id')
            ->merge(DB::table('families')->where('f_file', '=', $this->tree->id())->where('f_gedcom', 'LIKE', $like)->pluck('f_id'));
        if (!Export::on()) {
            $xrefs = $xrefs->merge(DB::table('change')->where('gedcom_id', '=', $this->tree->id())->where('status', '=', 'pending')->where('new_gedcom', 'LIKE', $like)->pluck('xref'));
        }
        $xrefs = $xrefs->unique()->sort(SORT_NATURAL);

        $tasks = [];
        foreach ($xrefs as $xref) {
            if (Export::outside((string) $xref)) {
                continue;
            }
            $record = Registry::gedcomRecordFactory()->make((string) $xref, $this->tree);
            if (!$record instanceof Individual && !$record instanceof Family || !$record->canShow()) {
                continue;
            }
            foreach ($record->facts(['_TODO'], false, null, true) as $fact) {
                $tasks[] = $this->task($record, $fact);
            }
        }

        if (Export::on()) {
            $tasks = array_map(static fn (array $task): array => ['user' => $task['user'] !== '' ? self::TAKEN : ''] + $task, $tasks);

            return ['tasks' => $tasks, 'media' => $this->media, 'users' => []];
        }

        $users = [];
        $service = Registry::container()->get(UserService::class);
        foreach ($tasks as $task) {
            if ($task['user'] !== '' && !isset($users[$task['user']])) {
                $users[$task['user']] = $service->findByUserName($task['user'])?->realName() ?? $task['user'];
            }
        }

        return ['tasks' => $tasks, 'media' => $this->media, 'users' => $users];
    }

    /**
     * One task, as resources/js/tasks.js of the Aufgaben module reads it.
     *
     * @return array<string,mixed>
     */
    public function task(Individual|Family $record, Fact $fact): array
    {
        $date     = $fact->date();
        $priority = $fact->attribute('_PRTY');
        $media    = [];
        preg_match_all('/\n2 OBJE @([^@]+)@/', $fact->gedcom(), $refs);
        foreach ($refs[1] as $ref) {
            $xref = $this->mediaRef('@' . $ref . '@');
            if ($xref !== null) {
                $media[] = $xref;
            }
        }

        return [
            'id'       => $fact->id(),
            'record'   => $record->xref(),
            'kind'     => $record instanceof Family ? 'FAM' : 'INDI',
            'people'   => Export::within($record instanceof Family
                ? array_values(array_filter([$record->husband()?->xref(), $record->wife()?->xref()]))
                : [$record->xref()]),
            'title'    => $this->prose(trim(GedcomText::read($fact->gedcom(), '1 _TODO'))),
            'cat'      => $fact->attribute('_CAT'),
            'due'      => $date->isOK() ? ['jd' => $date->minimumJulianDay(), 'text' => $this->text($date->display())] : null,
            'priority' => $priority !== '' && ctype_digit($priority) ? (int) $priority : null,
            'user'     => $fact->attribute('_WT_USER'),
            'stat'     => $fact->attribute('STAT'),
            'sent'     => $this->dateText($fact->attribute('_SENT')),
            'cdate'    => $this->dateText($fact->attribute('_CDATE')),
            // the day of the last action on the task, whichever it was (the Aufgaben module notes it)
            'updated'  => $this->dateText($fact->attribute('_UPDT')),
            // the day it was finished, to show what was finished last first
            'cjd'      => $fact->attribute('_CDATE') !== '' && (new Date($fact->attribute('_CDATE')))->isOK() ? (new Date($fact->attribute('_CDATE')))->minimumJulianDay() : null,
            'data'     => $this->prose(trim(GedcomText::read($fact->gedcom(), '2 DATA'))),
            'fail'     => $this->prose(trim(GedcomText::read($fact->gedcom(), '2 _FAIL'))),
            'cost'     => $fact->attribute('_COST'),
            'way'      => ctype_digit($fact->attribute('_WAY')) ? (int) $fact->attribute('_WAY') : null,
            'note'     => $this->noteRef(trim(GedcomText::read($fact->gedcom(), '2 NOTE'))),
            'media'    => $media,
            // _FOR: the people the task is meant for (docs/operations.md, "Aufgaben")
            'for'      => preg_match_all('/\n2 _FOR @([^@]+)@/', $fact->gedcom(), $for) > 0 ? Export::within(array_values(array_unique($for[1]))) : [],
            'pending'  => $fact->isPendingAddition(),
        ];
    }

    private function dateText(string $gedcom): string
    {
        return $gedcom === '' ? '' : $this->text((new Date($gedcom))->display());
    }

    /**
     * @return array<string,mixed>
     */
    /**
     * Every person and every family of the tree, as the rows of the database.
     *
     * webtrees looks a record up one at a time whenever a person is asked for their families, a
     * family for its people, a fact for its source: hundreds of queries for one page. Handing it
     * the rows that are read here anyway puts them where it looks first (its cache for this
     * request), so those lookups find them. A lookup would have read the very same row, so what
     * is found does not change. With `$events` the pictures are handed over too (events name them).
     *
     * In a static export the rows of whoever is outside it are dropped here, before anything
     * is made of them: so nothing of theirs is read, and neither are the sources and pictures
     * only they name.
     *
     * @return array{0: Collection<int,object>, 1: Collection<int,object>}
     */
    private function rows(bool $events): array
    {
        $tree     = $this->tree;
        $people   = DB::table('individuals')->where('i_file', '=', $tree->id())->get()->reject(static fn (object $row): bool => Export::outside((string) $row->i_id))->values();
        $families = DB::table('families')->where('f_file', '=', $tree->id())->get()->reject(static fn (object $row): bool => Export::outside((string) $row->f_id))->values();
        foreach ($people as $row) {
            Registry::individualFactory()->make($row->i_id, $tree, $row->i_gedcom);
        }
        foreach ($families as $row) {
            Registry::familyFactory()->make($row->f_id, $tree, $row->f_gedcom);
        }
        foreach (DB::table('sources')->where('s_file', '=', $tree->id())->get(['s_id', 's_gedcom']) as $row) {
            Registry::sourceFactory()->make($row->s_id, $tree, $row->s_gedcom);
        }
        if ($events) {
            foreach (DB::table('media')->where('m_file', '=', $tree->id())->get(['m_id', 'm_gedcom']) as $row) {
                Registry::mediaFactory()->make($row->m_id, $tree, $row->m_gedcom);
            }
        }

        return [$people, $families];
    }

    /**
     * How a person is tied into the family: the family they are a child of (the first one, the
     * one the chart follows, with how sure that is) and the families they are a partner in.
     *
     * `linkQuay` is the best citation on that link itself (-1 without one): the record that
     * names the parents is cited there, and it is evidence for the step to them whatever
     * their own records hold.
     *
     * @return array{famc:string,status:string,linkQuay:int,fams:list<string>}
     */
    private function links(Individual $individual): array
    {
        $links = ['famc' => '', 'status' => '', 'linkQuay' => -1, 'fams' => $individual->spouseFamilies()->map(static fn (Family $f): string => $f->xref())->values()->all()];
        foreach ($individual->facts(['FAMC']) as $fact) {
            $family = $fact->target();
            if ($family instanceof Family) {
                $links['famc']     = $family->xref();
                $links['status']   = strtoupper($fact->attribute('STAT'));
                $links['linkQuay'] = $this->factQuay($fact);
                break;
            }
        }

        return $links;
    }

    /**
     * The best QUAY among the citations inside a fact whose source the user may see; -1
     * without one.
     */
    private function factQuay(Fact $fact): int
    {
        $best = -1;
        foreach (GedcomText::citations($fact->gedcom()) as $citation) {
            if ($citation['quay'] > $best && Registry::sourceFactory()->make($citation['source'], $this->tree)?->canShow() === true) {
                $best = $citation['quay'];
            }
        }

        return $best;
    }

    /**
     * One person: what the map draws, lists and searches; with `$events` what happened to them
     * and their pictures; with `$notes` the notes at them and at their events, and the events in
     * order of time, as a life story needs them (putting them in order costs a fifth of reading
     * everyone, and the pages that count and list do not care). What is not asked for is not
     * read, and its keys are not there.
     */
    private function person(Individual $individual, bool $events, bool $notes): array
    {
        $names   = $individual->getAllNames();
        $primary = $names[$individual->getPrimaryName()] ?? ['full' => '', 'surname' => '', 'givn' => ''];
        $label   = self::name($this->text($primary['full']));

        $person = [
            'id'      => $individual->xref(),
            'label'   => $label,
            'given'   => $this->text($primary['givn'] ?? ''),
            'surname' => $this->text($primary['surname'] ?? ''),
            'aka'     => [],
            'sex'     => $individual->sex(),
            'private' => !$individual->canShow(),
            'dead'    => $individual->isDead(),
            'birth'   => null,
            'death'   => null,
            // the person's own picture, small ('' without one): for the view "Zeit"
            'pic'     => '',
            // every occupation on record, for searching and counting; `job` is the one to name them by
            'occupation' => '',
            'job'        => '',
            // `notes`: what was written at the person; `chains`: the chains of evidence that name them
            // (shared notes of the research, each with its number); `cited`: every citation in the record
            ...($notes ? ['notes' => [], 'chains' => [], 'cited' => []] : []),
            ...($events ? ['events' => [], 'media' => []] : []),
            'citations'  => [],
            // the best citation anywhere in the record (-1: none), see below
            'quay'       => -1,
            ...$this->links($individual),
            'url'        => $individual->url(),
            // the research repo's markers (e.g. WIDERLEGT, HILFSPERSON: not a person of the lines)
            'refn'       => $individual->facts(['REFN'])->map(static fn (Fact $f): string => trim($f->value()))->values()->all(),
        ];

        if (!$individual->canShow()) {
            return $person;
        }

        foreach ($names as $index => $name) {
            $other = self::name($this->text($name['full']));
            if ($index !== $individual->getPrimaryName() && $other !== '' && $other !== $label && !in_array($other, $person['aka'], true)) {
                $person['aka'][] = $other;
            }
        }

        // (only someone with a picture at their own record is asked for it: looking costs a query)
        if (str_contains($individual->gedcom(), "\n1 OBJE @")) {
            $person['pic'] = $individual->findHighlightedMediaFile()?->imageUrl(240, 240, 'crop') ?? '';
        }

        $person['birth'] = $this->when($individual->getBirthDate(), $individual->getBirthPlace()->gedcomName());
        $person['death'] = $this->when($individual->getDeathDate(), $individual->getDeathPlace()->gedcomName());

        $jobs = [];
        foreach ($individual->facts(['OCCU']) as $fact) {
            $jobs[] = ['text' => $this->text($fact->value()), 'year' => $fact->date()->isOK() ? $fact->date()->gregorianYear() : null];
        }
        $person['occupation'] = implode('; ', array_filter(array_column($jobs, 'text')));
        $person['job']        = self::mainOccupation($jobs);

        foreach ($individual->facts(['SOUR']) as $fact) {
            $source = $fact->target();
            if ($source === null || !$source->canShow()) {
                continue;
            }
            $this->knowSource($source, $notes);
            $quay = $fact->attribute('QUAY');
            $person['citations'][] = [
                'source' => $source->xref(),
                'quay'   => $quay === '' ? -1 : (int) $quay,
            ];
            $person['quay'] = max($person['quay'], $quay === '' ? -1 : (int) $quay);
        }

        // Most of the evidence does not stand at the person as such but under the name, an
        // event or a residence: how well someone is documented is the best citation anywhere
        // in their record. The citations on the links to families belong to those links.
        foreach ($individual->facts() as $fact) {
            if (!in_array($this->plainTag($fact), ['FAMC', 'FAMS'], true)) {
                $person['quay'] = max($person['quay'], $this->factQuay($fact));
            }
        }

        if (!$events) {
            return $person;
        }

        // the person's picture, large: for whoever wants to look at it (the card's picture opens the viewer)
        $portrait = $notes && $person['pic'] !== '' ? $individual->findHighlightedMediaFile() : null;
        if ($portrait !== null) {
            $person['portrait'] = [
                'full'     => $portrait->imageUrl(1600, 1600, 'contain'),
                'original' => $portrait->downloadUrl('inline'),
                'title'    => $this->text($portrait->title() !== '' ? $portrait->title() : $label),
            ];
        }

        foreach ($notes ? $individual->facts(['NOTE']) : [] as $fact) {
            $note = $this->noteText($fact);
            $refn = $this->noteRefn($fact);
            // a story has pages of its own, and a paper of the research is about everyone: neither is a note at this person
            match ($note === '' ? '' : GedcomText::noteKind($refn)) {
                'chain' => $person['chains'][] = ['key' => $refn, 'text' => $note],
                'note'  => $person['notes'][] = $note,
                default => null,
            };
            // the sources a chain names, so the page can show their facsimiles beside its links
            if ($note !== '' && GedcomText::noteKind($refn) === 'chain' && preg_match_all('/@+(S\d+)@+/', $note, $named) > 0) {
                foreach (array_unique($named[1]) as $xref) {
                    $source = Registry::sourceFactory()->make($xref, $this->tree);
                    if ($source !== null && $source->canShow()) {
                        $this->knowSource($source, true);
                    }
                }
            }
        }

        // every citation in the record, with where it stands: the name, an event, the link to the parents
        foreach ($notes ? $individual->facts() : [] as $fact) {
            $tag = $this->plainTag($fact);
            if ($tag === 'SOUR') {
                $source = $fact->target();
                if ($source instanceof Source && $source->canShow()) {
                    $quay = $fact->attribute('QUAY');
                    $person['cited'][] = ['source' => $source->xref(), 'quay' => $quay === '' ? -1 : (int) $quay, 'page' => trim($fact->attribute('PAGE')), 'at' => ''];
                }
                continue;
            }
            foreach (GedcomText::citations($fact->gedcom()) as $citation) {
                $source = Registry::sourceFactory()->make($citation['source'], $this->tree);
                if ($source !== null && $source->canShow()) {
                    $this->knowSource($source, true);
                    $type = $fact->attribute('TYPE');
                    $person['cited'][] = $citation + ['at' => match (true) {
                        $tag === 'FAMC' => I18N::translate('Parents'),
                        $tag === 'FAMS' => I18N::translate('Partners'),
                        $type !== ''    => $this->text($type),
                        default         => $this->text($fact->label()),
                    }];
                }
            }
        }

        foreach ($individual->facts([], $notes) as $fact) {
            if (!$this->isEvent($fact)) {
                continue;
            }
            // tags look like INDI:BIRT; the plain tag is what the label needs
            $person['events'][] = $this->event($fact, $notes);
        }

        foreach ($individual->facts(['OBJE']) as $fact) {
            $xref = $this->mediaRef($fact->value());
            if ($xref !== null) {
                $person['media'][] = $xref;
            }
        }

        return $person;
    }

    /**
     * @return array<string,mixed>
     */
    /** One family; with `$events` what happened to it (part of its partners' life stories), with `$notes` their notes too, in order of time. */
    private function family(Family $family, bool $events, bool $notes): array
    {
        return [
            'id'       => $family->xref(),
            'husband'  => $family->husband()?->xref() ?? '',
            'wife'     => $family->wife()?->xref() ?? '',
            'children' => $family->children()->map(static fn (Individual $i): string => $i->xref())->values()->all(),
            'marriage' => $this->when($family->getMarriageDate(), $family->getMarriagePlace()->gedcomName()),
        ] + ($events ? [
            'events' => $family->facts([], $notes)
                ->filter(fn (Fact $f): bool => $this->isEvent($f))
                ->map(fn (Fact $f): array => $this->event($f, $notes))
                ->values()
                ->all(),
        ] : []);
    }

    /**
     * A name as the pages write it. For a part of a name that is not known (no surname, no
     * given name) webtrees writes three dots, which read as a name cut short: a dash says
     * that there is none.
     */
    public static function name(string $name): string
    {
        return str_replace('…', '–', $name);
    }

    /**
     * The occupation to name someone by, of all that are on record. A career is written as
     * one occupation per station, each with its date; what someone was stands beside them
     * without one. So: the first occupation without a date, else the latest station. (All of
     * them in one line under the name was a wall of text for anyone with a career.)
     *
     * @param list<array{text:string,year:int|null}> $jobs in the order of the record
     */
    public static function mainOccupation(array $jobs): string
    {
        $latest = null;
        foreach ($jobs as $job) {
            if ($job['text'] === '') {
                continue;
            }
            if ($job['year'] === null) {
                return $job['text'];
            }
            if ($latest === null || $job['year'] >= $latest['year']) {
                $latest = $job;
            }
        }

        return $latest['text'] ?? '';
    }

    /**
     * `yearText` is there only for a date that qualifies its year: the year as the cards show
     * it, in the reader's language ("about 1860", "after 1917", "between 1900 and 1905").
     *
     * @return array{text: string, year: int|null, yearText?: string, day: string|null, place: string}|null
     */
    private function when(Date $date, string $place): ?array
    {
        if (!$date->isOK() && $place === '') {
            return null;
        }

        $yearText = '';
        if ($date->isOK()) {
            $calendar = new GregorianCalendar();
            [$from]   = $calendar->jdToYmd($date->minimumJulianDay());
            [$to]     = $calendar->jdToYmd($date->maximumJulianDay());
            [$kind, $from, $to] = self::yearKind($date->qual1, $date->qual2, $from, $to);
            $yearText = match ($kind) {
                'about'   => I18N::translate('about %s', (string) $from),
                'before'  => I18N::translate('before %s', (string) $from),
                'after'   => I18N::translate('after %s', (string) $from),
                'between' => I18N::translate('between %s and %s', (string) $from, (string) $to),
                default   => '',
            };
        }

        return [
            'text'  => $date->isOK() ? $this->text($date->display()) : '',
            'year'  => $date->isOK() ? $date->gregorianYear() : null,
            ...($yearText !== '' ? ['yearText' => $yearText] : []),
            'day'   => $this->day($date),
            'place' => $place,
        ];
    }

    /**
     * Month and day ("MM-DD") of a date known to the day in the Gregorian
     * calendar, for anniversaries; null for anything vaguer ("about 1900",
     * "between ...", a month only) or in another calendar.
     */
    private function day(Date $date): ?string
    {
        $min = $date->minimumDate();
        if (!$date->isOK() || $date->qual1 !== '' || $date->qual2 !== '' || !$min instanceof GregorianDate || $min->day === 0) {
            return null;
        }

        return sprintf('%02d-%02d', $min->month, $min->day);
    }

    /**
     * One event with everything attached to it, so the browser can show it
     * without a second request: date, place, value, notes, sources and media.
     * The GEDCOM of the fact is walked line by line because the project writes
     * a QUAY under notes as well as under citations.
     *
     * @return array<string,mixed>
     */
    private function event(Fact $fact, bool $notes): array
    {
        $type  = $fact->attribute('TYPE');
        $value = $fact->value();
        $event = [
            'tag'     => $this->plainTag($fact),
            'label'   => $type !== '' ? $this->text($type) : $this->text($fact->label()),
            'date'    => $fact->date()->isOK() ? $this->text($fact->date()->display()) : '',
            'year'    => $fact->date()->isOK() ? $fact->date()->gregorianYear() : null,
            // the first year the date can mean (`year` is the middle of a span), and whether the date
            // says more than a day, a month or a year: "about", "before", "from … to …"
            'from'    => $fact->date()->isOK() ? (new GregorianCalendar())->jdToYmd($fact->date()->minimumJulianDay())[0] : null,
            'vague'   => $fact->date()->isOK() && $fact->date()->qual1 !== '',
            'place'   => $fact->place()->gedcomName(),
            'value'   => preg_match('/^@.+@$/', $value) === 1 ? '' : $this->text($value),
            ...($notes ? ['notes' => []] : []),
            'sources' => [],
            'media'   => [],
        ];

        $context = null; // the level-2 structure the current deeper lines belong to
        foreach (preg_split('/\r?\n/', $fact->gedcom()) ?: [] as $line) {
            if (preg_match('/^(\d+) (\w+) ?(.*)$/', $line, $m) !== 1) {
                continue;
            }
            [, $level, $tag, $rest] = $m;
            if ($level === '2') {
                $context = null;
                if ($tag === 'NOTE') {
                    if ($notes) {
                        $event['notes'][] = ['text' => $this->noteRef($rest), 'quay' => -1];
                        $context = 'note';
                    }
                } elseif ($tag === 'SOUR' && preg_match('/^@(.+)@$/', $rest, $s) === 1) {
                    $source = Registry::sourceFactory()->make($s[1], $this->tree);
                    if ($source !== null && $source->canShow()) {
                        $this->knowSource($source, $notes);
                        $event['sources'][] = ['source' => $source->xref(), 'quay' => -1, 'page' => ''];
                        $context = 'sour';
                    }
                } elseif ($tag === 'OBJE') {
                    $xref = $this->mediaRef($rest);
                    if ($xref !== null) {
                        $event['media'][] = $xref;
                    }
                }
            } elseif ($level === '3' && $context !== null) {
                if ($tag === 'QUAY') {
                    $key = $context === 'note' ? 'notes' : 'sources';
                    $event[$key][array_key_last($event[$key])]['quay'] = (int) $rest;
                } elseif ($context === 'sour' && $tag === 'PAGE') {
                    $event['sources'][array_key_last($event['sources'])]['page'] = trim($rest);
                } elseif ($context === 'note' && ($tag === 'CONT' || $tag === 'CONC')) {
                    $last = array_key_last($event['notes']);
                    $event['notes'][$last]['text'] .= ($tag === 'CONT' ? "\n" : '') . $rest;
                } elseif ($context === 'sour' && $tag === 'OBJE') {
                    $xref = $this->mediaRef($rest);
                    if ($xref !== null) {
                        $event['media'][] = $xref;
                    }
                }
            }
        }

        return $event;
    }

    /** INDI:BIRT => BIRT */
    private function plainTag(Fact $fact): string
    {
        $tag = $fact->tag();

        return substr($tag, (int) strrpos($tag, ':') + (str_contains($tag, ':') ? 1 : 0));
    }

    private function isEvent(Fact $fact): bool
    {
        $tag = $this->plainTag($fact);

        return !in_array($tag, self::NOT_EVENTS, true) && !str_starts_with($tag, '_');
    }

    private function noteRef(string $value): string
    {
        if (preg_match('/^@(.+)@$/', $value, $m) === 1) {
            $note = Registry::noteFactory()->make($m[1], $this->tree);

            return $note !== null && $note->canShow() ? $this->prose(trim($note->getNote())) : '';
        }

        return $this->prose($value);
    }

    /** Registers a media record the first time something points at it. */
    private function mediaRef(string $value): ?string
    {
        if (preg_match('/^@(.+)@$/', $value, $m) !== 1) {
            return null;
        }
        $xref = $m[1];
        if (isset($this->media[$xref])) {
            return $xref;
        }
        $media = Registry::mediaFactory()->make($xref, $this->tree);
        if ($media === null || !$media->canShow()) {
            return null;
        }
        $this->knowMedia($media);

        return $xref;
    }

    /**
     * A media record's title and files (thumbnails, full size), once it is known.
     *
     * @return array<string,mixed>|null
     */
    public function mediaInfo(string $xref): array|null
    {
        return $this->media[$xref] ?? null;
    }

    /**
     * Registers a media record, for one created in this request: webtrees
     * keeps the pending changes of a request, so make() would not find it.
     */
    public function knowMedia(Media $media): void
    {
        $files = [];
        foreach ($media->mediaFiles() as $file) {
            $isImage = $file->isImage();
            // a file that is the address of a video on YouTube or Vimeo: the page gets the video's id and plays it when asked
            $video = $file->isExternal() ? Video::id($file->filename()) : '';
            $files[] = [
                'title' => $this->text($file->title() !== '' ? $file->title() : ($video !== '' ? $media->fullName() : $file->filename())),
                'type'  => $this->text($file->type()),
                'image' => $isImage,
                'video' => $video,
                'thumb' => $isImage ? $file->imageUrl(360, 360, 'contain') : '',
                'full'  => match (true) {
                    $isImage      => $file->imageUrl(1600, 1600, 'contain'),
                    $video !== '' => Video::watchUrl($video),
                    default       => $file->downloadUrl('inline'),
                },
                // the picture as it was loaded: what the viewer fetches when a reader enlarges it, and what it saves
                'original' => $isImage ? $file->downloadUrl('inline') : '',
            ];
        }
        $this->media[$media->xref()] = ['title' => $this->text($media->fullName()), 'url' => $media->url(), 'files' => $files];
    }

    /**
     * Registers a source the first time something cites it: its title, and with `$media` the
     * facsimiles that lie at the source itself.
     */
    private function knowSource(Source $source, bool $media): void
    {
        $xref = $source->xref();
        $this->sources[$xref] ??= $this->text($source->fullName());
        if ($media && !isset($this->sourceMedia[$xref])) {
            $this->sourceMedia[$xref] = [];
            foreach ($source->facts(['OBJE']) as $fact) {
                $file = $this->mediaRef($fact->value());
                if ($file !== null) {
                    $this->sourceMedia[$xref][] = $file;
                }
            }
        }
    }

    /** The REFN of a shared note ('' for a note written in place, or one without a REFN). */
    private function noteRefn(Fact $fact): string
    {
        if (preg_match('/^@.+@$/', $fact->value()) !== 1) {
            return '';
        }
        $note = $fact->target();

        return $note !== null && $note->canShow() ? trim($note->facts(['REFN'])->first()?->value() ?? '') : '';
    }

    private function noteText(Fact $fact): string
    {
        $value = $fact->value();
        if (preg_match('/^@.+@$/', $value) === 1) {
            $note = $fact->target();

            return $note !== null && $note->canShow() ? $this->prose(trim($note->getNote())) : '';
        }

        return $this->prose(trim($value));
    }

    /** webtrees returns names and dates as HTML; the browser wants plain text. */
    /** A text someone wrote. In a static export, where it names someone outside by their record (`@I12@`), their name stands there as words. */
    private function prose(string $text): string
    {
        return Export::on() ? Export::prose($text, I18N::translate('someone who is not part of this export')) : $text;
    }

    private function text(string $html): string
    {
        return trim(html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    }
}

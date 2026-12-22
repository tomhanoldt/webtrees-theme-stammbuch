<?php

declare(strict_types=1);

namespace Dokumente;

use Aufgaben\AufgabenModule;
use DateTimeImmutable;
use Fig\Http\Message\StatusCodeInterface;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Contracts\UserInterface;
use Fisharebest\Webtrees\Date;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Personen\PersonenModule;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\UploadedFileInterface;
use Psr\Http\Server\RequestHandlerInterface;
use RuntimeException;
use Stammbaum\GraphExtractor;
use Stammbaum\ModuleTranslations;
use Stammbaum\StammbaumModule;

use function array_filter;
use function array_map;
use function array_reverse;
use function array_slice;
use function array_values;
use function bin2hex;
use function csrf_token;
use function fopen;
use function hash_file;
use function in_array;
use function is_array;
use function is_file;
use function json_decode;
use function json_encode;
use function preg_match;
use function random_bytes;
use function redirect;
use function response;
use function route;
use function str_contains;
use function strip_tags;
use function strtoupper;
use function sys_get_temp_dir;
use function tempnam;
use function trim;
use function unlink;
use function view;

/**
 * Dokumente: members upload certificates, photos and letters with as little
 * effort as possible; the research repo reads and sorts them. Each upload is
 * a document (one or more files: front and back), optionally with people and
 * a few words, saved as a webtrees media object (OBJE) and linked to the
 * people, to the task it was made for, or else to the member's own person
 * marked unassigned. All of it as pending changes (suggestions); nothing
 * past that way. "Meine Dokumente" shows each upload's state, found again
 * after every import by its key (docs/operations.md, "Dokumente").
 *
 * GEDCOM in UploadGedcom.php, pictures in Picture.php (both tested), the
 * browser's logic in resources/js/uploads.js (tested). Needs the Stammbaum
 * module; uses the People module's name search and the Aufgaben module's
 * family lines when they are there.
 */
class DokumenteModule extends AbstractModule implements ModuleCustomInterface, ModuleMenuInterface, RequestHandlerInterface
{
    use ModuleCustomTrait, ModuleTranslations {
        ModuleTranslations::customTranslations insteadof ModuleCustomTrait;
    }
    use ModuleMenuTrait;

    protected const string ROUTE_URL = '/tree/{tree}/dokumente';

    private const string UPLOAD = 'dokumente-upload';

    /** Each member's uploads (keys and checksums): a user setting, so an import cannot lose them. */
    private const string PREF = 'dokumente_uploads';

    /** Pictures are shrunk to this many pixels on their long side. */
    private const int LONG_SIDE = 3000;

    /** PHP takes 50 MB per request; a little room for the form. */
    private const int MAX_FILE = 48 * 1024 * 1024;

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');

        Registry::routeFactory()->routeMap()
            ->get(static::class, static::ROUTE_URL, $this)
            ->extras(['middleware' => [AuthNotRobot::class]]);
        Registry::routeFactory()->routeMap()
            ->post(self::UPLOAD, static::ROUTE_URL, $this);
    }

    public function title(): string
    {
        return I18N::translate('Family documents');
    }

    public function description(): string
    {
        return I18N::translate('Upload certificates, photos and letters for the research, and see what became of them. Every upload is a suggestion. Needs the Stammbaum module.');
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

    public function defaultMenuOrder(): int
    {
        return 6;
    }

    /**
     * No menu entry of its own next to the Aufgaben module: the documents
     * are a tab of the Aufgaben page there (panel()). Without it, its own page.
     */
    public function getMenu(Tree $tree): Menu|null
    {
        return Auth::isMember($tree) && !$this->module('_aufgaben_') instanceof AufgabenModule
            ? new Menu($this->title(), route(static::class, ['tree' => $tree->name()]), 'menu-documents')
            : null;
    }

    /**
     * Where to upload for a task (an Aufgaben task with a photo or a
     * certificate offers it as "Upload"): the documents tab, for that task.
     */
    public function uploadUrl(Tree $tree, string $record, string $task): string
    {
        $aufgaben = $this->module('_aufgaben_');
        $page     = $aufgaben instanceof AufgabenModule ? route(AufgabenModule::class, ['tree' => $tree->name()]) : route(static::class, ['tree' => $tree->name()]);

        return $page . '#dokumente=' . $record . ':' . $task;
    }

    /* ---------- page, or a part of the Aufgaben page ---------- */

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this, ModuleMenuInterface::class, $tree, $user);
        if (!$this->module('_stammbaum_') instanceof StammbaumModule) {
            throw new HttpNotFoundException(I18N::translate('The Documents page needs the Stammbaum module.'));
        }

        if (($request->getAttribute('route')->name ?? '') === self::UPLOAD) {
            return $this->upload($request, $tree);
        }
        // the documents are a tab of the Aufgaben page; old links lead there
        if ($this->module('_aufgaben_') instanceof AufgabenModule) {
            return redirect(route(AufgabenModule::class, ['tree' => $tree->name()]) . '#dokumente');
        }

        $extractor = new GraphExtractor($tree);
        $graph     = $extractor->extract();
        $panel     = $this->panel($tree, $graph['people'], $graph['families'], $extractor);

        return $this->viewResponse($this->name() . '::page', [
            'title' => $this->title(),
            'tree'  => $tree,
            'panel' => $panel['html'],
            'css'   => $panel['css'],
            'js'    => [$this->module('_stammbaum_')->assetUrl('js/graph.js'), ...$panel['js']],
        ]);
    }

    /**
     * The uploading and "My documents" as a part of a page: the outline,
     * its data (the people and families the page already has) and the
     * scripts it needs besides graph.js (and tasks.js, which the Aufgaben
     * page has anyway).
     *
     * @param list<array<string,mixed>> $people
     * @param list<array<string,mixed>> $families
     *
     * @return array{html: string, css: string, js: list<string>}
     */
    public function panel(Tree $tree, array $people, array $families, GraphExtractor|null $extractor = null): array
    {
        $extractor ??= new GraphExtractor($tree);
        $tasks    = $extractor->tasks();
        $myself   = $tree->getUserPreference(Auth::user(), UserInterface::PREF_TREE_ACCOUNT_XREF);
        $personen = $this->module('_personen_');
        $aufgaben = $this->module('_aufgaben_');

        // to say whom a document is about, the page needs names and family lines, nothing more
        ['people' => $people, 'families' => $families] = GraphExtractor::outline(['people' => $people, 'families' => $families]);

        $data = [
            'people'   => $people,
            'families' => $families,
            'myself'   => $myself,
            'canAct'   => Auth::isEditor($tree),
            'csrf'     => csrf_token(),
            // open tasks: the panel names the one it was opened for
            'tasks'    => array_values(array_map(
                static fn (array $t): array => ['record' => $t['record'], 'id' => $t['id'], 'title' => $t['title']],
                array_filter($tasks['tasks'], static fn (array $t): bool => $t['stat'] !== 'completed')
            )),
            'uploads'  => $this->myUploads($tree, $myself, $tasks['tasks'], $extractor),
            'urls'     => [
                'upload' => route(self::UPLOAD, ['tree' => $tree->name()]),
                'person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__']),
                'task'   => $aufgaben instanceof AufgabenModule ? route('aufgaben-task', ['tree' => $tree->name(), 'xref' => '__XREF__', 'task' => '__TASK__']) : '',
            ],
            'i18n'     => $this->scriptTranslations(),
            'lang'     => I18N::languageTag(),
        ];

        $js = [];
        if ($personen instanceof PersonenModule) {
            $js[] = $personen->assetUrl('js/suggest.js');
        }
        if ($aufgaben instanceof AufgabenModule) {
            $js[] = $aufgaben->assetUrl('js/tasks.js');
        }
        $js[] = $this->assetUrl('js/uploads.js');
        $js[] = $this->assetUrl('js/page.js');

        return [
            'html' => view($this->name() . '::panel', ['json' => json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)]),
            'css'  => $this->assetUrl('css/dokumente.css'),
            'js'   => $js,
        ];
    }

    /* ---------- upload: one document per request ---------- */

    private function upload(ServerRequestInterface $request, Tree $tree): ResponseInterface
    {
        if (!Auth::isEditor($tree)) {
            return $this->fail(I18N::translate('Your account cannot upload anything here.'), StatusCodeInterface::STATUS_FORBIDDEN);
        }
        // with this preference webtrees would accept the upload at once, past the suggestions
        if (Auth::user()->getPreference(UserInterface::PREF_AUTO_ACCEPT_EDITS) === '1') {
            return $this->fail(I18N::translate('Your account accepts its own changes automatically. Uploads must stay suggestions: switch that off under My account.'), StatusCodeInterface::STATUS_CONFLICT);
        }

        $files   = $request->getUploadedFiles()['files'] ?? [];
        $files   = is_array($files) ? array_values(array_filter($files, static fn ($f): bool => $f instanceof UploadedFileInterface && $f->getError() !== UPLOAD_ERR_NO_FILE)) : [];
        $text    = trim(Validator::parsedBody($request)->string('text', ''));
        $persons = Validator::parsedBody($request)->array('persons');
        $task    = trim(Validator::parsedBody($request)->string('task', ''));
        if ($files === []) {
            return $this->fail(I18N::translate('Please choose at least one file.'), StatusCodeInterface::STATUS_UNPROCESSABLE_ENTITY);
        }

        $now    = new DateTimeImmutable('now');
        $key    = UploadGedcom::key($now, bin2hex(random_bytes(4)));
        $stored = [];
        try {
            foreach ($files as $n => $file) {
                $stored[] = $this->store($tree, $file, $key, $n + 1);
            }
        } catch (RuntimeException $e) {
            foreach ($stored as $s) {
                $tree->mediaFilesystem()->delete($s['path']);
            }

            return $this->fail($e->getMessage(), StatusCodeInterface::STATUS_UNPROCESSABLE_ENTITY);
        }

        // where it belongs: the people chosen, the task, or else the member's own person (unassigned)
        $people = [];
        foreach ($persons as $xref) {
            $person = Registry::individualFactory()->make((string) $xref, $tree);
            if ($person instanceof Individual && $person->canEdit()) {
                $people[] = $person;
            }
        }
        [$taskRecord, $taskFact] = $this->taskOf($tree, $task);
        $myself     = Registry::individualFactory()->make($tree->getUserPreference(Auth::user(), UserInterface::PREF_TREE_ACCOUNT_XREF), $tree);
        $unassigned = $people === [] && $taskFact === null;

        $date   = strtoupper($now->format('j M Y'));
        $gedcom = UploadGedcom::media($stored, $text, Auth::user()->userName(), $date, $key, $unassigned);
        $media  = $tree->createMediaObject($gedcom);

        foreach ($people as $person) {
            $person->createFact('1 OBJE @' . $media->xref() . '@', true);
        }
        if ($taskRecord !== null && $taskFact !== null) {
            $taskRecord->updateFact($taskFact->id(), UploadGedcom::addToTask($taskFact->gedcom(), $media->xref()), true);
        }
        if ($unassigned && $myself instanceof Individual && $myself->canEdit()) {
            $myself->createFact('1 OBJE @' . $media->xref() . '@', true);
        }

        $this->remember($key, array_map(static fn (array $s): string => $s['sha'], $stored));

        $extractor = new GraphExtractor($tree);
        $extractor->knowMedia($media);

        return response(['upload' => $this->summary($media, $tree, [], $extractor, (string) ($myself?->xref() ?? ''))]);
    }

    /**
     * One file: checked by its contents, a picture made fit (upright, at
     * most LONG_SIDE pixels, HEIC as JPEG), stored under uploads/ with a
     * name from the key, its checksum taken.
     *
     * @return array{path: string, form: string, sha: string, name: string}
     */
    private function store(Tree $tree, UploadedFileInterface $file, string $key, int $n): array
    {
        if ($file->getError() !== UPLOAD_ERR_OK || $file->getSize() > self::MAX_FILE) {
            throw new RuntimeException(I18N::translate('A file could not be uploaded. Files can be at most %s MB.', I18N::number(48)));
        }
        $tmp = tempnam(sys_get_temp_dir(), 'upl');
        $file->moveTo($tmp);
        try {
            $kind = Picture::fit($tmp, self::LONG_SIDE);
            if ($kind === null) {
                throw new RuntimeException(I18N::translate('Only pictures and PDF files can be uploaded.'));
            }
            $path   = UploadGedcom::path($key, $n, $kind);
            $stream = fopen($tmp, 'rb');
            $tree->mediaFilesystem()->writeStream($path, $stream);

            return ['path' => $path, 'form' => $kind, 'sha' => (string) hash_file('sha256', $tmp), 'name' => (string) $file->getClientFilename()];
        } finally {
            if (is_file($tmp)) {
                unlink($tmp);
            }
        }
    }

    /**
     * The task an upload was made for ("XREF:fact id"), if it still exists.
     *
     * @return array{0: Individual|Family|null, 1: Fact|null}
     */
    private function taskOf(Tree $tree, string $ref): array
    {
        if (preg_match('/^([A-Za-z0-9_.-]+):([0-9a-f]+)$/', $ref, $m) !== 1) {
            return [null, null];
        }
        $record = Registry::gedcomRecordFactory()->make($m[1], $tree);
        if (!$record instanceof Individual && !$record instanceof Family || !$record->canEdit()) {
            return [null, null];
        }
        foreach ($record->facts(['_TODO'], false, null, true) as $fact) {
            if ($fact->id() === $m[2]) {
                return [$record, $fact];
            }
        }

        return [null, null];
    }

    /** @param list<string> $sha */
    private function remember(string $key, array $sha): void
    {
        $list   = $this->remembered();
        $list[] = ['key' => $key, 'sha' => $sha];
        Auth::user()->setPreference(self::PREF, (string) json_encode(array_slice($list, -500)));
    }

    /** @return list<array{key: string, sha: list<string>}> */
    private function remembered(): array
    {
        $list = json_decode(Auth::user()->getPreference(self::PREF, '[]'), true);

        return is_array($list) ? array_values(array_filter($list, static fn ($u): bool => is_array($u) && isset($u['key']))) : [];
    }

    /* ---------- my documents ---------- */

    /**
     * The member's uploads as they stand now, newest first: each found by
     * its key (the upload record or the file name) or, should both be gone,
     * by a file's checksum.
     *
     * @param list<array<string,mixed>> $tasks
     *
     * @return list<array<string,mixed>>
     */
    private function myUploads(Tree $tree, string $myself, array $tasks, GraphExtractor $extractor): array
    {
        $mine = $this->remembered();
        if ($mine === []) {
            return [];
        }
        // every media object that came in by upload, accepted or pending
        $xrefs = DB::table('media')->where('m_file', '=', $tree->id())->where('m_gedcom', 'LIKE', '%uploads/%')->pluck('m_id')
            ->merge(DB::table('change')->where('gedcom_id', '=', $tree->id())->where('status', '=', 'pending')->where('new_gedcom', 'LIKE', '0 @%@ OBJE%uploads/%')->pluck('xref'))
            ->unique();
        $records = [];
        foreach ($xrefs as $xref) {
            $media = Registry::mediaFactory()->make((string) $xref, $tree);
            if ($media instanceof Media && $media->canShow()) {
                $records[$media->xref()] = $media;
            }
        }
        $found = [];
        foreach (UploadGedcom::match($mine, array_map(static fn (Media $m): string => $m->gedcom(), $records)) as $key => $xref) {
            $found[$key] = $this->summary($records[$xref], $tree, $tasks, $extractor, $myself);
        }
        $out = [];
        foreach (array_reverse($mine) as $u) {
            $out[] = $found[$u['key']] ?? ['key' => $u['key'], 'xref' => '', 'title' => '', 'date' => '', 'files' => [], 'pending' => true, 'linked' => [], 'unassigned' => false, 'question' => null, 'missing' => true];
        }

        return $out;
    }

    /**
     * One upload for the page: title, files (thumbnails), and what the state
     * is made of: pending, who links to it, unassigned, a question back.
     *
     * @param list<array<string,mixed>> $tasks
     *
     * @return array<string,mixed>
     */
    private function summary(Media $media, Tree $tree, array $tasks, GraphExtractor $extractor, string $myself): array
    {
        $read   = UploadGedcom::read($media->gedcom()) ?? ['key' => '', 'date' => '', 'unassigned' => false];
        $linked = DB::table('link')->where('l_file', '=', $tree->id())->where('l_to', '=', $media->xref())->pluck('l_from')
            ->map(static fn ($from): string => Registry::gedcomRecordFactory()->make((string) $from, $tree)?->tag() ?? '')
            ->filter()->unique()->values()->all();
        $question = null;
        foreach ($tasks as $t) {
            if ($t['stat'] !== 'completed' && in_array($myself, $t['for'], true) && in_array($media->xref(), $t['media'], true)) {
                $question = ['record' => $t['record'], 'id' => $t['id'], 'title' => $t['title']];
                break;
            }
        }
        $extractor->knowMedia($media);
        $info = $extractor->mediaInfo($media->xref()) ?? ['files' => []];

        return [
            'key'        => $read['key'],
            'xref'       => $media->xref(),
            'title'      => trim(strip_tags($media->fullName())),
            'date'       => $read['date'] !== '' ? trim(strip_tags((new Date($read['date']))->display())) : '',
            'files'      => $info['files'],
            'pending'    => $media->isPendingAddition(),
            'linked'     => $linked,
            'unassigned' => $read['unassigned'],
            'question'   => $question,
            'missing'    => false,
        ];
    }

    /* ---------- shared ---------- */

    private function module(string $name): ModuleCustomInterface|null
    {
        $module = Registry::container()->get(ModuleService::class)->findByName($name);

        return $module instanceof ModuleCustomInterface ? $module : null;
    }

    private function fail(string $message, int $status): ResponseInterface
    {
        return response(['error' => $message], $status);
    }
}

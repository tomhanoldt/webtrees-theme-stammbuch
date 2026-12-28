<?php

declare(strict_types=1);

namespace Aufgaben;

use DateTimeImmutable;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Contracts\UserInterface;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleBlockInterface;
use Fisharebest\Webtrees\Module\ModuleBlockTrait;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Module\ModuleTabInterface;
use Fisharebest\Webtrees\Module\ModuleTabTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\MediaFileService;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Fig\Http\Message\StatusCodeInterface;
use InvalidArgumentException;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\UploadedFileInterface;
use Psr\Http\Server\RequestHandlerInterface;
use RuntimeException;
use Dokumente\DokumenteModule;
use Stammbaum\Export;
use Stammbaum\GraphExtractor;
use Stammbaum\ModuleTranslations;
use Stammbaum\StammbaumModule;

use function array_filter;
use function array_unique;
use function array_values;
use function bin2hex;
use function max;
use function min;
use function count;
use function csrf_token;
use function date;
use function finfo_buffer;
use function finfo_open;
use function in_array;
use function is_array;
use function json_encode;
use function pathinfo;
use function random_bytes;
use function response;
use function route;
use function strip_tags;
use function strtolower;
use function trim;
use function view;

/**
 * Aufgaben: the family's research tasks. The research repo writes them into
 * the GEDCOM as webtrees research tasks (_TODO with GEDCOM-L tags, spec in
 * docs/operations.md "Aufgaben"); here members see them, take them over,
 * write the letters and report back. Every action is an ordinary webtrees
 * edit and so a pending change (a suggestion) the research repo builds into
 * its GEDCOM; nothing is written past that way and the server sends nothing.
 *
 * The page, a task, the home-page block, the section on the person page and
 * the "My tasks" entry of the account menu. The logic in the browser is in
 * resources/js/tasks.js (tested); the GEDCOM an action writes in
 * TaskChanges.php (tested). Needs the Stammbaum module (GraphExtractor).
 */
class AufgabenModule extends AbstractModule implements ModuleCustomInterface, ModuleMenuInterface, ModuleBlockInterface, ModuleTabInterface, RequestHandlerInterface
{
    use ModuleCustomTrait, ModuleTranslations {
        ModuleTranslations::customTranslations insteadof ModuleCustomTrait;
    }
    use ModuleMenuTrait;
    use ModuleBlockTrait;
    use ModuleTabTrait;

    protected const string ROUTE_URL = '/tree/{tree}/aufgaben';

    protected const string TASK_URL = '/tree/{tree}/aufgaben/{xref}/{task}';

    private const string TASK = 'aufgaben-task';

    private const string ACTION = 'aufgaben-action';

    /** Uploads with the answer: pictures and PDF, at most 48 MB each (PHP takes 50 MB per request). */
    private const int MAX_UPLOAD = 48 * 1024 * 1024;

    private const array UPLOAD_TYPES = [
        'pdf'  => ['application/pdf', 'document'],
        'jpg'  => ['image/jpeg', 'photo'],
        'jpeg' => ['image/jpeg', 'photo'],
        'png'  => ['image/png', 'photo'],
        'gif'  => ['image/gif', 'photo'],
        'webp' => ['image/webp', 'photo'],
    ];

    private const array ACTIONS = ['take', 'release', 'sent', 'done', 'fail', 'reopen'];

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');

        Registry::routeFactory()->routeMap()
            ->get(static::class, static::ROUTE_URL, $this)
            ->extras(['middleware' => [AuthNotRobot::class]]);
        Registry::routeFactory()->routeMap()
            ->get(self::TASK, static::TASK_URL, $this)
            ->extras(['middleware' => [AuthNotRobot::class]]);
        Registry::routeFactory()->routeMap()
            ->post(self::ACTION, static::TASK_URL, $this);
    }

    public function title(): string
    {
        return I18N::translate('Tasks');
    }

    public function description(): string
    {
        return I18N::translate('Research tasks for the family: take one over, write the letter, report the result. Every change is a suggestion. Needs the Stammbaum module.');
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
        return 5;
    }

    public function getMenu(Tree $tree): Menu|null
    {
        return Auth::isMember($tree) ? new Menu($this->title(), route(static::class, ['tree' => $tree->name()]), 'menu-tasks') : null;
    }

    /**
     * For the theme's account menu: the user's own open tasks, with their number.
     */
    public function accountMenu(Tree $tree): Menu|null
    {
        if (!Auth::isMember($tree)) {
            return null;
        }
        $me   = Auth::user()->userName();
        $open = count(array_filter(
            (new GraphExtractor($tree))->tasks()['tasks'],
            static fn (array $t): bool => $t['user'] === $me && $t['stat'] !== 'completed'
        ));
        $label = $open > 0 ? I18N::translate('My tasks (%s)', I18N::number($open)) : I18N::translate('My tasks');

        return new Menu($label, route(static::class, ['tree' => $tree->name()]) . '#mine', 'menu-mytasks');
    }

    /* ---------- page, task, action ---------- */

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this, ModuleMenuInterface::class, $tree, $user);
        $this->stammbaum();

        $route = $request->getAttribute('route');
        $name  = $route->name ?? '';

        if ($name === self::ACTION) {
            return $this->act($request, $tree);
        }

        $data = $this->pageData($tree);
        if ($name === self::TASK) {
            $xref = Validator::attributes($request)->isXref()->string('xref');
            $id   = Validator::attributes($request)->string('task');
            $task = array_values(array_filter($data['tasks'], static fn (array $t): bool => $t['record'] === $xref && $t['id'] === $id))[0] ?? null;
            if ($task === null) {
                throw new HttpNotFoundException(I18N::translate('This task does not exist any more. It may have been changed in the meantime.'));
            }
            $data['task']   = $task['id'];
            $data['sender'] = ['name' => Auth::user()->realName(), 'email' => Auth::user()->email()];

            return $this->viewResponse($this->name() . '::task', [
                'title' => $task['title'],
                'tree'  => $tree,
                'back'  => route(static::class, ['tree' => $tree->name()]),
                'json'  => $this->json($data),
                'css'   => $this->assetUrl('css/aufgaben.css'),
                'js'    => $this->scripts(['js/task.js']),
            ]);
        }

        // the documents (uploading, my documents) as the second tab, when the Dokumente module is there
        $docs = $this->documents()?->panel($tree, $data['people'], $data['families']) ?? ['html' => '', 'css' => '', 'js' => []];

        return $this->viewResponse($this->name() . '::page', [
            'title' => $this->title(),
            'tree'  => $tree,
            'json'  => $this->json($data),
            'css'   => array_values(array_filter([$this->assetUrl('css/aufgaben.css'), $docs['css']])),
            // each script once (both parts want tasks.js)
            'js'    => array_values(array_unique([...$this->scripts([]), ...$docs['js'], $this->assetUrl('js/page.js')])),
            'docs'  => $docs['html'],
        ]);
    }

    /**
     * One action on one task, as a webtrees edit (a pending change). Answers
     * with the task as it is now, or {error} with a message for the user.
     */
    private function act(ServerRequestInterface $request, Tree $tree): ResponseInterface
    {
        if (!Auth::isEditor($tree)) {
            return $this->fail(I18N::translate('Your account cannot change anything here.'), StatusCodeInterface::STATUS_FORBIDDEN);
        }
        // with this preference webtrees would accept the change at once, past the suggestions
        if (Auth::user()->getPreference(UserInterface::PREF_AUTO_ACCEPT_EDITS) === '1') {
            return $this->fail(I18N::translate('Your account accepts its own changes automatically. Tasks must stay suggestions: switch that off under My account.'), StatusCodeInterface::STATUS_CONFLICT);
        }

        $xref   = Validator::attributes($request)->isXref()->string('xref');
        $id     = Validator::attributes($request)->string('task');
        // a Validator keeps its rules: one per field
        $action = Validator::parsedBody($request)->isInArray(self::ACTIONS)->string('action');
        $field  = static fn (string $name): string => Validator::parsedBody($request)->string($name, '');
        $record = Registry::gedcomRecordFactory()->make($xref, $tree);
        if (!$record instanceof Individual && !$record instanceof Family || !$record->canEdit()) {
            return $this->fail(I18N::translate('This task does not exist any more. It may have been changed in the meantime.'), StatusCodeInterface::STATUS_NOT_FOUND);
        }
        $fact = $this->findTask($record, $id);
        if ($fact === null) {
            return $this->fail(I18N::translate('Someone changed this task in the meantime. Reload the page and try again.'), StatusCodeInterface::STATUS_CONFLICT);
        }

        $me        = Auth::user()->userName();
        $today     = TaskChanges::gedcomDate(new DateTimeImmutable('now'));
        $extractor = new GraphExtractor($tree);
        try {
            $gedcom = match ($action) {
                'take'    => TaskChanges::take($fact->gedcom(), $me, $today),
                'release' => TaskChanges::release($fact->gedcom(), $today),
                'sent'    => TaskChanges::sent($fact->gedcom(), $me, $today),
                'done'    => TaskChanges::done(
                    $fact->gedcom(),
                    $me,
                    $this->required($field('result')),
                    max(0, min(50, Validator::parsedBody($request)->integer('way', 0))),
                    $today,
                    $this->storeUploads($request, $tree, I18N::translate('Answer: %s', trim($fact->value())), $extractor)
                ),
                'fail'    => TaskChanges::fail($fact->gedcom(), $me, $this->required($field('reason')), $today),
                'reopen'  => TaskChanges::reopen($fact->gedcom(), $today),
            };
        } catch (InvalidArgumentException | RuntimeException $e) {
            return $this->fail($e->getMessage(), StatusCodeInterface::STATUS_UNPROCESSABLE_ENTITY);
        }

        $record->updateFact($fact->id(), $gedcom, true);

        foreach ($record->facts(['_TODO'], false, null, true) as $now) {
            if ($now->gedcom() === $gedcom) {
                $task = $extractor->task($record, $now);

                return response(['task' => $task, 'media' => $extractor->tasks()['media']]);
            }
        }

        return response(['reload' => true]);
    }

    private function findTask(Individual|Family $record, string $id): Fact|null
    {
        foreach ($record->facts(['_TODO'], false, null, true) as $fact) {
            if ($fact->id() === $id) {
                return $fact;
            }
        }

        return null;
    }

    private function required(string $text): string
    {
        $text = trim($text);
        if ($text === '') {
            throw new InvalidArgumentException(I18N::translate('Please write a few words.'));
        }

        return $text;
    }

    /**
     * The answer's files as new media objects (pending, like every change),
     * made known to `$extractor` for the answer. File names carry no family
     * data: date and random letters.
     *
     * @return list<string> the new media xrefs
     */
    private function storeUploads(ServerRequestInterface $request, Tree $tree, string $title, GraphExtractor $extractor): array
    {
        $files = $request->getUploadedFiles()['files'] ?? [];
        $files = is_array($files) ? $files : [$files];
        $media = [];
        $info  = finfo_open(FILEINFO_MIME_TYPE);
        foreach ($files as $file) {
            if (!$file instanceof UploadedFileInterface || $file->getError() === UPLOAD_ERR_NO_FILE) {
                continue;
            }
            if ($file->getError() !== UPLOAD_ERR_OK || $file->getSize() > self::MAX_UPLOAD) {
                throw new RuntimeException(I18N::translate('A file could not be uploaded. Files can be at most %s MB.', I18N::number(48)));
            }
            $ext  = strtolower(pathinfo((string) $file->getClientFilename(), PATHINFO_EXTENSION));
            $type = self::UPLOAD_TYPES[$ext] ?? null;
            $head = $file->getStream()->read(4096);
            $file->getStream()->rewind();
            if ($type === null || $info === false || finfo_buffer($info, $head) !== $type[0]) {
                throw new RuntimeException(I18N::translate('Only pictures (JPG, PNG, GIF, WebP) and PDF files can be uploaded.'));
            }
            $path = 'aufgaben/' . date('Ymd-His') . '-' . bin2hex(random_bytes(4)) . '.' . $ext;
            $tree->mediaFilesystem()->writeStream($path, $file->getStream()->detach());
            $gedcom  = "0 @@ OBJE\n" . Registry::container()->get(MediaFileService::class)->createMediaFileGedcom($path, $type[1], $title, '');
            $object  = $tree->createMediaObject($gedcom);
            $extractor->knowMedia($object);
            $media[] = $object->xref();
        }

        return $media;
    }

    private function fail(string $message, int $status): ResponseInterface
    {
        return response(['error' => $message], $status);
    }

    /* ---------- home page and person page ---------- */

    public function isTreeBlock(): bool
    {
        return true;
    }

    public function isUserBlock(): bool
    {
        return true;
    }

    public function getBlock(Tree $tree, int $block_id, string $context, array $config = []): string
    {
        $panel = $this->homePanel($tree);

        return $panel['html'] === '' ? '' : view($this->name() . '::block', ['panel' => $panel['html'], 'css' => $panel['css'], 'js' => $panel['js']]);
    }

    /**
     * Two tasks the member could take on, as a part of the home page: the
     * "family at a glance" block (modules/zahlen) shows it among its
     * sections; getBlock() is the same as a block of its own. The page puts
     * `html` where it belongs and loads `css` and `js`. Nothing for visitors.
     *
     * @return array{html: string, css: string, js: list<string>}
     */
    /** `$family`: the people and families, when the page has read them already (then they are not read again). */
    public function homePanel(Tree $tree, array|null $family = null): array
    {
        if (!Auth::isMember($tree)) {
            return ['html' => '', 'css' => '', 'js' => []];
        }
        $this->stammbaum();

        return [
            'html' => view($this->name() . '::home', [
                'all'  => route(static::class, ['tree' => $tree->name()]),
                // the whole tree: the suggestions follow the member's own lines
                'json' => $this->json($this->pageData($tree, true, $family)),
            ]),
            'css'  => $this->assetUrl('css/aufgaben.css'),
            'js'   => $this->scripts(['js/embed.js']),
        ];
    }

    public function tabTitle(): string
    {
        return I18N::translate('Open tasks');
    }

    public function defaultTabOrder(): int
    {
        return 20;
    }

    public function hasTabContent(Individual $individual): bool
    {
        // (a static export keeps the tasks on their own page: a person's page there is about the person)
        return Auth::isMember($individual->tree()) && !Export::on();
    }

    public function isGrayedOut(Individual $individual): bool
    {
        return $this->tasksOf($individual) === [];
    }

    public function canLoadAjax(): bool
    {
        return false;
    }

    public function getTabContent(Individual $individual): string
    {
        $tree = $individual->tree();
        $data = $this->pageData($tree, false);
        $data['tasks'] = $this->tasksOf($individual, $data['tasks']);

        return view($this->name() . '::tab', [
            'json' => $this->json($data),
            'css'  => $this->assetUrl('css/aufgaben.css'),
            'js'   => $this->scripts(['js/embed.js']),
        ]);
    }

    /**
     * The open tasks at a person or one of their families.
     *
     * @param list<array<string,mixed>>|null $tasks
     *
     * @return list<array<string,mixed>>
     */
    private function tasksOf(Individual $individual, ?array $tasks = null): array
    {
        $tasks ??= (new GraphExtractor($individual->tree()))->tasks()['tasks'];

        return array_values(array_filter(
            $tasks,
            static fn (array $t): bool => $t['stat'] !== 'completed' && in_array($individual->xref(), $t['people'], true)
        ));
    }

    /* ---------- shared ---------- */

    /**
     * Everything the scripts need. With `$everyone` the whole tree for the
     * family lines and names; without it only the names of the tasks' people.
     *
     * @return array<string,mixed>
     */
    private function pageData(Tree $tree, bool $everyone = true, array|null $family = null): array
    {
        $extractor = new GraphExtractor($tree);
        $tasks     = $extractor->tasks();
        $data      = [
            'tasks'  => $tasks['tasks'],
            'media'  => $tasks['media'],
            'users'  => $tasks['users'],
            'me'     => Auth::user()->userName(),
            'myself' => $tree->getUserPreference(Auth::user(), UserInterface::PREF_TREE_ACCOUNT_XREF),
            'canAct' => Auth::isEditor($tree),
            'csrf'   => Export::on() ? '' : csrf_token(),
            // a static export: the address its reader writes to, to hand a task in or to ask ('' without one, and on the site)
            'contact' => Export::contact(),
            'urls'   => [
                'person' => route(StammbaumModule::class, ['tree' => $tree->name(), 'xref' => '__XREF__']),
                'task'   => route(self::TASK, ['tree' => $tree->name(), 'xref' => '__XREF__', 'task' => '__TASK__']),
                'all'    => route(static::class, ['tree' => $tree->name()]),
                // photo and certificate tasks offer to upload there (modules/dokumente)
                'upload' => $this->documents()?->uploadUrl($tree, '__XREF__', '__TASK__') ?? '',
            ],
            'i18n'   => $this->scriptTranslations(),
            'lang'   => I18N::languageTag(),
        ];

        if ($everyone) {
            // names and who descends from whom is all the tasks need of the family
            $graph            = GraphExtractor::outline($family ?? $extractor->chart());
            $data['people']   = $graph['people'];
            $data['families'] = $graph['families'];
        } else {
            $data['people']   = [];
            $data['families'] = [];
            foreach ($tasks['tasks'] as $task) {
                foreach ($task['people'] as $xref) {
                    $person = Registry::individualFactory()->make($xref, $tree);
                    if ($person !== null && $person->canShowName()) {
                        $data['people'][$xref] = ['id' => $xref, 'label' => trim(strip_tags($person->fullName()))];
                    }
                }
            }
            $data['people'] = array_values($data['people']);
        }

        return $data;
    }

    /**
     * kinship.js and graph.js (names, family lines, relationships), tasks.js
     * and the page's own script.
     *
     * @param list<string> $own
     *
     * @return list<string>
     */
    private function scripts(array $own): array
    {
        $out = [$this->stammbaum()->assetUrl('lang/kinship.js'), $this->stammbaum()->assetUrl('js/graph.js'), $this->assetUrl('js/tasks.js'), $this->assetUrl('js/view.js')];
        foreach ($own as $file) {
            $out[] = $this->assetUrl($file);
        }

        return $out;
    }

    private function documents(): DokumenteModule|null
    {
        // (uploading needs the instance: a static export has neither the tab nor the links to it)
        if (Export::on()) {
            return null;
        }
        $module = Registry::container()->get(ModuleService::class)->findByName('_dokumente_');

        return $module instanceof DokumenteModule ? $module : null;
    }

    private function stammbaum(): StammbaumModule
    {
        $stammbaum = Registry::container()->get(ModuleService::class)->findByName('_stammbaum_');
        if (!$stammbaum instanceof StammbaumModule) {
            throw new HttpNotFoundException(I18N::translate('The Tasks page needs the Stammbaum module.'));
        }

        return $stammbaum;
    }

    /** @param array<string,mixed> $data */
    private function json(array $data): string
    {
        return json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }
}

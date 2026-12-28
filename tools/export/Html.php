<?php

declare(strict_types=1);

namespace Familienbuch\Export;

use Dom\Element;
use Dom\HTMLDocument;
use Dom\Text;
use stdClass;

use function array_fill;
use function array_map;
use function explode;
use function html_entity_decode;
use function implode;
use function in_array;
use function is_array;
use function is_string;
use function json_decode;
use function json_encode;
use function parse_url;
use function preg_match;
use function preg_quote;
use function preg_replace_callback;
use function preg_split;
use function str_replace;
use function str_contains;
use function str_starts_with;
use function strtolower;
use function substr;
use function trim;

use const JSON_HEX_AMP;
use const JSON_HEX_TAG;
use const JSON_PRESERVE_ZERO_FRACTION;
use const JSON_THROW_ON_ERROR;
use const JSON_UNESCAPED_SLASHES;
use const JSON_UNESCAPED_UNICODE;
use const LIBXML_NOERROR;
use const PHP_URL_HOST;

/**
 * A page of the instance made into a page of an export: every address of the instance in it
 * becomes a path in the folder or goes (Addresses), wherever it stands: in an attribute, in the
 * data the page carries for its scripts (also where that data stands in an attribute), in a
 * text inside that data. What the export has no page for loses its link and keeps its words.
 * An address of the instance that is left anywhere is an error.
 *
 * The page is read and written as a document (PHP's HTML5 parser), not searched as text: an
 * address can be written in too many ways (escaped for HTML, for JSON, for both) to find them
 * all by looking for a pattern. Plain PHP, tested on its own (tools/tests/HtmlTest.php).
 */
final class Html
{
    private const int JSON = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR;

    /** Elements that are nothing without what they load: taken out when the export does not have it. */
    private const array LOADS = ['img', 'script', 'link', 'source', 'iframe', 'video', 'audio', 'embed', 'object'];

    /** Only an administrator's or an editor's page needs it, and it names the instance. */
    private const string EDITOR_SETUP = 'CKEDITOR_BASEPATH';

    /** The host of the instance: the one word that is in its address however that is escaped. */
    private readonly string $host;

    private function __construct(private readonly Addresses $addresses)
    {
        $this->host = (string) parse_url($addresses->base(), PHP_URL_HOST);
    }

    /**
     * @param list<string|array{0:string,1:string}> $remove CSS selectors of what a page of an export does not show, in
     *                                     order; a pair [selector, text] takes out the elements of that selector whose
     *                                     head cell (th) begins with the text (a row webtrees gives no class of its own)
     * @param array<string,string> $mark   attributes for the page's root element (how a page says that it is one of an export)
     * @param array<string,string> $fill   a CSS selector => the HTML that element holds in an export (the foot of the page)
     * @param array<string,string> $after  a CSS selector => HTML put right after that element before the page is read: a script of
     *                                     the export's own, named by its address on the instance and turned like every other
     *
     * @throws UnknownAddress
     */
    public static function freeze(string $html, Addresses $addresses, array $remove = [], array $mark = [], array $fill = [], array $after = []): string
    {
        $document = HTMLDocument::createFromString($html, LIBXML_NOERROR, 'UTF-8');
        foreach ($after as $selector => $content) {
            $element = $document->querySelector($selector);
            if ($element !== null) {
                $more = HTMLDocument::createFromString('<!DOCTYPE html><html><body>' . $content . '</body></html>', LIBXML_NOERROR, 'UTF-8');
                $element->after(...array_map($document->importNode(...), [...$more->body->childNodes], array_fill(0, $more->body->childNodes->length, true)));
            }
        }
        (new self($addresses))->document($document, $remove);
        foreach ($mark as $name => $value) {
            $document->documentElement?->setAttribute($name, $value);
        }
        foreach ($fill as $selector => $content) {
            $element = $document->querySelector($selector);
            if ($element !== null) {
                $element->innerHTML = $content;
            }
        }

        return $document->saveHtml();
    }

    /**
     * Data the instance answers with by itself (what a page fetches), with every address in it turned.
     *
     * @throws UnknownAddress
     */
    public static function data(string $json, Addresses $addresses): string
    {
        return json_encode((new self($addresses))->turn(json_decode($json, false, 512, JSON_THROW_ON_ERROR)), self::JSON);
    }

    /** A piece of HTML inside the data of a page (a text with links). */
    private function fragment(string $html): string
    {
        $document = HTMLDocument::createFromString('<!DOCTYPE html><html><body>' . $html . '</body></html>', LIBXML_NOERROR, 'UTF-8');
        $this->document($document, []);

        return $document->body->innerHTML;
    }

    /**
     * @param list<string> $remove
     */
    private function document(HTMLDocument $document, array $remove): void
    {
        foreach ($remove as $selector) {
            [$selector, $says] = is_array($selector) ? $selector : [$selector, null];
            foreach ([...$document->querySelectorAll($selector)] as $element) {
                if ($says !== null && !str_starts_with(trim($element->querySelector('th')?->textContent ?? ''), $says)) {
                    continue;
                }
                // a dash or a dot that set it apart from what stands before it goes with it
                $before = $element->previousSibling;
                if ($before instanceof Text && preg_match('/^\s*[—–·|-]\s*$/u', $before->data) === 1) {
                    $before->remove();
                }
                $element->remove();
            }
        }
        // (a list of its own: elements are taken out and replaced on the way)
        foreach ([...$document->querySelectorAll('*')] as $element) {
            if ($element->isConnected) {
                $this->element($element);
            }
        }
        $left = $document->documentElement?->textContent ?? '';
        foreach ($document->querySelectorAll('script, style') as $code) {
            $left .= $code->textContent;
        }
        if ($this->names($left)) {
            throw new UnknownAddress('an address of the instance stands in the text of the page');
        }
    }

    private function element(Element $element): void
    {
        $tag = strtolower($element->localName);
        if ($tag === 'script' && !$element->hasAttribute('src')) {
            $this->script($element);

            return;
        }
        foreach ([...$element->attributes] as $attribute) {
            $name  = $attribute->name;
            $value = $attribute->value;
            if ($name === 'srcset') {
                $element->setAttribute($name, implode(', ', array_map(function (string $candidate): string {
                    $parts = preg_split('/\s+/', trim($candidate), 2) ?: [''];

                    return trim(($this->addresses->ours($parts[0]) ? (string) $this->addresses->path($parts[0]) : $parts[0]) . ' ' . ($parts[1] ?? ''));
                }, explode(',', $value))));
            } elseif ($this->addresses->ours($value)) {
                $path = $this->addresses->path($value);
                if ($path !== null) {
                    $element->setAttribute($name, $path);
                } elseif ($tag === 'a' && $name === 'href') {
                    $this->words($element);

                    return;
                } elseif (in_array($tag, self::LOADS, true) && in_array($name, ['src', 'href', 'data'], true)) {
                    $element->remove();

                    return;
                } elseif ($tag === 'form' && $name === 'action') {
                    $element->removeAttribute('action');
                    $element->removeAttribute('method');
                } else {
                    $element->setAttribute($name, '');
                }
            } elseif ($value !== '' && ($value[0] === '{' || $value[0] === '[')) {
                $data = json_decode($value);
                if ($data !== null) {
                    $element->setAttribute($name, json_encode($this->turn($data), self::JSON));
                }
            } elseif ($this->names($value)) {
                throw new UnknownAddress('in the attribute ' . $name . ' of <' . $tag . '>: ' . $value);
            }
        }
    }

    /** A link the export has no page for: what it says stays, as plain text with its look. */
    private function words(Element $link): void
    {
        $span = $link->ownerDocument->createElement('span');
        if ($link->hasAttribute('class')) {
            $span->setAttribute('class', $link->getAttribute('class'));
        }
        while ($link->firstChild !== null) {
            $span->appendChild($link->firstChild);
        }
        $link->replaceWith($span);
        foreach ([...$span->querySelectorAll('*')] as $inside) {
            if ($inside->isConnected) {
                $this->element($inside);
            }
        }
    }

    /** A script written into the page: the data for the page's scripts, or code. */
    private function script(Element $script): void
    {
        $type = strtolower($script->getAttribute('type') ?? '');
        $text = $script->textContent;
        if ($type === 'application/json') {
            $data = json_decode($text, false, 512, JSON_THROW_ON_ERROR);
            $script->textContent = json_encode($this->turn($data), self::JSON);
        } elseif (str_contains($text, self::EDITOR_SETUP)) {
            $script->remove();
        } elseif ($this->names($text)) {
            $script->textContent = $this->code($text);
        }
    }

    /**
     * Code written into the page (webtrees' map of a person's places sets itself up this way):
     * the addresses stand in its texts, as they are or with their slashes escaped, and are
     * turned where they stand. One the export has nothing for becomes `#`, which leads nowhere.
     */
    private function code(string $code): string
    {
        $base = $this->addresses->base();
        $turn = function (string $address, bool $escaped): string {
            $plain = $escaped ? (string) json_decode('"' . $address . '"') : $address;
            if ($plain === '' || !$this->addresses->ours($plain)) {
                throw new UnknownAddress('in a script written into the page: ' . $address);
            }
            $path = $this->addresses->path(html_entity_decode($plain)) ?? '#';

            return $escaped ? substr((string) json_encode($path, JSON_HEX_AMP | JSON_HEX_TAG), 1, -1) : $path;
        };
        // (as JSON writes it: slashes escaped, and some signs as \u0026)
        $code = (string) preg_replace_callback(
            '~' . str_replace('/', '\\\\/', preg_quote($base, '~')) . '(?:[^"\'\s<>\\\\]|\\\\/|\\\\u[0-9a-fA-F]{4})*~',
            static fn (array $m): string => $turn($m[0], true),
            $code,
        );
        $code = (string) preg_replace_callback('~' . preg_quote($base, '~') . '[^"\'\s<>\\\\]*~', static fn (array $m): string => $turn($m[0], false), $code);
        if ($this->names($code)) {
            throw new UnknownAddress('a script written into the page still names the instance');
        }

        return $code;
    }

    /** The data of a page, with every address in it turned; objects stay objects and lists stay lists. */
    private function turn(mixed $data): mixed
    {
        if ($data instanceof stdClass) {
            foreach ((array) $data as $key => $value) {
                $data->{$key} = $this->turn($value);
            }

            return $data;
        }
        if (is_array($data)) {
            return array_map($this->turn(...), $data);
        }
        if (!is_string($data) || !$this->names($data) && !$this->addresses->ours($data)) {
            return $data;
        }
        if ($this->addresses->ours($data) && !str_contains($data, ' ') && !str_contains($data, '<')) {
            return (string) $this->addresses->path($data);
        }
        if (str_contains($data, '<')) {
            return $this->fragment($data);
        }

        // an address inside a sentence
        return (string) preg_replace_callback(
            '~' . preg_quote($this->addresses->base(), '~') . '[^\s"\'<>]*~',
            fn (array $m): string => (string) $this->addresses->path($m[0]),
            $data,
        );
    }

    /** Whether a text names the instance, however its address is escaped there. */
    private function names(string $text): bool
    {
        return str_contains($text, $this->host);
    }
}

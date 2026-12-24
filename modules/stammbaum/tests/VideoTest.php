<?php

declare(strict_types=1);

// Which video of YouTube or Vimeo an address means. Plain PHP, run by `make test`. The same cases as the
// theme's script knows (stammbuch/tests/video.test.js): both read an address alike.

require __DIR__ . '/../Video.php';

use Stammbaum\Video;

$failed = 0;
$tests  = 0;
function check(string $name, callable $body): void
{
    global $failed, $tests;
    $tests++;
    try {
        $body();
        echo "✔ $name\n";
    } catch (Throwable $e) {
        $failed++;
        echo "✖ $name\n  " . $e->getMessage() . "\n";
    }
}
function same(string $expected, string $actual, string $about = ''): void
{
    if ($expected !== $actual) {
        throw new AssertionError("$about\nexpected: " . var_export($expected, true) . "\nactual:   " . var_export($actual, true));
    }
}

const ID = 'aB3_dE-6gH9';

check('the addresses YouTube gives for one video', function (): void {
    foreach ([
        'https://www.youtube.com/watch?v=' . ID,
        'https://youtube.com/watch?v=' . ID,
        'https://m.youtube.com/watch?v=' . ID . '&t=42s',
        'https://www.youtube.com/watch?feature=share&v=' . ID,
        'https://youtu.be/' . ID,
        'https://youtu.be/' . ID . '?si=abc&t=10',
        'https://www.youtube.com/embed/' . ID,
        'https://www.youtube-nocookie.com/embed/' . ID . '?rel=0',
        'https://www.youtube.com/shorts/' . ID,
        'https://www.youtube.com/live/' . ID,
        ' https://youtu.be/' . ID . ' ',
    ] as $url) {
        same(ID, Video::id($url), $url);
    }
});

check('nothing else is a video', function (): void {
    foreach ([
        '', 'youtube', 'http://www.youtube.com/watch?v=' . ID, 'https://www.youtube.com/watch?v=' . ID . 'x', 'https://www.youtube.com/watch?v=short',
        'https://www.youtube.com/watch?list=' . ID, 'https://example.org/watch?v=' . ID, 'https://youtube.com.example.org/watch?v=' . ID,
        'https://example.org/?u=https://youtu.be/' . ID, 'https://youtu.be/' . ID . '/more', 'https://www.youtube.com/channel/UCabcdefghijk',
        'javascript:alert("https://youtu.be/' . ID . '")', 'https://user@youtu.be/' . ID,
    ] as $url) {
        same('', Video::id($url), $url);
    }
});

check('where the video is on YouTube itself', function (): void {
    same('https://www.youtube.com/watch?v=' . ID, Video::watchUrl(ID));
});

check('a video of Vimeo is known by vimeo: and its number, an unlisted one also by its key', function (): void {
    foreach ([
        'https://vimeo.com/123456789'                                         => 'vimeo:123456789',
        'https://www.vimeo.com/123456789?share=copy'                          => 'vimeo:123456789',
        'https://vimeo.com/channels/gedichte/123456789'                       => 'vimeo:123456789',
        'https://player.vimeo.com/video/123456789'                            => 'vimeo:123456789',
        'https://vimeo.com/123456789/ab12cd34ef'                              => 'vimeo:123456789:ab12cd34ef',
        'https://vimeo.com/123456789?h=ab12cd34ef'                            => 'vimeo:123456789:ab12cd34ef',
        'https://player.vimeo.com/video/123456789?badge=0&h=ab12cd34ef&dnt=1' => 'vimeo:123456789:ab12cd34ef',
    ] as $url => $id) {
        same($id, Video::id($url), $url);
    }
    foreach ([
        'http://vimeo.com/123456789', 'https://vimeo.com/einname', 'https://vimeo.com/user1234567', 'https://vimeo.com/123', 'https://vimeo.com/channels/gedichte',
        'https://vimeo.com/123456789/ab12cd34ef/more', 'https://example.org/vimeo.com/123456789', 'https://vimeo.com.example.org/123456789',
        'https://vimeo.com/123456789/<script>', 'https://user@vimeo.com/123456789',
    ] as $url) {
        same('', Video::id($url), $url);
    }
});

check('where a video of Vimeo is on Vimeo itself', function (): void {
    same('https://vimeo.com/123456789', Video::watchUrl('vimeo:123456789'));
    same('https://vimeo.com/123456789/ab12cd34ef', Video::watchUrl('vimeo:123456789:ab12cd34ef'));
});

echo "\n$tests tests, $failed failed\n";
exit($failed > 0 ? 1 : 0);

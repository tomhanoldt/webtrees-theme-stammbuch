<?php

declare(strict_types=1);

namespace Stammbaum;

require_once __DIR__ . '/ModuleTranslations.php';
require_once __DIR__ . '/GedcomText.php';
require_once __DIR__ . '/Video.php';
require_once __DIR__ . '/Export.php';
require_once __DIR__ . '/GraphExtractor.php';
require_once __DIR__ . '/StammbaumModule.php';

return new StammbaumModule();

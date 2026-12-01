<?php

// Exports the config fixtures the in-browser demo backend reads
// (resources/js/api/demo/) to JSON. Run after changing config/pilar*.php:
//   php scripts/demo-fixtures.php

require __DIR__.'/../vendor/autoload.php';
$app = require __DIR__.'/../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$out = [];
foreach (glob(__DIR__.'/../config/pilar*.php') as $file) {
    $key = basename($file, '.php');
    $out[$key] = config($key);
}
// The pages' build-time fixtures (TAB 04): the original mock requests,
// Sakuna data and constituents, in the field names the views read.
foreach (glob(__DIR__.'/../resources/data/admin/*.php') as $file) {
    $out['data_'.str_replace('-', '_', basename($file, '.php'))] = require $file;
}
$json = json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
file_put_contents(__DIR__.'/../resources/js/api/demo/fixtures.json', $json);
echo 'fixtures.json: '.number_format(strlen($json))." bytes\n";
foreach ($out as $k => $v) {
    echo str_pad($k, 34).number_format(strlen(json_encode($v)))."\n";
}

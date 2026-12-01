<?php

// Real portrait assets + the generated-avatar fallback, keyed by citizen
// account id — reused by every admin listing that shows a citizen's name
// outside their own Constituents profile (Dokyu, Tulong, Payments, Papeles)
// so a resident's picture is consistent wherever their name appears.
//
// Deliberately kept as PURE static data with no call to config() for any
// other file: Laravel loads every file in config/ during its own bootstrap,
// in filename order, before any of them can rely on another one already
// being registered — "pilar_citizen_avatars" sorts before
// "pilar_constituents" alphabetically, so a config('pilar_constituents')
// call made from inside this file's own top level would silently resolve to
// null (this was a real bug caught while building this exact feature: two
// almost-identical maps both went silently empty for that reason). Building
// the final name-keyed map is left to each consuming Blade view instead,
// which runs at request time — long after every config file is loaded —
// exactly the same way admin/constituents.blade.php already safely
// resolves config('pilar_constituents') and config('pilar_citizens')
// together in its own @php block.

$residentPhotoAsset = [
    'PLR-RES-2024-1102' => 'images/pilar/residents/ronaldo-profile.png',
    'PLR-RES-2024-1044' => 'images/pilar/residents/cristy-profile.png',
    'PLR-RES-2026-2101' => 'images/pilar/residents/theodoro-profile.png',
    'PLR-RES-2025-1001' => 'images/pilar/residents/citizen-01-profile.png',
    'PLR-RES-2025-1002' => 'images/pilar/residents/citizen-02-profile.png',
    'PLR-RES-2025-1003' => 'images/pilar/residents/citizen-03-profile.png',
    'PLR-RES-2025-1004' => 'images/pilar/residents/citizen-04-profile.png',
    'PLR-RES-2025-1005' => 'images/pilar/residents/citizen-05-profile.png',
    'PLR-RES-2025-1006' => 'images/pilar/residents/citizen-06-profile.png',
    'PLR-RES-2025-1007' => 'images/pilar/residents/citizen-07-profile.png',
    'PLR-RES-2025-1008' => 'images/pilar/residents/citizen-08-profile.png',
    'PLR-RES-2025-1009' => 'images/pilar/residents/citizen-09-profile.png',
    'PLR-RES-2025-1010' => 'images/pilar/residents/citizen-10-profile.png',
    'PLR-RES-2024-1056' => 'images/pilar/residents/lorna-profile.jpg',
    'PLR-RES-2024-1071' => 'images/pilar/residents/divina-profile.jpg',
    'PLR-RES-2024-1145' => 'images/pilar/residents/analiza-profile.jpg',
];

$avatarBackgrounds = ['EEF4FF', 'FDF9E7', 'F1F5F9', 'E0F2FE', 'FCE7F3', 'ECFDF5', 'FFF7ED'];

return [
    'photoByAccountId' => $residentPhotoAsset,
    'backgrounds' => $avatarBackgrounds,
];

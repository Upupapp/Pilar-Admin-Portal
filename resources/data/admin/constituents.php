<?php

/**
 * Fixture data for resources/views/admin/constituents.blade.php.
 *
 * TAB 04: the view declared these inline. Moved out so the view is presentation
 * only, and so the shapes have one home when they are swapped for API calls --
 * the field names here ARE the backend contract and must not be renamed.
 *
 * A render-time data file rather than a config file: config files are loaded in
 * filename order during bootstrap and cannot call config() on one another, and
 * several of these call config()/asset()/route(). See
 * config/pilar_citizen_avatars.php's header for the original note.
 *
 * Required by the view as:
 *     $__fixtures = require base_path('resources/data/admin/constituents.php');
 */

return [
    'residentPhotoAsset' => [
        'PLR-RES-2024-1102' => asset('images/pilar/residents/ronaldo-profile.png'),
        'PLR-RES-2024-1044' => asset('images/pilar/residents/cristy-profile.png'),
        'PLR-RES-2026-2101' => asset('images/pilar/residents/theodoro-profile.png'),
        // Ten real supplied photo+ID pairs (citizen-01..10) — each account
        // id below maps to its own matching pair, e.g. PLR-RES-2025-1001 →
        // citizen-01-profile.png + citizen-01-id.png, so the face on the
        // portrait and the face on the submitted ID are always the same
        // person for a given account.
        'PLR-RES-2025-1001' => asset('images/pilar/residents/citizen-01-profile.png'),
        'PLR-RES-2025-1002' => asset('images/pilar/residents/citizen-02-profile.png'),
        'PLR-RES-2025-1003' => asset('images/pilar/residents/citizen-03-profile.png'),
        'PLR-RES-2025-1004' => asset('images/pilar/residents/citizen-04-profile.png'),
        'PLR-RES-2025-1005' => asset('images/pilar/residents/citizen-05-profile.png'),
        'PLR-RES-2025-1006' => asset('images/pilar/residents/citizen-06-profile.png'),
        'PLR-RES-2025-1007' => asset('images/pilar/residents/citizen-07-profile.png'),
        'PLR-RES-2025-1008' => asset('images/pilar/residents/citizen-08-profile.png'),
        'PLR-RES-2025-1009' => asset('images/pilar/residents/citizen-09-profile.png'),
        'PLR-RES-2025-1010' => asset('images/pilar/residents/citizen-10-profile.png'),
        // A second supplied batch, matched by name to three already-existing
        // Verified residents (Lorna Reyes Dimaano, Divina Torres Galvez,
        // Analiza Bautista Ibarra) rather than new citizens — their ID cards
        // are printed with these exact names/barangays.
        'PLR-RES-2024-1056' => asset('images/pilar/residents/lorna-profile.jpg'),
        'PLR-RES-2024-1071' => asset('images/pilar/residents/divina-profile.jpg'),
        'PLR-RES-2024-1145' => asset('images/pilar/residents/analiza-profile.jpg'),
    ],

    'residentIdImageAsset' => [
        'PLR-RES-2024-1102' => asset('images/pilar/residents/ronaldo-id.png'),
        'PLR-RES-2024-1044' => asset('images/pilar/residents/cristy-id.png'),
        'PLR-RES-2026-2101' => asset('images/pilar/residents/theodoro-id.png'),
        'PLR-RES-2025-1001' => asset('images/pilar/residents/citizen-01-id.png'),
        'PLR-RES-2025-1002' => asset('images/pilar/residents/citizen-02-id.png'),
        'PLR-RES-2025-1003' => asset('images/pilar/residents/citizen-03-id.png'),
        'PLR-RES-2025-1004' => asset('images/pilar/residents/citizen-04-id.png'),
        'PLR-RES-2025-1005' => asset('images/pilar/residents/citizen-05-id.png'),
        'PLR-RES-2025-1006' => asset('images/pilar/residents/citizen-06-id.png'),
        'PLR-RES-2025-1007' => asset('images/pilar/residents/citizen-07-id.png'),
        'PLR-RES-2025-1008' => asset('images/pilar/residents/citizen-08-id.png'),
        'PLR-RES-2025-1009' => asset('images/pilar/residents/citizen-09-id.png'),
        'PLR-RES-2025-1010' => asset('images/pilar/residents/citizen-10-id.png'),
        'PLR-RES-2024-1056' => asset('images/pilar/residents/lorna-id.jpg'),
        'PLR-RES-2024-1071' => asset('images/pilar/residents/divina-id.jpg'),
        'PLR-RES-2024-1145' => asset('images/pilar/residents/analiza-id.jpg'),
    ],

    'avatarBackgrounds' => ['EEF4FF', 'FDF9E7', 'F1F5F9', 'E0F2FE', 'FCE7F3', 'ECFDF5', 'FFF7ED'],

    'barangaySealAsset' => [
        'Calongay' => asset('images/pilar/barangays/calongay-seal.png'),
    ],
];

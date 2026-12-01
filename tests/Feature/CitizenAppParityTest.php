<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * The citizen website brought up to the phone app (2026-10-15): emergency
 * hotlines, evacuation centres and alerts; reporting an incident and
 * following it; Balita (read, like, comment, share); a scannable QR on the Resident ID;
 * the server's ready-to-claim details; the signed copy of an issued document;
 * the server's fees, times and requirements; Documents Uploaded; and the
 * legal pages opening signed out. These pin what each part calls and the
 * markup that carries it. No resident data: the pages read the API at run time.
 */
class CitizenAppParityTest extends TestCase
{
    private function source(string $path): string
    {
        return file_get_contents(base_path($path));
    }

    public function test_a4_the_resident_id_carries_a_real_qr_code(): void
    {
        $card = $this->source('resources/views/components/citizen/digital-id-card.blade.php');

        $this->assertStringContainsString('x-effect="drawQr(card?.qr || null)"', $card);
        $this->assertStringContainsString('window.qrSvg(payload, 3)', $card);
        $this->assertStringContainsString('x-html="qrMarkup"', $card);
        // The decorative barcode and the payload printed as text are gone.
        $this->assertStringNotContainsString('Barcode-style decoration', $card);
        $this->assertStringNotContainsString('x-text="card.qr"', $card);
        // The same QR helper the issued documents use.
        $this->assertStringContainsString("import('qrcode-generator')", $this->source('resources/js/shared-docs.js'));
    }

    public function test_the_six_documents_the_templates_draw_now_preview_on_track_request(): void
    {
        // They showed "Online preview isn't available" while the app drew them
        // (parity check, 2026-10-23).
        $keys = array_column(config('pilar_document_type_lookup'), 'docKey');
        foreach (['brgy_cert_national_id', 'brgy_cert_land_property', 'brgy_business_permit', 'brgy_event_permit', 'mcro_death', 'msw_pwd_id'] as $key) {
            $this->assertContains($key, $keys, $key);
        }
        // Every document a template draws has a row here.
        $templates = $this->source('resources/views/components/citizen/barangay-certificate-preview.blade.php')
            .$this->source('resources/views/components/citizen/municipal-request-preview.blade.php');
        preg_match_all("/=== '([a-z_]+)'/", $templates, $m);
        foreach (array_unique($m[1]) as $key) {
            $this->assertContains($key, $keys, "$key has a template but no lookup row");
        }
    }

    public function test_a_label_never_shows_an_escaped_ampersand(): void
    {
        // Blade escapes these itself: "&amp;" written here reached residents
        // as "Officials &amp; Staff" (2026-10-23).
        $pattern = '/<x-ui\.t\b[^>]*\b(?:fil|en)="[^"]*&amp;|\b(?:title|titleEn|subtitle|label|labelEn)="[^"]*&amp;/';
        $files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(base_path('resources/views')));
        foreach ($files as $file) {
            if (! str_ends_with($file->getFilename(), '.blade.php')) {
                continue;
            }
            $this->assertDoesNotMatchRegularExpression($pattern, file_get_contents($file->getPathname()), $file->getFilename());
        }
    }
}
